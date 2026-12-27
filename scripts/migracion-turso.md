# Pasar vistas y likes a Turso

Variables (por entorno): `INTERACTIONS_PROVIDER` (`d1` por defecto o `turso`), `INTERACTIONS_FROZEN`,
y los secretos `TURSO_DATABASE_URL` y `TURSO_AUTH_TOKEN`. `DB_PROVIDER` ya no se usa.
Cada cambio de variable necesita un nuevo despliegue.

Usar una base Turso distinta para staging y para producción. Primero todo el proceso en staging.

1. Revisar primero el historial de migraciones de D1 staging. Aplicar, solo si están pendientes y en este orden, las migraciones de esta rama: `0016_video_visor_b2.sql`, `0017_video_visor_b2_deletions.sql`, `0018_parati_views.sql` y `0019_video_visor_upload_authorizations.sql`.
   Staging ya tiene una migración distinta llamada `0016_weilis_ai.sql`; no volver a aplicarla ni sustituirla. Wrangler registra los nombres completos, pero antes de ejecutar hay que confirmar cada archivo como pendiente con `wrangler d1 migrations list`. No usar `--force` ni aplicar archivos ya registrados.
   La migración 0019 es necesaria para el endpoint de autorización de transferencias B2; no desplegar el código de esta rama en staging sin ella.
2. Desplegar este código sin `INTERACTIONS_PROVIDER`. Todo sigue en D1.
3. Poner `INTERACTIONS_FROZEN=true` y volver a desplegar. No usar URL de despliegues antiguos: siguen escribiendo en D1.
4. Exportar cada tabla que exista (la exportación bloquea D1 mientras dura):

       npx wrangler d1 export NOMBRE_BASE --remote --no-schema --table=parati_reactions --output=export/parati_reactions.sql

   Repetir con `parati_views`, `yu_text_visor_stars`, `yu_profile_stars` y `yu_video_visor_reactions`.
5. Simular: `node scripts/migrar-interacciones.mjs export/*.sql`.
   Comparar las filas con `SELECT COUNT(*)` de cada tabla en D1.
6. Copiar: `node scripts/migrar-interacciones.mjs export/*.sql --aplicar` con las dos variables de Turso
   en la terminal (requiere `npm install`). Debe terminar en "Copia verificada".
7. Poner `INTERACTIONS_PROVIDER=turso`, los dos secretos, quitar `INTERACTIONS_FROZEN` y desplegar.
8. Probar vista, estrella, guardado, sincronización de cuenta y borrado de una publicación.
9. Borrar `export/`: contiene identificadores de usuarios y visitantes.

## Vuelta atrás
Antes del paso 7 basta con quitar `INTERACTIONS_FROZEN`. Después de que Turso haya recibido escrituras,
volver a `d1` pierde esas reacciones salvo que se copien de vuelta (no hay script inverso).

## Límites conocidos
- Sincronización de cuenta: Turso y D1 se guardan en dos lotes; si falla el segundo, repetirla lo corrige.
- Si falla la limpieza en Turso al borrar una publicación, queda el registro `orphan_reactions` en los logs.
