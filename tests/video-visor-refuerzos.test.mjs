import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';
import { createSession } from '../functions/api/_account.js';
import { onRequestGet, onRequestPost, onRequestDelete, processPendingVideoDeletions, claimDeletionForTest } from '../functions/api/video-visor.js';
import { parseVideoDurationSeconds } from '../functions/api/_b2-video.js';

globalThis.crypto ??= webcrypto;
const ORIGIN = 'https://youpuro-video-refuerzos-test.example';
let sqlite, db, env, ownerToken, adminToken, verifiedToken, normalToken, originalFetch, deleteCalls;
let b2Behavior; // 'ok' | 'fail-delete' | 'long' | 'unreadable'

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

// Muestra MP4 mínima con mvhd v0 en una posición conocida.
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

function webmSample(durationUnits, scale = 1000000) {
  const vint = value => value < 0x7f ? Uint8Array.of(0x80 | value) : Uint8Array.of(0x40 | (value >> 8), value & 255);
  const element = (id, data) => Uint8Array.from([...id, ...vint(data.length), ...data]);
  const u = value => Uint8Array.of((value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255);
  const scaleData = Uint8Array.of((scale >>> 24) & 255, (scale >>> 16) & 255, (scale >>> 8) & 255, scale & 255);
  const duration = new ArrayBuffer(8); new DataView(duration).setFloat64(0, durationUnits, false);
  const info = element([0x15, 0x49, 0xa9, 0x66], Uint8Array.from([...element([0x2a, 0xd7, 0xb1], scaleData), ...element([0x44, 0x89], new Uint8Array(duration))]));
  const header = element([0x1a, 0x45, 0xdf, 0xa3], element([0x42, 0x86], Uint8Array.of(1)));
  return Uint8Array.from([...header, ...element([0x18, 0x53, 0x80, 0x67], info)]);
}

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
  sqlite.prepare('INSERT INTO yu_accounts VALUES (?, ?, ?)').run('owner-id', 'YouPuro', null);
  sqlite.prepare('INSERT INTO yu_accounts VALUES (?, ?, ?)').run('admin-id', 'AdminTest', null);
  sqlite.prepare('INSERT INTO yu_accounts VALUES (?, ?, ?)').run('verified-id', 'PexVell', null);
  sqlite.prepare('INSERT INTO yu_accounts VALUES (?, ?, ?)').run('normal-id', 'ManuTest', null);
  sqlite.prepare('INSERT INTO yu_account_roles VALUES (?, ?)').run('owner-id', 'owner');
  sqlite.prepare('INSERT INTO yu_account_roles VALUES (?, ?)').run('admin-id', 'admin');
  sqlite.exec(readFileSync(new URL('../migrations/0015_video_visor.sql', import.meta.url), 'utf8'));
  sqlite.exec(readFileSync(new URL('../migrations/0016_video_visor_b2.sql', import.meta.url), 'utf8'));
  sqlite.exec(readFileSync(new URL('../migrations/0017_video_visor_b2_deletions.sql', import.meta.url), 'utf8'));
  // Publicación antigua de ImageKit (debe seguir sirviéndose sin cambios).
  sqlite.prepare("INSERT INTO yu_video_visor_posts (id, user_id, imagekit_file_id, video_url, title, created_at) VALUES (?, ?, ?, ?, ?, ?)")
    .run('old-imagekit-post', 'verified-id', 'ik-old-1', 'https://ik.imagekit.io/test/old.mp4', 'Antiguo', 1000);
  // Publicación B2 ya registrada (para moderación/borrado).
  sqlite.prepare("INSERT INTO yu_video_visor_posts (id, user_id, imagekit_file_id, video_url, title, created_at, storage, b2_object_key) VALUES (?, ?, ?, ?, ?, ?, 'b2', ?)")
    .run('b2-post-1', 'verified-id', 'b2:videos/verified-id/0123456789abcdef.mp4', '', 'B2 propio', 2000, 'videos/verified-id/0123456789abcdef.mp4');
  db = new D1(sqlite);
  env = {
    PARATI_DB: db,
    B2_VIDEO_KEY_ID: '005testkeyid00000000001',
    B2_VIDEO_APPLICATION_KEY: 'test-application-key',
    B2_VIDEO_BUCKET: 'youpuro-videos',
    B2_VIDEO_ENDPOINT: 'https://s3.us-east-005.backblazeb2.com',
    B2_VIDEO_REGION: 'us-east-005',
    IMAGEKIT_PRIVATE_KEY: 'test-private',
    IMAGEKIT_PUBLIC_KEY: 'public_test'
  };
  ownerToken = await createSession(db, 'owner-id');
  adminToken = await createSession(db, 'admin-id');
  verifiedToken = await createSession(db, 'verified-id');
  normalToken = await createSession(db, 'normal-id');
  b2Behavior = 'ok';
  deleteCalls = 0;
  originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const method = init.method || 'GET';
    if (String(url).includes('.backblazeb2.com')) {
      if (method === 'HEAD') {
        return new Response(null, { status: 200, headers: { 'content-length': '116', 'content-type': 'video/mp4', 'accept-ranges': 'bytes' } });
      }
      if (method === 'DELETE') {
        deleteCalls++;
        if (b2Behavior === 'fail-delete') return new Response('boom', { status: 500 });
        return new Response(null, { status: 204 });
      }
      if (method === 'GET') {
        if (b2Behavior === 'unreadable') return new Response(new Uint8Array(64), { status: 206 });
        if (b2Behavior === 'long') return new Response(mp4Sample(1000, 120000), { status: 206 }); // 120 s
        return new Response(mp4Sample(1000, 5000), { status: 206 }); // 5 s
      }
      return new Response(null, { status: 200 });
    }
    throw new Error('fetch no esperado en test: ' + url);
  };
});

