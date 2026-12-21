// POST /api/auth/register   { username, password }
import {
  fail, json, validateUsername, validatePassword, usernameKeys, isReservedUsername,
  hashPassword, createSession, sessionCookie, consumeRateLimit, clientIp, MSG_TAKEN,
} from '../_account.js';

export async function onRequestPost({ request, env }) {
  const db = env.PARATI_DB;
  if (!db) return fail(500, 'err_config', 'El servicio de cuentas no está configurado.');

  let body;
  try {
    body = await request.json();
  } catch {
    return fail(400, 'err_datos', 'Datos no válidos.');
  }

  const u = validateUsername(body && body.username);
  if (!u.ok) return fail(400, 'err_usuario', u.error);
  const p = validatePassword(body && body.password);
  if (!p.ok) return fail(400, 'err_password', p.error);
  const username = u.username;

  // 1) Límite de intentos: 10 registros por hora y por IP
  try {
    if (await consumeRateLimit(db, `register:${clientIp(request)}`, 10, 3600)) {
      return fail(429, 'err_limite', 'Demasiados intentos. Prueba de nuevo más tarde.');
    }
  } catch {
    return fail(500, 'err_rate_limit_db', 'No se pudo completar el registro (límite de intentos).');
  }

  // 2) Nombres reservados (personajes, marcas, productos)
  try {
    if (await isReservedUsername(db, username)) return fail(409, 'nombre_no_disponible', MSG_TAKEN);
  } catch {
    return fail(500, 'err_reservados', 'No se pudo comprobar el nombre de usuario.');
  }

  // 3) Proteger la contraseña
  let passwordHash;
  try {
    passwordHash = await hashPassword(body.password);
  } catch {
    return fail(500, 'err_hash', 'No se pudo proteger la contraseña.');
  }

  // 4) Guardar la cuenta
  const id = crypto.randomUUID();
  const now = Math.floor(Date.now() / 1000);
  try {
    await db
      .prepare(
        `INSERT INTO yu_accounts
           (id, username, username_normalized, password_hash, recovery_hash, created_at,
            security_question_1, security_answer_hash_1, security_question_2, security_answer_hash_2)
         VALUES (?, ?, ?, ?, ?, ?, NULL, NULL, NULL, NULL)`
      )
      .bind(id, username, usernameKeys(username).canonical, passwordHash, '', now)
      .run();
  } catch (e) {
    if (String((e && e.message) || e).includes('UNIQUE')) {
      return fail(409, 'nombre_no_disponible', MSG_TAKEN);
    }
    return fail(500, 'err_insert', 'No se pudo guardar la cuenta.');
  }

  // 5) Abrir sesión
  let token;
  try {
    token = await createSession(db, id);
  } catch {
    return fail(500, 'err_session', 'La cuenta se creó, pero no se pudo iniciar la sesión. Intenta entrar.');
  }

  return json({ ok: true, user: { id, username } }, 201, { 'Set-Cookie': sessionCookie(token) });
}
