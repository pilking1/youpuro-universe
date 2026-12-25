-- Defensa en la base de datos: las cuentas administradas (personajes) no pueden
-- tener roles ni sesiones. Aplicar después de 0012.
CREATE TRIGGER yu_managed_no_role_insert
BEFORE INSERT ON yu_account_roles
WHEN EXISTS (SELECT 1 FROM yu_accounts WHERE id = NEW.user_id AND managed_by IS NOT NULL)
BEGIN
  SELECT RAISE(ABORT, 'managed_account');
END;

CREATE TRIGGER yu_managed_no_role_update
BEFORE UPDATE ON yu_account_roles
WHEN EXISTS (SELECT 1 FROM yu_accounts WHERE id = NEW.user_id AND managed_by IS NOT NULL)
BEGIN
  SELECT RAISE(ABORT, 'managed_account');
END;

CREATE TRIGGER yu_managed_no_session
BEFORE INSERT ON yu_sessions
WHEN EXISTS (SELECT 1 FROM yu_accounts WHERE id = NEW.user_id AND managed_by IS NOT NULL)
BEGIN
  SELECT RAISE(ABORT, 'managed_account');
END;

-- Una cuenta con rol (incluido owner) no puede convertirse en administrada.
CREATE TRIGGER yu_role_holder_not_managed
BEFORE UPDATE OF managed_by ON yu_accounts
WHEN NEW.managed_by IS NOT NULL
  AND EXISTS (SELECT 1 FROM yu_account_roles WHERE user_id = OLD.id)
BEGIN
  SELECT RAISE(ABORT, 'managed_account');
END;
