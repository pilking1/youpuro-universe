import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

import { createTursoD1Adapter } from '../functions/_lib/turso.js';
import { createSession, accountActorHash } from '../functions/api/_account.js';
import * as stats from '../functions/api/parati-stats.js';
import * as data from '../functions/api/account/data.js';
import * as social from '../functions/api/account/profile-social.js';
import * as profile from '../functions/api/profile.js';
import * as textVisor from '../functions/api/text-visor.js';
import * as videoVisor from '../functions/api/video-visor.js';
import { TABLES, SCHEMA, loadExports, migrate } from '../scripts/migrar-interacciones.mjs';

// Cliente con la forma de libSQL sobre SQLite real.
function libsql(sqlite = new DatabaseSync(':memory:')) {
  const calls = { n: 0 };
  const run = ({ sql, args = [] } = {}) => {
    const statement = sqlite.prepare(sql);
    if (statement.columns().length) return { rows: statement.all(...args), rowsAffected: 0 };
    const result = statement.run(...args);
    return { rows: [], rowsAffected: Number(result.changes), lastInsertRowid: result.lastInsertRowid };
  };
  return {
    sqlite, calls,
    async execute(s) { calls.n++; return run(typeof s === 'string' ? { sql: s } : s); },
    async executeMultiple(sql) { sqlite.exec(sql); },
    async batch(list) {
      calls.n++;
      sqlite.exec('BEGIN');
      try { const out = list.map(run); sqlite.exec('COMMIT'); return out; }
      catch (error) { sqlite.exec('ROLLBACK'); throw error; }
    }
  };
}

const migration = name => readFileSync(new URL('../migrations/' + name, import.meta.url), 'utf8');
const count = (db, table) => db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
const VISITOR = '11111111-2222-3333-4444-555555555555';

async function setup() {
  const d1sql = new DatabaseSync(':memory:');
  for (const name of readdirSync(new URL('../migrations/', import.meta.url)).filter(n => n.endsWith('.sql')).sort()) d1sql.exec(migration(name));
  const tursoClient = libsql();
  tursoClient.sqlite.exec(SCHEMA);
  const d1 = createTursoD1Adapter({ client: libsql(d1sql) });
  const env = {
    PARATI_DB: d1, INTERACTIONS_PROVIDER: 'turso',
    INTERACTIONS_DB: createTursoD1Adapter({ client: tursoClient }),
    B2_VIDEO_REGION: 'us-east-005', B2_VIDEO_BUCKET: 'v', B2_VIDEO_KEY_ID: 'k', B2_VIDEO_APPLICATION_KEY: 's',
    B2_VIDEO_ENDPOINT: 'https://s3.us-east-005.backblazeb2.com'
  };
  const account = (id, name) => d1sql.prepare(
    "INSERT INTO yu_accounts (id, username, username_normalized, password_hash, recovery_hash, created_at) VALUES (?, ?, ?, 'x', '', 1)"
  ).run(id, name, name.toLowerCase());
  account('u1', 'Alice'); account('u2', 'Bob');
  d1sql.prepare('INSERT INTO yu_profile_posts VALUES (?, ?, ?, ?)').run('p1', 'u1', 'hola', 100);
  const video = d1sql.prepare("INSERT INTO yu_video_visor_posts (id, user_id, imagekit_file_id, video_url, title, created_at) VALUES (?, 'u1', ?, 'https://ik.imagekit.io/x.mp4', '', ?)");
  for (let i = 0; i < 80; i++) video.run('v' + i, 'f' + i, i);
  const cookie = 'yu_session=' + await createSession(d1, 'u1');
  const call = (handler, path, { method = 'GET', body, signedIn = true, env: other = env } = {}) => handler({
    env: other,
    request: new Request('https://s.example' + path, {
      method, body: body ? JSON.stringify(body) : undefined,
      headers: { Origin: 'https://s.example', ...(signedIn ? { Cookie: cookie } : {}) }
    })
  });
  return { env, d1sql, turso: tursoClient.sqlite, tursoClient, call };
}

