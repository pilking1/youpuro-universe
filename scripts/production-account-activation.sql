-- ACTIVACION DEL SISTEMA DE CUENTAS EN LA D1 DE PRODUCCION
-- Este archivo NO se ejecuta automaticamente como migracion Wrangler.
-- Ejecutar solo despues de backup verificado y de confirmar:
--   1) Base: youpuro-universe-db (638c349b-68ea-461e-99f5-d72c4efdd9f7)
--   2) Las tablas yu_accounts, yu_account_roles y yu_account_bans existen.
--   3) username_normalized existe en yu_accounts.
--   4) Hay cero triggers yu_owner_* antes de comenzar.
--   5) reserved_names contiene las 38 reservas esperadas, incluida YouPuro.
-- No crea, borra ni modifica datos de Para ti ni filas de reserved_names.
-- Aplicar como un unico bloque SQL en la D1 de destino. Verificar despues
-- sqlite_master: 10 triggers y el indice unico parcial del owner.

CREATE UNIQUE INDEX IF NOT EXISTS idx_yu_account_roles_single_owner
  ON yu_account_roles(role)
  WHERE role = 'owner';

CREATE TRIGGER IF NOT EXISTS yu_owner_role_no_delete
BEFORE DELETE ON yu_account_roles
WHEN OLD.role = 'owner'
BEGIN
  SELECT RAISE(ABORT, 'owner_protected');
END;

CREATE TRIGGER IF NOT EXISTS yu_owner_role_no_update
BEFORE UPDATE ON yu_account_roles
WHEN (OLD.role = 'owner' AND (NEW.role IS NOT 'owner' OR NEW.user_id IS NOT OLD.user_id))
  OR (OLD.role <> 'owner' AND (
      NEW.role = 'owner'
      OR EXISTS (
        SELECT 1 FROM yu_account_roles
        WHERE user_id = NEW.user_id AND role = 'owner'
      )
  ))
BEGIN
  SELECT RAISE(ABORT, 'owner_protected');
END;

CREATE TRIGGER IF NOT EXISTS yu_owner_role_no_replace
BEFORE INSERT ON yu_account_roles
WHEN EXISTS (
  SELECT 1 FROM yu_account_roles
  WHERE role = 'owner'
    AND (user_id = NEW.user_id OR NEW.role = 'owner')
)
BEGIN
  SELECT RAISE(ABORT, 'owner_protected');
END;

CREATE TRIGGER IF NOT EXISTS yu_owner_account_no_delete
BEFORE DELETE ON yu_accounts
WHEN EXISTS (
  SELECT 1 FROM yu_account_roles
  WHERE user_id = OLD.id AND role = 'owner'
)
BEGIN
  SELECT RAISE(ABORT, 'owner_protected');
END;

CREATE TRIGGER IF NOT EXISTS yu_owner_account_no_replace
BEFORE INSERT ON yu_accounts
WHEN EXISTS (
  SELECT 1
  FROM yu_accounts a
  JOIN yu_account_roles r ON r.user_id = a.id
  WHERE r.role = 'owner'
    AND (
      a.id = NEW.id
      OR a.username = NEW.username
      OR (a.username_normalized IS NOT NULL AND a.username_normalized = NEW.username_normalized)
    )
)
BEGIN
  SELECT RAISE(ABORT, 'owner_protected');
END;

CREATE TRIGGER IF NOT EXISTS yu_owner_no_ban
BEFORE INSERT ON yu_account_bans
WHEN EXISTS (
  SELECT 1 FROM yu_account_roles
  WHERE user_id = NEW.user_id AND role = 'owner'
)
BEGIN
  SELECT RAISE(ABORT, 'owner_protected');
END;

CREATE TRIGGER IF NOT EXISTS yu_owner_no_ban_update
BEFORE UPDATE ON yu_account_bans
WHEN EXISTS (
  SELECT 1 FROM yu_account_roles
  WHERE role = 'owner' AND user_id IN (OLD.user_id, NEW.user_id)
)
BEGIN
  SELECT RAISE(ABORT, 'owner_protected');
END;

CREATE TRIGGER IF NOT EXISTS yu_owner_account_no_update_id
BEFORE UPDATE ON yu_accounts
WHEN OLD.id IS NOT NEW.id
  AND EXISTS (
    SELECT 1 FROM yu_account_roles
    WHERE user_id = OLD.id AND role = 'owner'
  )
BEGIN
  SELECT RAISE(ABORT, 'owner_protected');
END;

CREATE TRIGGER IF NOT EXISTS yu_owner_account_no_update_replace
BEFORE UPDATE ON yu_accounts
WHEN EXISTS (
  SELECT 1
  FROM yu_accounts a
  JOIN yu_account_roles r ON r.user_id = a.id
  WHERE r.role = 'owner'
    AND a.id IS NOT OLD.id
    AND (
      a.id = NEW.id
      OR a.username = NEW.username
      OR (a.username_normalized IS NOT NULL AND a.username_normalized = NEW.username_normalized)
    )
)
BEGIN
  SELECT RAISE(ABORT, 'owner_protected');
END;

CREATE TRIGGER IF NOT EXISTS yu_owner_account_no_username_update
BEFORE UPDATE ON yu_accounts
WHEN (OLD.username IS NOT NEW.username OR OLD.username_normalized IS NOT NEW.username_normalized)
  AND EXISTS (
    SELECT 1 FROM yu_account_roles
    WHERE user_id = OLD.id AND role = 'owner'
  )
BEGIN
  SELECT RAISE(ABORT, 'owner_protected');
END;