after(() => { globalThis.fetch = originalFetch; sqlite?.close(); });

test('el parser lee la duración mvhd de un MP4 sin aceptar datos del cliente', () => {
  assert.equal(parseVideoDurationSeconds(mp4Sample(1000, 5000), 'mp4'), 5);
  assert.equal(parseVideoDurationSeconds(mp4Sample(90000, 8100000), 'mov'), 90);
  assert.equal(parseVideoDurationSeconds(mp4Sample(1000, 120000), 'mp4'), 120);
  const forged = mp4Sample(1000, 5000); forged[20] = 0x6d; forged[21] = 0x76; forged[22] = 0x68; forged[23] = 0x64;
  assert.equal(parseVideoDurationSeconds(forged, 'mp4'), 5);
  const truncated = mp4Sample(1000, 5000).subarray(0, 80);
  assert.equal(parseVideoDurationSeconds(truncated, 'mp4'), null);
  assert.equal(parseVideoDurationSeconds(new Uint8Array(64), 'mp4'), null);
  assert.equal(parseVideoDurationSeconds(new Uint8Array(4), 'mp4'), null);
});

test('el parser exige EBML/Segment/Info válidos y rechaza WebM truncado o manipulado', () => {
  assert.equal(parseVideoDurationSeconds(webmSample(5000), 'webm'), 5);
  assert.equal(parseVideoDurationSeconds(webmSample(90000, 1000000), 'webm'), 90);
  const truncated = webmSample(5000).subarray(0, 12);
  assert.equal(parseVideoDurationSeconds(truncated, 'webm'), null);
  const malformed = webmSample(5000); malformed[9] = 0xff;
  assert.equal(parseVideoDurationSeconds(malformed, 'webm'), null);
});

test('publicar un vídeo de más de 90 s se rechaza en servidor aunque el cliente lo intente', async () => {
  b2Behavior = 'long';
  const response = await onRequestPost(context(request('/api/video-visor', 'POST',
    { action: 'publish', objectKey: 'videos/verified-id/aaaa1111bbbb2222.mp4', title: 'Largo' })));
  assert.equal(response.status, 400);
  assert.equal((await response.json()).code, 'video_too_long');
  b2Behavior = 'ok';
});

