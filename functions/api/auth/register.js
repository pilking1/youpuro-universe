import {
  database, json, readJson, checkOrigin, validUsername, validPassword,
  normalizeUsername, normalizeUsernameKey, isReservedUsername, hashPassword,
  consumeRateLimit, createSession, publicUser
} from "../_account.js";

export async function onRequestPost(context) {
  const db = database(context);
  if (!db) return json({ error: "La base de datos aún no está configurada." }, 503);
  if (!checkOrigin(context.request)) return json({ error: "Solicitud no permitida." }, 403);
  const body = await readJson(context.request);
  if (!body) return json({ error: "Datos no válidos." }, 400);
  const { username, password } = body;
  if (!validUsername(username)) {
    return json({ error: "El nombre debe tener entre 3 y 20 caracteres: letras, números o guion bajo." }, 400);
  }
  const normalizedKey = normalizeUsernameKey(username);
  try {
    if (await isReservedUsername(db, username)) return json({ error: "Ese nombre no está disponible, el usuario está ocupado" }, 409);
  } catch {
    return json({ error: "No se pudo comprobar el nombre de usuario." }, 503);
  }
  if (!validPassword(password)) {
    return json({ error: "La contraseña debe tener entre 10 y 128 caracteres." }, 400);
  }
  try {
    if (!await consumeRateLimit(db, context.request, "register", username, 5)) {
      return json({ error: "Demasiados intentos. Espera 15 minutos." }, 429);
    }
  } catch {
    return json({ error: "No se pudo comprobar el límite de intentos de registro.", code: "registro_limite_fallido" }, 503);
  }
  const normalized = normalizeUsername(username);
  try {
    const id = crypto.randomUUID();
    const passwordHash = await hashPassword(password);
    await db.prepare(
      "INSERT INTO yu_accounts (id, username, username_normalized, password_hash, recovery_hash, created_at, security_question_1, security_answer_hash_1, security_question_2, security_answer_hash_2) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
    ).bind(id, normalized, normalizedKey, passwordHash, "", Math.floor(Date.now() / 1000), null, null, null, null).run();
    const cookie = await createSession(db, id);
    return json({ user: publicUser({ id, username: normalized }) }, 201, { "Set-Cookie": cookie });
  } catch (error) {
    const message = String(error?.message || error || "");
    if (/UNIQUE constraint failed: yu_accounts\.(username|username_normalized)/i.test(message)) {
      return json({ error: "Ese nombre de usuario ya está ocupado.", code: "username_taken" }, 409);
    }
    return json({ error: "No se pudo completar el registro por un error de base de datos o sesión.", code: "registro_fallido" }, 500);
  }
}
