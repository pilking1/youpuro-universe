-- PREFLIGHT READ-ONLY: no modifica datos ni crea tablas.
-- Ejecutar SOLO contra una copia/backup aislado de la D1 de destino,
-- antes de aplicar migrations/0005_reserved_names.sql.
-- Cero filas = no se detectaron colisiones con estas reglas.
-- La normalización debe mantenerse sincronizada con 0005_reserved_names.sql
-- y usernameKeys() en functions/api/_account.js.

WITH
normalized_accounts AS (
  SELECT
    id,
    username,
    replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(
      lower(username), '0', 'o'), '3', 'e'), '4', 'a'), '5', 's'), '7', 't'),
      '@', 'a'), '$', 's'), '1', 'i'), ' ', ''), '.', ''), '-', '') AS normalized
  FROM yu_accounts
),
accounts AS (
  SELECT id, username, replace(normalized, '_', '') AS normalized
  FROM normalized_accounts
),
reserved_names(normalized) AS (
  VALUES
    ('weilis'), ('senoritaweilis'), ('weilisoficial'), ('pyrapuro'),
    ('pexvell'), ('interguene'), ('aquasirenin'), ('princesaaquasirenin'),
    ('embajadordelmultiverso'), ('elembajadordelmultiverso'), ('zeltraunia'),
    ('ezteliont'), ('zeltrauniaezteliont'), ('trenzalezcapilaleos'),
    ('ceodeyouflexing'), ('youflexingceo'), ('ceo'), ('directorejecutivo'),
    ('presidentedeyouflexing'), ('youpuro'), ('youpurouniverse'),
    ('youpuroshow'), ('youpuroparty'), ('youflexing'), ('guenepon'),
    ('gueneponense'), ('guenepontv'), ('guenepocity'), ('kreyo68oa'),
    ('youflexingwater'), ('polloflex'), ('blindflexing'), ('blindflexingpro'),
    ('flexpejo'), ('flexpejopro'), ('neuprolyng'), ('antigraviflex'),
    ('silenciopremium')
),
issues AS (
  SELECT
    'duplicate_normalized_username' AS issue,
    normalized,
    group_concat(username, ', ') AS usernames,
    COUNT(*) AS affected_accounts
  FROM accounts
  GROUP BY normalized
  HAVING COUNT(*) > 1

  UNION ALL

  SELECT
    'account_uses_reserved_name' AS issue,
    r.normalized,
    group_concat(a.username, ', ') AS usernames,
    COUNT(*) AS affected_accounts
  FROM reserved_names r
  JOIN accounts a ON a.normalized = r.normalized
  GROUP BY r.normalized
)
SELECT issue, normalized, usernames, affected_accounts
FROM issues
ORDER BY issue, normalized;
