// Datos de cuenta: guardados, Me gusta, historial y preferencias.
import { json, readJson, getSessionUser, accountActorHash, validImageId } from "../_account.js";

function cleanIds(value, max = 1000) {
  if (!Array.isArray(value) || value.length > max || value.some(id => !validImageId(id))) return null;
  return [...new Set(value)];
}

async function getAccountData(db, user) {
  const actor = await accountActorHash(user.id);
  const [saved, starred, history, preferences] = await Promise.all([
    db.prepare("SELECT image_id FROM parati_reactions WHERE visitor_hash = ? AND reaction = 'save' ORDER BY created_at DESC").bind(actor).all(),
    db.prepare("SELECT image_id FROM parati_reactions WHERE visitor_hash = ? AND reaction = 'star' ORDER BY created_at DESC").bind(actor).all(),
    db.prepare("SELECT image_id, viewed_at FROM yu_history WHERE user_id = ? ORDER BY viewed_at DESC LIMIT 100").bind(user.id).all(),
    db.prepare("SELECT preferences_json FROM yu_preferences WHERE user_id = ? LIMIT 1").bind(user.id).first()
  ]);
  let prefs = {};
  try {
    prefs = JSON.parse(preferences?.preferences_json || "{}");
    if (!prefs || typeof prefs !== "object" || Array.isArray(prefs)) prefs = {};
  } catch {}
  return {
    favorites: (saved.results || []).map(row => row.image_id),
    stars: (starred.results || []).map(row => row.image_id),
    history: (history.results || []).map(row => row.image_id),
    preferences: prefs
  };
}

function reactionStatements(db, ids, reaction, actor) {
  const statements = [];
  // Agrupar filas en una sola sentencia reduce el número de operaciones D1.
  for (let i = 0; i < ids.length; i += 200) {
    const chunk = ids.slice(i, i + 200);
    const values = chunk.map(() => "(?, ?, ?, CURRENT_TIMESTAMP)").join(", ");
    const params = chunk.flatMap(id => [id, reaction, actor]);
    statements.push(db.prepare(
      `INSERT INTO parati_reactions (image_id, reaction, visitor_hash, created_at)
       VALUES ${values}
       ON CONFLICT(image_id, reaction, visitor_hash) DO NOTHING`
    ).bind(...params));
  }
  return statements;
}

function historyStatements(db, ids, userId, now) {
  const statements = [];
  for (let i = 0; i < ids.length; i += 200) {
    const chunk = ids.slice(i, i + 200);
    const values = chunk.map(() => "(?, ?, ?)").join(", ");
    const params = chunk.flatMap((id, index) => [userId, id, now - i - index]);
    statements.push(db.prepare(
      `INSERT INTO yu_history (user_id, image_id, viewed_at)
       VALUES ${values}
       ON CONFLICT(user_id, image_id) DO UPDATE SET viewed_at = excluded.viewed_at`
    ).bind(...params));
  }
  return statements;
}

export async function onRequestGet({ request, env }) {
  const db = env.PARATI_DB;
  if (!db) return json({ error: "La base de datos aún no está configurada." }, 503);
  const user = await getSessionUser(request, db);
  if (!user) return json({ error: "Inicia sesión para ver tus datos." }, 401);
  try {
    return json({ data: await getAccountData(db, user) });
  } catch {
    return json({ error: "No se pudieron cargar los datos de la cuenta." }, 500);
  }
}

export async function onRequestPost({ request, env }) {
  const db = env.PARATI_DB;
  if (!db) return json({ error: "La base de datos aún no está configurada." }, 503);
  const origin = request.headers.get("Origin");
  if (!origin || origin !== new URL(request.url).origin) return json({ error: "Solicitud no permitida." }, 403);
  const user = await getSessionUser(request, db);
  if (!user) return json({ error: "Inicia sesión para sincronizar tus datos." }, 401);
  const body = await readJson(request);
  if (!body) return json({ error: "Datos no válidos." }, 400);

  const favorites = cleanIds(body.favorites);
  const stars = cleanIds(body.stars);
  const history = cleanIds(body.history, 100);
  const preferences = body.preferences && typeof body.preferences === "object" && !Array.isArray(body.preferences)
    ? body.preferences : {};
  if (!favorites || !stars || !history || JSON.stringify(preferences).length > 5000) {
    return json({ error: "La colección enviada no es válida o es demasiado grande." }, 400);
  }

  try {
    const actor = await accountActorHash(user.id);
    const now = Math.floor(Date.now() / 1000);
    // Una sola operación D1 batch: borrados, inserciones y preferencias se confirman
    // juntos. Si falla cualquier sentencia, D1 revierte el lote y no deja datos a medias.
    const statements = [
      db.prepare("DELETE FROM parati_reactions WHERE visitor_hash = ? AND reaction = 'save'").bind(actor),
      db.prepare("DELETE FROM parati_reactions WHERE visitor_hash = ? AND reaction = 'star'").bind(actor),
      ...reactionStatements(db, favorites, "save", actor),
      ...reactionStatements(db, stars, "star", actor),
      ...historyStatements(db, history, user.id, now),
      db.prepare(
        "DELETE FROM yu_history WHERE user_id = ? AND image_id NOT IN (SELECT image_id FROM yu_history WHERE user_id = ? ORDER BY viewed_at DESC LIMIT 100)"
      ).bind(user.id, user.id),
      db.prepare(
        "INSERT INTO yu_preferences (user_id, preferences_json, updated_at) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET preferences_json = excluded.preferences_json, updated_at = excluded.updated_at"
      ).bind(user.id, JSON.stringify(preferences), now)
    ];
    await db.batch(statements);
    return json({ ok: true });
  } catch {
    return json({ error: "No se pudieron sincronizar los datos." }, 500);
  }
}
