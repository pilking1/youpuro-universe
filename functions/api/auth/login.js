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
  try {
    if (!await consumeRateLimit(db, context.request, "login", body.username, 8)) {
      return json({ error: "Demasiados intentos. Espera 15 minutos." }, 429);
    }
  } catch {
    return json({ error: "No se pudo comprobar el límite de intentos de inicio de sesión.", code: "login_rate_limit_failed" }, 503);
  }
  const username = normalizeUsername(body.username);
  let user;
  let passwordMatches = false;
  try {
    user = await db.prepare(
      "SELECT id, username, password_hash FROM yu_accounts WHERE username = ? LIMIT 1"
    ).bind(username).first();
    passwordMatches = !!user && await verifyPassword(body.password, user.password_hash);
  } catch {
    return json({ error: "No se pudo consultar o verificar la cuenta.", code: "login_lookup_failed" }, 500);
  }
  if (!passwordMatches) {
    return json({ error: "Nombre de usuario o contraseña incorrectos." }, 401);
  }
  let cookie;
  try {
    cookie = await createSession(db, user.id);
  } catch {
    return json({ error: "La contraseña es correcta, pero no se pudo crear la sesión.", code: "login_session_failed" }, 500);
  }
  return json({ user: publicUser(user) }, 200, { "Set-Cookie": cookie });
}
