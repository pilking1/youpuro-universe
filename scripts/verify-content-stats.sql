-- Solo lectura. Resultado VACIO = todo consistente. Cada fila describe un problema ('issue').

-- A) El contador no coincide con el numero de eventos
SELECT 'stats_mismatch' AS issue, s.content_type, s.content_id,
       s.views AS stats_views, COALESCE(v.n, 0) AS event_count
FROM content_stats s
LEFT JOIN (SELECT content_type, image_id, COUNT(*) AS n FROM parati_views GROUP BY content_type, image_id) v
  ON v.content_type = s.content_type AND v.image_id = s.content_id
WHERE s.views <> COALESCE(v.n, 0)

UNION ALL

-- B) Hay eventos pero no existe fila de contador
SELECT 'missing_stats', v.content_type, v.image_id, 0, v.n
FROM (SELECT content_type, image_id, COUNT(*) AS n FROM parati_views GROUP BY content_type, image_id) v
LEFT JOIN content_stats s ON s.content_type = v.content_type AND s.content_id = v.image_id
WHERE s.content_id IS NULL

UNION ALL

-- C) Visitas que rompen la ventana de 30 min (mismo visitante y contenido, evento posterior)
SELECT 'window_violation', a.content_type, a.image_id, a.id, b.id
FROM parati_views a
JOIN parati_views b
  ON b.content_type = a.content_type AND b.image_id = a.image_id AND b.visitor_hash = a.visitor_hash
 AND b.id < a.id
 AND b.created_at > strftime('%Y-%m-%d %H:%M:%S', a.created_at, '-30 minutes');
