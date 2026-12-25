-- Cuentas de personajes administradas desde la cuenta propietaria.
-- Aplicar después de 0011_profile_social.sql.
ALTER TABLE yu_accounts ADD COLUMN managed_by TEXT REFERENCES yu_accounts(id);
CREATE INDEX idx_yu_accounts_managed_by ON yu_accounts(managed_by);
