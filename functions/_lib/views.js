// functions/_lib/views.js
// Modulo COMPARTIDO de visitas (Fase 1). Lo usan hoy la Pages Function /api/parati-stats y,
// en la Fase 2, el Worker/Durable Object. Un unico SQL para todos los caminos: no puede haber
// escrituras inconsistentes entre el fallback HTTP y el Durable Object (gana el primer INSERT).

export const VIEW_WINDOW_MS = 30 * 60 * 1000; // ventana de deduplicacion aprobada
export const MAX_EVENTS_PER_CALL = 25;
export const CONTENT_TYPES = Object.freeze(['image', 'video', 'post', 'character', 'page']);
export const VISITOR_PREFIX = 'youpuro-visitor:'; // mismo prefijo que el sistema actual

const HEX64 = /^[0-9a-f]{64}$/i;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CONTENT_ID = /^[A-Za-z0-9._:-]{1,120}$/;
const VISITOR_ID = /^[A-Za-z0-9_-]{8,100}$/; // crypto.randomUUID() cumple (UUID con guiones)

// Formato identico a CURRENT_TIMESTAMP de SQLite: 'YYYY-MM-DD HH:MM:SS' (UTC).
export function toSqlTime(ms) {
  return new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
}

export function isLiveEnabled(env) {
  return String(env && env.LIVE_ENABLED).toLowerCase() === 'true';
}

