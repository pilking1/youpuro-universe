# Auditoría final Turso Interacciones — YouPuro Universe

Fecha: 2026-12-27. Trabajo realizado sobre una copia independiente del árbol contenido en `youpuro-universe-turso-interacciones.zip`. No se modificó `main`, no se fusionó PR, no se desplegó, no se cambiaron secretos/variables, no se ejecutaron migraciones reales y no se tocó Weilis AI.

## Resultado ejecutivo

La implementación queda preparada para revisión y activación posterior únicamente en staging. `PARATI_DB` continúa siendo D1 para cuentas, sesiones, contraseñas, roles, OWNER, moderación, perfiles, publicaciones, comentarios, historial y preferencias. `INTERACTIONS_DB`/Turso es el único escritor cuando `INTERACTIONS_PROVIDER=turso` para `parati_views`, `parati_reactions`, `yu_text_visor_stars`, `yu_video_visor_reactions` y `yu_profile_stars`. No hay escrituras dobles ni fallback silencioso a D1.

La corrección adicional aplicada en esta auditoría restaura en `video-visor/index.html` la marca oficial, `logo-brand.css` y `logo-aura.js`, y añade `npm test` para reproducir las pruebas principales.

## Cobertura auditada

Se localizaron y revisaron las rutas de lectura/escritura de Para ti (`functions/api/parati-stats.js` y `functions/_lib/views.js`), sincronización de cuenta, Texto Visor API y SSR, perfiles/embeds, Vídeo Visor, borrado de publicaciones y feed. También se revisaron los índices, claves primarias, `CHECK` de tipos de reacción, rate limits, identidad anónima, cuentas suspendidas y consultas agregadas.

Las tablas de interacciones en Turso no tienen claves foráneas hacia D1 por diseño: las entidades padre viven en otra base. El código valida la existencia/autorización en D1 y elimina reacciones relacionadas explícitamente cuando corresponde. Un fallo posterior al borrado D1 en la limpieza Turso no reintroduce datos ni rompe la respuesta; queda registrado como `orphan_reactions` para reparación/auditoría.

## Importación D1 → Turso

`scripts/migrar-interacciones.mjs` conserva filas individuales, `id` de visitas, `event_id`, hashes de visitantes anónimos, hashes de cuentas y fechas originales. Usa `INSERT OR IGNORE`, rechaza por defecto destinos no vacíos, soporta `--reanudar` para copias interrumpidas, verifica fila a fila y reporta origen/destino/faltantes/sobrantes. Solo lee exports SQL de D1; no modifica ni borra D1. La guía de aplicación está en `scripts/migracion-turso.md` y limita explícitamente la conexión a staging antes de cualquier activación.

## B2 privado

Se conserva el flujo de `integration/video-visor-b2-main`: B2 privado, URLs prefirmadas, validación HEAD, límites de tamaño/duración, borrado físico con registro y reintento. Las publicaciones heredadas con `storage=imagekit` siguen sirviéndose por ImageKit; no se recuperó una subida antigua ni se mezclaron credenciales.

## Pruebas

Ejecución final local con Node 22.23.4 y Chromium de Playwright: **170/170 aprobadas, 0 fallos**. Las pruebas de Turso usan clientes libSQL/SQLite simulados; no se conectó a una base Turso real porque la restricción exige no activar staging ni cambiar secretos. Por tanto, queda pendiente como validación manual posterior una prueba contra una base Turso de staging aislada.

La ejecución inicial indicó los problemas reportados: la marca/aura faltaba en Vídeo Visor y la prueba UI no podía arrancar sin Playwright. La marca se corrigió. El fallo de `tests/d1/cuentas.test.mjs` observado al invocar manualmente también fue ambiental (`wrangler` no instalado) y no forma parte del comando CI existente (`node --test tests/*.test.mjs`).

## Orden de aplicación — solo staging, cuando se autorice

1. Aplicar en D1 staging las migraciones D1 pendientes en el orden existente, incluyendo `0018_parati_views.sql`, sin borrar ni reescribir datos.
2. Desplegar el código con `INTERACTIONS_PROVIDER` ausente: todo permanece en D1.
3. Congelar escrituras con `INTERACTIONS_FROZEN=true` y desplegar.
4. Exportar desde D1 staging cada tabla de interacción indicada en la guía.
5. Ejecutar la simulación del importador y comparar conteos.
6. Ejecutar la copia con `--aplicar` usando exclusivamente URL/token de Turso staging; revisar el informe fila a fila.
7. Probar lecturas y escrituras en staging con `INTERACTIONS_PROVIDER=turso`; solo después retirar el congelamiento.
8. Mantener los exports fuera del repositorio y eliminarlos tras la verificación, porque contienen identificadores.

No se ejecutó ninguno de esos pasos contra staging real en esta auditoría.

## Limitaciones y pendientes

No se entregaron por separado los tres ZIP originales `main`, `feat/turso-staging-adapter` e `integration/video-visor-b2-main`; el adjunto solo contenía el árbol combinado, el parche de Claude y el ZIP del proyecto. Por ello no fue posible hacer una comparación byte a byte contra esas tres referencias originales. Sí se verificó el árbol B2 presente, sus migraciones y sus pruebas de compatibilidad.

La verificación externa contra Turso real queda deliberadamente pendiente y debe hacerse solo con una base staging dedicada. No activar producción ni reutilizar URLs/token de despliegues antiguos.
