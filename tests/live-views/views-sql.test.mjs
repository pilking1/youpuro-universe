// node --test tests/live-views/*.test.mjs   (Node >= 22.5; usa node:sqlite)
// PRUEBAS LOCALES: validan la logica con SQLite como sustituto de D1. NO demuestran el comportamiento
// real de D1; eso lo hace functions/api/live-selftest.js en un entorno de pruebas con D1 real.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { normalizeView, recordViews, getViewCounts, hashVisitorId, resolveVisitorHash, VIEW_WINDOW_MS } from '../../functions/_lib/views.js';
import { onRequestPost as selftest } from '../../functions/api/live-selftest.js';
import { onRequestGet as liveConfig } from '../../functions/api/live-config.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const sql = (p) => readFileSync(join(root, p), 'utf8');
const stripComments = (s) => s.replace(/--.*$/gm, '');
const statements = (s) => stripComments(s).split(';').map((x) => x.trim()).filter(Boolean);

function makeD1(db) {
  const stmt = (text) => ({
    sql: text, args: [],
    bind(...a) { const s = stmt(text); s.args = a; return s; },
    async all() { return { results: db.prepare(text).all(...this.args) }; },
  });
  return {
    prepare: stmt,
    async batch(stmts) {
      db.exec('BEGIN');
      try {
        const out = [];
        for (const s of stmts) {
          const st = db.prepare(s.sql);
          if (/^\s*select/i.test(s.sql)) out.push({ results: st.all(...s.args), meta: { changes: 0 } });
          else out.push({ results: [], meta: { changes: Number(st.run(...s.args).changes) } });
        }
        db.exec('COMMIT');
        return out;
      } catch (e) { db.exec('ROLLBACK'); throw e; }
    },
  };
}

function setup({ trigger = false } = {}) {
  const db = new DatabaseSync(':memory:');
  db.exec(sql('migrations/0004_parati_views.sql'));
  db.exec(trigger ? sql('migrations-alt/0005_content_stats_trigger.sql') : sql('migrations/0005_content_stats.sql'));
  return { db, d1: makeD1(db) };
}
const H1 = 'a'.repeat(64), H2 = 'b'.repeat(64);
const ev = (n, over = {}) => ({ eventId: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, contentType: 'image', contentId: 'imagekit-1-pexvell', visitorHash: H1, ...over });
const T0 = Date.UTC(2026, 11, 20, 12, 0, 0);
const verify = (db) => db.prepare(stripComments(sql('scripts/verify-content-stats.sql')).trim().replace(/;\s*$/, '')).all();
const rebuild = (d1) => d1.batch(statements(sql('scripts/rebuild-content-stats.sql')).map((s) => d1.prepare(s)));

for (const mode of ['changes', 'trigger']) {
  const opts = { trigger: mode === 'trigger' };
  const rec = (d1, evs, now) => recordViews(d1, evs, { now, counterMode: mode });

  test(`[${mode}] primera visita cuenta y devuelve el total`, async () => {
    const { d1 } = setup(opts);
    const [r] = await rec(d1, [ev(1)], T0);
    assert.deepEqual([r.counted, r.views], [true, 1]);
  });
  test(`[${mode}] reintento con el mismo event_id no suma`, async () => {
    const { d1, db } = setup(opts);
    await rec(d1, [ev(1)], T0);
    const [r] = await rec(d1, [ev(1)], T0 + 5000);
    assert.deepEqual([r.counted, r.views], [false, 1]);
    assert.equal(db.prepare('SELECT count(*) n FROM parati_views').get().n, 1);
  });
  test(`[${mode}] ventana de 30 min: dentro no suma, fuera si`, async () => {
    const { d1 } = setup(opts);
    await rec(d1, [ev(1)], T0);
    const [dup] = await rec(d1, [ev(2)], T0 + VIEW_WINDOW_MS - 1000);
    assert.deepEqual([dup.counted, dup.views], [false, 1]);
    const [again] = await rec(d1, [ev(3)], T0 + VIEW_WINDOW_MS + 1000);
    assert.deepEqual([again.counted, again.views], [true, 2]);
  });
  test(`[${mode}] otro visitante y otro tipo de contenido cuentan por separado`, async () => {
    const { d1 } = setup(opts);
    await rec(d1, [ev(1)], T0);
    const [b] = await rec(d1, [ev(2, { visitorHash: H2 })], T0);
    assert.deepEqual([b.counted, b.views], [true, 2]);
    const [v] = await rec(d1, [ev(3, { contentType: 'video' })], T0);
    assert.deepEqual([v.counted, v.views], [true, 1]);
  });
  test(`[${mode}] lote con dos eventos del mismo visitante: cuenta uno`, async () => {
    const { d1 } = setup(opts);
    const [a, b] = await rec(d1, [ev(1), ev(2)], T0);
    assert.deepEqual([a.counted, b.counted, b.views], [true, false, 1]);
  });
  test(`[${mode}] 50 solicitudes "simultaneas" del mismo visitante cuentan 1 (SQLite serializa; no prueba D1)`, async () => {
    const { d1 } = setup(opts);
    const outs = await Promise.all(Array.from({ length: 50 }, (_, i) => rec(d1, [ev(100 + i)], T0)));
    assert.equal(outs.filter(([x]) => x.counted).length, 1);
  });
  test(`[${mode}] contadores = eventos y verify vacio`, async () => {
    const { d1, db } = setup(opts);
    await rec(d1, [ev(1), ev(2, { visitorHash: H2 }), ev(3, { contentId: 'otro' })], T0);
    await rec(d1, [ev(4)], T0 + 1000);
    assert.deepEqual(verify(db), []);
  });
}

