import {
  json, fail, readJson, getSessionUser, checkOrigin, validateUsername,
  usernameKeys, isReservedUsername
} from '../../_account.js';
import { getAccountAccess } from '../../_permissions.js';

export async function onRequestPost({ request, env }) {
  const db = env?.PARATI_DB;
  if (!db) return fail(503, 'err_config', 'Servicio de cuentas no configurado.');
  if (!checkOrigin(request)) return fail(403, 'origin_forbidden', 'Solicitud no permitida.');

  const user = await getSessionUser(request, db);
  if (!user) return fail(401, 'auth_required', 'Inicia sesión para continuar.');
  const access = await getAccountAccess(db, user.id);
  if (access.isBanned) return fail(403, 'account_suspended', 'La cuenta está suspendida.');
  if (access.role === 'owner' || user.username.toLowerCase() === 'youpuro') {
    return fail(403, 'owner_username_protected', 'El nombre oficial YouPuro no se puede cambiar.');
  }

  const managed = await db.prepare('SELECT managed_by FROM yu_accounts WHERE id = ? LIMIT 1').bind(user.id).first();
  if (managed?.managed_by) return fail(403, 'managed_account_protected', 'Las cuentas de personajes se administran desde YouPuro OWNER.');

  const body = await readJson(request);
  const valid = validateUsername(body?.username);
  if (!valid.ok) return fail(400, 'invalid_username', valid.error);
  const username = valid.username;
  if (await isReservedUsername(db, username)) return fail(409, 'nombre_no_disponible', 'Ese nombre está reservado.');

  const normalized = usernameKeys(username).canonical;
  const taken = await db.prepare(
    'SELECT id FROM yu_accounts WHERE (username = ? COLLATE NOCASE OR username_normalized = ?) AND id <> ? LIMIT 1'
  ).bind(username, normalized, user.id).first();
  if (taken) return fail(409, 'nombre_no_disponible', 'Ese nombre no está disponible, el usuario está ocupado.');

  try {
    await db.prepare('UPDATE yu_accounts SET username = ?, username_normalized = ? WHERE id = ?')
      .bind(username, normalized, user.id).run();
    return json({ ok: true, user: { id: user.id, username } });
  } catch (error) {
    if (/unique|constraint|owner_protected/i.test(String(error?.message || error))) {
      return fail(409, 'nombre_no_disponible', 'Ese nombre no está disponible, el usuario está ocupado.');
    }
    return fail(500, 'username_update_failed', 'No se pudo cambiar el nombre de usuario.');
  }
}
