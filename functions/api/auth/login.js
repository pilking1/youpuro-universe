// Inicio de sesión: valida usuario/contraseña y crea una sesión nueva.
import {
  database, json, readJson, checkOrigin, validUsername,
  normalizeUsername, verifyPassword, consumeRateLimit,
  createSession, publicUser
} from "../_account.js";

export async function onRequestPost(context) {
  const db = database(context);
  if (!db) return json({ error: "Servicio no disponible", code: "err_db" }, 500);
  if (!checkOrigin(context.request)) return json({ error: "Solicitud no permitida" }, 403);

  const body = await readJson(context.request);
  if (!body || !validUsername(body.username) ||
      typeof body.password !== "string" || body.password.length < 1 || body.password.length > 128) {
    return json({ error: "Usuario o contraseña incorrectos", code: "err_credentials" }, 400);
  }

  const username = normalizeUsername(body.username);
  try {
    if (!await consumeRateLimit(db, context.request, "login", username, 8)) {
      return json({ error: "Demasiados intentos. Espera 15 minutos.", code: "err_rate_limit" }, 429);
    }
  } catch {
    return json({ error: "No se pudo comprobar el límite de intentos.", code: "err_rate_limit_db" }, 500);
  }

  let user;
  let matches = false;
  try {
    user = await db.prepare(
      "SELECT id, username, password_hash FROM yu_accounts WHERE username = ? LIMIT 1"
    ).bind(username).first();
    matches = !!user && await verifyPassword(body.password, user.password_hash);
  } catch {
    return json({ error: "No se pudo consultar la cuenta.", code: "err_lookup" }, 500);
  }
  if (!matches) return json({ error: "Nombre de usuario o contraseña incorrectos", code: "err_credentials" }, 401);

  try {
    const cookie = await createSession(db, user.id);
    return json({ user: publicUser(user) }, 200, { "Set-Cookie": cookie });
  } catch {
    return json({ error: "No se pudo iniciar la sesión.", code: "err_session" }, 500);
  }
}
