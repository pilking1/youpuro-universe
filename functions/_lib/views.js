// Shared view-event logic for the existing parati_views table.
export const VIEW_WINDOW_MS = 30 * 60 * 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CONTENT_ID = /^[A-Za-z0-9_-]{1,180}$/;

export function normalizeView(body, visitorHash) {
  const eventId = String(body?.eventId ?? body?.event_id ?? "").trim();
  const contentType = String(body?.contentType ?? body?.content_type ?? "image");
  const imageId = String(body?.imageId ?? body?.image_id ?? body?.contentId ?? "");
  if (!UUID.test(eventId)) return { ok: false, error: "invalid_event_id" };
  if (contentType !== "image") return { ok: false, error: "invalid_content_type" };
  if (!CONTENT_ID.test(imageId)) return { ok: false, error: "invalid_image_id" };
  if (!/^[a-f0-9]{64}$/i.test(String(visitorHash || ""))) return { ok: false, error: "invalid_visitor" };
  return { ok: true, value: { eventId: eventId.toLowerCase(), contentType, imageId, visitorHash } };
}

export async function recordView(db, view, now = Date.now()) {
  const createdAt = new Date(now).toISOString().slice(0, 19).replace("T", " ");
  const cutoff = new Date(now - VIEW_WINDOW_MS).toISOString().slice(0, 19).replace("T", " ");
  const result = await db.prepare(
    "INSERT INTO parati_views (event_id, content_type, image_id, visitor_hash, created_at) " +
    "SELECT ?, ?, ?, ?, ? WHERE NOT EXISTS (" +
    "SELECT 1 FROM parati_views WHERE content_type = ? AND image_id = ? " +
    "AND visitor_hash = ? AND created_at > ?) ON CONFLICT(event_id) DO NOTHING"
  ).bind(view.eventId, view.contentType, view.imageId, view.visitorHash, createdAt,
    view.contentType, view.imageId, view.visitorHash, cutoff).run();
  const counted = Number(result?.meta?.changes || 0) === 1;
  const row = await db.prepare(
    "SELECT COUNT(*) AS total FROM parati_views WHERE content_type = ? AND image_id = ?"
  ).bind(view.contentType, view.imageId).first();
  return { counted, views: Number(row?.total || 0) };
}

export async function getViewCounts(db, imageIds) {
  const out = new Map(imageIds.map(id => [id, 0]));
  if (!imageIds.length) return out;
  const placeholders = imageIds.map(() => "?").join(",");
  const result = await db.prepare(
    "SELECT image_id, COUNT(*) AS total FROM parati_views " +
    "WHERE content_type = 'image' AND image_id IN (" + placeholders + ") GROUP BY image_id"
  ).bind(...imageIds).all();
  for (const row of result.results || []) out.set(row.image_id, Number(row.total || 0));
  return out;
}
