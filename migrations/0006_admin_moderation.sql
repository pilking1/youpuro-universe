-- Roles, baneos y auditoria de moderacion para YouPuro Universe.
-- Aplicar solo en D1 de beta antes de desplegar las funciones administrativas.

CREATE TABLE IF NOT EXISTS yu_account_roles (
  user_id TEXT PRIMARY KEY REFERENCES yu_accounts(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('owner', 'admin', 'moderator')),
  granted_by TEXT REFERENCES yu_accounts(id),
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS yu_account_bans (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL REFERENCES yu_accounts(id) ON DELETE CASCADE,
  actor_id TEXT NOT NULL REFERENCES yu_accounts(id),
  reason TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER,
  revoked_at INTEGER,
  revoked_by TEXT REFERENCES yu_accounts(id)
);
CREATE INDEX IF NOT EXISTS idx_yu_account_bans_user_active
  ON yu_account_bans(user_id, revoked_at, expires_at);

CREATE TABLE IF NOT EXISTS yu_moderation_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_id TEXT NOT NULL REFERENCES yu_accounts(id),
  target_user_id TEXT NOT NULL REFERENCES yu_accounts(id),
  action TEXT NOT NULL CHECK (action IN ('role_granted', 'role_revoked', 'ban_created', 'ban_revoked')),
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_yu_moderation_log_recent
  ON yu_moderation_log(created_at DESC);
