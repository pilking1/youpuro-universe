import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { webcrypto } from 'node:crypto';
import { onRequestGet, onRequest } from '../functions/perfil/[usuario].js';

globalThis.crypto ??= webcrypto;

const sqlite = new DatabaseSync(':memory:');
sqlite.exec(`
  CREATE TABLE yu_accounts (id TEXT PRIMARY KEY, username TEXT NOT NULL COLLATE NOCASE UNIQUE, username_normalized TEXT NOT NULL, avatar_url TEXT, managed_by TEXT);
  CREATE TABLE reserved_names (normalized TEXT PRIMARY KEY, kind TEXT);
  CREATE TABLE yu_account_roles (user_id TEXT PRIMARY KEY, role TEXT);
  CREATE TABLE yu_account_bans (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT, reason TEXT, created_at INTEGER, expires_at INTEGER, revoked_at INTEGER);
  CREATE TABLE yu_account_profiles (user_id TEXT PRIMARY KEY, bio TEXT, updated_at INTEGER);
  CREATE TABLE yu_profile_posts (id TEXT PRIMARY KEY, user_id TEXT, body TEXT, created_at INTEGER);
  CREATE TABLE yu_preferences (user_id TEXT PRIMARY KEY, preferences_json TEXT);
  INSERT INTO yu_accounts VALUES ('u1','YouPuro','youpuro',NULL,NULL);
  INSERT INTO yu_accounts VALUES ('u2','prueba_01','prueba01',NULL,NULL);
  INSERT INTO yu_account_roles VALUES ('u1','owner');
  INSERT INTO yu_account_profiles VALUES ('u1','Cuenta oficial de YouPuro Universe.', 1700000000);
  INSERT INTO yu_profile_posts VALUES ('p1','u2','Hola <script>alert(1)</script> mundo', 1700000100);
`);
class Statement {
  constructor(db, sql) { this.db = db; this.sql = sql; this.params = []; }
  bind(...p) { this.params = p; return this; }
  async first() { return this.db.prepare(this.sql).get(...this.params) ?? null; }
  async all() { return { results: this.db.prepare(this.sql).all(...this.params) }; }
  async run() { const r = this.db.prepare(this.sql).run(...this.params); return { meta: { changes: Number(r.changes) } }; }
}
const env = { PARATI_DB: { prepare: sql => new Statement(sqlite, sql) } };

function ctx(ua, usuario, accept) {
  const req = new Request(`https://youpuro-universe.pages.dev/perfil/${usuario}`, {
    headers: { 'User-Agent': ua, ...(accept ? { Accept: accept } : {}) }
  });
  return { request: req, env, params: { usuario } };
}

test('un bot sin JavaScript recibe el perfil ya renderizado', async () => {
  const res = await onRequestGet(ctx('GPTBot/1.0', 'YouPuro', null));
  const html = await res.text();
  assert.equal(res.status, 200);
  assert.match(html, /<title>@YouPuro \| YouPuro Universe<\/title>/);
  assert.match(html, /Cuenta oficial de YouPuro Universe/);
  assert.match(html, /property="og:title"/);
  assert.doesNotMatch(html, /noindex/);
  assert.equal(res.headers.get('X-Robots-Tag'), 'index, follow');
});

test('el contenido del usuario se escapa y enlaza cada publicación', async () => {
  const res = await onRequestGet(ctx('ClaudeBot/1.0', 'prueba_01', null));
  const html = await res.text();
  assert.equal(res.status, 200);
  assert.match(html, /@prueba_01 \| YouPuro Universe/);
  assert.match(html, /Hola &lt;script&gt;alert\(1\)&lt;\/script&gt; mundo/);
  assert.doesNotMatch(html, /<script>alert\(1\)<\/script>/);
  assert.match(html, /Ver publicación/);
});

test('un usuario inexistente devuelve 404 renderizado', async () => {
  const res = await onRequestGet(ctx('GPTBot/1.0', 'nadie123', null));
  assert.equal(res.status, 404);
  assert.match(await res.text(), /Perfil no encontrado/);
});

test('un navegador normal delega en la página estática interactiva', async () => {
  let nextCalled = false;
  const res = await onRequest({
    ...ctx('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120 Safari/537.36', 'YouPuro', 'text/html'),
    next: async () => { nextCalled = true; return new Response('estatico'); }
  });
  assert.equal(nextCalled, true);
  assert.equal(await res.text(), 'estatico');
});

test('onRequest sirve el SSR a bots sociales', async () => {
  const res = await onRequest({
    ...ctx('facebookexternalhit/1.1', 'YouPuro', null),
    next: async () => new Response('estatico')
  });
  assert.equal(res.status, 200);
  assert.match(await res.text(), /@YouPuro \| YouPuro Universe/);
});
