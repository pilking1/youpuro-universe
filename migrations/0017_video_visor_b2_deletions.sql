-- Vídeo Visor: registro persistente de borrados físicos en B2.
-- Cada retirada de un vídeo B2 deja aquí una fila; si el DELETE físico falla,
-- la fila queda 'pending' con next_retry_at y se reintenta de forma
-- oportunista (feed y nuevas retiradas). Antes de cada intento la fila se
-- reserva como 'processing' con expiración de 120 s (reserva atómica
-- anti-concurrencia); si el proceso muere a mitad, caduca y se reintenta.
-- Aplicar DESPUÉS de 0015 y 0016.
CREATE TABLE IF NOT EXISTS yu_video_visor_deletions (
  id TEXT PRIMARY KEY,
  post_id TEXT NOT NULL,
  object_key TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'completed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  next_retry_at INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_yu_video_visor_deletions_pending
  ON yu_video_visor_deletions(status, next_retry_at);
