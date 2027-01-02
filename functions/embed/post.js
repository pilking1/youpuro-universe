// Post incrustable para sitios web externos: /embed/post?u=<usuario>&post=<id>&theme=dark|light
//
// Página mínima y autónoma (sin la app completa): avatar, autor, texto,
// fecha y acciones (estrella, comentar, ver en YouPuro Universe). Se sirve
// con frame-ancestors * para que cualquier sitio anfitrión pueda incrustarla
// en un <iframe>; dentro del embed no se ejecutan scripts (CSP sin script-src).
// El alto se ajusta solo: el iframe avisa al padre con postMessage y el
// script js/youpuro-embed.js (incluido en el código que se copia) lo aplica.

import { validateUsername, avatarImageUrl, getSessionUser } from '../api/_account.js';
import { getAccountAccess } from '../api/_permissions.js';
import { esc, NOINDEX } from '../_lib/seo.js';
import { interactionsDb } from '../_lib/interactions.js';

function embedPage({ title, description, body, theme = 'dark', image, lang = 'es', captureMode = false, canManage = false, targetUsername = '' }) {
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
  .yu-embed-actions{display:flex;align-items:center;justify-content:space-around;gap:0;width:100%;min-height:54px;padding:4px;border:1px solid #8b5cf6aa;border-radius:15px;background:linear-gradient(110deg,#130d20 0%,#09090d 50%,#130d20 100%);box-shadow:inset 0 0 14px #8b5cf61a,0 0 12px #8b5cf61c}
  .yu-embed-actions a{display:inline-flex;position:relative;flex:1 1 0;align-items:center;justify-content:center;min-width:0;min-height:44px;padding:7px;border:0;border-radius:10px;background:transparent;color:#f5f1ff;text-decoration:none;font-size:0}
  .yu-embed-actions a+a{border-left:1px solid #8b5cf688;border-radius:0}
  .yu-embed-actions a:hover,.yu-embed-actions a:focus-visible{color:#39ff88;background:#8b5cf622;outline:2px solid #8b5cf677;outline-offset:-2px}
  .yu-embed-actions svg{display:block;width:31px;height:31px;overflow:visible}
  .yu-embed-actions .yu-embed-star-icon{color:#39ff22;font:34px/1 system-ui,sans-serif;text-shadow:0 0 10px #39ff8866}
  .yu-embed-actions a[aria-label^="Me gusta"] .yu-embed-star-icon{color:#39ff22}
  .yu-embed-actions .yu-embed-count{position:absolute;right:8px;bottom:4px;min-width:18px;padding:1px 5px;border-radius:999px;background:#39ff88;color:#07110b;font:800 11px/1.4 system-ui,sans-serif;text-align:center}
  .yu-embed-date{margin-left:auto;color:${muted};font-size:12px;font-weight:600;white-space:nowrap}
  @media(max-width:520px){.yu-embed-actions{min-height:50px}.yu-embed-actions a,.yu-embed-actions svg{width:28px;height:28px}.yu-embed-actions .yu-embed-star-icon{font-size:31px}}
  .yu-embed-date{margin-left:auto;color:${muted};font-size:12px;font-weight:600;white-space:nowrap}
  .yu-embed-empty{padding:22px;text-align:center;color:${muted}}
  .yu-capture-toolbar{display:flex;justify-content:center;margin:0 0 10px}
  .yu-capture-button{appearance:none;border:0;border-radius:999px;padding:11px 18px;background:#39ff88;color:#07110b;font:800 14px system-ui,sans-serif;cursor:pointer;box-shadow:0 5px 18px #0003}
  .yu-capture-button:disabled{opacity:.65;cursor:wait}
  .yu-capture-status{min-height:18px;margin:7px 0 0;text-align:center;color:${muted};font-size:12px}
  .yu-capture-actions{display:flex;justify-content:center;align-items:center;gap:8px;flex-wrap:wrap;margin:0 0 10px}
  .yu-capture-actions button{min-height:38px;padding:8px 13px;border:1px solid #a77aff88;border-radius:12px;background:#171320;color:#f5f1ff;font:700 13px system-ui,sans-serif}
  .yu-capture-actions .yu-danger{border-color:#ff6b6b88;color:#ffb0b0}
  .yu-capture-edit{max-width:720px;margin:0 auto 12px;padding:12px;border:1px solid #a77aff66;border-radius:14px;background:${card}}
  .yu-capture-edit textarea{width:100%;min-height:110px;padding:12px;border:1px solid ${line};border-radius:10px;background:${bg};color:${ink};font:15px/1.6 system-ui,sans-serif;resize:vertical}
  .yu-capture-actions button[aria-pressed="true"]{outline:2px solid #39ff88;outline-offset:1px}
  .yu-capture-frame{padding:0;border:0;border-radius:24px}
  .yu-capture-frame.yu-frame-purple{padding:7px;background:linear-gradient(135deg,#5b21b6,#c084fc,#7c3aed,#2e1065);box-shadow:0 0 0 1px #c4a2ff,0 10px 32px #7c3aed55}
  .yu-capture-frame.yu-frame-gold{padding:7px;background:linear-gradient(135deg,#8a5a12,#f8df8b,#c28b2c,#fff0b3,#8a5a12);box-shadow:0 0 0 1px #f8df8b,0 10px 32px #b7791f55}
  @media print{.yu-capture-toolbar,.yu-capture-status{display:none}body{padding:0}.yu-embed-post{box-shadow:none}}
</style>
</head>
<body>
 ${captureMode ? '<div class="yu-capture-toolbar"><button class="yu-capture-button" id="yu-capture-button" type="button">' + (lang === 'en' ? 'Save as image' : 'Guardar como imagen') + '</button></div>' +
  (canManage ? '<div class="yu-capture-actions"><button type="button" data-yu-edit-open>Editar publicación</button><button type="button" class="yu-danger" data-yu-delete>Eliminar publicación</button></div><form class="yu-capture-edit" data-yu-edit-form data-target-username="' + esc(targetUsername) + '" hidden><textarea maxlength="1200" required aria-label="Texto de la publicación"></textarea><div class="yu-capture-actions"><button type="submit">Guardar cambios</button><button type="button" data-yu-edit-cancel>Cancelar</button></div></form>' : '') +
  '<div class="yu-capture-actions" aria-label="Marco decorativo"><span>Marco:</span><button type="button" data-yu-frame="none" aria-pressed="true">Sin marco</button><button type="button" data-yu-frame="purple" aria-pressed="false">Morado</button><button type="button" data-yu-frame="gold" aria-pressed="false">Dorado</button></div><p class="yu-capture-status" id="yu-capture-status" role="status" aria-live="polite"></p><script src="https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js" defer><\/script><script src="/js/youpuro-embed-capture.js" defer><\/script>' : ''}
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

function embedResponse(html, privateResponse = false) {
  const headers = {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': privateResponse ? 'private, no-store' : 'public, max-age=60, s-maxage=60',
    'X-Robots-Tag': NOINDEX,
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    // Incrustable en cualquier sitio anfitrión (frame-ancestors *), pero sin
    // scripts propios y el renderizador fijado de html2canvas, solo en modo captura.
    'Content-Security-Policy': "default-src 'self'; style-src 'unsafe-inline'; script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; img-src 'self' https: data:; font-src 'self' data:; frame-ancestors *; base-uri 'self'; form-src 'self'",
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
  if (!db) return embedResponse(notFound, captureMode);
  const validUser = validateUsername(url.searchParams.get('u') || '');
  const postId = String(url.searchParams.get('post') || '');
  if (!validUser.ok || !postId || postId.length > 80) return embedResponse(notFound, captureMode);
  let account, post, access;
  try {
    account = await db.prepare('SELECT id, username, avatar_url, managed_by FROM yu_accounts WHERE username = ? COLLATE NOCASE LIMIT 1')
      .bind(validUser.username).first();
    if (!account) return embedResponse(notFound, captureMode);
    access = await getAccountAccess(db, account.id).catch(() => ({ isBanned: false }));
    if (access.isBanned) return embedResponse(notFound, captureMode);
    post = await db.prepare('SELECT id, body, created_at FROM yu_profile_posts WHERE id = ? AND user_id = ? LIMIT 1')
      .bind(postId, account.id).first();
  } catch {
    return embedResponse(notFound, captureMode);
  }
  if (!post) return embedResponse(notFound, captureMode);
  let stars = 0, comments = 0;
  try {
    // Estrellas solo vía el puente de interacciones: Turso en Preview,
    // D1 en Production. Nunca se lee yu_profile_stars desde PARATI_DB aquí.
    const s = await interactionsDb(env).prepare('SELECT COUNT(*) AS n FROM yu_profile_stars WHERE post_id = ?').bind(post.id).first();
    stars = Number(s?.n) || 0;
  } catch {}
  try {
    const c = await db.prepare('SELECT COUNT(*) AS n FROM yu_profile_comments WHERE post_id = ?').bind(post.id).first();
    comments = Number(c?.n) || 0;
  } catch {}
  const viewer = captureMode ? await getSessionUser(request, db).catch(() => null) : null;
  const viewerAccess = viewer ? await getAccountAccess(db, viewer.id).catch(() => ({ role: 'user' })) : null;
  const canManage = !!viewer && !viewerAccess?.isBanned && (viewer.id === account.id || (viewerAccess?.role === 'owner' && account.managed_by === viewer.id));
  const targetUsername = canManage && viewer.id !== account.id ? account.username : '';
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
  const countBadge = n => Number(n) > 0 ? `<span class="yu-embed-count">${Number(n)}</span>` : '';
  const body = `<div class="yu-capture-frame yu-frame-none"><main class="yu-embed-post">
  <header class="yu-embed-head">
    <img class="yu-embed-avatar" src="${esc(avatarSrc)}" alt="Foto de perfil de @${esc(account.username)}">
    <div class="yu-embed-who"><strong>@${esc(account.username)}${badge}</strong><small>${esc(t.viewProfile)}</small></div>
  </header>
  <p class="yu-embed-body">${esc(bodyText)}</p>
  <footer class="yu-embed-foot">
    <nav class="yu-embed-actions" aria-label="${lang === 'en' ? 'Post reactions' : 'Reacciones de la publicación'}">
      <a href="${esc(postUrl)}" target="_top" rel="noopener" aria-label="${lang === 'en' ? 'Like' : 'Me gusta'} (${stars})" title="${lang === 'en' ? 'Like' : 'Me gusta'}"><span class="yu-embed-star-icon" aria-hidden="true">☆</span>${countBadge(stars)}</a>
      <a href="${esc(postUrl)}" target="_top" rel="noopener" aria-label="${lang === 'en' ? 'Comments' : 'Comentarios'} (${comments})" title="${lang === 'en' ? 'Comentarios' : 'Comentarios'}"><svg viewBox="0 0 48 48" aria-hidden="true" focusable="false"><path d="M7 17.5 11.5 9h25L41 17.5v21H7z" fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round"/><path d="M7 18h12l3 5h4l3-5h12M17 4h14v13H17zM20 8h8M20 12h8" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>${countBadge(comments)}</a>
      <a href="${esc(postUrl)}" target="_top" rel="noopener" aria-label="${lang === 'en' ? 'Share post' : 'Compartir publicación'}" title="${lang === 'en' ? 'Share post' : 'Compartir publicación'}"><svg viewBox="0 0 48 48" aria-hidden="true" focusable="false"><path d="m16 24 16-10M16 24l16 10" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round"/><circle cx="12" cy="24" r="6" fill="none" stroke="currentColor" stroke-width="3.5"/><circle cx="36" cy="10" r="6" fill="none" stroke="currentColor" stroke-width="3.5"/><circle cx="36" cy="38" r="6" fill="none" stroke="currentColor" stroke-width="3.5"/></svg></a>
    </nav>
    <time class="yu-embed-date" datetime="${esc(date.toISOString())}">${esc(when)}</time>
  </footer>
</main></div>`;
  return embedResponse(embedPage({
    title: `@${account.username} | YouPuro Universe`,
    description,
    body,
    theme, lang,
    image: avatarRel ? avatarSrc : undefined,
    captureMode,
    canManage,
    targetUsername
  }), captureMode);
}
