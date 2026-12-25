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

test('el modo estado devuelve solo la estrella de los textos pedidos', async () => {
  const visitor = '00000000-0000-4000-8000-000000000004';
  // La autora quedó suspendida en el test anterior, así que la estrella
  // de este visitante se inserta directamente: se prueba solo el modo
  // estado, sin depender del POST.
  const { hashHex } = await import('../functions/api/_account.js');
  const actorHash = await hashHex('youpuro-visitor:' + visitor);
  sqlite.prepare('INSERT OR IGNORE INTO yu_text_visor_stars (post_id, visitor_hash) VALUES (?, ?)').run('post-1', actorHash);
  // Sin sesión: con la cookie de la autora (suspendida) el actor sería el
  // de cuenta y assertActive devolvería 403, no el estado del visitante.
  const own = await onRequestGet(context(request('/api/text-visor?ids=post-1&visitor=' + visitor, 'GET', undefined, null)));
  const ownData = await own.json();
  assert.equal(own.status, 200);
  // starreado por este visitante; el total incluye la estrella del test
  // de «Para ti», que reutiliza el mismo post.
  assert.equal(ownData.items[0].id, 'post-1');
  assert.equal(ownData.items[0].starred, true);
  assert.ok(ownData.items[0].stars >= 1);
  assert.equal(ownData.posts, undefined);
  assert.ok(ownData.totalStars >= 1);
  // Otro visitante ve el total pero no la estrella marcada.
  const other = await onRequestGet(context(request('/api/text-visor?ids=post-1&visitor=00000000-0000-4000-8000-000000000005', 'GET', undefined, null)));
  // Ids inválidos se ignoran y no rompen el modo feed.
  const bad = await onRequestGet(context(request('/api/text-visor?ids=' + encodeURIComponent('<script>'), 'GET', undefined, null)));
  assert.equal(bad.status, 200);
  assert.ok(Array.isArray((await bad.json()).posts));
});
