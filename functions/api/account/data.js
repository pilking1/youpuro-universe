// Datos de cuenta: guardados, Me gusta, historial y preferencias.
import { json, readJson, getSessionUser, accountActorHash, validImageId } from "../_account.js";
import { interactionsDb, interactionsFrozen, FROZEN_CODE, FROZEN_MESSAGE } from "../../_lib/interactions.js";
import { getAccountAccess } from "../_permissions.js";

function cleanIds(value, max = 1000) {
  if (!Array.isArray(value) || value.length > max || value.some(id => !validImageId(id))) return null;
  return [...new Set(value)];
}

async function getAccountData(db, reactions, user) {
  const actor = await accountActorHash(user.id);
  const [saved, starred, history, preferences] = await Promise.all([
    reactions.prepare("SELECT image_id FROM parati_reactions WHERE visitor_hash = ? AND reaction = 'save' ORDER BY created_at DESC").bind(actor).all(),
    reactions.prepare("SELECT image_id FROM parati_reactions WHERE visitor_hash = ? AND reaction = 'star' ORDER BY created_at DESC").bind(actor).all(),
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

async function activeUser(request, db) {
  const user = await getSessionUser(request, db);
  if (!user) return { error: json({ error: "Inicia sesión para continuar.", code: "auth_required" }, 401) };
  const access = await getAccountAccess(db, user.id);
  if (access.isBanned) return {
    error: json({
      error: "La cuenta está suspendida.",
      code: "account_suspended",
      suspension: access.activeBan,
    }, 403)
  };
  return { user };
}

export async function onRequestGet({ request, env }) {
  const db = env.PARATI_DB;
  if (!db) return json({ error: "La base de datos aún no está configurada." }, 503);
  try {
    const result = await activeUser(request, db);
    if (result.error) return result.error;
    return json({ data: await getAccountData(db, interactionsDb(env), result.user) });
  } catch { return json({ error: "No se pudieron cargar los datos de la cuenta." }, 500); }
}

export async function onRequestPost({ request, env }) {
  const db = env.PARATI_DB;
  if (!db) return json({ error: "La base de datos aún no está configurada." }, 503);
  const origin = request.headers.get("Origin");
  if (!origin || origin !== new URL(request.url).origin) return json({ error: "Solicitud no permitida." }, 403);
  let result;
  try { result = await activeUser(request, db); }
  catch { return json({ error: "No se pudo verificar el estado de la cuenta." }, 500); }
  if (result.error) return result.error;

  if (interactionsFrozen(env)) return json({ error: FROZEN_MESSAGE, code: FROZEN_CODE }, 503);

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
    const user = result.user;
    const actor = await accountActorHash(user.id);
    const now = Math.floor(Date.now() / 1000);
    const reactions = interactionsDb(env);
    // Se borra solo lo que ya no está en la lista y se inserta lo que falta:
    // las reacciones que se conservan mantienen su created_at original.
    const reactionStatements = (ids, reaction) => {
      const statements = [reactions.prepare(
        "DELETE FROM parati_reactions WHERE visitor_hash = ? AND reaction = ? AND image_id NOT IN (SELECT value FROM json_each(?))"
      ).bind(actor, reaction, JSON.stringify(ids))];
      for (let i = 0; i < ids.length; i += 30) {
        const chunk = ids.slice(i, i + 30);
        const values = chunk.map(() => "(?, ?, ?, CURRENT_TIMESTAMP)").join(", ");
        const params = chunk.flatMap(id => [id, reaction, actor]);
        statements.push(reactions.prepare(
          `INSERT INTO parati_reactions (image_id, reaction, visitor_hash, created_at)
           VALUES ${values}
           ON CONFLICT(image_id, reaction, visitor_hash) DO NOTHING`
        ).bind(...params));
      }
      return statements;
    };
    const historyStatements = [];
    for (let i = 0; i < history.length; i += 30) {
      const chunk = history.slice(i, i + 30);
      const values = chunk.map(() => "(?, ?, ?)").join(", ");
      const params = chunk.flatMap((id, index) => [user.id, id, now - i - index]);
      historyStatements.push(db.prepare(
        `INSERT INTO yu_history (user_id, image_id, viewed_at)
         VALUES ${values}
         ON CONFLICT(user_id, image_id) DO UPDATE SET viewed_at = excluded.viewed_at`
      ).bind(...params));
    }
    const statements = [
      ...historyStatements,
      db.prepare("DELETE FROM yu_history WHERE user_id = ? AND image_id NOT IN (SELECT image_id FROM yu_history WHERE user_id = ? ORDER BY viewed_at DESC LIMIT 100)").bind(user.id, user.id),
      db.prepare("INSERT INTO yu_preferences (user_id, preferences_json, updated_at) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET preferences_json = excluded.preferences_json, updated_at = excluded.updated_at")
        .bind(user.id, JSON.stringify(preferences), now)
    ];
    const synced = [...reactionStatements(favorites, "save"), ...reactionStatements(stars, "star")];
    if (reactions === db) {
      await db.batch([...synced, ...statements]);
    } else {
      // Mantén primero historial/preferencias en D1; una pausa/solo-lectura de
      // reacciones no debe impedir guardar esas categorías independientes.
      await db.batch(statements);
      // Dos bases: los lotes son atómicos e idempotentes; repetir corrige
      // cualquier fallo parcial entre D1 y el almacén de reacciones.
      await reactions.batch(synced);
    }
    return json({ ok: true });
  } catch { return json({ error: "No se pudieron sincronizar los datos." }, 500); }
}
