import {
  database, json, readJson, checkOrigin, validUsername,
  normalizeUsername, consumeRateLimit
} from "../_account.js";

export async function onRequestPost(context) {
  const db = database(context);
  if (!db) return json({ error: "La base de datos aún no está configurada." }, 503);
  if (!checkOrigin(context.request)) return json({ error: "Solicitud no permitida." }, 403);
  const body = await readJson(context.request);
  if (!body || !validUsername(body.username)) {
    return json({ error: "Escribe un nombre de usuario válido." }, 400);
  }
  if (!await consumeRateLimit(db, context.request, "questions", body.username, 5)) {
    return json({ error: "Demasiados intentos. Espera 15 minutos." }, 429);
  }
  const username = normalizeUsername(body.username);
  const user = await db.prepare(
    "SELECT security_question_1, security_question_2 FROM yu_accounts WHERE username = ? LIMIT 1"
  ).bind(username).first();
  const questions = user?.security_question_1 && user?.security_question_2
    ? [user.security_question_1, user.security_question_2]
    : [];
  return json({ questions });
}
