-- 0005: contadores agregados por contenido. NO duplica datos: se pueden reconstruir
-- siempre desde parati_views (ver scripts/rebuild-content-stats.sql).
CREATE TABLE IF NOT EXISTS content_stats (
  content_type TEXT NOT NULL,
  content_id TEXT NOT NULL,
  views INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (content_type, content_id)
);
