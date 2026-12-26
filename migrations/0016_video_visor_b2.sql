-- Vídeo Visor en Backblaze B2 privado (segunda fase).
-- Migración ADITIVA: no borra ni reescribe publicaciones existentes.
-- Las filas antiguas quedan con storage='imagekit' y siguen sirviéndose por ImageKit.
-- Aplicar DESPUÉS de 0015_video_visor.sql, primero en Preview y solo en producción
-- con autorización expresa. No ejecutar directamente en producción sin revisión.
ALTER TABLE yu_video_visor_posts ADD COLUMN storage TEXT NOT NULL DEFAULT 'imagekit'
  CHECK (storage IN ('imagekit', 'b2'));
ALTER TABLE yu_video_visor_posts ADD COLUMN b2_object_key TEXT;
CREATE INDEX idx_yu_video_visor_posts_storage
  ON yu_video_visor_posts(storage, status, created_at DESC);
