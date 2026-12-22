-- Protege al owner a nivel de base de datos.
-- NO ejecutar esta migracion sin autorizacion explicita.
-- El primer bootstrap sigue permitido: las reglas solo se activan cuando ya existe owner.

CREATE TRIGGER yu_owner_role_no_delete
BEFORE DELETE ON yu_account_roles
WHEN OLD.role = 'owner'
BEGIN
  SELECT RAISE(ABORT, 'owner_protected');
END;

CREATE TRIGGER yu_owner_role_no_update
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

-- Cubre INSERT OR REPLACE sin depender de los triggers de DELETE recursivos.
CREATE TRIGGER yu_owner_role_no_replace
BEFORE INSERT ON yu_account_roles
WHEN EXISTS (
  SELECT 1 FROM yu_account_roles
  WHERE role = 'owner'
    AND (user_id = NEW.user_id OR NEW.role = 'owner')
)
BEGIN
  SELECT RAISE(ABORT, 'owner_protected');
END;

CREATE TRIGGER yu_owner_account_no_delete
BEFORE DELETE ON yu_accounts
WHEN EXISTS (
  SELECT 1 FROM yu_account_roles
  WHERE user_id = OLD.id AND role = 'owner'
)
BEGIN
  SELECT RAISE(ABORT, 'owner_protected');
END;

-- IS compara también cuando username_normalized es NULL en esquemas antiguos.
CREATE TRIGGER yu_owner_account_no_replace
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

CREATE TRIGGER yu_owner_no_ban
BEFORE INSERT ON yu_account_bans
WHEN EXISTS (
  SELECT 1 FROM yu_account_roles
  WHERE user_id = NEW.user_id AND role = 'owner'
)
BEGIN
  SELECT RAISE(ABORT, 'owner_protected');
END;

-- Impide tanto asignar un bloqueo al owner como mover uno desde/hacia el owner.
CREATE TRIGGER yu_owner_no_ban_update
BEFORE UPDATE ON yu_account_bans
WHEN EXISTS (
  SELECT 1 FROM yu_account_roles
  WHERE role = 'owner' AND user_id IN (OLD.user_id, NEW.user_id)
)
BEGIN
  SELECT RAISE(ABORT, 'owner_protected');
END;

-- Evita cambiar el ID de la cuenta owner y dejar su rol apuntando a otro ID.
CREATE TRIGGER yu_owner_account_no_update_id
BEFORE UPDATE ON yu_accounts
WHEN OLD.id IS NOT NEW.id
  AND EXISTS (
    SELECT 1 FROM yu_account_roles
    WHERE user_id = OLD.id AND role = 'owner'
  )
BEGIN
  SELECT RAISE(ABORT, 'owner_protected');
END;

-- Evita que INSERT OR REPLACE / UPDATE OR REPLACE de otra cuenta desplace al owner.
CREATE TRIGGER yu_owner_account_no_update_replace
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

-- La identidad oficial del owner es inmutable: cambiar cualquiera de los dos
-- campos podría liberar o alterar el nombre reservado YouPuro.
-- Para corregirlos después de aplicar esta migración hará falta otra migración autorizada.
CREATE TRIGGER yu_owner_account_no_username_update
BEFORE UPDATE ON yu_accounts
WHEN (OLD.username IS NOT NEW.username OR OLD.username_normalized IS NOT NEW.username_normalized)
  AND EXISTS (
    SELECT 1 FROM yu_account_roles
    WHERE user_id = OLD.id AND role = 'owner'
  )
BEGIN
  SELECT RAISE(ABORT, 'owner_protected');
END;
