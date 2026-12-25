// POST /api/auth/login   { username, password }
import {
  fail, json, validateUsername, usernameKeys, verifyPassword, createSession, sessionCookie,
  consumeRateLimit, clearRateLimit, clientIp, DUMMY_HASH,
} from '../_account.js';
import { getAccountAccess } from '../_permissions.js';

const MSG_BAD = 'Usuario o contraseña incorrectos.';

export async function onRequestPost({ request, env }) {
  const db = env.PARATI_DB;
  if (!db) return fail(500, 'err_config', 'El servicio de cuentas no está configurado.');

  let body;
  try { body = await request.json(); }
  catch { return fail(400, 'err_datos', 'Datos no válidos.'); }

  const u = validateUsername(body && body.username);
  const password = body && typeof body.password === 'string' ? body.password : '';
  if (!u.ok || !password || password.length > 128) return fail(401, 'credenciales', MSG_BAD);

  const scope = `login:${clientIp(request)}:${usernameKeys(u.username).canonical}`;
  try {
    if (await consumeRateLimit(db, scope, 10, 600)) {
      return fail(429, 'err_limite', 'Demasiados intentos. Espera unos minutos e inténtalo de nuevo.');
    }
  } catch {
    return fail(500, 'err_rate_limit_db', 'No se pudo iniciar sesión (límite de intentos).');
  }

  let row;
  try {
    row = await db.prepare('SELECT id, username, password_hash FROM yu_accounts WHERE username = ? LIMIT 1')
      .bind(u.username).first();
  } catch { return fail(500, 'err_lookup', 'No se pudo iniciar sesión.'); }

  let ok = false;
  try { ok = await verifyPassword(password, row ? row.password_hash : DUMMY_HASH); }
  catch { return fail(500, 'err_hash', 'No se pudo comprobar la contraseña.'); }
  if (!row || !ok) return fail(401, 'credenciales', MSG_BAD);
  try {
    const managed = await db.prepare('SELECT managed_by FROM yu_accounts WHERE id = ? LIMIT 1').bind(row.id).first();
    if (managed?.managed_by) return fail(401, 'credenciales', MSG_BAD);
  } catch (error) {
    if (!/no such column: managed_by/i.test(String(error?.message || error)))
      return fail(500, 'err_lookup', 'No se pudo verificar el tipo de cuenta.');
  }

  // La suspensión se comprueba después de verificar la contraseña y antes de crear sesión.
  let access;
  try { access = await getAccountAccess(db, row.id); }
  catch { return fail(500, 'err_access', 'No se pudo verificar el estado de la cuenta.'); }

  if (access.isBanned) {
    return json({
      ok: false,
      code: 'account_suspended',
      error: 'Esta cuenta está suspendida y no puede iniciar sesión.',
      user: { id: row.id, username: row.username },
      suspension: access.activeBan,
    }, 403);
  }

  let token;
  try {
    token = await createSession(db, row.id);
    await clearRateLimit(db, scope);
  } catch { return fail(500, 'err_session', 'No se pudo iniciar la sesión.'); }

  return json({ ok: true, user: { id: row.id, username: row.username } }, 200, {
    'Set-Cookie': sessionCookie(token),
  });
}
