-- La tabla ya existe en D1 (producción y staging) pero ninguna migración la creaba.
-- Aditiva e idempotente: en una base que ya la tiene no cambia nada.
CREATE TABLE IF NOT EXISTS parati_views (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id TEXT NOT NULL UNIQUE,
  content_type TEXT NOT NULL DEFAULT 'image',
  image_id TEXT NOT NULL,
  visitor_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_parati_views_dedupe ON parati_views (content_type, image_id, visitor_hash, created_at);