test('si la duración no se puede comprobar, no se publica', async () => {
  b2Behavior = 'unreadable';
  const response = await onRequestPost(context(request('/api/video-visor', 'POST',
    { action: 'publish', objectKey: 'videos/verified-id/cccc3333dddd4444.mp4', title: 'Ilegible' })));
  assert.equal(response.status, 400);
  assert.equal((await response.json()).code, 'invalid_video_duration');
  b2Behavior = 'ok';
});

test('un vídeo B2 válido sí se publica con la duración comprobada', async () => {
  const response = await onRequestPost(context(request('/api/video-visor', 'POST',
    { action: 'publish', objectKey: 'videos/verified-id/eeee5555ffff6666.mp4', title: 'Válido' })));
  assert.equal(response.status, 201);
});

test('el feed indica canModerate solo a owner/admin y conserva los vídeos antiguos', async () => {
  const asOwner = await (await onRequestGet(context(request('/api/video-visor', 'GET', undefined, ownerToken)))).json();
  assert.equal(asOwner.canModerate, true);
  const asNormal = await (await onRequestGet(context(request('/api/video-visor', 'GET', undefined, normalToken)))).json();
  assert.equal(asNormal.canModerate, false);
  const asAnon = await (await onRequestGet(context(request('/api/video-visor', 'GET', undefined, null)))).json();
  assert.equal(asAnon.canModerate, false);
  const old = asAnon.posts.find(p => p.id === 'old-imagekit-post');
  assert.ok(old);
  assert.equal(old.videoUrl, 'https://ik.imagekit.io/test/old.mp4');
});

test('renovar la URL de un post devuelve una URL fresca solo si está publicado', async () => {
  const ok = await onRequestGet(context(request('/api/video-visor?post=b2-post-1', 'GET', undefined, null)));
  assert.equal(ok.status, 200);
  const data = await ok.json();
  assert.equal(data.postId, 'b2-post-1');
  assert.ok(data.videoUrl.includes('X-Amz-Signature'));
  const missing = await onRequestGet(context(request('/api/video-visor?post=no-existe', 'GET', undefined, null)));
  assert.equal(missing.status, 404);
});

test('solo owner/admin pueden retirar; el borrado físico de B2 queda registrado y completado', async () => {
  const denied = await onRequestDelete(context(request('/api/video-visor?id=b2-post-1', 'DELETE', undefined, verifiedToken)));
  assert.equal(denied.status, 403);

  const done = await onRequestDelete(context(request('/api/video-visor?id=b2-post-1', 'DELETE', undefined, adminToken)));
  assert.equal(done.status, 200);
  assert.equal((await done.json()).deletion, 'completed');

  const row = sqlite.prepare("SELECT status, attempts, object_key FROM yu_video_visor_deletions WHERE post_id = 'b2-post-1'").get();
  assert.equal(row.status, 'completed');
  assert.equal(row.object_key, 'videos/verified-id/0123456789abcdef.mp4');
  const post = sqlite.prepare("SELECT status FROM yu_video_visor_posts WHERE id = 'b2-post-1'").get();
  assert.equal(post.status, 'hidden');
});

test('repetir una retirada B2 es idempotente y no duplica el DELETE físico ni el registro', async () => {
  const before = deleteCalls;
  const repeated = await onRequestDelete(context(request('/api/video-visor?id=b2-post-1', 'DELETE', undefined, adminToken)));
  assert.equal(repeated.status, 200);
  assert.equal((await repeated.json()).deletion, 'completed');
  const rows = sqlite.prepare("SELECT COUNT(*) AS n FROM yu_video_visor_deletions WHERE post_id = 'b2-post-1'").get();
  assert.equal(rows.n, 1);
  assert.equal(deleteCalls, before);
});

