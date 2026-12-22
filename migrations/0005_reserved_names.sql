-- Reserved names and normalized account keys.
-- Apply after 0003_account_security_questions.sql.
-- Keep this SQL normalization synchronized with normalizeUsernameKey() in _account.js.
CREATE TABLE IF NOT EXISTS reserved_names (
  name TEXT NOT NULL,
  normalized TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('personaje', 'cargo', 'marca', 'producto')),
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_reserved_names_normalized ON reserved_names(normalized);

INSERT INTO reserved_names (name, normalized, kind, created_at) VALUES
('Weilis', 'weilis', 'personaje', unixepoch()),
('Señorita Weilis', 'senoritaweilis', 'personaje', unixepoch()),
('Weilis Oficial', 'weilisoficial', 'personaje', unixepoch()),
('Pyrapuro', 'pyrapuro', 'personaje', unixepoch()),
('Pexvell', 'pexvell', 'personaje', unixepoch()),
('Interguene', 'interguene', 'personaje', unixepoch()),
('Aqua Sirenin', 'aquasirenin', 'personaje', unixepoch()),
('Princesa Aqua Sirenin', 'princesaaquasirenin', 'personaje', unixepoch()),
('Embajador del Multiverso', 'embajadordelmultiverso', 'personaje', unixepoch()),
('El Embajador del Multiverso', 'elembajadordelmultiverso', 'personaje', unixepoch()),
('Zeltraunia', 'zeltraunia', 'personaje', unixepoch()),
('Eztélion 7', 'ezteliont', 'personaje', unixepoch()),
('Zeltraunia Eztélion 7', 'zeltrauniaezteliont', 'personaje', unixepoch()),
('Trenzález Capilaleos', 'trenzalezcapilaleos', 'personaje', unixepoch()),
('CEO de Youflexing', 'ceodeyouflexing', 'cargo', unixepoch()),
('Youflexing CEO', 'youflexingceo', 'cargo', unixepoch()),
('CEO', 'ceo', 'cargo', unixepoch()),
('Director ejecutivo', 'directorejecutivo', 'cargo', unixepoch()),
('Presidente de Youflexing', 'presidentedeyouflexing', 'cargo', unixepoch()),
('YouPuro', 'youpuro', 'marca', unixepoch()),
('YouPuro Universe', 'youpurouniverse', 'marca', unixepoch()),
('YouPuro Show', 'youpuroshow', 'marca', unixepoch()),
('YouPuro Party', 'youpuroparty', 'marca', unixepoch()),
('Youflexing', 'youflexing', 'marca', unixepoch()),
('Guenepon', 'guenepon', 'marca', unixepoch()),
('Gueneponense', 'gueneponense', 'marca', unixepoch()),
('Guenepon.TV', 'guenepontv', 'marca', unixepoch()),
('Guenepó City', 'guenepocity', 'marca', unixepoch()),
('KREYO 6804', 'kreyo68oa', 'marca', unixepoch()),
('Youflexing Water', 'youflexingwater', 'producto', unixepoch()),
('PolloFlex', 'polloflex', 'producto', unixepoch()),
('Blind Flexing', 'blindflexing', 'producto', unixepoch()),
('Blind Flexing Pro', 'blindflexingpro', 'producto', unixepoch()),
('Flexpejo', 'flexpejo', 'producto', unixepoch()),
('Flexpejo Pro', 'flexpejopro', 'producto', unixepoch()),
('Neupro-Lyng', 'neuprolyng', 'producto', unixepoch()),
('Antigraviflex', 'antigraviflex', 'producto', unixepoch()),
('Silencio Premium', 'silenciopremium', 'producto', unixepoch());

ALTER TABLE yu_accounts ADD COLUMN username_normalized TEXT NOT NULL DEFAULT '';

UPDATE yu_accounts
SET username_normalized =
  replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(
    lower(username), '0', 'o'), '3', 'e'), '4', 'a'), '5', 's'), '7', 't'),
    '@', 'a'), '$', 's'), '1', 'i'), ' ', ''), '.', ''), '-', '');
UPDATE yu_accounts SET username_normalized = replace(username_normalized, '_', '');

CREATE UNIQUE INDEX IF NOT EXISTS idx_yu_accounts_username_normalized
  ON yu_accounts(username_normalized);
