-- Garantiza que solo pueda existir una cuenta con el rol owner,
-- incluso si dos solicitudes de bootstrap llegan simultáneamente.
CREATE UNIQUE INDEX IF NOT EXISTS idx_yu_account_roles_single_owner
  ON yu_account_roles(role)
  WHERE role = 'owner';
