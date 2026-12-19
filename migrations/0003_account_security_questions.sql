-- Preguntas de seguridad opcionales para recuperación de cuentas.
-- Aplicar después de 0002_youpuro_accounts.sql.
ALTER TABLE yu_accounts ADD COLUMN security_question_1 TEXT;
ALTER TABLE yu_accounts ADD COLUMN security_answer_hash_1 TEXT;
ALTER TABLE yu_accounts ADD COLUMN security_question_2 TEXT;
ALTER TABLE yu_accounts ADD COLUMN security_answer_hash_2 TEXT;
