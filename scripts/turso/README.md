# Turso staging: guía técnica

Estado a 31-12-2026: enrutamiento selectivo preparado y pruebas locales aprobadas. No se ha validado una base Turso real ni Cloudflare Pages Preview.

## Alcance de datos

Cuando `DB_PROVIDER=turso`, solo se enrutan a Turso estas cinco tablas:

- `parati_views`
- `parati_reactions`
- `yu_text_visor_stars`
- `yu_video_visor_reactions`
- `yu_profile_stars`

`PARATI_DB` permanece en D1. Cuentas, sesiones, roles, publicaciones, comentarios, moderación, preferencias, historial y metadatos de uploads también permanecen en D1. Video Visor conserva Backblaze B2 para archivos y no sustituye ImageKit.

## Migraciones

El migrador de staging (`node scripts/turso/migrate.mjs`) carga únicamente `migrations/turso/0001_interacciones.sql`, con el esquema autorizado para esas cinco tablas. No apliques a Turso las migraciones del esquema completo D1 ni archivos bajo `staging-only/`. `scripts/turso/common.mjs` conserva la carga de migraciones D1 exclusivamente como referencia para pruebas locales SQLite.

El esquema de `parati_views` debe contrastarse con la definición D1 antes de cualquier validación real. No se ha aplicado ni validado ninguna migración remota durante esta integración.

## Pruebas y workflow

`npm test` y los tests `tests/turso-*.test.mjs` son locales y no requieren credenciales de base de datos. `scripts/turso/integration.mjs` ejecuta los handlers contra SQLite local desde el harness de pruebas; su ejecución directa está deshabilitada. No ejecutar esa prueba contra Turso: cubre cuentas, sesiones, publicaciones y otros datos que no están autorizados para salir de D1.

El workflow `.github/workflows/turso-staging.yml` se activa solo en la rama `integration/turso-selective-b2`. Ejecuta pruebas sin credenciales y un plan de migraciones de solo lectura si los secretos de Actions están configurados. La aplicación de migraciones y el smoke test de escritura requieren marcas explícitas en el mensaje del commit. No contiene una etapa de integración remota de cuentas/publicaciones. El workflow no se ha ejecutado en GitHub.

## Configuración futura (no aplicada)

Para una validación autorizada de Preview, configurar los secretos de staging únicamente en el entorno apropiado de GitHub Actions y las variables necesarias solo en Cloudflare Pages Preview. `DB_PROVIDER=turso` debe habilitarse únicamente tras revisar el destino; `PARATI_DB` seguirá siendo D1. No configurar staging en Production ni copiar secretos a archivos o commits.

El workflow verifica el hostname completo mediante `TURSO_STAGING_HOST` y exige `TURSO_STAGING_MARKER` para pasos de escritura. Aun así, no se ha creado la marca ni se ha ejecutado ningún paso remoto en esta tarea.

## Compatibilidad y límites verificados

El adaptador expone la interfaz D1-compatible usada por las consultas, filtrando SQL mediante allowlist. Un error de Turso no redirige silenciosamente datos a otra base. Las pruebas cubren el routing permitido y el rechazo de tablas no autorizadas. La suite no equivale a una validación de Preview, del build de Cloudflare Pages ni de una base real.
