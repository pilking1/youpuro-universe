# Turso staging: guía técnica

Estado a 28-12-2026: preparado y probado en local con node:sqlite. **Aún no verificado en Turso.**

## Variables

| Dónde | Nombre | Tipo |
|---|---|---|
| GitHub → Settings → Secrets and variables → Actions | `TURSO_DATABASE_URL` | secreto |
| GitHub → igual | `TURSO_AUTH_TOKEN` | secreto |
| Cloudflare Pages → Settings → Variables and Secrets → **Preview** | `TURSO_DATABASE_URL` | secreto |
| Cloudflare Pages → Preview | `TURSO_AUTH_TOKEN` | secreto |
| Cloudflare Pages → Preview | `DB_PROVIDER` = `turso` | solo cuando se autorice |

El token es de la base `youpuro-staging` (lectura y escritura). No configures nada en Production.
`DB_PROVIDER` sin valor o `d1` usa D1; `turso` usa Turso; cualquier otro valor devuelve 503.

El workflow necesita además dos secretos en GitHub Actions:

- `TURSO_STAGING_HOST`: hostname completo, copiado de `turso db show youpuro-staging --url` (sin `libsql://`).
- `TURSO_STAGING_MARKER`: valor aleatorio propio (por ejemplo `openssl rand -hex 16`).

## Verificación del destino

El hostname de la URL debe ser idéntico a `TURSO_STAGING_HOST`. Para escribir, la base debe contener además
la marca. La creas tú, una sola vez, resolviendo la base por su nombre (es una escritura):

    turso db shell youpuro-staging

    CREATE TABLE _yu_environment (name TEXT PRIMARY KEY, marker TEXT NOT NULL);
    INSERT INTO _yu_environment VALUES ('youpuro-staging', 'EL_MISMO_VALOR_DEL_SECRETO');

El plan funciona sin la marca; aplicar, smoke e integración se niegan a escribir sin ella.

## Orden de ejecución (workflow "Turso staging")

Un push a `feat/turso-staging-adapter` solo ejecuta pruebas locales y el plan de lectura. Escribir requiere
una marca en el mensaje del commit, y volver a ejecutar un job (re-run) no repite escrituras.

1. `[CF-Pages-Skip] Turso: plan`: revisa destino, lista, hashes y PLAN.
2. `[CF-Pages-Skip] [turso-apply:PLAN]`: aplica solo ese plan.
3. `[CF-Pages-Skip] [turso-smoke]`: crea una tabla temporal y revierte la transacción.
4. `[CF-Pages-Skip] [turso-integration]`: flujos completos.

`[CF-Pages-Skip]` al principio evita el despliegue de Preview. Un commit vacío sirve (`--allow-empty`).

## Seguridad de la integración

Identificadores aleatorios por ejecución, borrado limitado a ellos y comparación del contenido de todas las
tablas antes y después. Si otra persona usa staging a la vez, la comparación fallará: no uses la Preview
mientras corre. Las comprobaciones de restricciones van en transacciones que siempre se revierten.

## Migraciones

`migrate.mjs` aplica `migrations/*.sql` y `staging-only/*.sql`. Cada archivo va en una transacción junto con
su registro en `_yu_turso_migrations` (nombre y SHA-256). Se detiene si hay tablas sin registro o si un
archivo aplicado cambió. No borra nada.

`staging-only/0100_parati_views.sql`: ninguna migración del repositorio crea `parati_views`. El esquema está
reconstruido desde `functions/_lib/views.js`. Compáralo en la consola de D1 (solo lectura):

    SELECT sql FROM sqlite_master WHERE tbl_name = 'parati_views';

## Compatibilidad de módulos

Ningún módulo usa funciones exclusivas de D1 como `exec`, `raw`, `dump` o `withSession`. Todos usan
`prepare/bind/first/all/run/batch` y `meta.changes`, que cubre el adaptador.

| Módulo | Cubierto por `integration.mjs` |
|---|---|
| registro, login, logout, sesiones, permisos | sí |
| account/data, parati-stats, visitas | sí |
| profile, profile-social, text-visor | sí |
| video-visor | solo reacciones (publicar depende de ImageKit) |
| admin (roles y suspensiones) | sí, con un rol `admin` ficticio |
| auth/bootstrap-owner, admin/characters | no: requieren un owner, imborrable en staging |
| account/avatar, avatar-image | no: dependen de B2, sin cambios |
| auth/username*, account/search, páginas SSR, embed, sitemap, video-visor-upload | no |

"No cubierto" significa sin verificar, no incompatible.

## Errores

El adaptador registra `[turso] execute|batch falló: CÓDIGO`, sin SQL, parámetros, URL ni token. No hay
reintento en D1: con `DB_PROVIDER=turso` un fallo llega al handler como error.

## Riesgos

- El esquema de `parati_views` puede diferir del de D1.
- El cliente libSQL se reutiliza entre peticiones del mismo Worker; verificar en Preview que no aparezcan
  errores "Cannot perform I/O on behalf of a different request".
- Cada consulta es una petición HTTP: la latencia puede ser mayor que con D1.
- `meta.last_row_id` es `bigint` (D1 devuelve número); hoy ningún módulo lo usa.
- Si un job se corta a mitad, pueden quedar cuentas `tst…` de esa ejecución (no hay borrado automático posterior).
