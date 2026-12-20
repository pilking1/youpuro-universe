-- PLAN B (NO se aplica por defecto; carpeta fuera de /migrations a proposito).
-- Solo si la prueba real en D1 (functions/api/live-selftest.js) demuestra que changes() dentro de
-- db.batch no es fiable. Sustituye a SQL_COUNT_VIEW: usar recordViews(..., { counterMode: 'trigger' }).
-- Requiere ejecutarse como un unico bloque (el cuerpo del trigger contiene ';').
CREATE TABLE IF NOT EXISTS content_stats (
  content_type TEXT NOT NULL,
  content_id TEXT NOT NULL,
  views INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (content_type, content_id)
);
CREATE TRIGGER IF NOT EXISTS trg_parati_views_count
AFTER INSERT ON parati_views
BEGIN
  INSERT INTO content_stats (content_type, content_id, views, updated_at)
  VALUES (NEW.content_type, NEW.image_id, 1, NEW.created_at)
  ON CONFLICT (content_type, content_id)
  DO UPDATE SET views = views + 1, updated_at = excluded.updated_at;
END;
