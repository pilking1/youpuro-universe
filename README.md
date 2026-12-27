# YouPuro Universe

Aplicación web progresiva (PWA) de YouPuro para explorar personajes y colecciones visuales. Interfaz optimizada para móvil, con estética oscura, violeta eléctrico y acentos verde neón.

## Producción

- Sitio: https://youpuro-universe.pages.dev/
- Repositorio: https://github.com/pilking1/youpuro-universe
- Rama principal: `main`
- Plataforma: Cloudflare Pages
- No requiere APK para actualizar contenido o publicar cambios web.

## Estructura actual

```text
/
├── index.html
├── 404.html
├── README.md
├── _headers
├── manifest.json
├── service-worker.js
├── robots.txt
├── sitemap.xml
├── assets/
│   └── icons/
├── css/
│   └── style.css
├── data/
│   └── wallpapers.json
├── favoritos/
│   └── index.html
├── galeria/
│   └── index.html
├── functions/
│   └── api/
│       └── imagekit.js
├── js/
│   ├── app.js
│   ├── catalog.js
│   ├── gallery-cylinder3d.js
│   ├── home-gallery3d.js
│   └── logo-aura.js
└── personajes/
    ├── index.html
    ├── embajador/
    ├── interguene/
    ├── pexvell/
    ├── pyrapuro/
    ├── weilis/
    └── zeltraunia/
```

Esta es la estructura del repositorio en el momento de esta actualización. No mover archivos de Cloudflare Pages Functions fuera de `functions/`.

## Arquitectura de imágenes

- ImageKit es la fuente remota de imágenes.
- `functions/api/imagekit.js` expone el endpoint `/api/imagekit` y consulta la API de ImageKit desde el servidor.
- La clave privada se configura en Cloudflare como secreto `IMAGEKIT_PRIVATE_KEY`. Nunca guardar esa clave en archivos públicos ni en JavaScript del navegador.
- `js/app.js` integra los archivos remotos con el catálogo utilizado por las galerías.
- `js/home-gallery3d.js` alimenta el visualizador 3D principal desde el endpoint remoto.
- `data/wallpapers.json` y `js/catalog.js` forman parte del respaldo/catálogo local. No vaciarlos ni eliminarlos sin verificar todos sus consumidores.
- No volver a introducir Postimg como proveedor de fondos. Las referencias antiguas de identidad visual (logo, icono o metadatos) deben revisarse por separado antes de cambiarlas.

### Reglas para imágenes

1. Mantener nombres de archivo descriptivos y consistentes en ImageKit.
2. Evitar duplicar una imagen con varias entradas o URLs.
3. Conservar los identificadores estables que usa la aplicación para favoritos.
4. No cambiar la estructura de carpetas de ImageKit desde el código.
5. Verificar la carga en la galería normal y en el visualizador 3D antes de publicar.

## Rutas principales

- `/`: inicio y galería principal.
- `/galeria/`: biblioteca y visualizador de la colección.
- `/favoritos/`: fondos guardados localmente en el dispositivo.
- `/personajes/`: índice de personajes.
- `/personajes/<id>/`: página individual de cada personaje.

## Desarrollo local

No abrir `index.html` directamente como archivo. Desde la raíz del proyecto, iniciar un servidor estático:

```bash
python -m http.server 8000
```

Abrir http://localhost:8000.

La ruta `/api/imagekit` depende de Cloudflare Pages Functions y de la variable secreta configurada en Cloudflare. Una prueba local del frontend sin emular esa función no valida la integración remota.

## Publicación en Cloudflare Pages

- Framework preset: None.
- Build command: vacío.
- Build output directory: `/` (raíz del repositorio).
- Rama de producción: confirmar en la configuración de Cloudflare Pages.

Los cambios en la rama conectada se publican mediante el despliegue automático de Cloudflare Pages. Confirmar que el despliegue terminó correctamente antes de probar producción.

## Service Worker y caché

`service-worker.js` controla la caché de recursos de la aplicación y utiliza estrategia de red con respaldo en caché. Cuando se cambien recursos estáticos, revisar la versión de caché para que los dispositivos reciban los archivos nuevos. No cambiar la estrategia ni excluir rutas sin probar navegación, galerías y funciones.

## Reglas de mantenimiento

- Mantener `main` como rama estable de producción.
- Hacer cambios estructurales en una rama de trabajo y conservar una rama de respaldo antes de reorganizaciones.
- No eliminar ni renombrar archivos hasta buscar todas sus referencias en HTML, CSS, JavaScript, manifest y Service Worker.
- No mover `functions/api/imagekit.js` fuera de `functions/`.
- No dividir ni renombrar `css/style.css` en una sola operación: primero mapear dependencias y validar el orden de carga.
- Mantener intactos los contratos de datos que usan los visualizadores 3D y los favoritos.
- Probar en móvil: inicio, búsqueda, filtros, vista previa, doble toque/favoritos, descarga, galería, visualizador 3D, menú e instalación PWA.