const writes = [
  ['reaction', stats.onRequestPost, '/api/parati-stats', { imageId: 'img1', reaction: 'star', active: true }, 'parati_reactions'],
  ['view', stats.onRequestPost, '/api/parati-stats', { action: 'view', imageId: 'img1', eventId: '99999999-2222-3333-4444-555555555555' }, 'parati_views'],
  ['profile star', social.onRequestPost, '/api/account/profile-social', { post: 'p1', action: 'star' }, 'yu_profile_stars'],
  ['text star', textVisor.onRequestPost, '/api/text-visor', { post: 'p1', active: true }, 'yu_text_visor_stars'],
  ['video save', videoVisor.onRequestPost, '/api/video-visor', { action: 'react', post: 'v3', reaction: 'save', active: true }, 'yu_video_visor_reactions']
];

test('each interaction is written only to Turso', async () => {
  const { d1sql, turso, call } = await setup();
  for (const [label, handler, path, body, table] of writes) {
    const response = await call(handler, path, { method: 'POST', body });
    assert.ok(response.ok, label + ' ' + response.status);
    assert.equal(count(turso, table), 1, label);
    assert.equal(count(d1sql, table), 0, label);
  }
});

test('freeze blocks every write, including post deletion', async () => {
  const { env, d1sql, turso, call } = await setup();
  const frozen = { ...env, INTERACTIONS_FROZEN: 'true' };
  for (const [label, handler, path, body, table] of writes) {
    assert.equal((await call(handler, path, { method: 'POST', body, env: frozen })).status, 503, label);
    assert.equal(count(turso, table), 0, label);
  }
  assert.equal((await call(data.onRequestPost, '/api/account/data', { method: 'POST', body: { favorites: [], stars: [], history: [] }, env: frozen })).status, 503);
  assert.equal((await call(profile.onRequestDelete, '/api/profile?id=p1', { method: 'DELETE', env: frozen })).status, 503);
  assert.equal(count(d1sql, 'yu_profile_posts'), 1);
});

test('account sync splits databases and keeps original reaction dates', async () => {
  const { d1sql, turso, call } = await setup();
  const actor = await accountActorHash('u1');
  turso.prepare("INSERT INTO parati_reactions VALUES ('old', 'star', ?, '2025-01-01 00:00:00'), ('gone', 'save', ?, '2025-01-01 00:00:00')").run(actor, actor);
  const body = { favorites: ['new'], stars: ['old'], history: ['old'], preferences: {} };
  assert.equal((await call(data.onRequestPost, '/api/account/data', { method: 'POST', body })).status, 200);
  const rows = turso.prepare('SELECT image_id, created_at FROM parati_reactions ORDER BY image_id').all();
  assert.deepEqual(rows.map(r => r.image_id), ['new', 'old']);
  assert.equal(rows[1].created_at, '2025-01-01 00:00:00');
  assert.equal(count(d1sql, 'yu_history'), 1);
  assert.equal(count(d1sql, 'parati_reactions'), 0);
  const synced = await (await call(data.onRequestGet, '/api/account/data')).json();
  assert.deepEqual(synced.data.favorites, ['new']);
});

test('video feed of 80 posts stays well under 50 Turso requests', async () => {
  const { turso, tursoClient, call } = await setup();
  const actor = await accountActorHash('u1');
  turso.prepare("INSERT INTO yu_video_visor_reactions (post_id, visitor_hash, reaction) VALUES ('v7', ?, 'save'), ('v7', ?, 'star'), ('v7', 'other', 'star')").run(actor, actor);
  tursoClient.calls.n = 0;
  const feed = await (await call(videoVisor.onRequestGet, '/api/video-visor')).json();
  assert.equal(feed.posts.length, 80);
  assert.equal(tursoClient.calls.n, 2);
  const seven = feed.posts.find(p => p.id === 'v7');
  assert.deepEqual([seven.stars, seven.starred, seven.saved], [2, true, true]);
  const saved = await (await call(videoVisor.onRequestGet, '/api/video-visor?saved=1')).json();
  assert.deepEqual(saved.posts.map(p => p.id), ['v7']);
});

