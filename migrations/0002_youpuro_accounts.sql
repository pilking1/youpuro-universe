-- Cuentas privadas de YouPuro Universe.
-- Requiere haber aplicado primero 0001_parati_reactions.sql.

CREATE TABLE IF NOT EXISTS yu_accounts (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL COLLATE NOCASE UNIQUE,
  password_hash TEXT NOT NULL,
  recovery_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS yu_sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES yu_accounts(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_yu_sessions_user ON yu_sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_yu_sessions_expiry ON yu_sessions(expires_at);

CREATE TABLE IF NOT EXISTS yu_auth_limits (
  limit_key TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL,
  window_start INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS yu_history (
  user_id TEXT NOT NULL REFERENCES yu_accounts(id) ON DELETE CASCADE,
  image_id TEXT NOT NULL,
  viewed_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, image_id)
);
CREATE INDEX IF NOT EXISTS idx_yu_history_recent ON yu_history(user_id, viewed_at DESC);

CREATE TABLE IF NOT EXISTS yu_preferences (
  user_id TEXT PRIMARY KEY REFERENCES yu_accounts(id) ON DELETE CASCADE,
  preferences_json TEXT NOT NULL DEFAULT '{}',
  updated_at INTEGER NOT NULL
);
