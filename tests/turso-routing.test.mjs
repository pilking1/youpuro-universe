// Dos bases SQLite separadas: la "D1" NO tiene las cinco tablas y la "Turso" solo tiene esas cinco.
// Cualquier consulta enviada a la base equivocada falla. No demuestra nada sobre Turso real.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import { sqliteClient } from '../scripts/turso/sqlite-client.mjs';
import { splitStatements } from '../scripts/turso/common.mjs';
import { useReactionsClient, TURSO_TABLES } from '../functions/_lib/turso.js';
import { createSession } from '../functions/api/_account.js';
import * as parati from '../functions/api/parati-stats.js';
import * as data from '../functions/api/account/data.js';
import * as textVisor from '../functions/api/text-visor.js';
import * as videoVisor from '../functions/api/video-visor.js';
import * as social from '../functions/api/account/profile-social.js';
import * as profile from '../functions/api/profile.js';
import { onRequest as textPage } from '../functions/texto-visor/index.js';

const ORIGIN = 'https://routing.example';
const dir = new URL('../migrations/', import.meta.url);
const UUID = '00000000-0000-4000-8000-000000000001';

async function setup() {
  const sqlite = new DatabaseSync(':memory:');
  for (const file of readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) {
    try { sqlite.exec(readFileSync(new URL(file, dir), 'utf8')); }
    catch (error) { if (!/duplicate column/.test(error.message)) throw error; }
  }
  for (const table of TURSO_TABLES) sqlite.exec(`DROP TABLE IF EXISTS ${table}`);
  const statement = (sql, values = []) => ({
    bind: (...next) => statement(sql, next),
    first: async () => sqlite.prepare(sql).get(...values) ?? null,
    all: async () => ({ results: sqlite.prepare(sql).all(...values) }),
    run: async () => ({ meta: { changes: Number(sqlite.prepare(sql).run(...values).changes) } })
  });
  const d1 = {
    prepare: sql => statement(sql),
    batch: async list => { const out = []; for (const s of list) out.push(await s.run()); return out; }
  };
  const turso = sqliteClient();
  const schema = readFileSync(new URL('../scripts/turso/production/reactions.sql', import.meta.url), 'utf8');
  for (const sql of splitStatements(schema)) await turso.execute(sql);
  const env = { DB_PROVIDER: 'turso', PARATI_DB: d1, IMAGEKIT_PRIVATE_KEY: 'test-only' };
  useReactionsClient(env, turso);
  sqlite.prepare("INSERT INTO yu_accounts(id,username,username_normalized,password_hash,recovery_hash,created_at) VALUES('a','Alice','alice','h','',1)").run();
  sqlite.prepare("INSERT INTO yu_profile_posts(id,user_id,body,created_at) VALUES('p1','a','hola',1)").run();
  sqlite.prepare("INSERT INTO yu_video_visor_posts(id,user_id,imagekit_file_id,video_url,title,created_at) VALUES(?,'a','f1','https://x/v.mp4','v',1)").run(UUID);
  const token = await createSession(d1, 'a');
  const call = async (handler, path, body, method = body ? 'POST' : 'GET') => {
    const res = await handler({ env, request: new Request(ORIGIN + path, {
      method,
      headers: { Origin: ORIGIN, Cookie: 'yu_session=' + token, 'Content-Type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {})
    }) });
    const text = await res.text();
    return { status: res.status, text, json: text.startsWith('{') ? JSON.parse(text) : null };
  };
  const count = async table => Number((await turso.execute(`SELECT COUNT(*) AS n FROM ${table}`)).rows[0].n);
  return { env, d1, call, count };
}

test('Para ti: vistas y reacciones van a Turso', async () => {
  const { call, count } = await setup();
  const view = await call(parati.onRequestPost, '/api/parati-stats', { action: 'view', eventId: UUID, imageId: 'img1' });
  assert.equal(view.json.views, 1);
  const liked = await call(parati.onRequestPost, '/api/parati-stats', { imageId: 'img1', reaction: 'star', active: true });
  assert.equal(liked.json.item.stars, 1);
  assert.equal((await call(parati.onRequestGet, '/api/parati-stats?ids=img1')).json.items.img1.views, 1);
  assert.equal(await count('parati_views'), 1);
  assert.equal(await count('parati_reactions'), 1);
});

test('sincronización de cuenta: reacciones en Turso, historial y preferencias en D1', async () => {
  const { call, count, d1 } = await setup();
  const saved = await call(data.onRequestPost, '/api/account/data', { favorites: ['img1'], stars: ['img2'], history: ['img3'], preferences: { a: 1 } });
  assert.equal(saved.status, 200, saved.text);
  assert.equal(await count('parati_reactions'), 2);
  assert.equal((await d1.prepare('SELECT COUNT(*) AS n FROM yu_history').first()).n, 1);
  const read = (await call(data.onRequestGet, '/api/account/data')).json.data;
  assert.deepEqual([read.favorites, read.stars, read.history, read.preferences], [['img1'], ['img2'], ['img3'], { a: 1 }]);
});

test('Texto Visor: estrellas en Turso, textos en D1', async () => {
  const { call, count } = await setup();
  const star = await call(textVisor.onRequestPost, '/api/text-visor', { post: 'p1', active: true });
  assert.deepEqual(star.json.item, { stars: 1, starred: true });
  const feed = (await call(textVisor.onRequestGet, '/api/text-visor')).json;
  assert.deepEqual([feed.posts[0].stars, feed.posts[0].starred, feed.totalStars], [1, true, 1]);
  assert.equal((await call(textPage, '/texto-visor/')).status, 200);
  assert.equal(await count('yu_text_visor_stars'), 1);
});

test('Vídeo Visor: reacciones en Turso, filtro de guardados sobre D1', async () => {
  const { call, count } = await setup();
  assert.equal((await call(videoVisor.onRequestGet, '/api/video-visor?saved=1')).json.posts.length, 0);
  for (const reaction of ['star', 'save'])
    assert.equal((await call(videoVisor.onRequestPost, '/api/video-visor', { action: 'react', post: UUID, reaction, active: true })).status, 200);
  const post = (await call(videoVisor.onRequestGet, '/api/video-visor?saved=1')).json.posts[0];
  assert.deepEqual([post.stars, post.starred, post.saved], [1, true, true]);
  assert.equal(await count('yu_video_visor_reactions'), 2);
});

test('perfil: estrellas en Turso y limpieza al borrar la publicación', async () => {
  const { call, count } = await setup();
  const star = await call(social.onRequestPost, '/api/account/profile-social', { post: 'p1', action: 'star' });
  assert.deepEqual([star.json.stars, star.json.starred], [1, 1]);
  assert.equal((await call(profile.onRequestGet, '/api/profile?u=Alice')).json.posts[0].stars, 1);
  await call(textVisor.onRequestPost, '/api/text-visor', { post: 'p1', active: true });
  assert.equal((await call(profile.onRequestDelete, '/api/profile?id=p1', null, 'DELETE')).status, 200);
  assert.equal(await count('yu_profile_stars'), 0);
  assert.equal(await count('yu_text_visor_stars'), 0);
});

test('solo lectura: no acepta reacciones, pero guarda historial y preferencias', async () => {
  const { env, call, count, d1 } = await setup();
  env.REACTIONS_READONLY = '1';
  assert.equal((await call(parati.onRequestPost, '/api/parati-stats', { imageId: 'img1', reaction: 'star', active: true })).status, 500);
  assert.equal((await call(parati.onRequestGet, '/api/parati-stats?ids=img1')).status, 200);
  const sync = await call(data.onRequestPost, '/api/account/data', { favorites: ['img1'], stars: [], history: ['img3'], preferences: { a: 1 } });
  assert.equal(sync.status, 500);
  assert.equal((await d1.prepare('SELECT COUNT(*) AS n FROM yu_history').first()).n, 1);
  assert.equal(await count('parati_reactions'), 0);
});
