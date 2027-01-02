// Comprobación local (node:sqlite) de las herramientas. No sustituye a la prueba en Turso.
import test from 'node:test';
import { readdirSync, readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { markerMatches, planDigest, splitStatements, stagingConfig } from '../scripts/turso/common.mjs';
import { loadAllowedMigrations, migrate } from '../scripts/turso/migrate.mjs';
import { runIntegration } from '../scripts/turso/integration.mjs';
import { sqliteClient } from '../scripts/turso/sqlite-client.mjs';

const quiet = () => {};
const env = { TURSO_STAGING_MARKER: 'marca-local-de-prueba-0001' };
async function marked(client = sqliteClient()) {
  await client.execute('CREATE TABLE _yu_environment (name TEXT PRIMARY KEY, marker TEXT NOT NULL)');
  await client.execute({ sql: "INSERT INTO _yu_environment VALUES ('youpuro-staging-v2', ?)", args: [env.TURSO_STAGING_MARKER] });
  return client;
}
const apply = client => migrate(client, { apply: true, digest: planDigest(loadAllowedMigrations()), env, log: quiet });

test('destination must match the whole hostname', () => {
  const host = 'youpuro-staging-v2-org.turso.io';
  const config = (url, expected = host) => stagingConfig({ TURSO_DATABASE_URL: url, TURSO_AUTH_TOKEN: 'x', TURSO_STAGING_HOST: expected });
  assert.ok(config(`libsql://${host}`));
  for (const url of ['libsql://youpuro-staging-org.turso.io', 'libsql://youpuro-staging-v2-old-org.turso.io', `libsql://${host}?authToken=y`, `http://${host}`]) {
    assert.throws(() => config(url), { safe: true }, url);
  }
  assert.throws(() => config(`libsql://${host}`, ''), /TURSO_STAGING_HOST/);
});

test('splitter keeps triggers whole and ignores comments', () => {
  const sql = "-- a;\nSELECT ';'; CREATE TRIGGER t BEFORE DELETE ON a BEGIN SELECT CASE WHEN 1 THEN 2 END; END; SELECT 2;";
  assert.equal(splitStatements(sql).length, 3);
});

test('plan writes nothing; apply needs the marker and the reviewed plan', async () => {
  const client = sqliteClient();
  const total = loadAllowedMigrations().length;
  assert.equal((await migrate(client, { env, log: quiet })).pending.length, total);
  assert.equal((await client.execute('SELECT COUNT(*) AS n FROM sqlite_master')).rows[0].n, 0);
  await assert.rejects(apply(client), /marca/);
  await marked(client);
  assert.equal(await markerMatches(client, { TURSO_STAGING_MARKER: 'otra-marca-distinta-9999' }), false);
  await assert.rejects(migrate(client, { apply: true, digest: '0000000000000000', env, log: quiet }), /PLAN/);
  assert.equal((await apply(client)).applied.length, total);
  assert.equal((await apply(client)).applied.length, 0);

  const other = await marked();
  await other.execute('CREATE TABLE yu_accounts (id TEXT)');
  await assert.rejects(apply(other), /sin registro/);
});

test('accepts only the exact superseded staging migration as history and plans without writing', async () => {
  const client = sqliteClient();
  await client.execute(`CREATE TABLE ${'_yu_turso_migrations'} (name TEXT PRIMARY KEY, sha256 TEXT NOT NULL, applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`);
  await client.execute({
    sql: `INSERT INTO ${'_yu_turso_migrations'} (name, sha256) VALUES (?, ?)`,
    args: ['0001_parati_reactions.sql', '4b4b8db986eb7f0ee6142bfc4b4c61592f69214c9c512cd2aa1a2808803196bd']
  });
  const before = (await client.execute("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")).rows;
  const result = await migrate(client, { env, log: quiet });
  assert.deepEqual(result.applied, []);
  assert.deepEqual(result.pending, ['0001_interacciones.sql']);
  assert.match(result.plan, /^[a-f0-9]{16}$/);
  assert.deepEqual((await client.execute("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")).rows, before);

  const tampered = sqliteClient();
  await tampered.execute(`CREATE TABLE ${'_yu_turso_migrations'} (name TEXT PRIMARY KEY, sha256 TEXT NOT NULL, applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`);
  await tampered.execute({
    sql: `INSERT INTO ${'_yu_turso_migrations'} (name, sha256) VALUES (?, ?)`,
    args: ['0001_parati_reactions.sql', '0'.repeat(64)]
  });
  await assert.rejects(migrate(tampered, { env, log: quiet }), /no coincide con el repositorio/);
});

async function ready(options) {
  const client = await marked(sqliteClient(options));
  // Este fixture único representa la suma de dos bases: crea D1 con sus FK
  // reales y registra aparte que el esquema Turso está presente. No se debe
  // crear primero el schema Turso sin FK sobre las mismas tablas D1.
  for (const file of readdirSync(new URL('../migrations/', import.meta.url)).filter(name => name.endsWith('.sql')).sort()) {
    const sql = readFileSync(new URL(file, new URL('../migrations/', import.meta.url)), 'utf8');
    for (const statement of splitStatements(sql)) {
      try { await client.execute(statement); }
      catch (error) { if (!/duplicate column|already exists/.test(error.message)) throw error; }
    }
  }
  const [allowed] = loadAllowedMigrations();
  await client.execute(`CREATE TABLE ${'_yu_turso_migrations'} (name TEXT PRIMARY KEY, sha256 TEXT NOT NULL, applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`);
  await client.execute({ sql: `INSERT INTO ${'_yu_turso_migrations'} (name, sha256) VALUES (?, ?)`, args: [allowed.name, allowed.sha256] });
  await client.execute("INSERT INTO yu_accounts (id, username, username_normalized, password_hash, recovery_hash, created_at) VALUES ('ajena', 'ajena', 'ajena', 'x', '', 0)");
  await client.execute("INSERT INTO parati_reactions (image_id, reaction, visitor_hash) VALUES ('img1', 'star', 'ajeno')");
  // Deja contadores previos no nulos para demostrar que la integración los conserva.
  await client.execute("INSERT INTO yu_account_bans (user_id, actor_id, reason, created_at) VALUES ('ajena', 'ajena', 'semilla', 0)");
  await client.execute("DELETE FROM yu_account_bans WHERE user_id = 'ajena'");
  await client.execute("INSERT INTO yu_moderation_log (actor_id, target_user_id, action, created_at) VALUES ('ajena', 'ajena', 'ban_created', 0)");
  await client.execute("DELETE FROM yu_moderation_log WHERE target_user_id = 'ajena'");
  return client;
}
const dump = async client => JSON.stringify([
  (await client.execute('SELECT * FROM yu_accounts')).rows,
  (await client.execute('SELECT * FROM yu_account_roles')).rows,
  (await client.execute('SELECT * FROM parati_reactions')).rows,
  (await client.execute('SELECT * FROM yu_auth_limits')).rows,
  (await client.execute('SELECT name, seq FROM sqlite_sequence ORDER BY name')).rows
]);

test('integration passes and leaves foreign rows untouched', async () => {
  const client = await ready();
  const before = await dump(client);
  await runIntegration(client, { log: quiet });
  assert.equal(await dump(client), before);
});

test('probes leave nothing behind even when a rule is missing', async () => {
  const client = await ready();
  await client.execute('DROP TRIGGER yu_owner_role_no_delete');
  const before = await dump(client);
  await assert.rejects(runIntegration(client, { log: quiet }));
  assert.equal(await dump(client), before);
});

test('integration suite fails when foreign keys are off', async () => {
  const client = await ready({ foreignKeys: false });
  await assert.rejects(runIntegration(client, { log: quiet }), { step: 'claves foráneas activas' });
});
