// functions/_lib/parati-views-handler.js
// Capa de integracion con /api/parati-stats: TODA la logica de la accion "view" y de las lecturas
// de contadores vive aqui, para que functions/api/parati-stats.js solo necesite llamar a estas dos
// funciones sin tocar estrellas, guardados ni la identidad de cuenta.
import { normalizeView, recordViews, resolveVisitorHash, getViewCounts } from './views.js';

// body: JSON de la peticion POST (action = "view"). actorHash: resultado de accountActorHash()
// si hay sesion (tiene prioridad, igual que hoy); si no, se calcula del visitorId que envia el navegador.
// Devuelve { status, body } para que el endpoint lo envuelva con SU helper de respuesta JSON.
export async function handleViewAction({ db, body, actorHash = null, now = Date.now(), allowLegacyEventId = true }) {
  if (!db) return { status: 503, body: { ok: false, error: 'unavailable' } };
  const input = body && typeof body === 'object' ? body : {};
  const visitorHash = await resolveVisitorHash({ visitorId: input.visitorId ?? input.visitor_id, actorHash });
  if (!visitorHash) return { status: 400, body: { ok: false, error: 'invalid_visitor' } };
  const parsed = normalizeView(input, { visitorHash, allowLegacyEventId });
  if (!parsed.ok) return { status: 400, body: { ok: false, error: parsed.error } };
  try {
    const [r] = await recordViews(db, [parsed.value], { now });
    // Campos nuevos solo ADITIVOS: un cliente antiguo que ignore counted/views sigue funcionando.
    return { status: 200, body: { ok: true, counted: r.counted, views: r.views, eventId: r.eventId } };
  } catch {
    return { status: 503, body: { ok: false, error: 'unavailable' } }; // el cliente reintenta con el mismo eventId
  }
}

// Para el GET: devuelve Map(imageId -> views). Si las tablas aun no existen (migracion sin aplicar)
// o D1 falla, devuelve un Map vacio y el GET sigue respondiendo con views = 0 como hasta ahora.
export async function loadViewCounts(db, imageIds, contentType = 'image') {
  if (!db || !imageIds || !imageIds.length) return new Map();
  try {
    return await getViewCounts(db, contentType, imageIds);
  } catch {
    return new Map();
  }
}
