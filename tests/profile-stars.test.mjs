import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { webcrypto } from 'node:crypto';
import { createSession } from '../functions/api/_account.js';
import { onRequestGet, onRequestPost } from '../functions/api/profile.js';
import * as social from '../functions/api/account/profile-social.js';

globalThis.crypto ??= webcrypto;
const ORIGIN = 'https://youpuro-stars-test.example';
const sql = path => readFileSync(new URL(path, import.meta.url), 'utf8');
let sqlite, env, alice, bob, postId;

class Statement {
  constructor(query) { this.query = query; this.params = []; }
  bind(...params) { this.params = params; return this; }
  async first() { return sqlite.prepare(this.query).get(...this.params) ?? null; }
  async all() { return { results: sqlite.prepare(this.query).all(...this.params) }; }
  async run() { return { meta: { changes: Number(sqlite.prepare(this.query).run(...this.params).changes) } }; }
}
const request = (path, token, body, origin = ORIGIN) => ({ env, request: new Request(ORIGIN + path, {
  method: body ? 'POST' : 'GET',
  headers: { Origin: origin, ...(token ? { Cookie: 'yu_session=' + token } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
  ...(body ? { body: JSON.stringify(body) } : {})
}) });
const star = (token, action = 'star', origin) => social.onRequestPost(request('/api/account/profile-social', token, { post: postId, action }, origin));
const seen = async token => (await (await onRequestGet(request('/api/profile?u=Alice', token))).json()).posts[0];

before(async () => {
  sqlite = new DatabaseSync(':memory:');
  sqlite.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE yu_accounts (id TEXT PRIMARY KEY, username TEXT NOT NULL COLLATE NOCASE UNIQUE,
      username_normalized TEXT NOT NULL, password_hash TEXT NOT NULL, recovery_hash TEXT NOT NULL, created_at INTEGER NOT NULL,
      security_question_1 TEXT, security_answer_hash_1 TEXT, security_question_2 TEXT, security_answer_hash_2 TEXT);
    CREATE TABLE yu_sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES yu_accounts(id), expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE yu_account_roles (user_id TEXT PRIMARY KEY, role TEXT NOT NULL, granted_by TEXT, created_at INTEGER NOT NULL);
    CREATE TABLE yu_account_bans (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, actor_id TEXT, reason TEXT, created_at INTEGER NOT NULL, expires_at INTEGER, revoked_at INTEGER);
    CREATE TABLE yu_auth_limits (limit_key TEXT PRIMARY KEY, attempts INTEGER NOT NULL, window_start INTEGER NOT NULL);
  `);
  for (const [id, name] of [['alice-id', 'Alice'], ['bob-id', 'Bob']])
    sqlite.prepare('INSERT INTO yu_accounts (id,username,username_normalized,password_hash,recovery_hash,created_at) VALUES (?,?,?,?,?,?)')
      .run(id, name, name.toLowerCase(), 'hash', '', 1);
  for (const file of ['0009_account_avatar', '0010_public_profiles', '0011_profile_social']) sqlite.exec(sql(`../migrations/${file}.sql`));
  env = { PARATI_DB: { prepare: query => new Statement(query) } };
  alice = await createSession(env.PARATI_DB, 'alice-id');
  bob = await createSession(env.PARATI_DB, 'bob-id');
  const made = await onRequestPost(request('/api/profile', alice, { action: 'post', text: 'hola' }));
  postId = (await made.json()).post.id;
});
after(() => sqlite?.close());

test('la estrella es idempotente y /api/profile refleja contador y estado por usuario', async () => {
  await star(bob);
  const again = await (await star(bob)).json();
  assert.deepEqual([again.stars, Number(again.starred)], [1, 1]);
  const mine = await seen(bob), other = await seen(alice), anon = await seen();
  assert.deepEqual([mine.stars, !!mine.starred], [1, true]);
  assert.deepEqual([other.stars, !!other.starred], [1, false]);
  assert.deepEqual([anon.stars, !!anon.starred], [1, false]);
  await star(bob, 'unstar');
  assert.deepEqual([(await seen(bob)).stars, !!(await seen(bob)).starred], [0, false]);
});

test('exige sesión, origen válido y cuenta no suspendida', async () => {
  assert.equal((await star(null)).status, 401);
  assert.equal((await star(bob, 'star', 'https://evil.example')).status, 403);
  sqlite.prepare('INSERT INTO yu_account_bans (user_id, reason, created_at) VALUES (?, ?, ?)').run('bob-id', 'x', 1);
  assert.equal((await star(bob)).status, 403);
  sqlite.exec('DELETE FROM yu_account_bans');
  assert.equal((await seen()).stars, 0);
});

test('limita la frecuencia', async () => {
  let status;
  for (let i = 0; i < 130 && status !== 429; i++) status = (await star(bob)).status;
  assert.equal(status, 429);
});
