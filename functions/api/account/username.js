import {
  database, json, readJson, checkOrigin, getSession, validUsername,
  normalizeUsername, normalizeUsernameKey, isReservedUsername
} from "../_account.js";

export async function onRequestPost(context) {
  const db = database(context);
  if (!db) return json({ error: "La base de datos aún no está configurada." }, 503);
  if (!checkOrigin(context.request)) return json({ error: "Solicitud no permitida." }, 403);
  const user = await getSession(context);
  if (!user) return json({ error: "Inicia sesión para cambiar tu nombre." }, 401);
  const body = await readJson(context.request);
  if (!body || !validUsername(body.username)) {
    return json({ error: "El nombre debe tener entre 3 y 20 caracteres: letras, números o guion bajo." }, 400);
  }
  const username = normalizeUsername(body.username);
  const usernameNormalized = normalizeUsernameKey(body.username);
  try {
    if (await isReservedUsername(db, username)) {
      return json({ error: "Ese nombre no está disponible, el usuario está ocupado" }, 409);
    }
    await db.prepare(
      "UPDATE yu_accounts SET username = ?, username_normalized = ? WHERE id = ?"
    ).bind(username, usernameNormalized, user.id).run();
    return json({ user: { id: user.id, username } });
  } catch {
    return json({ error: "Ese nombre no está disponible, el usuario está ocupado" }, 409);
  }
}