// ---- Identidad del visitante -------------------------------------------------------------
// El navegador envia SOLO su visitorId (el UUID de localStorage 'yu-parati-visitor'); el
// SERVIDOR calcula el hash. Nunca se acepta un hash enviado por el cliente.
// Si functions/api/parati-stats.js ya tiene su propia funcion de hash, USAR ESA y pasar su
// resultado a normalizeView({ visitorHash }): este helper replica el esquema descrito
// (SHA-256 hex minuscula de "youpuro-visitor:" + visitorId) y se verifica en las pruebas.
export async function hashVisitorId(visitorId) {
  const data = new TextEncoder().encode(VISITOR_PREFIX + visitorId);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// actorHash: resultado de accountActorHash() cuando hay sesion (tiene prioridad, como hoy).
export async function resolveVisitorHash({ visitorId, actorHash } = {}) {
  if (actorHash != null) return HEX64.test(String(actorHash)) ? String(actorHash).toLowerCase() : null;
  if (typeof visitorId !== 'string' || !VISITOR_ID.test(visitorId)) return null;
  return hashVisitorId(visitorId);
}

// ---- Validacion de la solicitud ----------------------------------------------------------
const pick = (o, ...names) => {
  for (const n of names) if (o[n] != null) return o[n];
  return undefined;
};

// Acepta camelCase (estilo actual: imageId, visitorId...) y snake_case.
// allowLegacyEventId: clientes con cache antigua no envian eventId; el servidor genera uno y la
// ventana de 30 min sigue protegiendo. Cambiar a false cuando esa cache haya expirado.
export function normalizeView(input, { visitorHash, allowLegacyEventId = true, randomUUID = () => crypto.randomUUID() } = {}) {
  const v = input && typeof input === 'object' ? input : {};
  const contentType = String(pick(v, 'contentType', 'content_type') ?? 'image');
  const contentId = String(pick(v, 'contentId', 'content_id', 'imageId', 'image_id') ?? '');
  let eventId = String(pick(v, 'eventId', 'event_id') ?? '').trim();
  let legacy = false;

  if (!CONTENT_TYPES.includes(contentType)) return { ok: false, error: 'invalid_content_type' };
  if (!CONTENT_ID.test(contentId)) return { ok: false, error: 'invalid_content_id' };
  if (!HEX64.test(String(visitorHash || ''))) return { ok: false, error: 'invalid_visitor' };
  if (!eventId) {
    if (!allowLegacyEventId) return { ok: false, error: 'missing_event_id' };
    eventId = randomUUID();
    legacy = true;
  } else if (!UUID.test(eventId)) {
    return { ok: false, error: 'invalid_event_id' };
  }
  return { ok: true, value: { eventId: eventId.toLowerCase(), contentType, contentId, visitorHash: String(visitorHash).toLowerCase(), legacy } };
}

// ---- SQL ---------------------------------------------------------------------------------
// 1) Inserta SOLO si (a) el event_id no existe y (b) el mismo visitante no vio ese contenido en los
//    ultimos 30 min. Si no inserta, changes() = 0.
export const SQL_INSERT_VIEW = `
INSERT INTO parati_views (event_id, content_type, image_id, visitor_hash, created_at)
SELECT ?1, ?2, ?3, ?4, ?5
WHERE NOT EXISTS (
  SELECT 1 FROM parati_views
  WHERE content_type = ?2 AND image_id = ?3 AND visitor_hash = ?4 AND created_at > ?6
)
ON CONFLICT (event_id) DO NOTHING`;

// 2) Suma al contador SOLO si el INSERT inmediatamente anterior (mismo batch) inserto una fila.
//    PENDIENTE DE VERIFICAR EN D1 REAL (changes() dentro de db.batch): ver functions/api/live-selftest.js.
export const SQL_COUNT_VIEW = `
INSERT INTO content_stats (content_type, content_id, views, updated_at)
SELECT ?1, ?2, 1, ?3
WHERE changes() = 1
ON CONFLICT (content_type, content_id)
DO UPDATE SET views = views + 1, updated_at = excluded.updated_at`;

export const SQL_SELECT_VIEWS = `SELECT views FROM content_stats WHERE content_type = ?1 AND content_id = ?2`;

// counterMode:
//   'changes' (por defecto): el contador lo suma la sentencia SQL_COUNT_VIEW del mismo lote.
//   'trigger' (plan B, solo si la prueba en D1 demuestra que changes() no sirve): el contador lo
//             suma el trigger de migrations-alt/0005_content_stats_trigger.sql.
// Todo el lote es UNA transaccion (db.batch). La respuesta solo existe si D1 confirmo la escritura.
export async function recordViews(db, views, { now = Date.now(), counterMode = 'changes' } = {}) {
  if (!views.length) return [];
  if (views.length > MAX_EVENTS_PER_CALL) throw new RangeError('too_many_events');
  if (counterMode !== 'changes' && counterMode !== 'trigger') throw new RangeError('invalid_counter_mode');

  const createdAt = toSqlTime(now);
  const cutoff = toSqlTime(now - VIEW_WINDOW_MS);
  const stride = counterMode === 'changes' ? 2 : 1;
  const stmts = [];
  for (const v of views) {
    stmts.push(db.prepare(SQL_INSERT_VIEW).bind(v.eventId, v.contentType, v.contentId, v.visitorHash, createdAt, cutoff));
    if (counterMode === 'changes') stmts.push(db.prepare(SQL_COUNT_VIEW).bind(v.contentType, v.contentId, createdAt));
  }
  const keys = [...new Set(views.map((v) => `${v.contentType}\u0000${v.contentId}`))];
  for (const k of keys) {
    const [t, id] = k.split('\u0000');
    stmts.push(db.prepare(SQL_SELECT_VIEWS).bind(t, id));
  }

  const res = await db.batch(stmts);
  const totals = new Map();
  keys.forEach((k, j) => {
    const row = res[views.length * stride + j].results?.[0];
    totals.set(k, row ? Number(row.views) : 0);
  });
  return views.map((v, i) => ({
    eventId: v.eventId,
    contentType: v.contentType,
    contentId: v.contentId,
    counted: Number(res[i * stride].meta?.changes) === 1,
    views: totals.get(`${v.contentType}\u0000${v.contentId}`),
  }));
}

// Lectura barata para GET /api/parati-stats: por clave primaria, 90 ids por consulta (D1 admite 100 parametros).
export async function getViewCounts(db, contentType, contentIds) {
  const out = new Map();
  const ids = [...new Set(contentIds)].map(String).filter((id) => CONTENT_ID.test(id));
  for (let i = 0; i < ids.length; i += 90) {
    const chunk = ids.slice(i, i + 90);
    const placeholders = chunk.map((_, j) => `?${j + 2}`).join(',');
    const { results } = await db
      .prepare(`SELECT content_id, views FROM content_stats WHERE content_type = ?1 AND content_id IN (${placeholders})`)
      .bind(contentType, ...chunk)
      .all();
    for (const r of results || []) out.set(r.content_id, Number(r.views));
  }
  return out;
}
