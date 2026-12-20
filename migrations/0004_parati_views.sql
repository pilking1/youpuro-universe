-- 0004: eventos de visualizacion de Para ti y de cualquier contenido.
-- Esta version reemplaza la 0004 anterior de la rama mejoras. Confirmar el estado de D1
-- antes de aplicar: CREATE TABLE IF NOT EXISTS no altera una tabla antigua ya existente.
CREATE TABLE IF NOT EXISTS parati_views (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id TEXT NOT NULL UNIQUE,
  content_type TEXT NOT NULL DEFAULT 'image',
  image_id TEXT NOT NULL,
  visitor_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_parati_views_dedupe
  ON parati_views (content_type, image_id, visitor_hash, created_at);
