// Post incrustable para sitios web externos: /embed/post?u=<usuario>&post=<id>&theme=dark|light
//
// Página mínima y autónoma (sin la app completa): avatar, autor, texto,
// fecha y acciones (estrella, comentar, ver en YouPuro Universe). Se sirve
// con frame-ancestors * para que cualquier sitio anfitrión pueda incrustarla
// en un <iframe>; dentro del embed no se ejecutan scripts (CSP sin script-src).
// El alto se ajusta solo: el iframe avisa al padre con postMessage y el
// script js/youpuro-embed.js (incluido en el código que se copia) lo aplica.

import { validateUsername, avatarImageUrl } from '../api/_account.js';
import { getAccountAccess } from '../api/_permissions.js';
import { esc, NOINDEX } from '../_lib/seo.js';

function embedPage({ title, description, body, theme = 'dark', image, lang = 'es', captureMode = false }) {
  const dark = theme !== 'light';
  const bg = dark ? '#07080b' : '#f4f2f8';
  const card = dark ? '#131118' : '#ffffff';
  const ink = dark ? '#f5f1ff' : '#14101d';
  const muted = dark ? '#a99dbb' : '#6b6478';
  const line = dark ? '#ffffff1c' : '#14101d1a';
  const accent = '#39ff88';
  return `<!doctype html>
<html lang="${lang === 'en' ? 'en' : 'es'}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="${NOINDEX}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
${image ? `<meta property="og:image" content="${esc(image)}">` : ''}
<title>${esc(title)}</title>
<style>
  *{box-sizing:border-box}
  html,body{margin:0;padding:0;background:${bg};color:${ink};font-family:"DM Sans",system-ui,-apple-system,"Segoe UI",sans-serif}
  body{padding:10px}
  .yu-embed-post{border:1px solid ${line};border-radius:18px;background:${card};padding:16px 18px 14px;box-shadow:0 10px 28px #00000014}
  .yu-embed-head{display:flex;align-items:center;gap:12px}
  .yu-embed-avatar{width:46px;height:46px;border-radius:11px;border:2px solid ${accent};object-fit:cover;flex:none;background:#241436}
  .yu-embed-who{display:grid;min-width:0}
  .yu-embed-who strong{font-size:15px;font-weight:800;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .yu-embed-who small{color:${muted};font-size:12px}
  .yu-embed-badge{width:18px;height:18px;margin-left:5px;vertical-align:-3px;object-fit:contain}
  .yu-embed-body{margin:12px 0 4px;font-size:15.5px;line-height:1.65;white-space:pre-wrap;overflow-wrap:anywhere}
  .yu-embed-foot{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:12px;padding-top:12px;border-top:1px solid ${line};color:${muted};font-size:13px}
  .yu-embed-foot a{display:inline-flex;align-items:center;min-height:34px;padding:7px 13px;border-radius:999px;border:1px solid ${line};color:${ink};text-decoration:none;font-weight:700;font-size:13px}
  .yu-embed-foot a:hover{border-color:${accent}}
  .yu-embed-date{margin-left:auto;color:${muted};font-size:12px;font-weight:600;white-space:nowrap}
  .yu-embed-empty{padding:22px;text-align:center;color:${muted}}
  .yu-capture-toolbar{display:flex;justify-content:center;margin:0 0 10px}
  .yu-capture-button{appearance:none;border:0;border-radius:999px;padding:11px 18px;background:#39ff88;color:#07110b;font:800 14px system-ui,sans-serif;cursor:pointer;box-shadow:0 5px 18px #0003}
  .yu-capture-button:disabled{opacity:.65;cursor:wait}
  .yu-capture-status{min-height:18px;margin:7px 0 0;text-align:center;color:${muted};font-size:12px}
  @media print{.yu-capture-toolbar,.yu-capture-status{display:none}body{padding:0}.yu-embed-post{box-shadow:none}}
</style>
</head>
<body>
${captureMode ? '<div class="yu-capture-toolbar"><button class="yu-capture-button" id="yu-capture-button" type="button">' + (lang === 'en' ? 'Save as image' : 'Guardar como imagen') + '</button></div><p class="yu-capture-status" id="yu-capture-status" role="status" aria-live="polite"></p><script src="https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js" defer><\/script><script src="/js/youpuro-embed-capture.js" defer><\/script>' : ''}
${body}
<script>
  function yuEmbedReportHeight(){
    var h = Math.max(document.documentElement.scrollHeight, document.body.scrollHeight);
    if (window.parent && window.parent !== window) {
      window.parent.postMessage({ type: "youpuro-embed-height", height: h }, "*");
    }
  }
  window.addEventListener("load", yuEmbedReportHeight);
  window.addEventListener("resize", yuEmbedReportHeight);
  if (window.ResizeObserver) new ResizeObserver(yuEmbedReportHeight).observe(document.body);
  yuEmbedReportHeight();
</script>
</body>
</html>`;
}

function embedResponse(html) {
  const headers = {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'public, max-age=300, s-maxage=300',
    'X-Robots-Tag': NOINDEX,
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    // Incrustable en cualquier sitio anfitrión (frame-ancestors *), pero sin
    // scripts propios y el renderizador fijado de html2canvas, solo en modo captura.
    'Content-Security-Policy': "default-src 'self'; style-src 'unsafe-inline'; script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; img-src 'self' https: data:; font-src 'self' data:; frame-ancestors *; base-uri 'self'; form-action 'self'",
    'X-Content-Type-Options': 'nosniff',
  };
  return new Response(html, { headers });
}