test('atomicidad: si falla el contador no queda ninguna visita huerfana', async () => {
  const { d1, db } = setup();
  db.exec('DROP TABLE content_stats');
  await assert.rejects(recordViews(d1, [ev(1)], { now: T0 }));
  assert.equal(db.prepare('SELECT count(*) n FROM parati_views').get().n, 0);
});

test('verify detecta: contador corrupto, contador ausente y violacion de ventana', async () => {
  const { d1, db } = setup();
  await recordViews(d1, [ev(1)], { now: T0 });
  db.exec('UPDATE content_stats SET views = views + 5');
  assert.ok(verify(db).some((r) => r.issue === 'stats_mismatch'));
  db.exec('DELETE FROM content_stats');
  assert.ok(verify(db).some((r) => r.issue === 'missing_stats'));
  db.exec("INSERT INTO parati_views (event_id, content_type, image_id, visitor_hash, created_at) VALUES ('00000000-0000-4000-8000-0000000000ff','image','imagekit-1-pexvell','" + H1 + "','2026-12-20 12:10:00')");
  assert.ok(verify(db).some((r) => r.issue === 'window_violation'));
});

test('rebuild: repara contadores corruptos y huerfanos, y es atomico/idempotente', async () => {
  const { d1, db } = setup();
  await recordViews(d1, [ev(1), ev(2, { visitorHash: H2 }), ev(3, { contentId: 'otro' })], { now: T0 });
  const good = db.prepare('SELECT content_type, content_id, views FROM content_stats ORDER BY 1,2').all();
  db.exec('UPDATE content_stats SET views = 99');
  db.exec("INSERT INTO content_stats VALUES ('image','huerfano',7,'2026-12-20 12:00:00')");
  await rebuild(d1);
  assert.deepEqual(db.prepare('SELECT content_type, content_id, views FROM content_stats ORDER BY 1,2').all(), good);
  assert.deepEqual(verify(db), []);
  await rebuild(d1); // idempotente
  assert.deepEqual(db.prepare('SELECT content_type, content_id, views FROM content_stats ORDER BY 1,2').all(), good);
});

test('rebuild no deja el contador en 0 en ningun momento (sin DELETE previo)', () => {
  const text = stripComments(sql('scripts/rebuild-content-stats.sql'));
  assert.ok(!/DELETE FROM content_stats\s*;/i.test(text), 'no debe vaciar la tabla entera');
});

test('getViewCounts lee por clave primaria', async () => {
  const { d1 } = setup();
  await recordViews(d1, [ev(1), ev(2, { contentId: 'x' })], { now: T0 });
  const m = await getViewCounts(d1, 'image', ['imagekit-1-pexvell', 'x', 'no-existe', 'bad id!']);
  assert.deepEqual([...m.entries()].sort(), [['imagekit-1-pexvell', 1], ['x', 1]]);
});

