import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';
import { createSession } from '../functions/api/_account.js';
import { onRequestGet, onRequestPost } from '../functions/api/video-visor.js';
import { onRequestPost as uploadAuth, onRequestPut as uploadProxy } from '../functions/api/video-visor-upload.js';
import { presignVideoUrl, isValidVideoKey } from '../functions/api/_b2-video.js';

globalThis.crypto ??= webcrypto;
const ORIGIN = 'https://youpuro-video-visor-b2-test.example';
const KEY_ID = '005testkeyid00000000001';
const APP_KEY = 'test-application-key';
let sqlite, db, env, verifiedToken, normalToken, bannedToken, originalFetch, fetchCalls, uploadFailure;

function mp4Sample(timescale, duration) {
  const payload = new Uint8Array(100);
  payload[12] = (timescale >>> 24) & 255; payload[13] = (timescale >>> 16) & 255;
  payload[14] = (timescale >>> 8) & 255; payload[15] = timescale & 255;
  payload[16] = (duration >>> 24) & 255; payload[17] = (duration >>> 16) & 255;
  payload[18] = (duration >>> 8) & 255; payload[19] = duration & 255;
  const mvhd = new Uint8Array(108); mvhd.set([0, 0, 0, 108], 0); mvhd.set([0x6d, 0x76, 0x68, 0x64], 4); mvhd.set(payload, 8);
  const moov = new Uint8Array(116); moov.set([0, 0, 0, 116], 0); moov.set([0x6d, 0x6f, 0x6f, 0x76], 4); moov.set(mvhd, 8);
  return moov;
}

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
  sqlite.prepare('INSERT INTO yu_accounts VALUES (?, ?, ?)').run('verified-id', 'PexVell', null);
  sqlite.prepare('INSERT INTO yu_accounts VALUES (?, ?, ?)').run('normal-id', 'ManuTest', null);
  sqlite.prepare('INSERT INTO yu_accounts VALUES (?, ?, ?)').run('banned-id', 'Weilis', null);
  sqlite.prepare('INSERT INTO yu_account_bans (user_id, reason, created_at) VALUES (?, ?, ?)').run('banned-id', 'test', 1);
  sqlite.exec(readFileSync(new URL('../migrations/0015_video_visor.sql', import.meta.url), 'utf8'));
  sqlite.exec(readFileSync(new URL('../migrations/0016_video_visor_b2.sql', import.meta.url), 'utf8'));
  sqlite.exec(readFileSync(new URL('../migrations/0019_video_visor_upload_authorizations.sql', import.meta.url), 'utf8'));
  // Publicación antigua de ImageKit para comprobar compatibilidad.
  sqlite.prepare("INSERT INTO yu_video_visor_posts (id, user_id, imagekit_file_id, video_url, title, created_at) VALUES (?, ?, ?, ?, ?, ?)")
    .run('old-imagekit-post', 'verified-id', 'ik-old-1', 'https://ik.imagekit.io/test/old.mp4', 'Antiguo', 1000);
  db = new D1(sqlite);
  env = {
    PARATI_DB: db,
    B2_VIDEO_KEY_ID: KEY_ID,
    B2_VIDEO_APPLICATION_KEY: APP_KEY,
    B2_VIDEO_BUCKET: 'youpuro-videos',
    B2_VIDEO_ENDPOINT: 'https://s3.us-east-005.backblazeb2.com',
    B2_VIDEO_REGION: 'us-east-005',
    IMAGEKIT_PRIVATE_KEY: 'test-private',
    IMAGEKIT_PUBLIC_KEY: 'public_test'
  };
  verifiedToken = await createSession(db, 'verified-id');
  normalToken = await createSession(db, 'normal-id');
  bannedToken = await createSession(db, 'banned-id');
  originalFetch = globalThis.fetch;
  fetchCalls = [];
  uploadFailure = false;
  // Muestra MP4 estructural: moov/mvhd, timescale 1000, duración 5 s.
  const sample = mp4Sample(1000, 5000);
  globalThis.fetch = async (url, init = {}) => {
    fetchCalls.push({ url: String(url), method: init.method || 'GET' });
    if (String(url).includes('.backblazeb2.com')) {
      if ((init.method || 'GET') === 'PUT') {
        // Simula que B2 consume todo el stream antes de confirmar la escritura.
        try { await new Response(init.body).arrayBuffer(); }
        catch { throw new Error('video_size_limit'); }
        if (uploadFailure) return new Response('failed', { status: 500 });
      }
      if ((init.method || 'GET') === 'HEAD') {
        return new Response(null, {
          status: 200,
          headers: { 'content-length': '116', 'content-type': 'video/mp4', 'accept-ranges': 'bytes' }
        });
      }
      if ((init.method || 'GET') === 'GET') {
        return new Response(sample, { status: 206, headers: { 'content-range': 'bytes 0-115/116' } });
      }
      return new Response(null, { status: 200 });
    }
    if (String(url).includes('api.imagekit.io')) {
      return Response.json({
        type: 'file', fileType: 'video', fileId: 'ik-video-123',
        filePath: '/YouPuro Universe/Videos/test.mp4',
        url: 'https://ik.imagekit.io/test/test.mp4', size: 1024
      });
    }
    throw new Error('fetch no esperado en test: ' + url);
  };
});

