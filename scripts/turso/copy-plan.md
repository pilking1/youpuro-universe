# Plan de migración de datos D1 → Turso (solo plan, sin ejecutar)

Estado: **documentado, no ejecutado**. No se copiaron datos reales en la
preparación de la fusión. La ejecución requerirá autorización explícita.

## Alcance

Solo las cinco tablas de interacciones, ya existentes en D1 Production:

| Tabla Turso | Origen D1 | Clave única (anti-duplicados) | Columnas a copiar |
|---|---|---|---|
| `parati_reactions` | `0001_parati_reactions.sql` | PK `(image_id, reaction, visitor_hash)` | `image_id, reaction, visitor_hash, created_at` |
| `parati_views` | `0018_parati_views.sql` | `event_id UNIQUE` (+ PK `id`) | `event_id, content_type, image_id, visitor_hash, created_at` (no copiar `id` si colisiona; dejar autoincremental) |
| `yu_text_visor_stars` | `0014_text_visor_stars.sql` | PK `(post_id, visitor_hash)` | `post_id, visitor_hash, created_at` |
| `yu_video_visor_reactions` | `0015_video_visor.sql` | PK `(post_id, visitor_hash, reaction)` | `post_id, visitor_hash, reaction, created_at` |
| `yu_profile_stars` | `0011_profile_social.sql` | PK `(post_id, user_id)` | `post_id, user_id` |

Destino: base Turso Production independiente (a crear solo con autorización),
con `migrations/turso/0001_interacciones.sql` aplicado y ledger verificado.
Sin claves foráneas hacia D1: las referencias a cuentas/posts se validan por
conteo y muestreo, no por FK.

## Procedimiento verificable propuesto

1. **Congelar ventana de corte.** Anunciar mantenimiento breve o usar
   `REACTIONS_READONLY=1` / `INTERACTIONS_FROZEN=true` durante la copia para
   que no entren escrituras nuevas a D1 mientras se copia. Sin ventana de
   corte, haría falta una segunda pasada delta (paso 6).
2. **Exportar desde D1 Production (solo lectura).** Volcado ordenado por PK
   de cada tabla a un artefacto temporal fuera del repo (nunca commiteado),
   con conteo total y checksum SHA-256 por tabla. No modificar D1.
3. **Importar a Turso con inserción idempotente.** Por lotes transaccionales
   con `INSERT OR IGNORE` (o `ON CONFLICT(...) DO NOTHING` con la PK de cada
   tabla). Re-ejecutar la importación es seguro: las restricciones únicas
   descartan duplicados. Nunca `INSERT` a secas ni `REPLACE` (borraría y
   recrearía filas, perdiendo trazabilidad).
4. **Verificar por tabla:** conteo destino == conteo origen; checksum de
   contenido ordenado por PK en ambos lados; muestreo de filas (primeras,
   últimas y aleatorias) comparando valores exactos; cero filas en destino
   sin origen y cero filas origen sin destino. Registrar el resultado por
   tabla antes de continuar.
5. **Activar Turso en Production** (variables `DB_PROVIDER=turso`,
   `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`) y probar en vivo: sesión D1 OK,
   contadores de las 5 tablas coinciden con lo verificado, embed/captura OK,
   sin HTTP 500.
6. **Delta final (si no hubo congelamiento total):** repetir exportación
   incremental por `created_at`/PK mayor que el corte y re-importar con la
   misma inserción idempotente; reverificar conteos y checksums.
7. **Conservar D1 intacto** tras la activación (no borrar las tablas en D1)
   durante un periodo de observación acordado.

## Consistencia y anti-duplicados

- Fuente de verdad durante la copia: D1 (solo lectura).
- Idempotencia garantizada por las PK/`UNIQUE(event_id)` ya presentes en
  ambas bases; `INSERT OR IGNORE` hace la copia reanudable y repetible.
- Checksums por tabla (filas ordenadas por PK, valores tal cual) detectan
  cualquier divergencia antes de activar Turso.
- Escrituras durante la ventana: bloqueadas por congelamiento o capturadas
  en el delta del paso 6. Nunca escribir en ambos proveedores a la vez
  (el código enruta a un solo proveedor según `DB_PROVIDER`).

## Reversión

1. Retirar `DB_PROVIDER=turso` de Production (vuelve a D1 por diseño, sin
   fallback silencioso mientras está activo).
2. D1 conserva sus tablas originales intactas: no hay pérdida si la copia
   se aborta antes de activar Turso.
3. Si ya se activó Turso y hubo escrituras nuevas solo en Turso, revertir
   exige exportar ese delta desde Turso y re-importarlo en D1 con la misma
   inserción idempotente antes de volver a D1. Por eso se recomienda
   observar en Preview/ventana corta antes de dar por buena la migración.
4. No borrar bases ni tablas en ningún paso de reversión.

## Fuera de alcance en esta fase

- Crear la base Turso Production.
- Copiar datos reales.
- Ejecutar migraciones en D1 Production.
- Activar Turso en Production.