test('hashVisitorId = SHA-256 hex de "youpuro-visitor:" + visitorId (vector independiente)', async () => {
  const id = '123e4567-e89b-42d3-a456-426614174000';
  assert.equal(await hashVisitorId(id), createHash('sha256').update('youpuro-visitor:' + id).digest('hex'));
});

test('resolveVisitorHash: visitorId valido, actorHash con prioridad, entradas invalidas', async () => {
  const id = '123e4567-e89b-42d3-a456-426614174000';
  assert.match(await resolveVisitorHash({ visitorId: id }), /^[0-9a-f]{64}$/);
  assert.equal(await resolveVisitorHash({ visitorId: id, actorHash: H2.toUpperCase() }), H2);
  assert.equal(await resolveVisitorHash({ visitorId: 'x' }), null);
  assert.equal(await resolveVisitorHash({ visitorId: 'con espacios y simbolos!!' }), null);
  assert.equal(await resolveVisitorHash({ actorHash: 'no-hex' }), null);
  assert.equal(await resolveVisitorHash({}), null);
});

test('el servidor NO acepta un hash enviado por el cliente', () => {
  const r = normalizeView({ imageId: 'a', visitorHash: H1, visitor_hash: H1 }, {});
  assert.equal(r.error, 'invalid_visitor');
});

test('normalizeView: camelCase y snake_case, validaciones y clientes antiguos', () => {
  const uuid = '123e4567-e89b-42d3-a456-426614174000';
  const a = normalizeView({ imageId: 'imagekit-1-a', eventId: uuid }, { visitorHash: H1 });
  assert.deepEqual([a.ok, a.value.contentType, a.value.contentId, a.value.legacy], [true, 'image', 'imagekit-1-a', false]);
  const b = normalizeView({ image_id: 'imagekit-1-a', event_id: uuid.toUpperCase(), content_type: 'video' }, { visitorHash: H1 });
  assert.deepEqual([b.ok, b.value.eventId, b.value.contentType], [true, uuid, 'video']);
  assert.equal(normalizeView({ imageId: 'a' }, { visitorHash: H1 }).value.legacy, true);
  assert.equal(normalizeView({ imageId: 'a' }, { visitorHash: H1, allowLegacyEventId: false }).error, 'missing_event_id');
  assert.equal(normalizeView({ imageId: 'a b' }, { visitorHash: H1 }).error, 'invalid_content_id');
  assert.equal(normalizeView({ imageId: 'a', contentType: 'hack' }, { visitorHash: H1 }).error, 'invalid_content_type');
  assert.equal(normalizeView({ imageId: 'a', eventId: 'no-uuid' }, { visitorHash: H1 }).error, 'invalid_event_id');
  assert.equal(normalizeView({ imageId: 'a' }, { visitorHash: 'zz' }).error, 'invalid_visitor');
});

test('live-config: false salvo LIVE_ENABLED="true"', async () => {
  for (const [env, expected] of [[{}, false], [{ LIVE_ENABLED: 'false' }, false], [{ LIVE_ENABLED: 'true' }, true]]) {
    assert.equal((await (await liveConfig({ env })).json()).live, expected);
  }
});

// ---- live-selftest: la logica del endpoint se valida aqui con SQLite; el valor real es correrlo en D1 ----
function selftestEnv(extra = {}) {
  const { db, d1 } = setup();
  db.exec('CREATE TABLE parati_reactions (image_id TEXT, reaction TEXT, visitor_hash TEXT)');
  db.exec("INSERT INTO parati_reactions VALUES ('i1','star','" + H1 + "'),('i2','save','" + H2 + "')");
  return { db, env: { PARATI_DB: d1, D1_SELFTEST: 'true', ...extra } };
}
const req = (host) => new Request(`https://${host}/api/live-selftest`, { method: 'POST' });

