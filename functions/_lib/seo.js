// Utilidades SEO compartidas por todas las Functions del sitio.
//
// Objetivo: que cualquier cliente sin JavaScript (ChatGPT, Claude,
// WhatsApp, Facebook, X, Telegram, Googlebot o un curl directo) reciba
// el contenido completo en el HTML inicial. Las páginas futuras deben
// usar estas funciones en vez de reinventar metas y escapes.

export const SITE_NAME = 'YouPuro Universe';
export const SITE_ORIGIN = 'https://youpuro-universe.pages.dev';
export const LOGO_URL = 'https://ik.imagekit.io/4xirynotr/Logo/3lb77f.png';
export const INDEX_FOLLOW = 'index, follow, max-image-preview:large';
export const NOINDEX = 'noindex, nofollow';

// Patrones de rastreadores y extractores conocidos, incluidos los de IA.
// Se usa solo como señal informativa: el HTML inicial ya trae el contenido
// completo para todos, sin depender de esta lista.
const BOT_PATTERN = /(GPTBot|ChatGPT-User|OAI-SearchBot|ClaudeBot|Claude-User|Claude-SearchBot|anthropic-ai|facebookexternalhit|Meta-ExternalAgent|Twitterbot|WhatsApp|TelegramBot|Slackbot|Discordbot|LinkedInBot|Googlebot|Bingbot|Applebot|DuckDuckBot|YandexBot|Baiduspider|CCBot|Bytespider|cohere-ai|PerplexityBot|Applebot-Extended)/i;

export function isBotRequest(request) {
  return BOT_PATTERN.test(request.headers.get('User-Agent') || '');
}

// Escape HTML para contenido de usuario y valores de atributos.
export function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// JSON-LD válido dentro de <script>: se escapan solo <, > y & como unicode
// para que ningún contenido pueda cerrar el bloque, sin romper el JSON.
export function jsonLdScript(data) {
  const json = JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026');
  return `<script type="application/ld+json">${json}</script>`;
}

// Respuesta HTML con política de indexación explícita en cabecera.
export function htmlResponse(body, { status = 200, robots = INDEX_FOLLOW, cache = 'public, max-age=300, s-maxage=300' } = {}) {
  return new Response(body, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': cache,
      'X-Robots-Tag': robots
    }
  });
}

// Cabecera <head> completa y uniforme para páginas renderizadas en servidor.
// ogType: 'website' por defecto; 'profile' para perfiles.
export function seoHead({ title, description, canonical, image = LOGO_URL, ogType = 'website', jsonLd = null, themeColor = '#07080b' }) {
  const imageMeta = image
    ? `\n  <meta property="og:image" content="${esc(image)}">\n  <meta name="twitter:card" content="summary_large_image">\n  <meta name="twitter:image" content="${esc(image)}">`
    : '\n  <meta name="twitter:card" content="summary">';
  const ld = jsonLd ? `\n  ${jsonLdScript(jsonLd)}` : '';
  return `<meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <meta name="theme-color" content="${esc(themeColor)}">
  <meta name="description" content="${esc(description)}">
  <meta name="robots" content="${esc(INDEX_FOLLOW)}">
  <meta property="og:type" content="${esc(ogType)}">
  <meta property="og:site_name" content="${SITE_NAME}">
  <meta property="og:title" content="${esc(title)}">
  <meta property="og:description" content="${esc(description)}">
  <meta property="og:url" content="${esc(canonical)}">${imageMeta}
  <meta name="twitter:title" content="${esc(title)}">
  <meta name="twitter:description" content="${esc(description)}">
  <title>${esc(title)}</title>
  <link rel="canonical" href="${esc(canonical)}">${ld}`;
}

// Política de indexación por ruta para el middleware global (_middleware.js).
// Devuelve null cuando no debe tocarse la respuesta (APIs, assets, SW).
export function robotsForPath(pathname) {
  if (pathname.startsWith('/api/') || pathname.startsWith('/css/') || pathname.startsWith('/js/') ||
      pathname.startsWith('/assets/') || pathname.startsWith('/data/') || pathname === '/service-worker.js' ||
      pathname === '/manifest.json') {
    return null;
  }
  // El post incrustable es un marco para sitios externos, no una página indexable.
  if (pathname.startsWith('/embed/')) {
    return NOINDEX;
  }
  if (pathname.startsWith('/admin') || pathname === '/cuenta-suspendida.html' || pathname === '/404.html') {
    return NOINDEX;
  }
  if (pathname.startsWith('/perfil/') && pathname.length > '/perfil/'.length) {
    // El contenido real de cuentas suspendidas lo marca la propia Function
    // de perfil con 404; aquí solo se asegura la política general.
    return INDEX_FOLLOW;
  }
  return INDEX_FOLLOW;
}