test('si el DELETE físico falla, queda pending con reintento programado y luego se completa', async () => {
  sqlite.prepare("INSERT INTO yu_video_visor_posts (id, user_id, imagekit_file_id, video_url, title, created_at, storage, b2_object_key) VALUES (?, ?, ?, ?, ?, ?, 'b2', ?)")
    .run('b2-post-2', 'verified-id', 'b2:videos/verified-id/9999aaaabbbbcccc.mp4', '', 'B2 fallo', 3000, 'videos/verified-id/9999aaaabbbbcccc.mp4');
  b2Behavior = 'fail-delete';
  const done = await onRequestDelete(context(request('/api/video-visor?id=b2-post-2', 'DELETE', undefined, ownerToken)));
  assert.equal(done.status, 200);
  assert.equal((await done.json()).deletion, 'queued');
  let row = sqlite.prepare("SELECT status, attempts, next_retry_at FROM yu_video_visor_deletions WHERE post_id = 'b2-post-2'").get();
  assert.equal(row.status, 'pending');
  assert.ok(row.attempts >= 1);
  assert.ok(row.next_retry_at > Math.floor(Date.now() / 1000) - 5);

  // Cuando B2 vuelve a responder, el reintento oportunista lo completa.
  b2Behavior = 'ok';
  sqlite.prepare("UPDATE yu_video_visor_deletions SET next_retry_at = 0 WHERE post_id = 'b2-post-2'").run();
  const processed = await processPendingVideoDeletions(env, db, 5);
  assert.ok(processed >= 1);
  row = sqlite.prepare("SELECT status FROM yu_video_visor_deletions WHERE post_id = 'b2-post-2'").get();
  assert.equal(row.status, 'completed');
});

test('retirar un vídeo antiguo de ImageKit no toca B2', async () => {
  const done = await onRequestDelete(context(request('/api/video-visor?id=old-imagekit-post', 'DELETE', undefined, ownerToken)));
  assert.equal(done.status, 200);
  assert.equal((await done.json()).deletion, 'not_applicable');
  const rows = sqlite.prepare("SELECT COUNT(*) AS n FROM yu_video_visor_deletions WHERE post_id = 'old-imagekit-post'").get();
  assert.equal(rows.n, 0);
});

test('concurrencia: dos procesados simultáneos no ejecutan dos veces el mismo borrado', async () => {
  const now = Math.floor(Date.now() / 1000);
  const id = crypto.randomUUID();
  sqlite.prepare("INSERT INTO yu_video_visor_deletions (id, post_id, object_key, status, attempts, last_error, created_at, updated_at, next_retry_at) VALUES (?, 'b2-post-2', 'videos/verified-id/9999aaaabbbbcccc.mp4', 'pending', 1, 'test', ?, ?, ?)")
    .run(id, now, now, 0);
  // Dos reservas "simultáneas": la primera gana, la segunda no toca la fila.
  const first = await claimDeletionForTest(db, id);
  const second = await claimDeletionForTest(db, id);
  assert.equal(first, true);
  assert.equal(second, false);
  const row = sqlite.prepare("SELECT status, next_retry_at FROM yu_video_visor_deletions WHERE id = ?").get(id);
  assert.equal(row.status, 'processing');
  assert.ok(row.next_retry_at > now, 'la reserva tiene expiración futura');
  // Una reserva caducada vuelve a ser reclamable (proceso que murió a mitad).
  sqlite.prepare("UPDATE yu_video_visor_deletions SET next_retry_at = 0 WHERE id = ?").run(id);
  assert.equal(await claimDeletionForTest(db, id), true);
  sqlite.prepare("DELETE FROM yu_video_visor_deletions WHERE id = ?").run(id);
});

test('una fila reservada por otro proceso no se reprocesa en el feed', async () => {
  const now = Math.floor(Date.now() / 1000);
  const id = crypto.randomUUID();
  sqlite.prepare("INSERT INTO yu_video_visor_deletions (id, post_id, object_key, status, attempts, last_error, created_at, updated_at, next_retry_at) VALUES (?, 'b2-post-2', 'videos/verified-id/9999aaaabbbbcccc.mp4', 'processing', 1, '', ?, ?, ?)")
    .run(id, now, now, now + 3600); // reservada y vigente: no debe tocarse
  const processed = await processPendingVideoDeletions(env, db, 5);
  assert.equal(processed, 0);
  const row = sqlite.prepare("SELECT status, attempts FROM yu_video_visor_deletions WHERE id = ?").get(id);
  assert.equal(row.status, 'processing');
  assert.equal(row.attempts, 1);
  sqlite.prepare("DELETE FROM yu_video_visor_deletions WHERE id = ?").run(id);
});