test('deleting a post removes its stars in Turso, and only for its author', async () => {
  const { d1sql, turso, call } = await setup();
  turso.exec("INSERT INTO yu_profile_stars VALUES ('p1','u2'); INSERT INTO yu_text_visor_stars (post_id, visitor_hash) VALUES ('p1','h')");
  d1sql.prepare('INSERT INTO yu_profile_posts VALUES (?, ?, ?, ?)').run('p2', 'u2', 'ajeno', 101);
  turso.exec("INSERT INTO yu_profile_stars VALUES ('p2','u1')");
  assert.equal((await call(profile.onRequestDelete, '/api/profile?id=p2', { method: 'DELETE' })).status, 404);
  assert.equal(count(turso, 'yu_profile_stars'), 2);
  assert.equal((await call(profile.onRequestDelete, '/api/profile?id=p1', { method: 'DELETE' })).status, 200);
  assert.equal(count(turso, 'yu_profile_stars'), 1);
  assert.equal(count(turso, 'yu_text_visor_stars'), 0);
});

test('suspended accounts cannot react', async () => {
  const { d1sql, turso, call } = await setup();
  d1sql.prepare("INSERT INTO yu_account_bans (user_id, actor_id, reason, created_at) VALUES ('u1', 'u2', 'prueba', 1)").run();
  for (const [label, handler, path, body, table] of writes) {
    assert.equal((await call(handler, path, { method: 'POST', body })).status, 403, label);
    assert.equal(count(turso, table), 0, label);
  }
});

test('broken Turso config only affects interactions', async () => {
  const { env, call } = await setup();
  const broken = { ...env, INTERACTIONS_DB: undefined };
  assert.equal((await call(stats.onRequestGet, '/api/parati-stats?ids=a&visitor=' + VISITOR, { env: broken })).status, 503);
  const page = await call(profile.onRequestGet, '/api/profile?u=Alice', { env: broken });
  assert.equal(page.status, 200);
  assert.equal((await page.json()).social, false);
});

const EXPORT = `PRAGMA defer_foreign_keys=TRUE;
INSERT INTO "parati_reactions" ("image_id","reaction","visitor_hash","created_at") VALUES('a','star','anon','2026-01-01 10:00:00');
INSERT INTO "parati_views" ("id","event_id","content_type","image_id","visitor_hash","created_at") VALUES(41,'e1','image','a','anon','2026-01-01 10:00:00');
INSERT INTO "yu_text_visor_stars" ("post_id","visitor_hash","created_at") VALUES('p1','anon',5);
INSERT INTO "yu_profile_stars" ("post_id","user_id") VALUES('p1','u1');`;

test('import keeps every row and id, and refuses a second run', async () => {
  const rows = loadExports([EXPORT]);
  assert.equal(rows.yu_video_visor_reactions.length, 0);
  const client = libsql();
  const report = await migrate(client, rows);
  assert.ok(Object.values(report).every(r => r.ok));
  assert.equal(client.sqlite.prepare('SELECT id FROM parati_views').get().id, 41);
  await assert.rejects(migrate(client, rows), /ya tiene filas/);
  const again = await migrate(client, rows, { resume: true });
  assert.ok(Object.values(again).every(r => r.ok));
  assert.equal(count(client.sqlite, 'parati_reactions'), 1);
});

test('import verification detects a conflicting row in the target', async () => {
  const client = libsql();
  client.sqlite.exec(SCHEMA);
  client.sqlite.exec("INSERT INTO parati_views (id, event_id, image_id, visitor_hash) VALUES (41, 'otro', 'z', 'q')");
  const report = await migrate(client, loadExports([EXPORT]), { resume: true });
  assert.equal(report.parati_views.ok, false);
  assert.equal(Object.keys(report).length, Object.keys(TABLES).length);
});

test('server pages read star counts from Turso', async () => {
  const { env, turso } = await setup();
  turso.exec("INSERT INTO yu_text_visor_stars (post_id, visitor_hash) VALUES ('p1','a'),('p1','b'); INSERT INTO yu_profile_stars VALUES ('p1','u2')");
  const visor = await import('../functions/texto-visor/index.js');
  const embed = await import('../functions/embed/post.js');
  const list = await (await visor.onRequest({ env, request: new Request('https://s.example/texto-visor/') })).text();
  assert.match(list, /2 estrellas en Texto Visor/);
  const card = await embed.onRequest({ env, request: new Request('https://s.example/embed/post?u=Alice&post=p1') });
  assert.equal(card.status, 200);
  assert.match(await card.text(), /(★|⭐)[^0-9]{0,200}1|1[^0-9]{0,80}estrella/i);
});
