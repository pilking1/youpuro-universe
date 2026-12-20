-- NO es una migracion (no ponerlo en /migrations). Reconstruye content_stats desde parati_views.
-- Ejecutar SIEMPRE como un lote atomico (db.batch / lote de la API de D1), solo con autorizacion.
-- No borra y reinserta: UPSERT + limpieza de huerfanos, asi un contador nunca pasa por 0 y una visita
-- concurrente no se pierde (D1 serializa las escrituras: queda antes o despues de la sentencia).

-- (1) Recalcula cada contador desde los eventos
INSERT INTO content_stats (content_type, content_id, views, updated_at)
SELECT content_type, image_id, COUNT(*), MAX(created_at)
FROM parati_views
WHERE 1 = 1
GROUP BY content_type, image_id
ON CONFLICT (content_type, content_id)
DO UPDATE SET views = excluded.views, updated_at = excluded.updated_at;

-- (2) Elimina contadores sin ningun evento
DELETE FROM content_stats
WHERE NOT EXISTS (
  SELECT 1 FROM parati_views v
  WHERE v.content_type = content_stats.content_type AND v.image_id = content_stats.content_id
);