test('live-selftest: pasa la logica en SQLite, limpia sus filas y no toca parati_reactions', async () => {
  const { db, env } = selftestEnv();
  const res = await selftest({ request: req('mejoras.youpuro-universe.pages.dev'), env });
  const body = await res.json();
  assert.equal(body.passed, true, JSON.stringify(body.results.filter((r) => !r.ok)));
  assert.equal(db.prepare('SELECT count(*) n FROM parati_views').get().n, 0);
  assert.equal(db.prepare('SELECT count(*) n FROM content_stats').get().n, 0);
  assert.equal(db.prepare('SELECT count(*) n FROM parati_reactions').get().n, 2);
});

test('live-selftest: 404 en el host de produccion y sin D1_SELFTEST', async () => {
  const { env } = selftestEnv();
  assert.equal((await selftest({ request: req('youpuro-universe.pages.dev'), env })).status, 404);
  assert.equal((await selftest({ request: req('mejoras.youpuro-universe.pages.dev'), env: { ...env, D1_SELFTEST: undefined } })).status, 404);
  assert.equal((await selftest({ request: req('mejoras.youpuro-universe.pages.dev'), env: { ...env, D1_SELFTEST: 'false' } })).status, 404);
});

// ---- integracion con /api/parati-stats (handler) ----
import { handleViewAction, loadViewCounts } from '../../functions/_lib/parati-views-handler.js';
const VID = '123e4567-e89b-42d3-a456-426614174000';

test('handler: visita valida -> 200 con counted/views; el hash lo calcula el servidor', async () => {
  const { d1, db } = setup();
  const out = await handleViewAction({ db: d1, body: { action: 'view', imageId: 'imagekit-1-a', visitorId: VID, eventId: '123e4567-e89b-42d3-a456-426614174001' }, now: T0 });
  assert.equal(out.status, 200);
  assert.deepEqual([out.body.ok, out.body.counted, out.body.views], [true, true, 1]);
  assert.equal(db.prepare('SELECT visitor_hash h FROM parati_views').get().h, createHash('sha256').update('youpuro-visitor:' + VID).digest('hex'));
});

test('handler: con sesion usa actorHash (prioridad) y rechaza hash enviado por el cliente', async () => {
  const { d1, db } = setup();
  await handleViewAction({ db: d1, body: { imageId: 'a', visitorId: VID }, actorHash: H2, now: T0 });
  assert.equal(db.prepare('SELECT visitor_hash h FROM parati_views').get().h, H2);
  const bad = await handleViewAction({ db: d1, body: { imageId: 'a', visitorHash: H1 }, now: T0 });
  assert.equal(bad.status, 400);
});

test('handler: errores 400 (contenido/evento) y 503 si D1 falla o no hay binding', async () => {
  const { d1, db } = setup();
  assert.equal((await handleViewAction({ db: d1, body: { imageId: 'a b', visitorId: VID } })).status, 400);
  assert.equal((await handleViewAction({ db: d1, body: { imageId: 'a', visitorId: VID, eventId: 'zz' } })).status, 400);
  assert.equal((await handleViewAction({ db: null, body: { imageId: 'a', visitorId: VID } })).status, 503);
  db.exec('DROP TABLE content_stats');
  const out = await handleViewAction({ db: d1, body: { imageId: 'a', visitorId: VID }, now: T0 });
  assert.equal(out.status, 503);
  assert.equal(db.prepare('SELECT count(*) n FROM parati_views').get().n, 0);
});

test('handler: repetir la visita (mismo eventId) devuelve 200 counted:false', async () => {
  const { d1 } = setup();
  const body = { imageId: 'a', visitorId: VID, eventId: '123e4567-e89b-42d3-a456-426614174002' };
  await handleViewAction({ db: d1, body, now: T0 });
  const again = await handleViewAction({ db: d1, body, now: T0 + 3000 });
  assert.deepEqual([again.status, again.body.counted, again.body.views], [200, false, 1]);
});

test('loadViewCounts: Map con vistas; si faltan tablas devuelve Map vacio sin lanzar', async () => {
  const { d1, db } = setup();
  await handleViewAction({ db: d1, body: { imageId: 'a', visitorId: VID }, now: T0 });
  assert.equal((await loadViewCounts(d1, ['a', 'b'])).get('a'), 1);
  db.exec('DROP TABLE content_stats');
  assert.equal((await loadViewCounts(d1, ['a'])).size, 0);
  assert.equal((await loadViewCounts(null, ['a'])).size, 0);
});