after(() => { globalThis.fetch = originalFetch; sqlite?.close(); });

test('la autorización de subida exige cuenta verificada y no suspendida', async () => {
  const normal = await uploadAuth(context(request('/api/video-visor-upload', 'POST', { extension: 'mp4', sizeBytes: 1024 }, normalToken)));
  assert.equal(normal.status, 403);
  assert.equal((await normal.json()).code, 'verified_only');

  const banned = await uploadAuth(context(request('/api/video-visor-upload', 'POST', { extension: 'mp4', sizeBytes: 1024 }, bannedToken)));
  assert.equal(banned.status, 403);
  assert.equal((await banned.json()).code, 'account_suspended');

  const anon = await uploadAuth(context(request('/api/video-visor-upload', 'POST', { extension: 'mp4', sizeBytes: 1024 }, null)));
  assert.equal(anon.status, 401);
});

test('la autorización rechaza tipos y tamaños no permitidos', async () => {
  const badType = await uploadAuth(context(request('/api/video-visor-upload', 'POST', { extension: 'exe', sizeBytes: 1024 })));
  assert.equal(badType.status, 400);
  assert.equal((await badType.json()).code, 'invalid_video_type');

  const tooBig = await uploadAuth(context(request('/api/video-visor-upload', 'POST', { extension: 'mp4', sizeBytes: 50 * 1024 * 1024 + 1 })));
  assert.equal(tooBig.status, 400);
  assert.equal((await tooBig.json()).code, 'invalid_video_size');

  const zero = await uploadAuth(context(request('/api/video-visor-upload', 'POST', { extension: 'mp4', sizeBytes: 0 })));
  assert.equal(zero.status, 400);
});

test('una cuenta verificada recibe una URL prefirmada PUT sin credenciales en el cuerpo', async () => {
  const response = await uploadAuth(context(request('/api/video-visor-upload', 'POST', { extension: 'mp4', sizeBytes: 2048 })));
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.ok, true);
  assert.match(data.objectKey, /^videos\/verified-id\/[a-f0-9]{32}\.mp4$/);
  assert.ok(isValidVideoKey(data.objectKey));
  assert.equal(data.contentType, 'video/mp4');
  const url = new URL(data.uploadUrl);
  assert.equal(url.origin, ORIGIN);
  assert.equal(url.pathname, '/api/video-visor-upload');
  assert.equal(url.searchParams.get('objectKey'), data.objectKey);
  // El cuerpo de la respuesta nunca debe contener credenciales B2.
  const raw = JSON.stringify(data);
  assert.ok(!raw.includes(APP_KEY));
});

