// Consultas centrales de roles y suspensiones.
// Este módulo no ejecuta acciones administrativas ni modifica datos.

export const ACCOUNT_ROLES = Object.freeze(['owner', 'admin', 'moderator', 'user']);

export function isAccountRole(role) {
  return ACCOUNT_ROLES.includes(role);
}

// Devuelve el rol efectivo y la suspensión activa de una cuenta.
// Una cuenta sin fila en yu_account_roles es un usuario normal.
export async function getAccountAccess(db, userId, now = Math.floor(Date.now() / 1000)) {
  if (!db || !userId) throw new TypeError('db y userId son obligatorios');

  const roleRow = await db
    .prepare('SELECT role FROM yu_account_roles WHERE user_id = ? LIMIT 1')
    .bind(String(userId))
    .first();

  const banRow = await db
    .prepare(
      `SELECT id, reason, created_at, expires_at
         FROM yu_account_bans
        WHERE user_id = ?
          AND revoked_at IS NULL
          AND (expires_at IS NULL OR expires_at > ?)
        ORDER BY created_at DESC, id DESC
        LIMIT 1`
    )
    .bind(String(userId), now)
    .first();

  const role = roleRow?.role || 'user';
  if (!isAccountRole(role)) throw new Error('invalid_account_role');

  return {
    role,
    isBanned: !!banRow,
    activeBan: banRow || null,
  };
}
