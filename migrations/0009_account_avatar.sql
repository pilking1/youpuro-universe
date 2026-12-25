-- Avatar público de cada cuenta.
-- Migración aditiva: no altera cuentas, credenciales, roles, sesiones ni registros existentes.
ALTER TABLE yu_accounts ADD COLUMN avatar_url TEXT;
