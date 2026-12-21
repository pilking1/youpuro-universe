// Registro: solo nombre de usuario y contraseña.
import {
  database, json, readJson, checkOrigin, validUsername, validPassword,
  normalizeUsername, normalizeUsernameKey, isReservedUsername,
  hashPassword, consumeRateLimit, createSession, publicUser
} from "../_account.js";

const RESERVED_MESSAGE = "Ese nombre no está disponible, el usuario está ocupado";

export async function onRequestPost(context) {
  const db = database(context);
  if (!db) return json({ error: "Servicio no disponible", code: "err_db" }, 500);
  if (!checkOrigin(context.request)) return json({ error: "Solicitud no permitida" }, 403);

  const body = await readJson(context.request);
  if (!body || !validUsername(body.username) || !validPassword(body.password)) {
    return json({ error: "Usuario o contraseña no válidos. Usa 3–24 caracteres para el usuario y al menos 8 para la contraseña.", code: "err_input" }, 400);
  }

  const username = normalizeUsername(body.username);
  const usernameNormalized = normalizeUsernameKey(username);

  try {
    if (!await consumeRateLimit(db, context.request, "register", username, 5)) {
      return json({ error: "Demasiados intentos. Espera 15 minutos.", code: "err_rate_limit" }, 429);
    }
  } catch {
    return json({ error: "No se pudo comprobar el límite de intentos.", code: "err_rate_limit_db" }, 500);
  }

  try {
    if (await isReservedUsername(db, username)) {
      return json({ error: RESERVED_MESSAGE, code: "err_username_taken" }, 409);
    }
  } catch {
    return json({ error: "No se pudo comprobar el nombre.", code: "err_reserved_check" }, 500);
  }

  const id = crypto.randomUUID();
  let passwordHash;
  try {
    passwordHash = await hashPassword(body.password);
  } catch {
    return json({ error: "No se pudo proteger la contraseña.", code: "err_password_hash" }, 500);
  }

  // Todos los valores del INSERT se definen aquí; no se pasa undefined a D1.
  const createdAt = Math.floor(Date.now() / 1000);
  try {
    await db.prepare(
      "INSERT INTO yu_accounts (id, username, username_normalized, password_hash, recovery_hash, created_at, security_question_1, security_answer_hash_1, security_question_2, security_answer_hash_2) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
    ).bind(
      id, username, usernameNormalized, passwordHash, "", createdAt, null, null, null, null
    ).run();
  } catch (error) {
    const message = String(error?.message || "");
    if (/UNIQUE constraint failed: yu_accounts\.(username|username_normalized)/i.test(message)) {
      return json({ error: RESERVED_MESSAGE, code: "err_username_taken" }, 409);
    }
    return json({ error: "No se pudo guardar la cuenta.", code: "err_insert" }, 500);
  }

  let cookie;
  try {
    cookie = await createSession(db, id);
  } catch {
    // La cuenta ya quedó creada; el usuario puede iniciar sesión normalmente.
    return json({ error: "La cuenta se creó, pero no se pudo iniciar la sesión. Intenta entrar.", code: "err_session" }, 500);
  }

  return json({ user: publicUser({ id, username }) }, 201, { "Set-Cookie": cookie });
}
