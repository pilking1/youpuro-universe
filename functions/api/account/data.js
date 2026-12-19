import {
  database, json, readJson, checkOrigin, getSession, accountActorHash, hashHex,
  validImageId
} from "../_account.js";

function cleanIds(value, max = 1000) {
  if (!Array.isArray(value) || value.length > max || value.some(id => !validImageId(id))) return null;
  return [...new Set(value)];
}

async function getAccountData(db, user) {
  const actor = await accountActorHash(user.id);
  const [saved, starred, history, preferences] = await Promise.all([
    db.prepare("SELECT image_id FROM parati_reactions WHERE visitor_hash = ? AND reaction = 'save' ORDER BY created_at DESC")
      .bind(actor).all(),
    db.prepare("SELECT image_id FROM parati_reactions WHERE visitor_hash = ? AND reaction = 'star' ORDER BY created_at DESC")
      .bind(actor).all(),
    db.prepare("SELECT image_id, viewed_at FROM yu_history WHERE user_id = ? ORDER BY viewed_at DESC LIMIT 100")
      .bind(user.id).all(),
    db.prepare("SELECT preferences_json FROM yu_preferences WHERE user_id = ? LIMIT 1")
      .bind(user.id).first()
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

async function runInBatches(db, statements, size = 50) {
  for (let index = 0; index < statements.length; index += size) {
    await db.batch(statements.slice(index, index + size));
  }
}

export async function onRequestGet(context) {
  const db = database(context);
  if (!db) return json({ error: "La base de datos aún no está configurada." }, 503);
  const user = await getSession(context);
  if (!user) return json({ error: "Inicia sesión para ver tus datos." }, 401);
  try {
    return json({ data: await getAccountData(db, user) });
  } catch {
    return json({ error: "No se pudieron cargar los datos de la cuenta." }, 500);
  }
}

export async function onRequestPost(context) {
  const db = database(context);
  if (!db) return json({ error: "La base de datos aún no está configurada." }, 503);
  if (!checkOrigin(context.request)) return json({ error: "Solicitud no permitida." }, 403);
  const user = await getSession(context);
  if (!user) return json({ error: "Inicia sesión para sincronizar tus datos." }, 401);
  const body = await readJson(context.request);
  if (!body) return json({ error: "Datos no válidos." }, 400);
  const favorites = cleanIds(body.favorites);
  const stars = cleanIds(body.stars);
  const history = cleanIds(body.history, 100);
  const preferences = body.preferences && typeof body.preferences === "object" &&
    !Array.isArray(body.preferences) ? body.preferences : {};
  const visitorId = typeof body.visitorId === "string" && /^[a-f0-9-]{36}$/i.test(body.visitorId)
    ? body.visitorId : "";
  if (!favorites || !stars || !history || JSON.stringify(preferences).length > 5000) {
    return json({ error: "La colección enviada no es válida o es demasiado grande." }, 400);
  }
  try {
    const actor = await accountActorHash(user.id);
    const now = Math.floor(Date.now() / 1000);
    const statements = [
      db.prepare("DELETE FROM parati_reactions WHERE visitor_hash = ? AND reaction = 'save'").bind(actor),
      db.prepare("DELETE FROM parati_reactions WHERE visitor_hash = ? AND reaction = 'star'").bind(actor)
    ];
    if (visitorId) {
      const anonymousActor = await hashHex("youpuro-visitor:" + visitorId);
      if (anonymousActor !== actor) {
        statements.push(db.prepare(
          "INSERT INTO parati_reactions (image_id, reaction, visitor_hash, created_at) " +
          "SELECT image_id, reaction, ?, created_at FROM parati_reactions WHERE visitor_hash = ? " +
          "ON CONFLICT(image_id, reaction, visitor_hash) DO NOTHING"
        ).bind(actor, anonymousActor));
        statements.push(db.prepare("DELETE FROM parati_reactions WHERE visitor_hash = ?").bind(anonymousActor));
      }
    }
    for (const id of favorites) {
      statements.push(db.prepare(
        "INSERT INTO parati_reactions (image_id, reaction, visitor_hash, created_at) VALUES (?, 'save', ?, CURRENT_TIMESTAMP) " +
        "ON CONFLICT(image_id, reaction, visitor_hash) DO NOTHING"
      ).bind(id, actor));
    }
    for (const id of stars) {
      statements.push(db.prepare(
        "INSERT INTO parati_reactions (image_id, reaction, visitor_hash, created_at) VALUES (?, 'star', ?, CURRENT_TIMESTAMP) " +
        "ON CONFLICT(image_id, reaction, visitor_hash) DO NOTHING"
      ).bind(id, actor));
    }
    await runInBatches(db, statements);
    const historyStatements = history.map((id, index) => db.prepare(
      "INSERT INTO yu_history (user_id, image_id, viewed_at) VALUES (?, ?, ?) " +
      "ON CONFLICT(user_id, image_id) DO UPDATE SET viewed_at = excluded.viewed_at"
    ).bind(user.id, id, now - index));
    await runInBatches(db, historyStatements);
    await db.prepare(
      "DELETE FROM yu_history WHERE user_id = ? AND image_id NOT IN " +
      "(SELECT image_id FROM yu_history WHERE user_id = ? ORDER BY viewed_at DESC LIMIT 100)"
    ).bind(user.id, user.id).run();
    await db.prepare(
      "INSERT INTO yu_preferences (user_id, preferences_json, updated_at) VALUES (?, ?, ?) " +
      "ON CONFLICT(user_id) DO UPDATE SET preferences_json = excluded.preferences_json, updated_at = excluded.updated_at"
    ).bind(user.id, JSON.stringify(preferences), now).run();
    return json({ ok: true });
  } catch {
    return json({ error: "No se pudieron sincronizar los datos." }, 500);
  }
}