## Seguridad

- La clave privada de ImageKit debe existir únicamente como secreto de entorno en Cloudflare.
- No publicar tokens, claves privadas ni credenciales en el repositorio.
- Validar entradas y respuestas de la función de ImageKit.
- Distribuir únicamente imágenes propias o con permiso de uso.


## Turso staging (integración opt-in)

Las Pages Functions pueden usar Turso mediante `@libsql/client/web` sin reescribir los handlers: el middleware crea un adaptador compatible con `prepare`, `bind`, `first`, `all`, `run` y `batch`, y lo expone temporalmente como `env.PARATI_DB`. `batch()` se envía a libSQL con modo `write`, conservando la transacción usada por bootstrap y moderación; `run()` conserva `meta.changes` y `meta.last_row_id`.

Para el proyecto de staging, configurar únicamente en el entorno de staging `DB_PROVIDER=turso` y los secretos `TURSO_DATABASE_URL` y `TURSO_AUTH_TOKEN`, apuntando a la base `youpuro-staging`. No guardar esos valores en el repositorio, archivos públicos, logs ni commits. D1 sigue siendo el proveedor predeterminado: si `DB_PROVIDER` no es exactamente `turso`, se conserva el binding D1 aunque existan credenciales Turso. Si Turso está seleccionado y falta cualquier credencial, la solicitud termina con un error 503 seguro y no cambia silenciosamente a D1. Por tanto, esta integración no sustituye ni elimina la configuración D1 de producción.

### Migraciones de Turso staging

Aplicar los archivos existentes, sin cambiar su contenido ni inventar una migración adicional, en este orden real:

1. `migrations/0001_parati_reactions.sql`
2. `migrations/0002_youpuro_accounts.sql`
3. `migrations/0003_account_security_questions.sql`
4. `migrations/0005_reserved_names.sql`
5. `migrations/0006_admin_moderation.sql`
6. `migrations/0007_unique_owner.sql`
7. `migrations/0008_protect_owner.sql`
8. `migrations/0009_account_avatar.sql`
9. `migrations/0010_public_profiles.sql`
10. `migrations/0011_profile_social.sql`
11. `migrations/0012_managed_character_accounts.sql`
12. `migrations/0013_managed_accounts_no_privileges.sql`
13. `migrations/0014_text_visor_stars.sql`
14. `migrations/0015_video_visor.sql`

Las migraciones son SQL SQLite existente y se mantienen intactas en esta fase. Antes de aplicarlas a staging hay que comprobar que la base está vacía o que su esquema corresponde exactamente a este orden; en particular, `0005` puede encontrar colisiones y `0008`/`0013` instalan triggers de protección. No ejecutar el bootstrap de owner ni operaciones de escritura sobre producción como parte de esta integración.


## Contadores compartidos de Para ti

La función `/api/parati-stats` utiliza una base de datos Cloudflare D1 con el binding `PARATI_DB`. Las reacciones de visitantes sin sesión usan un identificador anónimo por navegador. Cuando alguien inicia sesión, sus favoritos y estrellas se vinculan a un hash interno de su cuenta. Las listas privadas no se exponen: la interfaz pública muestra únicamente totales agregados.

Antes de activar esta función en producción:

1. Crear una base de datos D1 desde Cloudflare y ejecutar el SQL de `migrations/0001_parati_reactions.sql`.
2. En el proyecto Pages, abrir **Settings → Bindings → Add → D1 database bindings**.
3. Añadir el binding con variable **PARATI_DB** y seleccionar la base de datos creada.
4. Guardar y volver a desplegar el proyecto.

Los visitantes sin cuenta se identifican por navegador/dispositivo; al iniciar sesión, las reacciones pasan a usar un identificador hash de cuenta para sincronizarse entre dispositivos. Si un visitante sin cuenta borra los datos del navegador, podrá generar un identificador nuevo.


## Cuentas privadas, permisos y moderación

El sistema nuevo de cuentas utiliza Cloudflare Pages Functions y el binding D1 `PARATI_DB`. Permite registro e inicio de sesión con nombre de usuario y contraseña; las sesiones se guardan como hashes y se entregan mediante cookies HttpOnly, Secure y SameSite. Los favoritos, estrellas, historial y preferencias se sincronizan con la cuenta.

No se ofrece recuperación automática de contraseña: la interfaz informa que, si se pierde la contraseña, no se podrá recuperar la cuenta. No documentar ni prometer códigos de recuperación o preguntas de seguridad para esta versión.

### Roles y moderación

