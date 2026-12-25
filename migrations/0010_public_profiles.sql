-- Perfiles públicos: descripción y publicaciones exclusivamente de texto.
-- Depende de 0009_account_avatar.sql; no altera credenciales ni sesiones.
CREATE TABLE yu_account_profiles (
  user_id TEXT PRIMARY KEY REFERENCES yu_accounts(id) ON DELETE CASCADE,
  bio TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL
);

CREATE TABLE yu_profile_posts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES yu_accounts(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX idx_yu_profile_posts_user_created
  ON yu_profile_posts(user_id, created_at DESC);
