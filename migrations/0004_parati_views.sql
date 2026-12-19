CREATE TABLE IF NOT EXISTS parati_views (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  image_id TEXT NOT NULL,
  visitor_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_parati_views_image
  ON parati_views (image_id);

CREATE INDEX IF NOT EXISTS idx_parati_views_created
  ON parati_views (created_at);
