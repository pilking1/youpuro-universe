// Roles ADMIN contra SQLite real con las migraciones del repositorio.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { onRequestPost as admin, onRequestGet as adminList } from '../functions/api/admin.js';
import { onRequestPost as createCharacter } from '../functions/api/admin/characters.js';
import { onRequestPost as profilePost, onRequestGet as profileGet } from '../functions/api/profile.js';
import { onRequestPost as login } from '../functions/api/auth/login.js';
import { getSessionUser, sha256Hex, hashPassword } from '../functions/api/_account.js';

const dir = new URL('../migrations/', import.meta.url);

function d1(sqlite) {
  const statement = (sql, values = []) => ({
    bind: (...args) => statement(sql, args),
    first: async () => sqlite.prepare(sql).get(...values) ?? null,
    all: async () => ({ results: sqlite.prepare(sql).all(...values) }),
    run: async () => ({ meta: { changes: Number(sqlite.prepare(sql).run(...values).changes) } }),
  });
  return {
    prepare: sql => statement(sql),
    async batch(list) {
      sqlite.exec('BEGIN');
      try { const out = []; for (const s of list) out.push(await s.run()); sqlite.exec('COMMIT'); return out; }
      catch (error) { sqlite.exec('ROLLBACK'); throw error; }
    },
  };
}

