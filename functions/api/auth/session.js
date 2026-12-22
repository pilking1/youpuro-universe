// GET /api/auth/session  ->  { ok: true, user: { id, username } | null }
import { json, fail, getSessionUser } from '../_account.js';

export async function onRequestGet({ request, env }) {
  const db = env.PARATI_DB;
  if (!db) return fail(500, 'err_config', 'El servicio de cuentas no está configurado.');
  try {
    const user = await getSessionUser(request, db);
    return json({ ok: true, user });
  } catch {
    return fail(500, 'err_lookup', 'No se pudo consultar la sesión.');
  }
}
