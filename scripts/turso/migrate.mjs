// node scripts/turso/migrate.mjs                 -> plan (solo lectura)
// node scripts/turso/migrate.mjs --apply=<PLAN>  -> aplica exactamente el plan revisado
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import {
  LEDGER, describeStatement, isMain, loadMigrations, markerMatches, own, planDigest,
  requireMarker, safeError, splitStatements, stagingClient
} from './common.mjs';

const TURSO_SCHEMA = new URL('../../migrations/turso/0001_interacciones.sql', import.meta.url);
// Registro histórico presente en staging desde feat/turso-staging-adapter.
// Se reconoce solo para validar el ledger; nunca vuelve a ejecutarse.
const SUPERSEDED_MIGRATIONS = new Map([
  ['0001_parati_reactions.sql', '4b4b8db986eb7f0ee6142bfc4b4c61592f69214c9c512cd2aa1a2808803196bd']
]);

export function loadAllowedMigrations() {
  const name = '0001_interacciones.sql';
  const sql = readFileSync(TURSO_SCHEMA, 'utf8').replace(/\r\n/g, '\n');
  return [{ name, sql, sha256: createHash('sha256').update(sql).digest('hex') }];
}

export async function migrate(client, { apply = false, digest, env = process.env, log = console.log, migrations = loadAllowedMigrations() } = {}) {
  const allowedNames = new Set(loadAllowedMigrations().map(item => item.name));
  if (migrations.some(item => !allowedNames.has(item.name))) throw own('El plan incluye migraciones fuera del esquema de interacciones permitido.');
  const tables = (await client.execute("SELECT name FROM sqlite_master WHERE type = 'table'")).rows.map(row => row.name);
  const applied = new Map(tables.includes(LEDGER)
    ? (await client.execute(`SELECT name, sha256 FROM ${LEDGER}`)).rows.map(row => [row.name, row.sha256])
    : []);
  const appTables = tables.filter(name => /^(yu_|parati_|reserved_names$)/.test(name));
  if (!applied.size && appTables.length) {
    throw own(`La base ya tiene tablas sin registro de migraciones (${appTables.join(', ')}). No se cambia nada: revísalo antes.`);
  }
  for (const [name, sha256] of applied) {
    const local = migrations.find(item => item.name === name);
    const expectedHash = local?.sha256 ?? SUPERSEDED_MIGRATIONS.get(name);
    if (!expectedHash || expectedHash !== sha256) throw own(`La migración aplicada ${name} no coincide con el repositorio.`);
  }
  const pending = migrations.filter(item => !applied.has(item.name));
  log(`Aplicadas: ${applied.size}. Pendientes: ${pending.length}.`);
  for (const item of pending) {
    log(`\n${item.name}\n  sha256 ${item.sha256}`);
    for (const sql of splitStatements(item.sql)) log(`  - ${describeStatement(sql)}`);
  }
  const plan = planDigest(pending);
  if (pending.length) log(`\nAdemás, la primera vez: CREATE TABLE ${LEDGER}\nPLAN ${plan}`);
  log(`Marca de destino: ${await markerMatches(client, env) ? 'correcta' : 'ausente o distinta'}.`);
  if (!apply) return { applied: [], pending: pending.map(item => item.name), plan };
  await requireMarker(client, env);
  if (pending.length && digest !== plan) throw own('El PLAN autorizado no coincide con lo pendiente. No se aplica nada.');

  await client.execute(`CREATE TABLE IF NOT EXISTS ${LEDGER} (name TEXT PRIMARY KEY, sha256 TEXT NOT NULL, applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`);
  const done = [];
  for (const item of pending) {
    log(`Aplicando: ${item.name}`);
    // Cada migración y su registro van en una sola transacción.
    await client.batch([
      ...splitStatements(item.sql),
      { sql: `INSERT INTO ${LEDGER} (name, sha256) VALUES (?, ?)`, args: [item.name, item.sha256] }
    ], 'write');
    done.push(item.name);
    log(`Aplicada: ${item.name}`);
  }
  return { applied: done, pending: [] };
}

if (isMain(import.meta)) {
  try {
    // En Actions el PLAN autorizado llega en el mensaje del commit.
    const argument = process.argv.find(value => value.startsWith('--apply'));
    const digest = argument?.split('=')[1]
      || String(process.env.COMMIT_MESSAGE || '').match(/\[turso-apply:([0-9a-f]{16})\]/)?.[1];
    await migrate(await stagingClient(), { apply: !!argument, digest });
  } catch (error) {
    console.error(`FALLO: ${safeError(error)}`);
    process.exitCode = 1;
  }
}
