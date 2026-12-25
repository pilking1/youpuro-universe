// Perfiles públicos con URL limpia: /perfil/<usuario>
//
// El HTML inicial SIEMPRE trae el perfil ya renderizado desde el servidor
// (nombre, descripción, publicaciones y metadatos Open Graph), para que
// cualquier cliente sin JavaScript —ChatGPT, Claude, WhatsApp, Facebook, X,
// Telegram, Googlebot o un curl directo— pueda leerlo sin ejecutar la app.
// La página interactiva habitual se hidrata encima con el mismo JS de
// siempre (profile.js): al cargar, reemplaza el contenido renderizado por
// la versión con sesión, botones sociales y formularios.

import { validateUsername, avatarImageUrl } from '../api/_account.js';
import { getAccountAccess } from '../api/_permissions.js';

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

function pageShell({ title, description, canonical, body, image, jsonLd }) {
  const imageMeta = image
    ? `\n  <meta property="og:image" content="${esc(image)}">\n  <meta name="twitter:card" content="summary">\n  <meta name="twitter:image" content="${esc(image)}">`
    : '\n  <meta name="twitter:card" content="summary">';
  const jsonLdMeta = jsonLd
    ? `\n  <script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026')}</script>`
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
  <link rel="icon" href="https://i.postimg.cc/fRbFMHWx/file-000000000508821288d316ace8fa2965.png" type="image/png">
  <link rel="stylesheet" href="/css/style.css">
  <link rel="stylesheet" href="/css/account.css">
  <link rel="stylesheet" href="/css/profile.css">
  <link rel="stylesheet" href="/css/logo-brand.css">${jsonLdMeta}
</head>
<body class="yu-public-profile-page">
  <header class="topbar">
    <a class="topbar-brand" href="/" aria-label="Volver a YouPuro Universe"><img src="https://ik.imagekit.io/4xirynotr/Logo/3lb77f.png" alt="YouPuro Universe"></a>
  </header>
  <main class="yu-public-profile">
    <a class="profile-back" href="/">← Inicio</a>
${body}
  </main>
  <script src="/js/account.js" defer></script>
  <script src="/js/star-flight.js" defer></script>
  <script src="/js/profile.js" defer></script>
  <script src="/js/logo-aura.js" defer></script>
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

function notFoundPage(origin) {
  return pageShell({
    title: 'Perfil no encontrado | YouPuro Universe',
    description: 'Este perfil no existe en YouPuro Universe.',
    canonical: `${origin}/perfil/`,
    body: `    <section data-explore>
      <h2>Perfil no encontrado</h2>
      <p>Este perfil no existe. <a href="/perfil/">Explorar perfiles públicos</a></p>
    </section>
    <section class="profile-state" data-state role="status" hidden>
      <p data-state-text>Este perfil no existe.</p>
    </section>
    <section class="profile-card" data-card hidden></section>
    <section class="profile-posts" data-posts hidden></section>`
  });
}

async function renderProfile(context) {
  const { request, env, params } = context;
  const db = env?.PARATI_DB;
  const url = new URL(request.url);
  const origin = url.origin;
  if (!db) {
    return htmlResponse(pageShell({
      title: 'Perfil | YouPuro Universe',
      description: 'Perfil público de YouPuro Universe.',
      canonical: `${origin}/perfil/`,
      body: '    <section class="profile-state" data-state role="status"><p data-state-text>El servicio de perfiles no está disponible ahora mismo.</p></section>'
    }), 503);
  }

  const valid = validateUsername(params?.usuario || '');
  if (!valid.ok) return htmlResponse(notFoundPage(origin), 404);

  const canonical = `${origin}/perfil/${encodeURIComponent(valid.username)}`;
  let account;
  try {
    account = await findProfileAccount(db, valid.username);
  } catch {
    account = null;
  }
  if (!account) return htmlResponse(notFoundPage(origin), 404);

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
      body: `    <section class="profile-state" data-state role="status">
      <h1>@${esc(account.username)}</h1>
      <p data-state-text>Este perfil no está disponible porque la cuenta está suspendida.</p>
    </section>`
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
    : '      <p class="profile-empty" data-empty>Aún no hay publicaciones.</p>';

  const noscriptPosts = posts.length
    ? posts.map(post => {
        const date = new Date(Number(post.created_at) * 1000);
        const when = Number.isFinite(date.getTime())
          ? new Intl.DateTimeFormat('es', { dateStyle: 'medium', timeStyle: 'short' }).format(date)
          : '';
        return `        <article><p><strong>@${esc(account.username)}</strong> <time datetime="${esc(date.toISOString())}">${esc(when)}</time></p><p>${esc(post.body)}</p></article>`;
      }).join('\n')
    : '        <p>Aún no hay publicaciones.</p>';

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'ProfilePage',
    mainEntity: {
      '@type': 'Person',
      alternateName: `@${account.username}`,
      name: account.username,
      url: canonical,
      ...(avatarUrl ? { image: avatarSrc } : {}),
      ...(bio ? { description: bio } : {})
    }
  };

  // Misma estructura data-* que /perfil/: profile.js hidrata esta página
  // al cargar y la reemplaza por la versión interactiva completa.
  const body = `    <section class="profile-state" data-state role="status" hidden>
      <p data-state-text>Cargando perfil…</p>
      <button type="button" data-retry hidden>Reintentar</button>
      <button type="button" data-login hidden>Iniciar sesión</button>
    </section>
    <section class="profile-card" data-card style="--profile-dark:${palette[0]};--profile-accent:${palette[1]}">
      <div class="profile-banner"></div>
      <div class="profile-identity">
        <div class="profile-avatar-wrap">
          <img class="profile-avatar" data-avatar width="104" height="104" src="${esc(avatarSrc)}" alt="Foto de perfil de @${esc(account.username)}">
          <button class="profile-avatar-action" data-avatar-action type="button" hidden aria-label="Abrir accesos de cuenta" aria-haspopup="menu"></button>
        </div>
        <div class="profile-avatar-menu" data-avatar-menu hidden role="menu" aria-label="Accesos administrativos"></div>
        <h1 data-username>@${esc(account.username)}${esc(badges)}</h1>
      </div>
      <div class="profile-avatar-manager" data-avatar-manager hidden>
        <strong>Cambiar foto del personaje</strong>
        <label for="avatar-file">Elegir fotografía</label>
        <input id="avatar-file" data-avatar-input type="file" accept="image/jpeg,image/png,image/webp">
        <div><button type="button" data-avatar-save disabled>Guardar fotografía</button><button type="button" data-avatar-remove hidden>Quitar fotografía</button></div>
        <p data-avatar-status role="status"></p>
      </div>
      <div class="profile-actions">
        <button type="button" data-share>Compartir perfil</button>
        <button type="button" data-edit-bio hidden>Editar descripción</button>
      </div>
      <p class="profile-bio" data-bio>${esc(bio || 'Sin descripción todavía.')}</p>
      <form class="profile-form" data-bio-form hidden>
        <label for="bio">Tu descripción</label>
        <textarea id="bio" maxlength="240" rows="3"></textarea>
        <div><small data-bio-count></small><button type="button" data-cancel>Cancelar</button><button type="submit">Guardar</button></div>
      </form>
    </section>
    <section class="profile-posts" data-posts>
      <h2>Publicaciones <span data-total>${total ? esc(total) : ''}</span></h2>
      <form class="profile-form profile-compose" data-post-form hidden>
        <textarea id="post" maxlength="1200" rows="1" placeholder="Nuevo post" aria-label="Nuevo post"></textarea>
        <div><small data-post-count></small><button type="submit">Publicar</button></div>
      </form>
      <div data-list>
${postsHtml}
      </div>
      <p class="profile-empty" data-empty hidden>Aún no hay publicaciones.</p>
      <button type="button" class="profile-more" data-more hidden>Ver más</button>
    </section>
    <p class="profile-status" data-status role="status"></p>
    <noscript>
      <section>
        <h1>@${esc(account.username)}${esc(badges)}</h1>
        <p>${esc(bio || 'Sin descripción todavía.')}</p>
        <h2>Publicaciones${total ? ` (${esc(total)})` : ''}</h2>
${noscriptPosts}
        <p><a href="${esc(canonical)}">Ver perfil interactivo</a></p>
      </section>
    </noscript>`;

  return htmlResponse(pageShell({
    title,
    description,
    canonical,
    body,
    image: avatarUrl ? avatarSrc : null,
    jsonLd
  }));
}

export async function onRequest(context) {
  const { request, next } = context;
  // Sin onRequestGet exportado: Pages no debe invocar el SSR directamente.
  // Todo GET a /perfil/<usuario> recibe el HTML ya renderizado; la página
  // interactiva se hidrata encima con profile.js. El resto delega en next().
  if (request.method === 'GET') return renderProfile(context);
  return next();
}
