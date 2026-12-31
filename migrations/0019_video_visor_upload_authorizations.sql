-- Autoriza cada transferencia B2 una sola vez.
-- La clave se emite después de validar al creador y queda vinculada a
-- usuario, MIME, tamaño declarado y caducidad. No afecta publicaciones existentes.
CREATE TABLE IF NOT EXISTS yu_video_visor_uploads (
  object_key TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  content_type TEXT NOT NULL CHECK (content_type IN ('video/mp4', 'video/webm', 'video/quicktime')),
  expected_size INTEGER NOT NULL CHECK (expected_size BETWEEN 1 AND 52428800),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_yu_video_visor_uploads_expiry
  ON yu_video_visor_uploads(expires_at);
