-- Vídeo Visor: vídeos publicados por cuentas oficiales verificadas.
CREATE TABLE IF NOT EXISTS yu_video_visor_posts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES yu_accounts(id) ON DELETE CASCADE,
  imagekit_file_id TEXT NOT NULL UNIQUE,
  video_url TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('published', 'hidden'))
);
CREATE INDEX IF NOT EXISTS idx_yu_video_visor_posts_created
  ON yu_video_visor_posts(status, created_at DESC);
CREATE TABLE IF NOT EXISTS yu_video_visor_reactions (
  post_id TEXT NOT NULL REFERENCES yu_video_visor_posts(id) ON DELETE CASCADE,
  visitor_hash TEXT NOT NULL,
  reaction TEXT NOT NULL CHECK (reaction IN ('star', 'save')),
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (post_id, visitor_hash, reaction)
);
CREATE INDEX IF NOT EXISTS idx_yu_video_visor_reactions_post
  ON yu_video_visor_reactions(post_id, reaction);
