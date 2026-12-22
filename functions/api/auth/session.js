// GET /api/auth/session -> user and effective access state for the current session.
import { json, fail, getSessionUser } from '../_account.js';
import { getAccountAccess } from '../_permissions.js';

export async function onRequestGet({ request, env }) {
  const db = env.PARATI_DB;
  if (!db) return fail(500, 'err_config', 'El servicio de cuentas no está configurado.');
  try {
    const user = await getSessionUser(request, db);
    if (!user) return json({ ok: true, user: null, access: null });
    const access = await getAccountAccess(db, user.id);
    return json({
      ok: true,
      user,
      access: {
        role: access.role,
        isBanned: access.isBanned,
        activeBan: access.activeBan,
      },
    });
  } catch {
    return fail(500, 'err_lookup', 'No se pudo consultar la sesión.');
  }
}
