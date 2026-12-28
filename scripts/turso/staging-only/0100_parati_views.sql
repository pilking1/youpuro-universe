-- SOLO Turso staging. Ninguna migración del repositorio crea parati_views, pero
-- functions/_lib/views.js la necesita. Esquema RECONSTRUIDO a partir del código:
-- compáralo con el de D1 antes de dar por buena cualquier migración de datos.
CREATE TABLE IF NOT EXISTS parati_views (
  event_id TEXT PRIMARY KEY,
  content_type TEXT NOT NULL,
  image_id TEXT NOT NULL,
  visitor_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_parati_views_content
  ON parati_views (content_type, image_id, visitor_hash, created_at);