async function setup() {
  const sqlite = new DatabaseSync(':memory:');
  for (const file of readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) {
    // 0009 puede duplicar una columna según el historial del esquema.
    try { sqlite.exec(readFileSync(new URL(file, dir), 'utf8')); }
    catch (error) { if (!/duplicate column/.test(error.message)) throw error; }
  }
  const db = d1(sqlite), tokens = {};
  const add = async (id, username, role) => {
    sqlite.prepare("INSERT INTO yu_accounts(id,username,username_normalized,password_hash,recovery_hash,created_at) VALUES(?,?,?,?,'',1)")
      .run(id, username, username.toLowerCase(), await hashPassword('clave-segura-1'));
    if (role) sqlite.prepare('INSERT INTO yu_account_roles VALUES(?,?,NULL,1)').run(id, role);
    tokens[id] = id.charCodeAt(0).toString(16).padStart(2, '0').repeat(32);
    sqlite.prepare('INSERT INTO yu_sessions VALUES(?,?,?,1)').run(await sha256Hex(tokens[id]), id, 4102444800);
  };
  await add('o', 'YouPuro', 'owner');
  await add('a', 'Ana', 'admin');
  await add('b', 'Beto', 'admin');
  await add('u', 'Uma');
  const request = (as, body, url = '/api/admin') => new Request('https://x.test' + url, {
    method: body ? 'POST' : 'GET',
    headers: { Origin: 'https://x.test', Cookie: 'yu_session=' + tokens[as], 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
  });
  const call = async (handler, as, body, url) => {
    const res = await handler({ request: request(as, body, url), env: { PARATI_DB: db } });
    return { status: res.status, ...(await res.json()) };
  };
  const role = id => sqlite.prepare('SELECT role FROM yu_account_roles WHERE user_id=?').get(id)?.role ?? 'user';
  return { sqlite, db, call, role, tokens, request };
}

test('owner asigna y revoca admin, con auditoría', async () => {
  const s = await setup();
  assert.equal((await s.call(admin, 'o', { action: 'grant_role', userId: 'u', role: 'admin' })).status, 200);
  assert.equal(s.role('u'), 'admin');
  assert.equal((await s.call(admin, 'o', { action: 'revoke_role', userId: 'u', role: 'admin' })).status, 200);
  assert.equal(s.role('u'), 'user');
  assert.equal(s.sqlite.prepare('SELECT count(*) n FROM yu_moderation_log').get().n, 2);
});

test('admin no puede dar admin, subir a owner ni tocar al owner', async () => {
  const s = await setup();
  for (const body of [
    { action: 'grant_role', userId: 'u', role: 'admin' },
    { action: 'grant_role', userId: 'u', role: 'owner' },
    { action: 'grant_role', userId: 'a', role: 'owner' },
    { action: 'revoke_role', userId: 'b', role: 'admin' },
    { action: 'revoke_role', userId: 'o', role: 'owner' },
    { action: 'ban', userId: 'o', reason: 'prueba', permanent: true },
    { action: 'ban', userId: 'b', reason: 'prueba', days: 1 },
  ]) assert.notEqual((await s.call(admin, 'a', body)).status, 200, JSON.stringify(body));
  assert.equal(s.role('o'), 'owner');
  assert.equal(s.role('u'), 'user');
  assert.throws(() => s.sqlite.exec("DELETE FROM yu_accounts WHERE id='o'"), /owner_protected/);
});

test('admin suspendido: otro admin no lo libera; owner levanta y retira el rol', async () => {
  const s = await setup();
  assert.equal((await s.call(admin, 'o', { action: 'ban', userId: 'b', reason: 'prueba', permanent: true })).status, 200);
  const ban = s.sqlite.prepare('SELECT id FROM yu_account_bans').get().id;
  assert.equal((await s.call(admin, 'a', { action: 'revoke_ban', banId: ban })).status, 403);
  assert.equal((await s.call(admin, 'o', { action: 'revoke_role', userId: 'b', role: 'admin' })).status, 409);
  assert.equal((await s.call(admin, 'o', { action: 'revoke_ban', banId: ban })).status, 200);
  assert.equal((await s.call(admin, 'o', { action: 'revoke_role', userId: 'b', role: 'admin' })).status, 200);
  assert.equal(s.role('b'), 'user');
});

test('personajes: se crean, se administran y no reciben roles ni sesión', async () => {
  const s = await setup();
  const name = s.sqlite.prepare("SELECT name FROM reserved_names WHERE name='Weilis' COLLATE NOCASE AND kind='personaje'").get().name;
  assert.equal((await s.call(createCharacter, 'a', { name })).status, 403);
  const created = await s.call(createCharacter, 'o', { name });
  assert.equal(created.status, 201);
  assert.equal(created.username, name);
  const { id } = s.sqlite.prepare('SELECT id FROM yu_accounts WHERE managed_by IS NOT NULL').get();

  assert.equal((await s.call(admin, 'o', { action: 'grant_role', userId: id, role: 'admin' })).status, 403);
  assert.equal((await s.call(admin, 'a', { action: 'ban', userId: id, reason: 'prueba', days: 1 })).status, 403);
  assert.throws(() => s.sqlite.prepare("INSERT INTO yu_account_roles VALUES(?,'admin',NULL,1)").run(id), /managed_account/);
  const listed = (await s.call(adminList, 'o')).users.find(x => x.id === id);
  assert.equal(listed.managed, true);

  assert.equal((await s.call(profilePost, 'o', { action: 'bio', bio: 'Hola', targetUsername: name }, '/api/profile')).status, 200);
  assert.equal((await s.call(profilePost, 'a', { action: 'bio', bio: 'No', targetUsername: name }, '/api/profile')).status, 403);
  const profile = (await s.call(profileGet, 'o', null, '/api/profile?u=' + name)).profile;
  assert.equal(profile.character, true);
  assert.equal(profile.bio, 'Hola');

  // Sin el trigger de 0013, el servidor también rechaza login y sesión.
  s.sqlite.exec('DROP TRIGGER yu_managed_no_session');
  s.sqlite.prepare('UPDATE yu_accounts SET password_hash=? WHERE id=?').run(await hashPassword('clave-segura-1'), id);
  assert.equal((await s.call(login, 'o', { username: name, password: 'clave-segura-1' }, '/api/auth/login')).status, 401);
  const token = 'f'.repeat(64);
  s.sqlite.prepare('INSERT INTO yu_sessions VALUES(?,?,4102444800,1)').run(await sha256Hex(token), id);
  assert.equal(await getSessionUser(new Request('https://x.test', { headers: { Cookie: 'yu_session=' + token } }), s.db), null);
});
