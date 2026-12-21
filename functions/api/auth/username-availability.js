// GET /api/auth/username-availability?username=Nombre
// -> { ok: true, available: true|false }  (mismo resultado para "ocupado" y "reservado")
import { json, fail, validateUsername, isReservedUsername, usernameKeys, MSG_TAKEN } from '../_account.js';

export async function onRequestGet({ request, env }) {
  const db = env.PARATI_DB;
  if (!db) return fail(500, 'err_config', 'El servicio de cuentas no está configurado.');

  const raw = new URL(request.url).searchParams.get('username') || '';
  const u = validateUsername(raw);
  if (!u.ok) return json({ ok: true, available: false, error: u.error });

  try {
    if (await isReservedUsername(db, u.username)) {
      return json({ ok: true, available: false, error: MSG_TAKEN });
    }
    const taken = await db
      .prepare('SELECT 1 AS x FROM yu_accounts WHERE username = ? OR username_normalized = ? LIMIT 1')
      .bind(u.username, usernameKeys(u.username).canonical)
      .first();
    return json(taken ? { ok: true, available: false, error: MSG_TAKEN } : { ok: true, available: true });
  } catch {
    return fail(500, 'err_lookup', 'No se pudo comprobar el nombre.');
  }
}
