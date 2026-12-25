// Perfiles públicos con URL limpia: /perfil/<usuario>
//
// Los navegadores normales siguen cargando la página interactiva (/perfil/)
// servida por el rewrite de _redirects. Esta Function solo responde con una
// versión ya renderizada en HTML cuando entra un bot (GPTBot, ClaudeBot,
// facebookexternalhit, WhatsApp, etc.) o una petición sin JavaScript, para
// que esas herramientas puedan leer el perfil sin ejecutar la app.

import { validateUsername, avatarImageUrl } from '../api/_account.js';
import { getAccountAccess } from '../api/_permissions.js';

const BOT_PATTERN = /(GPTBot|ChatGPT-User|OAI-SearchBot|ClaudeBot|Claude-User|Claude-SearchBot|anthropic-ai|facebookexternalhit|Meta-ExternalAgent|Twitterbot|WhatsApp|TelegramBot|Slackbot|Discordbot|LinkedInBot|Googlebot|Bingbot|Applebot|DuckDuckBot|YandexBot|Baiduspider)/i;

const PROFILE_COLORS = new Set(['violet', 'green', 'cyan', 'gold', 'pink']);
const PROFILE_PALETTE = {
  violet: ['#4c1d95', '#8b5cf6'],
  green: ['#164e25', '#39ff88'],
  cyan: ['#164e63', '#22d3ee'],
  gold: ['#654b12', '#f5b942'],
  pink: ['#651b4d', '#ec4899']
};

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function wantsHtml(request) {
  const ua = request.headers.get('User-Agent') || '';
  if (BOT_PATTERN.test(ua)) return true;
  const accept = request.headers.get('Accept') || '';
  // Sin cabecera Accept de HTML no es una navegación de navegador: es un
  // cliente API o una herramienta de lectura que espera contenido.
  return !accept.includes('text/html') && !accept.includes('*/*');
}

function htmlResponse(body, status = 200) {
  return new Response(body, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'public, max-age=300, s-maxage=300',
      'X-Robots-Tag': 'index, follow'
    }
  });
}

function pageShell({ title, description, canonical, body, image }) {
  const imageMeta = image
    ? `\n  <meta property="og:image" content="${esc(image)}">\n  <meta name="twitter:card" content="summary">\n  <meta name="twitter:image" content="${esc(image)}">`
    : '';
  return `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <meta name="theme-color" content="#07080b">
  <meta name="description" content="${esc(description)}">
  <meta property="og:type" content="profile">
  <meta property="og:title" content="${esc(title)}">
  <meta property="og:description" content="${esc(description)}">
  <meta property="og:url" content="${esc(canonical)}">${imageMeta}
  <title>${esc(title)}</title>
  <link rel="canonical" href="${esc(canonical)}">
  <link rel="stylesheet" href="/css/style.css">
  <link rel="stylesheet" href="/css/account.css">
  <link rel="stylesheet" href="/css/profile.css">
  <link rel="stylesheet" href="/css/logo-brand.css">
</head>
<body class="yu-public-profile-page">
  <header class="topbar">
    <a class="topbar-brand" href="/" aria-label="Volver a YouPuro Universe"><img src="https://ik.imagekit.io/4xirynotr/Logo/3lb77f.png" alt="YouPuro Universe"></a>
  </header>
  <main class="yu-public-profile">
    <a class="profile-back" href="/">← Inicio</a>
${body}
    <p><a href="${esc(canonical)}">Ver perfil interactivo</a></p>
  </main>
</body>
</html>`;
}

async function findProfileAccount(db, username) {
  const sql = "SELECT id, username, avatar_url, EXISTS (SELECT 1 FROM reserved_names rn WHERE rn.normalized = yu_accounts.username_normalized AND rn.kind = 'personaje') AS is_character FROM yu_accounts WHERE username = ? COLLATE NOCASE LIMIT 1";
  try {
    return await db.prepare(sql).bind(username).first();
  } catch (error) {
    if (!/no such table: (main\.)?reserved_names/i.test(String(error?.message || error))) throw error;
    return db.prepare('SELECT id, username, avatar_url, 0 AS is_character FROM yu_accounts WHERE username = ? COLLATE NOCASE LIMIT 1')
      .bind(username).first();
  }
}

