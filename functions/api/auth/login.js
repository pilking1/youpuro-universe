import {
  database, json, readJson, checkOrigin, validUsername,
  normalizeUsername, verifyPassword, consumeRateLimit,
  createSession, publicUser
} from "../_account.js";

export async function onRequestPost(context) {
  const db = database(context);
  if (!db) return json({ error: "La base de datos aún no está configurada." }, 503);
  if (!checkOrigin(context.request)) return json({ error: "Solicitud no permitida." }, 403);
  const body = await readJson(context.request);
  if (!body || !validUsername(body.username) || typeof body.password !== "string" || body.password.length > 128) {
    return json({ error: "Nombre de usuario o contraseña incorrectos." }, 400);
  }
  if (!await consumeRateLimit(db, context.request, "login", body.username, 8)) {
    return json({ error: "Demasiados intentos. Espera 15 minutos." }, 429);
  }
  const username = normalizeUsername(body.username);
  const user = await db.prepare(
    "SELECT id, username, password_hash FROM yu_accounts WHERE username = ? LIMIT 1"
  ).bind(username).first();
  if (!user || !await verifyPassword(body.password, user.password_hash)) {
    return json({ error: "Nombre de usuario o contraseña incorrectos." }, 401);
  }
  const cookie = await createSession(db, user.id);
  return json({ user: publicUser(user) }, 200, { "Set-Cookie": cookie });
}
