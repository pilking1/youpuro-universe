// Texto Visor público: /texto-visor/
//
// Sirve el feed ya renderizado en el HTML inicial (mismas tarjetas que
// pinta texto-visor.js desde /api/text-visor), para que bots e IAs lean
// los textos sin ejecutar JavaScript. La consulta es la misma que la de
// la API: publicaciones al azar de cuentas no suspendidas, con su total
// de estrellas. La página interactiva se hidrata encima: el JS detecta
// el feed ya presente y solo lo refresca al pulsar «Descubrir otros
// textos» (sin parpadeo ni texto de carga visible).

import { avatarImageUrl } from '../api/_account.js';
import { interactionsDb } from '../_lib/interactions.js';
import { esc, htmlResponse, seoHead, LOGO_URL } from '../_lib/seo.js';

const MAX_POSTS = 12;

async function feedPosts(db) {
  const now = Math.floor(Date.now() / 1000);
  try {
    const result = await db.prepare(`
      SELECT p.id, p.body, p.created_at, a.id AS user_id, a.username, a.avatar_url
      FROM yu_profile_posts p
      JOIN yu_accounts a ON a.id = p.user_id
      WHERE NOT EXISTS (
        SELECT 1 FROM yu_account_bans b
        WHERE b.user_id = a.id AND b.revoked_at IS NULL
          AND (b.expires_at IS NULL OR b.expires_at > ?)
      )
      ORDER BY RANDOM()
      LIMIT ?
    `).bind(now, MAX_POSTS).all();
    return result.results || [];
  } catch {
    return [];
  }
}

async function starCounts(db, ids) {
  const counts = {};
  if (!ids.length) return counts;
  try {
    const placeholders = ids.map(() => '?').join(',');
    const { results } = await db.prepare(
      `SELECT post_id AS id, COUNT(*) AS stars FROM yu_text_visor_stars WHERE post_id IN (${placeholders}) GROUP BY post_id`
    ).bind(...ids).all();
    for (const row of results || []) counts[row.id] = Number(row.stars) || 0;
  } catch {}
  return counts;
}

async function totalStars(db) {
  try {
    const row = await db.prepare('SELECT COUNT(*) AS total FROM yu_text_visor_stars').first();
    return Number(row?.total) || 0;
  } catch {
    return 0;
  }
}

function formatDate(value) {
  const date = new Date(Number(value) * 1000);
  return Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat('es', { dateStyle: 'medium', timeStyle: 'short' }).format(date)
    : '';
}

// Misma tarjeta que genera js/texto-visor.js (card()), sin estado de
// estrella personal: el visitante anónimo siempre parte sin marcar.
function cardHtml(post, origin, stars) {
  const href = `${origin}/perfil/${encodeURIComponent(post.username)}`;
  const avatarSrc = avatarImageUrl(post.user_id, post.avatar_url);
  const avatarImg = avatarSrc
    ? `<img src="${esc(new URL(avatarSrc, origin).href)}" alt="" loading="lazy">`
    : `<img src="${origin}/assets/icons/avatar-default.svg" alt="" loading="lazy">`;
  const copyUrl = `${href}?post=${encodeURIComponent(post.id)}`;
  return `<article class="text-visor-card" data-id="${esc(post.id)}"><header><a class="text-visor-author" href="${esc(href)}">${avatarImg}<span>@${esc(post.username)}<small>${esc(formatDate(post.created_at))}</small></span></a><span class="text-visor-mark" aria-hidden="true">✦</span></header><p>${esc(post.body)}</p><footer><button type="button" class="text-visor-star" data-star aria-pressed="false" aria-label="Dar estrella"><span class="text-visor-star-icon" data-star-icon aria-hidden="true">★</span> <span data-star-count>${esc(stars)}</span></button><a href="${esc(href)}">Ver perfil ↗</a><button type="button" data-copy="${esc(copyUrl)}">Copiar enlace</button></footer></article>`;
}

async function renderTextoVisor(context) {
  const { env, request } = context;
  const origin = new URL(request.url).origin;
  const canonical = `${origin}/texto-visor/`;
  const db = env?.PARATI_DB;
  const posts = db ? await feedPosts(db) : [];
  let reactions = null;
  try { reactions = interactionsDb(env); } catch { /* la página se sirve sin contadores */ }
  const counts = reactions ? await starCounts(reactions, posts.map(post => post.id)) : {};
  const total = reactions ? await totalStars(reactions) : 0;
  const cards = posts.map(post => cardHtml(post, origin, counts[post.id] || 0)).join('');
  const countText = total ? `${total} estrellas en Texto Visor` : (posts.length ? `${posts.length} textos` : '');
  const emptyHidden = posts.length ? ' hidden' : '';
  const body = `<!doctype html>
<html lang="es">
<head>
  ${seoHead({
    title: 'Texto Visor · YouPuro Universe',
    description: 'Descubre textos y publicaciones recomendadas al azar en YouPuro Universe.',
    canonical,
    image: LOGO_URL
  })}
  <link rel="manifest" href="/manifest.json">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Unbounded:wght@500;700&family=Nunito:wght@500;700;800;900&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="/css/texto-visor.css">
  <link rel="stylesheet" href="/css/logo-brand.css">
  <link rel="stylesheet" href="/css/account.css">
</head>
<body class="text-visor-page">
  <header class="text-visor-top">
    <a class="topbar-brand text-visor-brand" href="/" aria-label="YouPuro Universe — ir a Inicio"><img src="https://ik.imagekit.io/4xirynotr/Logo/3lb77f.png" alt="YouPuro Universe"></a>
    <nav aria-label="Navegación de Texto Visor">
      <a href="/">Inicio</a>
      <a href="/visor/">Visor</a>
    </nav>
  </header>
  <main class="text-visor-main">
    <section class="text-visor-hero">
      <p class="text-visor-kicker">✦ PALABRAS DEL UNIVERSO</p>
      <h1>Texto Visor</h1>
      <p>Publicaciones recomendadas al azar para encontrar una voz, una idea o una historia inesperada.</p>
      <button id="text-visor-refresh" type="button">Descubrir otros textos <span aria-hidden="true">↻</span></button>
    </section>
    <section aria-labelledby="text-visor-heading">
      <div class="text-visor-heading"><h2 id="text-visor-heading">Recomendados para ti</h2><span id="text-visor-count" aria-live="polite">${esc(countText)}</span></div>
      <div id="text-visor-feed" class="text-visor-feed" aria-live="polite" data-server-rendered>${cards}</div>
      <p id="text-visor-empty" class="text-visor-empty"${emptyHidden}>Aún no hay publicaciones de texto disponibles.</p>
    </section>
  </main>
  <footer><a href="/">← Volver a Inicio</a></footer>
  <script src="/js/star-flight.js" defer></script>
  <script src="/js/texto-visor.js" defer></script>
  <script src="/js/logo-aura.js" defer></script>
  <script src="/js/account.js" defer></script>
</body>
</html>`;
  return htmlResponse(body);
}

export async function onRequest(context) {
  const { request, next } = context;
  if (request.method === 'GET') return renderTextoVisor(context);
  return next();
}
