import {
  database, json, readJson, checkOrigin, validUsername, validPassword,
  normalizeUsername, hashRecoveryCode, constantTimeEqual, hashPassword,
  makeRecoveryCode, consumeRateLimit, createSession, publicUser, verifySecurityAnswer
} from "../_account.js";

export async function onRequestPost(context) {
  const db = database(context);
  if (!db) return json({ error: "La base de datos aún no está configurada." }, 503);
  if (!checkOrigin(context.request)) return json({ error: "Solicitud no permitida." }, 403);
  const body = await readJson(context.request);
  if (!body || !validUsername(body.username) ||
      (!body.recoveryCode && !(typeof body.securityAnswer1 === "string" && typeof body.securityAnswer2 === "string")) ||
      !validPassword(body.newPassword)) {
    return json({ error: "Revisa el nombre, el código y la nueva contraseña (mínimo 10 caracteres)." }, 400);
  }
  if (!await consumeRateLimit(db, context.request, "recover", body.username, 5)) {
    return json({ error: "Demasiados intentos. Espera 15 minutos." }, 429);
  }
  const username = normalizeUsername(body.username);
  const user = await db.prepare(
    "SELECT id, username, recovery_hash, security_answer_hash_1, security_answer_hash_2 FROM yu_accounts WHERE username = ? LIMIT 1"
  ).bind(username).first();
  let verified = false;
  if (typeof body.securityAnswer1 === "string" && body.securityAnswer1.trim() &&
      typeof body.securityAnswer2 === "string" && body.securityAnswer2.trim() &&
      user?.security_answer_hash_1 && user?.security_answer_hash_2) {
    verified = await verifySecurityAnswer(body.securityAnswer1, user.security_answer_hash_1) &&
      await verifySecurityAnswer(body.securityAnswer2, user.security_answer_hash_2);
  } else if (typeof body.recoveryCode === "string" && body.recoveryCode) {
    const suppliedHash = await hashRecoveryCode(body.recoveryCode);
    verified = !!user && constantTimeEqual(suppliedHash, user.recovery_hash);
  }
  if (!user || !verified) {
    return json({ error: "El nombre de usuario o el código de recuperación no coinciden." }, 401);
  }
  const newCode = makeRecoveryCode();
  const passwordHash = await hashPassword(body.newPassword);
  const recoveryHash = await hashRecoveryCode(newCode);
  await db.prepare(
    "UPDATE yu_accounts SET password_hash = ?, recovery_hash = ? WHERE id = ?"
  ).bind(passwordHash, recoveryHash, user.id).run();
  await db.prepare("DELETE FROM yu_sessions WHERE user_id = ?").bind(user.id).run();
  const cookie = await createSession(db, user.id);
  return json({
    user: publicUser(user),
    recoveryCode: newCode
  }, 200, { "Set-Cookie": cookie });
}
