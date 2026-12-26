-- Memoria editorial y borradores de Weilis AI.
-- La IA y la publicación autónoma permanecen desactivadas por defecto.

CREATE TABLE yu_character_ai_settings (
  character_user_id TEXT PRIMARY KEY REFERENCES yu_accounts(id) ON DELETE CASCADE,
  ai_enabled INTEGER NOT NULL DEFAULT 0 CHECK (ai_enabled IN (0, 1)),
  autonomous_enabled INTEGER NOT NULL DEFAULT 0 CHECK (autonomous_enabled IN (0, 1)),
  daily_generation_limit INTEGER NOT NULL DEFAULT 10 CHECK (daily_generation_limit BETWEEN 1 AND 10),
  updated_at INTEGER NOT NULL,
  updated_by TEXT REFERENCES yu_accounts(id)
);

CREATE TABLE yu_character_ai_examples (
  id TEXT PRIMARY KEY,
  character_user_id TEXT NOT NULL REFERENCES yu_accounts(id) ON DELETE CASCADE,
  category TEXT NOT NULL DEFAULT 'general'
    CHECK (category IN ('personalidad', 'vida', 'musica', 'humor', 'opiniones', 'conversaciones', 'general')),
  body TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 4000),
  created_by TEXT NOT NULL REFERENCES yu_accounts(id),
  created_at INTEGER NOT NULL
);

CREATE INDEX idx_character_ai_examples_character
  ON yu_character_ai_examples(character_user_id, created_at DESC);

CREATE TABLE yu_character_ai_daily_usage (
  character_user_id TEXT NOT NULL REFERENCES yu_accounts(id) ON DELETE CASCADE,
  usage_day TEXT NOT NULL,
  generation_count INTEGER NOT NULL DEFAULT 0 CHECK (generation_count BETWEEN 0 AND 10),
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (character_user_id, usage_day)
);

CREATE TABLE yu_character_ai_drafts (
  id TEXT PRIMARY KEY,
  character_user_id TEXT NOT NULL REFERENCES yu_accounts(id) ON DELETE CASCADE,
  body TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 1200),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'published', 'rejected')),
  created_at INTEGER NOT NULL,
  reviewed_at INTEGER,
  reviewed_by TEXT REFERENCES yu_accounts(id),
  published_post_id TEXT REFERENCES yu_profile_posts(id) ON DELETE SET NULL
);

CREATE INDEX idx_character_ai_drafts_character
  ON yu_character_ai_drafts(character_user_id, status, created_at DESC);

-- Lease atómico para impedir dos publicaciones simultáneas del cron.
CREATE TABLE yu_character_ai_scheduler_lock (
  character_user_id TEXT PRIMARY KEY REFERENCES yu_accounts(id) ON DELETE CASCADE,
  lease_until INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);
