import {
  database, json, readJson, checkOrigin, validUsername, validPassword,
  normalizeUsername, hashPassword, hashRecoveryCode, makeRecoveryCode,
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
  if (!validPassword(password)) {
    return json({ error: "La contraseña debe tener entre 10 y 128 caracteres." }, 400);
  }
  if (!await consumeRateLimit(db, context.request, "register", username, 5)) {
    return json({ error: "Demasiados intentos. Espera 15 minutos." }, 429);
  }
  const normalized = normalizeUsername(username);
  const recoveryCode = makeRecoveryCode();
  try {
    const id = crypto.randomUUID();
    const passwordHash = await hashPassword(password);
    const recoveryHash = await hashRecoveryCode(recoveryCode);
    await db.prepare(
      "INSERT INTO yu_accounts (id, username, password_hash, recovery_hash, created_at) VALUES (?, ?, ?, ?, ?)"
    ).bind(id, normalized, passwordHash, recoveryHash, Math.floor(Date.now() / 1000)).run();
    const cookie = await createSession(db, id);
    return json({ user: publicUser({ id, username: normalized }), recoveryCode }, 201, { "Set-Cookie": cookie });
  } catch {
    return json({ error: "Ese nombre de usuario ya está ocupado. Prueba con otro." }, 409);
  }
}
