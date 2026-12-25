-- Estrellas persistentes de Texto Visor.
-- Mantiene separados los contadores de Para ti y de las publicaciones de perfiles.
-- Requiere 0010_public_profiles.sql para la referencia a yu_profile_posts.
CREATE TABLE IF NOT EXISTS yu_text_visor_stars (
  post_id TEXT NOT NULL REFERENCES yu_profile_posts(id) ON DELETE CASCADE,
  visitor_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (post_id, visitor_hash)
);

CREATE INDEX IF NOT EXISTS idx_yu_text_visor_stars_post
  ON yu_text_visor_stars(post_id);