async function renderProfile(context) {
  const { request, env, params } = context;
  const db = env?.PARATI_DB;
  if (!db) return htmlResponse(pageShell({
    title: 'Perfil | YouPuro Universe',
    description: 'Perfil público de YouPuro Universe.',
    canonical: 'https://youpuro-universe.pages.dev/perfil/',
    body: '    <h1>Perfil</h1><p>El servicio de perfiles no está disponible ahora mismo.</p>'
  }), 503);

  const url = new URL(request.url);
  const origin = url.origin;
  const valid = validateUsername(params?.usuario || '');
  if (!valid.ok) {
    return htmlResponse(pageShell({
      title: 'Perfil no encontrado | YouPuro Universe',
      description: 'Este perfil no existe en YouPuro Universe.',
      canonical: `${origin}/perfil/`,
      body: '    <h1>Perfil no encontrado</h1><p>Este perfil no existe.</p><p><a href="/perfil/">Explorar perfiles públicos</a></p>'
    }), 404);
  }

  const canonical = `${origin}/perfil/${encodeURIComponent(valid.username)}`;
  let account;
  try {
    account = await findProfileAccount(db, valid.username);
  } catch {
    account = null;
  }
  if (!account) {
    return htmlResponse(pageShell({
      title: 'Perfil no encontrado | YouPuro Universe',
      description: 'Este perfil no existe en YouPuro Universe.',
      canonical: `${origin}/perfil/`,
      body: '    <h1>Perfil no encontrado</h1><p>Este perfil no existe.</p><p><a href="/perfil/">Explorar perfiles públicos</a></p>'
    }), 404);
  }

  let access;
  try {
    access = await getAccountAccess(db, account.id);
  } catch {
    access = { role: 'user', isBanned: false };
  }
  if (access.isBanned) {
    return htmlResponse(pageShell({
      title: 'Perfil no disponible | YouPuro Universe',
      description: 'Este perfil no está disponible porque la cuenta está suspendida.',
      canonical,
      body: `    <h1>@${esc(account.username)}</h1><p>Este perfil no está disponible porque la cuenta está suspendida.</p>`
    }), 404);
  }

  let profile = null;
  let posts = [];
  let total = 0;
  try {
    [profile, posts, total] = await Promise.all([
      db.prepare('SELECT bio, updated_at FROM yu_account_profiles WHERE user_id = ? LIMIT 1').bind(account.id).first(),
      db.prepare('SELECT id, body, created_at FROM yu_profile_posts WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 30')
        .bind(account.id).all().then(r => r.results || []),
      db.prepare('SELECT COUNT(*) AS total FROM yu_profile_posts WHERE user_id = ?').bind(account.id).first().then(r => r?.total || 0)
    ]);
  } catch {
    profile = null; posts = []; total = 0;
  }

  let profileColor = 'violet';
  try {
    const preferences = await db.prepare('SELECT preferences_json FROM yu_preferences WHERE user_id = ? LIMIT 1').bind(account.id).first();
    const parsed = JSON.parse(preferences?.preferences_json || '{}');
    if (PROFILE_COLORS.has(parsed?.profileColor)) profileColor = parsed.profileColor;
  } catch {}
  const palette = PROFILE_PALETTE[profileColor] || PROFILE_PALETTE.violet;

  const avatarUrl = avatarImageUrl(account.id, account.avatar_url);
  const avatarSrc = avatarUrl ? new URL(avatarUrl, origin).href : `${origin}/assets/icons/avatar-default.svg`;
  const bio = String(profile?.bio || '').trim();
  const verified = account.username.toLowerCase() === 'youpuro';
  const badges = [
    verified ? ' Cuenta oficial verificada' : '',
    access.role === 'owner' ? ' OWNER' : (account.is_character ? ' PERSONAJE' : '')
  ].join('');
  const title = `@${account.username} | YouPuro Universe`;
  const description = bio
    ? `@${account.username} en YouPuro Universe: ${bio.slice(0, 150)}`
    : `@${account.username} en YouPuro Universe.${total ? ` ${total} publicación${total === 1 ? '' : 'es'}.` : ''}`;

  const postsHtml = posts.length
    ? posts.map(post => {
        const date = new Date(Number(post.created_at) * 1000);
        const when = Number.isFinite(date.getTime())
          ? new Intl.DateTimeFormat('es', { dateStyle: 'medium', timeStyle: 'short' }).format(date)
          : '';
        const postUrl = `${canonical}?post=${encodeURIComponent(post.id)}`;
        return `      <article class="profile-post">
        <header><strong>@${esc(account.username)}</strong> <time datetime="${esc(date.toISOString())}">${esc(when)}</time></header>
        <p>${esc(post.body)}</p>
        <footer><a href="${esc(postUrl)}">Ver publicación</a></footer>
      </article>`;
      }).join('\n')
    : '      <p class="profile-empty">Aún no hay publicaciones.</p>';

  const body = `    <section class="profile-card" style="--profile-dark:${palette[0]};--profile-accent:${palette[1]}">
      <div class="profile-banner"></div>
      <div class="profile-identity">
        <div class="profile-avatar-wrap">
          <img class="profile-avatar" width="104" height="104" src="${esc(avatarSrc)}" alt="Foto de perfil de @${esc(account.username)}">
        </div>
        <h1>@${esc(account.username)}${esc(badges)}</h1>
      </div>
      <p class="profile-bio">${esc(bio || 'Sin descripción todavía.')}</p>
    </section>
    <section class="profile-posts">
      <h2>Publicaciones ${total ? `<span>${esc(total)}</span>` : ''}</h2>
${postsHtml}
    </section>`;

  return htmlResponse(pageShell({ title, description, canonical, body, image: avatarUrl ? avatarSrc : null }));
}

export async function onRequest(context) {
  const { request, next } = context;
  // Sin onRequestGet exportado: Pages no debe invocar el SSR directamente.
  // Los navegadores normales delegan en next() y reciben la página interactiva.
  if (request.method === 'GET' && wantsHtml(request)) return renderProfile(context);
  return next();
}
