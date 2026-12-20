// POST /api/live-selftest
// Prueba REAL de D1 (no SQLite) para lo que en local solo se ha demostrado con SQLite:
//   - changes() dentro de db.batch, - meta.changes por sentencia, - atomicidad del lote (rollback),
//   - deduplicacion y contadores, - solicitudes simultaneas.
//
// SEGURIDAD: solo existe en entornos de PRUEBA.
//   * Devuelve 404 si el host es el de produccion o si la variable D1_SELFTEST no es "true".
//     (D1_SELFTEST solo debe definirse en la configuracion de PREVIEW, nunca en produccion.)
//   * Solo escribe filas con content_id "selftest-<run>..." y las borra al terminar.
//   * No lee ni modifica parati_reactions ni ninguna otra tabla.
import { recordViews, hashVisitorId, VIEW_WINDOW_MS, SQL_INSERT_VIEW } from '../_lib/views.js';

const PRODUCTION_HOST = 'youpuro-universe.pages.dev';
const json = (o, status = 200) =>
  new Response(JSON.stringify(o, null, 2), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });

export async function onRequestPost({ request, env }) {
  const host = new URL(request.url).hostname;
  if (host === PRODUCTION_HOST || String(env.D1_SELFTEST) !== 'true' || !env.PARATI_DB) {
    return new Response('Not found', { status: 404 });
  }
  const db = env.PARATI_DB;
  const run = `selftest-${crypto.randomUUID().slice(0, 8)}`;
  const content = `${run}-img`;
  const uuid = () => crypto.randomUUID();
  const T0 = Date.UTC(2026, 11, 20, 12, 0, 0);
  const vA = await hashVisitorId(`${run}-visitor-aaaaaaaa`);
  const vB = await hashVisitorId(`${run}-visitor-bbbbbbbb`);
  const ev = (over = {}) => ({ eventId: uuid(), contentType: 'image', contentId: content, visitorHash: vA, ...over });

  const results = [];
  const check = (name, ok, detail) => results.push({ name, ok: !!ok, detail });
  const total = async (id = content) => (await db.prepare('SELECT views FROM content_stats WHERE content_type = ?1 AND content_id = ?2').bind('image', id).all()).results?.[0]?.views ?? 0;
  const events = async (id = content) => (await db.prepare('SELECT count(*) AS n FROM parati_views WHERE content_type = ?1 AND image_id = ?2').bind('image', id).all()).results[0].n;

  try {
    // 1. primera visita
    const e1 = ev();
    let [r] = await recordViews(db, [e1], { now: T0 });
    check('primera visita cuenta', r.counted === true && r.views === 1, r);
    // 2. reintento mismo event_id
    [r] = await recordViews(db, [e1], { now: T0 + 5000 });
    check('reintento con el mismo event_id no suma', r.counted === false && r.views === 1, r);
    // 3. misma ventana
    [r] = await recordViews(db, [ev()], { now: T0 + VIEW_WINDOW_MS - 1000 });
    check('mismo visitante dentro de 30 min no suma', r.counted === false && r.views === 1, r);
    // 4. fuera de ventana
    [r] = await recordViews(db, [ev()], { now: T0 + VIEW_WINDOW_MS + 1000 });
    check('mismo visitante pasados 30 min suma', r.counted === true && r.views === 2, r);
    // 5. otro visitante
    [r] = await recordViews(db, [ev({ visitorHash: vB })], { now: T0 + VIEW_WINDOW_MS + 2000 });
    check('otro visitante suma', r.counted === true && r.views === 3, r);
    // 6. lote con dos eventos del mismo visitante (otro contenido)
    const other = `${run}-img2`;
    const [a, b] = await recordViews(db, [ev({ contentId: other }), ev({ contentId: other })], { now: T0 });
    check('lote: dos eventos del mismo visitante cuentan una vez', a.counted === true && b.counted === false && b.views === 1, [a, b]);

    // 7. semantica cruda de changes() dentro de db.batch (la suposicion clave)
    const raw = `${run}-raw`;
    const e7 = uuid();
    const ins = (id, content2) => db.prepare(SQL_INSERT_VIEW).bind(id, 'image', content2, vA, '2026-12-20 12:00:00', '2026-12-20 11:30:00');
    const res7 = await db.batch([ins(e7, raw), db.prepare('SELECT changes() AS c'), ins(e7, raw), db.prepare('SELECT changes() AS c')]);
    const c1 = res7[1].results?.[0]?.c, c2 = res7[3].results?.[0]?.c;
    check('changes() tras INSERT nuevo = 1 y tras INSERT ignorado = 0 (dentro de db.batch)', c1 === 1 && c2 === 0, { tras_insert: c1, tras_ignorado: c2 });
    check('meta.changes por sentencia es numerico (1 y 0)', res7[0].meta?.changes === 1 && res7[2].meta?.changes === 0, { m0: res7[0].meta?.changes, m2: res7[2].meta?.changes });

    // 8. atomicidad: si una sentencia falla, no queda nada del lote
    const atom = `${run}-atom`;
    let threw = false;
    try {
      await db.batch([ins(uuid(), atom), db.prepare('INSERT INTO __selftest_tabla_inexistente__ (x) VALUES (1)')]);
    } catch { threw = true; }
    check('atomicidad: lote con error hace rollback completo', threw && (await events(atom)) === 0, { threw, filas: await events(atom) });

    // 9. solicitudes simultaneas: 10 eventos distintos, mismo visitante y contenido
    const par = `${run}-par`;
    const outs = await Promise.all(Array.from({ length: 10 }, () => recordViews(db, [ev({ contentId: par })], { now: T0 })));
    const counted = outs.filter(([x]) => x.counted).length;
    check('10 solicitudes simultaneas del mismo visitante cuentan exactamente 1', counted === 1 && (await total(par)) === 1, { counted, views: await total(par) });
    // 10. 10 reintentos simultaneos del MISMO event_id
    const same = ev({ contentId: `${run}-par2` });
    const outs2 = await Promise.all(Array.from({ length: 10 }, () => recordViews(db, [same], { now: T0 })));
    check('10 reintentos simultaneos del mismo event_id cuentan exactamente 1', outs2.filter(([x]) => x.counted).length === 1 && (await total(`${run}-par2`)) === 1, outs2.map(([x]) => x.counted));

    // 11. contadores = eventos para todo lo creado en esta prueba
    // 'raw' se excluye a proposito: la prueba 7 inserta sin sentencia de contador para observar changes().
    const ids = [content, other, atom, par, `${run}-par2`];
    const mismatches = [];
    for (const id of ids) {
      const s = await total(id), n = await events(id);
      if (s !== n) mismatches.push({ id, stats: s, eventos: n });
    }
    check('contadores coinciden con eventos', mismatches.length === 0, mismatches);
  } catch (err) {
    check('la prueba terminó sin excepción inesperada', false, String(err && err.message || err));
  } finally {
    // limpieza: SOLO filas de esta ejecucion
    try {
      await db.batch([
        db.prepare("DELETE FROM parati_views WHERE image_id LIKE ?1").bind(`${run}%`),
        db.prepare("DELETE FROM content_stats WHERE content_id LIKE ?1").bind(`${run}%`),
      ]);
    } catch (err) {
      check('limpieza', false, String(err && err.message || err));
    }
  }
  const passed = results.every((x) => x.ok);
  return json({ run, passed, total: results.length, failed: results.filter((x) => !x.ok).length, results }, passed ? 200 : 500);
}