test('el proxy acepta una carga dentro del límite y rechaza Content-Length mayor antes de enviarla a B2', async () => {
  const auth = await (await uploadAuth(context(request('/api/video-visor-upload', 'POST', { extension: 'mp4', sizeBytes: 116 })))).json();
  const okRequest = new Request(ORIGIN + '/api/video-visor-upload?objectKey=' + encodeURIComponent(auth.objectKey), {
    method: 'PUT', headers: { Origin: ORIGIN, Cookie: 'yu_session=' + verifiedToken, 'Content-Type': 'video/mp4' }, body: mp4Sample(1000, 5000)
  });
  const ok = await uploadProxy(context(okRequest));
  assert.equal(ok.status, 204);
  const putsBefore = fetchCalls.filter(c => c.method === 'PUT').length;
  const tooLarge = new Request(ORIGIN + '/api/video-visor-upload?objectKey=' + encodeURIComponent(auth.objectKey), {
    method: 'PUT', headers: { Origin: ORIGIN, Cookie: 'yu_session=' + verifiedToken, 'Content-Type': 'video/mp4', 'Content-Length': String(50 * 1024 * 1024 + 1) }, body: 'x'
  });
  const rejected = await uploadProxy(context(tooLarge));
  assert.equal(rejected.status, 413);
  assert.equal(fetchCalls.filter(c => c.method === 'PUT').length, putsBefore);
});

test('el PUT rechaza claves inventadas aunque pertenezcan al usuario verificado', async () => {
  const before = fetchCalls.filter(c => c.method === 'PUT').length;
  const forgedKey = 'videos/verified-id/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.mp4';
  const forged = new Request(ORIGIN + '/api/video-visor-upload?objectKey=' + encodeURIComponent(forgedKey), {
    method: 'PUT', headers: { Origin: ORIGIN, Cookie: 'yu_session=' + verifiedToken, 'Content-Type': 'video/mp4' }, body: mp4Sample(1000, 5000)
  });
  const response = await uploadProxy(context(forged));
  assert.equal(response.status, 403);
  assert.equal((await response.json()).code, 'upload_not_authorized');
  assert.equal(fetchCalls.filter(c => c.method === 'PUT').length, before);
  assert.equal(fetchCalls.filter(c => c.method === 'DELETE').length, 0);
});

test('una autorización caducada no permite iniciar una transferencia', async () => {
  const putsBefore = fetchCalls.filter(c => c.method === 'PUT').length;
  const deletesBefore = fetchCalls.filter(c => c.method === 'DELETE').length;
  const auth = await (await uploadAuth(context(request('/api/video-visor-upload', 'POST', { extension: 'mp4', sizeBytes: 116 })))).json();
  sqlite.prepare('UPDATE yu_video_visor_uploads SET expires_at = ? WHERE object_key = ?')
    .run(Math.floor(Date.now() / 1000) - 1, auth.objectKey);
  const expired = new Request(auth.uploadUrl, {
    method: 'PUT', headers: { Origin: ORIGIN, Cookie: 'yu_session=' + verifiedToken, 'Content-Type': 'video/mp4' }, body: mp4Sample(1000, 5000)
  });
  const response = await uploadProxy(context(expired));
  assert.equal(response.status, 403);
  assert.equal((await response.json()).code, 'upload_not_authorized');
  assert.equal(fetchCalls.filter(c => c.method === 'PUT').length, putsBefore);
  assert.equal(fetchCalls.filter(c => c.method === 'DELETE').length, deletesBefore);
});

test('cada autorización de subida solo permite una transferencia', async () => {
  const auth = await (await uploadAuth(context(request('/api/video-visor-upload', 'POST', { extension: 'mp4', sizeBytes: 116 })))).json();
  const makePut = () => new Request(auth.uploadUrl, {
    method: 'PUT', headers: { Origin: ORIGIN, Cookie: 'yu_session=' + verifiedToken, 'Content-Type': 'video/mp4' }, body: mp4Sample(1000, 5000)
  });
  const first = await uploadProxy(context(makePut()));
  assert.equal(first.status, 204);
  const beforeSecond = fetchCalls.filter(c => c.method === 'PUT').length;
  const second = await uploadProxy(context(makePut()));
  assert.equal(second.status, 403);
  assert.equal((await second.json()).code, 'upload_not_authorized');
  assert.equal(fetchCalls.filter(c => c.method === 'PUT').length, beforeSecond);
});