- `user`: cuenta normal.
- `moderator`: moderación limitada, con suspensiones temporales de hasta 7 días.
- `admin`: administración y moderación con límites superiores.
- `owner`: propietario único, protegido por restricciones de aplicación y triggers D1.

Las suspensiones temporales y definitivas se verifican en autenticación, sincronización y operaciones del Visor. Las acciones administrativas quedan registradas en `yu_moderation_log`.

El nombre `YouPuro` permanece reservado para la cuenta oficial. El endpoint de bootstrap `POST /api/auth/bootstrap-owner` permite crearla una sola vez y exige el secreto de entorno `OWNER_BOOTSTRAP_SECRET`; no activar ese secreto ni llamar al endpoint hasta que la base de datos de destino tenga todas las migraciones verificadas y exista autorización expresa para crear la cuenta. Nunca incluir el secreto en el repositorio, HTML, JavaScript público, logs o mensajes.

### Migraciones del sistema nuevo

Aplicar únicamente en la D1 de destino correcta, después de comprobar su identidad y realizar una copia de seguridad:

1. `migrations/0001_parati_reactions.sql`
2. `migrations/0002_youpuro_accounts.sql`
3. `migrations/0003_account_security_questions.sql`
4. `migrations/0005_reserved_names.sql`
5. `migrations/0006_admin_moderation.sql`
6. `migrations/0007_unique_owner.sql`
7. `migrations/0008_protect_owner.sql`
8. `migrations/0009_account_avatar.sql`
9. `migrations/0010_public_profiles.sql`
10. `migrations/0011_profile_social.sql`
11. `migrations/0012_managed_character_accounts.sql`
12. `migrations/0013_managed_accounts_no_privileges.sql`
13. `migrations/0014_text_visor_stars.sql`
14. `migrations/0015_video_visor.sql`

La migración `0005` normaliza nombres de usuario y crea un índice único; antes de aplicarla a una base con cuentas existentes hay que comprobar que no haya colisiones de nombres normalizados. La migración `0008` instala protecciones permanentes para la cuenta owner y no debe ejecutarse sin autorización expresa. No ejecutar estas migraciones en producción como parte de una prueba.

### Activación en Cloudflare Pages

Antes de activar cuentas en producción:

1. Confirmar el proyecto Pages, la rama de producción y el binding `PARATI_DB`; no sustituir ni borrar la base que ya usa Para ti.
2. Hacer una copia de seguridad de la D1 de producción y verificar el archivo de respaldo.
3. Ejecutar una prevalidación de esquema y colisiones de nombres sobre una copia aislada de producción.
4. Revisar el plan de migraciones y aprobarlo explícitamente antes de modificar la D1 real.
5. Desplegar el código y comprobar registro, login, sesión, sincronización, moderación y página de suspensión.
6. Configurar `OWNER_BOOTSTRAP_SECRET` solo en el entorno autorizado, crear la cuenta oficial YouPuro una única vez y retirar el secreto inmediatamente después.
7. Verificar que la cuenta owner está protegida y que la versión pública funciona antes de anunciar la activación.

La validación automatizada con una D1 temporal no sustituye la copia de seguridad ni la prevalidación de los datos reales de producción.

## Vídeo Visor

- Ruta pública: `/video-visor/`; es una experiencia independiente de Visor y Texto Visor.
- Solo las cuentas verificadas incluidas en la lista de autorización del servidor (`YouPuro`, `Weilis`, `PexVell` y `Pyrapuro`) pueden solicitar credenciales de subida y publicar. La restricción se comprueba en Pages Functions, no solo en la interfaz.
- Los vídeos se suben directamente a ImageKit mediante una firma temporal generada en el servidor. La clave privada nunca se envía al navegador.
- Configurar también la variable de entorno `IMAGEKIT_PUBLIC_KEY` en Cloudflare Pages; `IMAGEKIT_PRIVATE_KEY` ya debe estar configurada. No guardar claves en el repositorio.
- La carpeta de publicación es `/YouPuro Universe/Videos`. El servidor verifica el identificador del archivo con la API de ImageKit y exige que sea un vídeo de esa carpeta y que no supere 50 MB.
- La interfaz limita los archivos a MP4, WebM o MOV, 50 MB y 90 segundos. El límite de duración se valida en el navegador; el tamaño y tipo se vuelven a comprobar en el servidor.
- Aplicar `migrations/0015_video_visor.sql` una sola vez a la D1 de destino después de hacer respaldo y verificar el binding `PARATI_DB`. No ejecutar la migración sobre una base distinta ni repetirla manualmente si ya figura aplicada.
- La lista de cuentas verificadas está definida en `functions/api/video-visor.js` y `functions/api/video-visor-upload.js`; al conceder una nueva verificación hay que actualizar ambas listas y sus pruebas.
