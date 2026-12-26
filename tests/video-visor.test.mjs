import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';
import { createSession } from '../functions/api/_account.js';
import { onRequestGet, onRequestPost } from '../functions/api/video-visor.js';
import { onRequestPost as uploadAuth } from '../functions/api/video-visor-upload.js';

globalThis.crypto ??= webcrypto;
const ORIGIN = 'https://youpuro-video-visor-test.example';
let sqlite, db, env, verifiedToken, normalToken, originalFetch;
class Statement {
  constructor(database, sql) { this.database = database; this.sql = sql; this.params = []; }
  bind(...params) { this.params = params; return this; }
  first() { return this.database.prepare(this.sql).get(...this.params) ?? null; }
  all() { return { results: this.database.prepare(this.sql).all(...this.params) }; }
  run() { const result = this.database.prepare(this.sql).run(...this.params); return { meta: { changes: Number(result.changes) } }; }
}
class D1 { constructor(database) { this.database = database; } prepare(sql) { return new Statement(this.database, sql); } }
function request(path, method = 'GET', body, token = verifiedToken) {
  return new Request(ORIGIN + path, {
    method,
    headers: { Origin: ORIGIN, ...(token ? { Cookie: 'yu_session=' + token } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
}
const context = req => ({ request: req, env });

before(async () => {
  sqlite = new DatabaseSync(':memory:');
  sqlite.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE yu_accounts (id TEXT PRIMARY KEY, username TEXT NOT NULL, avatar_url TEXT);
    CREATE TABLE yu_sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES yu_accounts(id), expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE yu_account_roles (user_id TEXT PRIMARY KEY, role TEXT NOT NULL);
    CREATE TABLE yu_account_bans (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, reason TEXT, created_at INTEGER NOT NULL, expires_at INTEGER, revoked_at INTEGER);
    CREATE TABLE yu_auth_limits (limit_key TEXT PRIMARY KEY, attempts INTEGER NOT NULL, window_start INTEGER NOT NULL);
  `);
  sqlite.prepare('INSERT INTO yu_accounts VALUES (?, ?, ?)').run('verified-id','PexVell',null);
  sqlite.prepare('INSERT INTO yu_accounts VALUES (?, ?, ?)').run('normal-id','ManuTest',null);
  sqlite.exec(readFileSync(new URL('../migrations/0015_video_visor.sql', import.meta.url), 'utf8'));
  db = new D1(sqlite); env = { PARATI_DB: db, IMAGEKIT_PRIVATE_KEY: 'test-private', IMAGEKIT_PUBLIC_KEY: 'public_test' };
  verifiedToken = await createSession(db,'verified-id');
  normalToken = await createSession(db,'normal-id');
  originalFetch = globalThis.fetch;
  globalThis.fetch = async url => {
    assert.match(String(url), /api\.imagekit\.io\/v1\/files\//);
    return Response.json({
      type:'file', fileType:'video', fileId:'ik-video-123',
      filePath:'/YouPuro Universe/Videos/test.mp4',
      url:'https://ik.imagekit.io/test/test.mp4', size:1024
    });
  };
});
after(() => { globalThis.fetch = originalFetch; sqlite?.close(); });

// La subida antigua por ImageKit quedó sustituida por URLs prefirmadas de B2
// (ver tests/video-visor-b2.test.mjs). Este test conserva la expectativa clave:
// una cuenta normal no puede obtener autorización de subida.
test('una cuenta normal no puede obtener credenciales de subida', async () => {
  env.B2_VIDEO_KEY_ID = '005testkeyid00000000001';
  env.B2_VIDEO_APPLICATION_KEY = 'test-application-key';
  env.B2_VIDEO_BUCKET = 'youpuro-videos';
  env.B2_VIDEO_ENDPOINT = 'https://s3.us-east-005.backblazeb2.com';
  env.B2_VIDEO_REGION = 'us-east-005';
  const response = await uploadAuth(context(request('/api/video-visor-upload','POST',{},normalToken)));
  assert.equal(response.status,403);
  assert.equal((await response.json()).code,'verified_only');
});

// Compatibilidad: publicar un vídeo antiguo de ImageKit sigue funcionando,
// aunque las subidas nuevas van a B2.
test('solo una cuenta verificada puede publicar un archivo de vídeo validado por ImageKit', async () => {
  const denied = await onRequestPost(context(request('/api/video-visor','POST',{action:'publish',fileId:'ik-video-123',title:'No autorizado'},normalToken)));
  assert.equal(denied.status,403);
  const allowed = await onRequestPost(context(request('/api/video-visor','POST',{action:'publish',fileId:'ik-video-123',title:'Vídeo oficial'},verifiedToken)));
  assert.equal(allowed.status,201);
  const data = await allowed.json();
  assert.equal(data.post.username,'PexVell');
  assert.equal(data.post.title,'Vídeo oficial');
});

test('el feed solo devuelve vídeos publicados y no exige sesión para mirar', async () => {
  const response = await onRequestGet(context(request('/api/video-visor','GET',undefined,null)));
  assert.equal(response.status,200);
  const data = await response.json();
  assert.equal(data.posts.length,1);
  assert.equal(data.posts[0].username,'PexVell');
  assert.equal(data.canPublish,false);
});

test('una cuenta normal no puede publicar aunque invoque directamente el endpoint', async () => {
  const response = await onRequestPost(context(request('/api/video-visor','POST',{action:'publish',fileId:'ik-video-123',title:'No autorizado'},normalToken)));
  assert.equal(response.status,403);
});