export async function onRequest(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const origin = url.origin;
  const langParam = url.searchParams.get('lang');
  const lang = langParam === 'en' || langParam === 'es' ? langParam : 'es';
  const theme = url.searchParams.get('theme') === 'light' ? 'light' : 'dark';
  const t = lang === 'en'
    ? { unavailable: 'This post is no longer available.', viewProfile: 'View profile', comment: 'Comment', viewOn: 'View on YouPuro Universe ↗', unavailableTitle: 'Post unavailable | YouPuro Universe', locale: 'en' }
    : { unavailable: 'Esta publicación ya no está disponible.', viewProfile: 'Ver perfil', comment: 'Comentar', viewOn: 'Ver en YouPuro Universe ↗', unavailableTitle: 'Publicación no disponible | YouPuro Universe', locale: 'es' };
  const captureMode = url.searchParams.get('capture') === '1';
  const db = env?.PARATI_DB;
  const notFound = embedPage({
    title: t.unavailableTitle,
    description: t.unavailable,
    theme, lang,
    body: `<main class="yu-embed-empty">${esc(t.unavailable)}</main>`
  });
  if (!db) return embedResponse(notFound);
  const validUser = validateUsername(url.searchParams.get('u') || '');
  const postId = String(url.searchParams.get('post') || '');
  if (!validUser.ok || !postId || postId.length > 80) return embedResponse(notFound);
  let account, post, access;
  try {
    account = await db.prepare('SELECT id, username, avatar_url FROM yu_accounts WHERE username = ? COLLATE NOCASE LIMIT 1')
      .bind(validUser.username).first();
    if (!account) return embedResponse(notFound);
    access = await getAccountAccess(db, account.id).catch(() => ({ isBanned: false }));
    if (access.isBanned) return embedResponse(notFound);
    post = await db.prepare('SELECT id, body, created_at FROM yu_profile_posts WHERE id = ? AND user_id = ? LIMIT 1')
      .bind(postId, account.id).first();
  } catch {
    return embedResponse(notFound);
  }
  if (!post) return embedResponse(notFound);
  let stars = 0, comments = 0;
  try {
    const s = await db.prepare('SELECT COUNT(*) AS n FROM yu_profile_stars WHERE post_id = ?').bind(post.id).first();
    stars = Number(s?.n) || 0;
  } catch {}
  try {
    const c = await db.prepare('SELECT COUNT(*) AS n FROM yu_profile_comments WHERE post_id = ?').bind(post.id).first();
    comments = Number(c?.n) || 0;
  } catch {}
  const avatarRel = avatarImageUrl(account.id, account.avatar_url);
  const avatarSrc = avatarRel ? new URL(avatarRel, origin).href : `${origin}/assets/icons/avatar-default.svg`;
  const date = new Date(Number(post.created_at) * 1000);
  const when = Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat(t.locale, { dateStyle: 'medium', timeStyle: 'short' }).format(date)
    : '';
  const postUrl = `${origin}/perfil/${encodeURIComponent(account.username)}?post=${encodeURIComponent(post.id)}`;
  const key = account.username.toLowerCase();
  const badgeUrl = key === 'pexvell' || key === 'pyrapuro'
    ? 'https://ik.imagekit.io/80uel7cu5/1798273035369.png'
    : key === 'weilis'
      ? 'https://ik.imagekit.io/80uel7cu5/1798231635008.png'
      : key === 'youpuro'
        ? 'https://ik.imagekit.io/80uel7cu5/1798273027541.png'
        : '';
  const badge = badgeUrl ? `<img class="yu-embed-badge" src="${esc(badgeUrl)}" alt="Cuenta verificada" draggable="false">` : '';
  const bodyText = String(post.body || '');
  const description = `@${account.username}: ${bodyText.slice(0, 150)}`;
  const body = `<main class="yu-embed-post">
  <header class="yu-embed-head">
    <img class="yu-embed-avatar" src="${esc(avatarSrc)}" alt="Foto de perfil de @${esc(account.username)}">
    <div class="yu-embed-who"><strong>@${esc(account.username)}${badge}</strong><small>${esc(t.viewProfile)}</small></div>
  </header>
  <p class="yu-embed-body">${esc(bodyText)}</p>
  <footer class="yu-embed-foot">
    <a href="${esc(postUrl)}" target="_top" rel="noopener">★ ${stars}</a>
    <a href="${esc(postUrl)}" target="_top" rel="noopener">${esc(t.comment)}${comments ? ` · ${comments}` : ''}</a>
    <a href="${esc(postUrl)}" target="_top" rel="noopener">${esc(t.viewOn)}</a>
    <time class="yu-embed-date" datetime="${esc(date.toISOString())}">${esc(when)}</time>
  </footer>
</main>`;
  return embedResponse(embedPage({
    title: `@${account.username} | YouPuro Universe`,
    description,
    body,
    theme, lang,
    image: avatarRel ? avatarSrc : undefined,
    captureMode
  }));
}
