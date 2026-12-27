-- Esquema de Turso: SOLO vistas, estrellas, likes y guardados.
-- No se aplica a D1. Sin claves foráneas: las cuentas y publicaciones viven en D1
-- y el código borra explícitamente las filas relacionadas.

CREATE TABLE IF NOT EXISTS parati_reactions (
  image_id TEXT NOT NULL,
  reaction TEXT NOT NULL CHECK (reaction IN ('star', 'save')),
  visitor_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (image_id, reaction, visitor_hash)
);
CREATE INDEX IF NOT EXISTS idx_parati_reactions_image ON parati_reactions (image_id, reaction);
CREATE INDEX IF NOT EXISTS idx_parati_reactions_actor ON parati_reactions (visitor_hash, reaction);

CREATE TABLE IF NOT EXISTS parati_views (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id TEXT NOT NULL UNIQUE,
  content_type TEXT NOT NULL DEFAULT 'image',
  image_id TEXT NOT NULL,
  visitor_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_parati_views_dedupe ON parati_views (content_type, image_id, visitor_hash, created_at);

CREATE TABLE IF NOT EXISTS yu_text_visor_stars (
  post_id TEXT NOT NULL,
  visitor_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (post_id, visitor_hash)
);

CREATE TABLE IF NOT EXISTS yu_profile_stars (
  post_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  PRIMARY KEY (post_id, user_id)
);

CREATE TABLE IF NOT EXISTS yu_video_visor_reactions (
  post_id TEXT NOT NULL,
  visitor_hash TEXT NOT NULL,
  reaction TEXT NOT NULL CHECK (reaction IN ('star', 'save')),
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (post_id, visitor_hash, reaction)
);
CREATE INDEX IF NOT EXISTS idx_yu_video_visor_reactions_post ON yu_video_visor_reactions (post_id, reaction);