test('el proxy rechaza cuerpos cuyo tamaño real no coincide con el autorizado', async () => {
  const auth = await (await uploadAuth(context(request('/api/video-visor-upload', 'POST', { extension: 'mp4', sizeBytes: 116 })))).json();
  const mismatch = new Request(auth.uploadUrl, {
    method: 'PUT', headers: { Origin: ORIGIN, Cookie: 'yu_session=' + verifiedToken, 'Content-Type': 'video/mp4' }, body: mp4Sample(1000, 5000).subarray(1)
  });
  const response = await uploadProxy(context(mismatch));
  assert.equal(response.status, 413);
  assert.equal((await response.json()).code, 'invalid_video_size');
});

test('un fallo de B2 activa la limpieza física del objeto provisional', async () => {
  const auth = await (await uploadAuth(context(request('/api/video-visor-upload', 'POST', { extension: 'mp4', sizeBytes: 116 })))).json();
  uploadFailure = true;
  const failed = await uploadProxy(context(new Request(auth.uploadUrl, {
    method: 'PUT', headers: { Origin: ORIGIN, Cookie: 'yu_session=' + verifiedToken, 'Content-Type': 'video/mp4' }, body: mp4Sample(1000, 5000)
  })));
  uploadFailure = false;
  assert.equal(failed.status, 502);
  assert.ok(fetchCalls.some(c => c.method === 'DELETE'), 'el objeto provisional debe eliminarse');
});

test('solo se puede publicar un objeto B2 propio y verificado por HEAD', async () => {
  const auth = await (await uploadAuth(context(request('/api/video-visor-upload', 'POST', { extension: 'mp4', sizeBytes: 2048 })))).json();

  // Cuenta normal: ni con un objectKey ajeno puede publicar.
  const denied = await onRequestPost(context(request('/api/video-visor', 'POST', { action: 'publish', objectKey: auth.objectKey, title: 'No' }, normalToken)));
  assert.equal(denied.status, 403);

  // Clave de otro usuario: rechazada aunque exista en B2.
  const alien = await onRequestPost(context(request('/api/video-visor', 'POST', { action: 'publish', objectKey: 'videos/normal-id/0123456789abcdef.mp4', title: 'Ajeno' })));
  assert.equal(alien.status, 400);
  assert.equal((await alien.json()).code, 'invalid_video');

  const allowed = await onRequestPost(context(request('/api/video-visor', 'POST', { action: 'publish', objectKey: auth.objectKey, title: 'Vídeo B2' })));
  assert.equal(allowed.status, 201);
  const data = await allowed.json();
  assert.equal(data.post.title, 'Vídeo B2');
  assert.ok(data.post.videoUrl.includes('X-Amz-Signature'));
  assert.ok(fetchCalls.some(c => c.method === 'HEAD' && c.url.includes('youpuro-videos')));
});

test('el feed sirve el vídeo antiguo de ImageKit y firma los nuevos de B2', async () => {
  const response = await onRequestGet(context(request('/api/video-visor', 'GET', undefined, null)));
  assert.equal(response.status, 200);
  const data = await response.json();
  const old = data.posts.find(p => p.id === 'old-imagekit-post');
  assert.ok(old);
  assert.equal(old.videoUrl, 'https://ik.imagekit.io/test/old.mp4');
  const b2 = data.posts.find(p => p.title === 'Vídeo B2');
  assert.ok(b2);
  assert.ok(b2.videoUrl.includes('s3.us-east-005.backblazeb2.com'));
  assert.ok(b2.videoUrl.includes('X-Amz-Signature'));
  assert.ok(!JSON.stringify(data).includes(APP_KEY));
});

test('las URLs prefirmadas de lectura caducan y acotan su duración', async () => {
  const url = new URL(await presignVideoUrl(env, 'GET', 'videos/verified-id/0123456789abcdef.mp4', { expiresSeconds: 3600 }));
  assert.equal(url.searchParams.get('X-Amz-Expires'), '3600');
  const capped = new URL(await presignVideoUrl(env, 'GET', 'videos/verified-id/0123456789abcdef.mp4', { expiresSeconds: 999999 }));
  assert.equal(capped.searchParams.get('X-Amz-Expires'), '3600');
});
