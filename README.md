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


## Contadores compartidos de Para ti

La función `/api/parati-stats` utiliza una base de datos Cloudflare D1 con el binding `PARATI_DB`. Las reacciones de visitantes sin sesión usan un identificador anónimo por navegador. Cuando alguien inicia sesión, sus favoritos y estrellas se vinculan a un hash interno de su cuenta. Las listas privadas no se exponen: la interfaz pública muestra únicamente totales agregados.

Antes de activar esta función en producción:

1. Crear una base de datos D1 desde Cloudflare y ejecutar el SQL de `migrations/0001_parati_reactions.sql`.
2. En el proyecto Pages, abrir **Settings → Bindings → Add → D1 database bindings**.
3. Añadir el binding con variable **PARATI_DB** y seleccionar la base de datos creada.
4. Guardar y volver a desplegar el proyecto.

Los visitantes sin cuenta se identifican por navegador/dispositivo; al iniciar sesión, las reacciones pasan a usar un identificador hash de cuenta para sincronizarse entre dispositivos. Si un visitante sin cuenta borra los datos del navegador, podrá generar un identificador nuevo.


## Cuentas privadas y sincronización

El sistema de cuentas utiliza Cloudflare Pages Functions y la misma base de datos D1 que los contadores de Para ti. Solo solicita nombre de usuario y contraseña. No requiere correo, teléfono ni nombre real.

Antes de activar estas funciones en producción:

1. Crear una base de datos D1 en Cloudflare.
2. Ejecutar en orden las migraciones incluidas en el repositorio: `0001_parati_reactions.sql`, `0002_youpuro_accounts.sql`, `0003_account_security_questions.sql`, `0005_reserved_names.sql`, `0006_admin_moderation.sql` y `0007_unique_owner.sql`. La migración `0005` añade las claves normalizadas y reserva nombres oficiales; `0006` crea roles y auditoría; `0007` impide que existan dos cuentas con el rol `owner`.
**Nota de esquema:** en este repositorio no existe un archivo `0004`. La tabla `parati_views` es usada por el código, pero su migración de creación no está incluida aquí. Antes de crear una D1 completamente nueva, hay que verificar y documentar el origen de esa tabla; no inventar ni registrar una migración `0004` para saltar el hueco. En una D1 existente, comprobar primero su esquema e historial antes de aplicar migraciones pendientes.

3. En Cloudflare Pages → Settings → Bindings, añadir el binding D1 con el nombre exacto `PARATI_DB`.
4. Guardar y desplegar.

### Cuenta propietaria oficial (solo beta)

La ruta `POST /api/auth/bootstrap-owner` crea la cuenta fija `YouPuro` con el rol `owner`. No elimina ni modifica su reserva en `reserved_names`, por lo que el registro público seguirá rechazando ese nombre.

Para probarla de forma segura:

1. Aplicar primero `0006_admin_moderation.sql` y después `0007_unique_owner.sql` en la base D1 de **Preview/staging**.
2. Configurar `OWNER_BOOTSTRAP_SECRET` como secreto del entorno **Preview** de Cloudflare Pages. Debe ser aleatorio y tener al menos 40 caracteres. Nunca incluirlo en el frontend, en archivos del repositorio ni en mensajes públicos.
3. Desplegar la rama de beta y probar la ruta únicamente en su URL de Preview.
4. Ejecutar el bootstrap una sola vez. Si la cuenta se crea pero falla la apertura de sesión, iniciar sesión manualmente con el usuario `YouPuro`; no repetir el bootstrap.
5. No configurar el secreto ni ejecutar esta ruta en Production hasta completar y aprobar todas las pruebas de beta.

La migración `0007` usa un índice único parcial como protección definitiva contra dos solicitudes simultáneas de creación del propietario.

Las contraseñas se derivan con PBKDF2-SHA-256 y sal aleatoria; las sesiones usan cookies HttpOnly, Secure y SameSite. Los códigos de recuperación se guardan como hash y solo se muestran al crear la cuenta o regenerarlos mediante recuperación. No se almacenan contraseñas ni códigos en texto legible.

Los favoritos, estrellas e historial se vinculan a un identificador interno de cuenta. La consulta de datos exige una sesión válida. Los datos personales de cada cuenta no se exponen públicamente; los contadores de reacciones solo muestran totales agregados.

**Importante:** sin correo ni teléfono, el código de recuperación es imprescindible. Si se pierde, no existe un método automático para demostrar la propiedad de la cuenta.


Las cuentas pueden configurar opcionalmente dos preguntas y respuestas de seguridad propias. Si se configuran, ambas respuestas serán necesarias para recuperar la contraseña; si se dejan vacías, se mantiene el código de recuperación. Las respuestas se normalizan y se derivan con PBKDF2-SHA-256 y sal aleatoria; nunca se guardan en texto legible. Las preguntas pueden contener hasta 120 caracteres y las respuestas hasta 200, incluidos símbolos y emojis. Las cuentas creadas antes de esta función no tendrán preguntas y podrán seguir usando su código de recuperación.
