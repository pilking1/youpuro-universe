import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { webcrypto } from 'node:crypto';
import { createSession } from '../functions/api/_account.js';
import { onRequestGet, onRequestPost } from '../functions/api/text-visor.js';

globalThis.crypto ??= webcrypto;
const ORIGIN = 'https://youpuro-text-visor-test.example';
let sqlite, db, env, token;

class Statement {
  constructor(database, sql) { this.database = database; this.sql = sql; this.params = []; }
  bind(...params) { this.params = params; return this; }
  async first() { return this.database.prepare(this.sql).get(...this.params) ?? null; }
  async all() { return { results: this.database.prepare(this.sql).all(...this.params) }; }
  async run() { const result = this.database.prepare(this.sql).run(...this.params); return { meta: { changes: Number(result.changes) } }; }
}
class D1 { constructor(database) { this.database = database; } prepare(sql) { return new Statement(this.database, sql); } }
function request(path, method = 'GET', body, session = token) {
  return new Request(ORIGIN + path, {
    method,
    headers: { Origin: ORIGIN, ...(session ? { Cookie: 'yu_session=' + session } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
}
function context(req) { return { request: req, env }; }

before(async () => {
  sqlite = new DatabaseSync(':memory:');
  sqlite.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE yu_accounts (id TEXT PRIMARY KEY, username TEXT NOT NULL, avatar_url TEXT);
    CREATE TABLE yu_sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES yu_accounts(id), expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE yu_account_roles (user_id TEXT PRIMARY KEY, role TEXT NOT NULL);
    CREATE TABLE yu_account_bans (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, reason TEXT, created_at INTEGER NOT NULL, expires_at INTEGER, revoked_at INTEGER);
    CREATE TABLE yu_auth_limits (limit_key TEXT PRIMARY KEY, attempts INTEGER NOT NULL, window_start INTEGER NOT NULL);
    CREATE TABLE yu_profile_posts (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES yu_accounts(id) ON DELETE CASCADE, body TEXT NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE parati_reactions (image_id TEXT NOT NULL, reaction TEXT NOT NULL, visitor_hash TEXT NOT NULL, PRIMARY KEY (image_id, reaction, visitor_hash));
  `);
  sqlite.prepare('INSERT INTO yu_accounts VALUES (?, ?, ?)').run('alice-id', 'Alice', null);
  sqlite.prepare('INSERT INTO yu_profile_posts VALUES (?, ?, ?, ?)').run('post-1', 'alice-id', 'Texto de prueba', 100);
  sqlite.exec(readFileSync(new URL('../migrations/0014_text_visor_stars.sql', import.meta.url), 'utf8'));
  db = new D1(sqlite); env = { PARATI_DB: db }; token = await createSession(db, 'alice-id');
});
after(() => sqlite?.close());

test('la identidad anónima de Texto Visor no usa UUID global fijo', () => {
  const source = readFileSync(new URL('../js/texto-visor.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /00000000-0000-4000-8000-000000000000/);
  assert.match(source, /yu-parati-visitor/);
  assert.match(source, /sessionVisitorId/);
  assert.match(source, /getRandomValues/);
  assert.match(source, /randomVisitorId/);
});

test('Texto Visor devuelve el total y persiste activar/quitar estrella', async () => {
  const visitor = '00000000-0000-4000-8000-000000000001';
  let response = await onRequestGet(context(request('/api/text-visor?visitor=' + visitor, 'GET', undefined, null)));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).totalStars, 0);
  response = await onRequestPost(context(request('/api/text-visor', 'POST', { post: 'post-1', active: true, visitorId: visitor }, null)));
  assert.deepEqual((await response.json()).item, { stars: 1, starred: true });
  response = await onRequestGet(context(request('/api/text-visor?visitor=' + visitor, 'GET', undefined, null)));
  assert.equal((await response.json()).totalStars, 1);
  response = await onRequestPost(context(request('/api/text-visor', 'POST', { post: 'post-1', active: false, visitorId: visitor }, null)));
  assert.deepEqual((await response.json()).item, { stars: 0, starred: false });
});

test('las estrellas de Texto Visor no contaminan Para ti', async () => {
  const visitor = '00000000-0000-4000-8000-000000000002';
  await onRequestPost(context(request('/api/text-visor', 'POST', { post: 'post-1', active: true, visitorId: visitor }, null)));
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM parati_reactions').get().n, 0);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM yu_text_visor_stars').get().n, 1);
});

test('una sesión suspendida no puede reaccionar en Texto Visor', async () => {
  sqlite.prepare('INSERT INTO yu_account_bans (user_id, reason, created_at) VALUES (?, ?, ?)').run('alice-id', 'spam', 1);
  const response = await onRequestPost(context(request('/api/text-visor', 'POST', { post: 'post-1', active: true, visitorId: '00000000-0000-4000-8000-000000000003' })));
  assert.equal(response.status, 403);
  assert.equal((await response.json()).code, 'account_suspended');
});
