# Guía SEO y bots de YouPuro Universe

Esta guía deja preparado el patrón para que **toda página actual y futura** sea visible para bots e inteligencias artificiales (Googlebot, ChatGPT, Claude, WhatsApp, Facebook, X, Telegram) sin depender de JavaScript.

## Principio

El HTML inicial de cada URL pública debe traer el contenido completo y legible. JavaScript solo mejora la experiencia (sesión, botones, formularios); nunca es la única vía para leer el contenido. Si un extractor simple ve una página vacía, la página está mal construida para bots.

## Piezas del sistema

- `functions/_lib/seo.js` — utilidades compartidas: escape HTML, cabecera `<head>` con Open Graph/Twitter/canonical/JSON-LD, respuesta HTML con `X-Robots-Tag`, detección de bots y política de robots por ruta.
- `functions/_middleware.js` — middleware global: añade la cabecera `X-Robots-Tag` correcta a toda respuesta HTML (públicas: index/follow; privadas: noindex/nofollow). Respeta la política propia de cada Function.
- `functions/perfil/[usuario].js` — patrón de referencia: renderiza el perfil en servidor con la misma estructura `data-*` de la página interactiva y `js/profile.js` hidrata encima.
- `functions/sitemap.xml.js` — sitemap dinámico: páginas públicas fijas + perfiles públicos desde D1, sin cuentas suspendidas.
- `robots.txt` — permiso explícito para buscadores, IA (ChatGPT-User, GPTBot, Claude-User, ClaudeBot…) y vistas previas sociales; bloqueo solo de `/admin/`, cuenta suspendida y `/api/`.
- `llms.txt` — mapa del sitio en texto plano para asistentes de IA.
- `scripts/verificar-bots.mjs` — verificador automático de una URL con UA de bots.
- Tests: `tests/profile-ssr.test.mjs`, `tests/seo-sitemap.test.mjs` y `tests/seo-bots.test.mjs`.

## Cómo crear una página pública nueva

1. **Si su contenido es estático**, escribe el HTML completo en el archivo e incluye en el `<head>`:
   - `<meta name="robots" content="index, follow, max-image-preview:large">`
   - `<link rel="canonical" href="https://youpuro-universe.pages.dev/<ruta>/">`
   - Open Graph (`og:type`, `og:title`, `og:description`, `og:url`, `og:image`) y Twitter Card. Como `og:image` por defecto usa el logo: `https://ik.imagekit.io/4xirynotr/Logo/3lb77f.png`.
2. **Si su contenido depende de datos o de JavaScript**, crea una Pages Function en la ruta correspondiente que sirva el HTML ya renderizado con las utilidades de `_lib/seo.js` (`seoHead`, `htmlResponse`, `jsonLdScript`), escapando todo contenido de usuario con `esc()`. La página interactiva se hidrata encima con JS.
3. **Añade la ruta** a `STATIC_PATHS` en `functions/sitemap.xml.js` para que entre en el sitemap automáticamente.
4. **Verifica** con `node scripts/verificar-bots.mjs https://youpuro-universe.pages.dev/<ruta>/` y con los tests.
5. Opcional: enlaza la página desde `llms.txt`.

## Cómo crear una página privada

- No incluyas metas de indexación ni la añadas al sitemap.
- El middleware `_middleware.js` ya devuelve `noindex, nofollow` para `/admin`, `cuenta-suspendida.html` y `404.html`. Si la zona privada es otra ruta, añade su caso en `robotsForPath` de `_lib/seo.js` y bloquéala en `robots.txt`.
- Nunca renderices en HTML público datos de cuentas suspendidas ni información privada (contraseñas, sesiones, emails). Las cuentas suspendidas devuelven 404 sin contenido.

## Verificación rápida

```bash
node scripts/verificar-bots.mjs https://youpuro-universe.pages.dev/perfil/prueba_01
node --test tests/*.test.mjs
```

El verificador prueba la URL con User-Agent de Googlebot, ChatGPT-User, GPTBot, Claude-User, ClaudeBot, Facebook, WhatsApp, X y Telegram, además de un curl directo, y confirma que el HTML inicial trae título, Open Graph, contenido real y política de indexación correcta.

## Notas sobre cachés de IA

ChatGPT y Claude pueden conservar una versión anterior de una URL ya visitada. Si tras un cambio muestran contenido viejo, pide la URL en una conversación nueva o con un texto distinto que obligue a volver a descargarla. El servidor siempre responde con el HTML actual completo.
