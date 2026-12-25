// Explorador público de perfiles: /perfil/
//
// Sirve el listado de perfiles públicos ya renderizado en el HTML inicial
// (mismos enlaces /perfil/<usuario> que genera el buscador interactivo),
// para que bots e IAs descubran los perfiles sin ejecutar JavaScript.
// La página interactiva de siempre se hidrata encima con profile.js:
// si hay sesión muestra el perfil propio; sin sesión muestra este mismo
// explorador. Cuentas suspendidas nunca aparecen en el listado.

import { avatarImageUrl } from '../api/_account.js';
import { esc, htmlResponse, seoHead, LOGO_URL } from '../_lib/seo.js';



async function publicAccounts(db) {
  const now = Math.floor(Date.now() / 1000);
  const selectColumns = "a.id, a.username, a.avatar_url, COALESCE(r.role, 'user') AS role, EXISTS (SELECT 1 FROM reserved_names rn WHERE rn.normalized = a.username_normalized AND rn.kind = 'personaje') AS is_character";
  const notBanned = 'NOT EXISTS (SELECT 1 FROM yu_account_bans b WHERE b.user_id = a.id AND b.revoked_at IS NULL AND (b.expires_at IS NULL OR b.expires_at > ?))';
  const sql = 'SELECT ' + selectColumns + ' FROM yu_accounts a LEFT JOIN yu_account_roles r ON r.user_id = a.id WHERE ' + notBanned +
    " ORDER BY CASE WHEN a.username_normalized = 'youpuro' THEN 0 ELSE 1 END, a.username COLLATE NOCASE LIMIT 24";
  try {
    const result = await db.prepare(sql).bind(now).all();
    return result.results || [];
  } catch {
    return [];
  }
}

function accountLink(account, origin) {
  const avatarUrl = avatarImageUrl(account.id, account.avatar_url);
  const href = `${origin}/perfil/${encodeURIComponent(account.username)}`;
  const initial = esc((account.username || '?').slice(0, 1).toUpperCase());
  const avatar = avatarUrl
    ? `<img src="${esc(avatarUrl)}" alt="" loading="lazy" onerror="this.remove();this.parentNode.classList.add('account-search-avatar-fallback');this.parentNode.textContent='${initial}'">`
    : initial;
  const avatarClass = avatarUrl ? '' : ' account-search-avatar-fallback';
  const usernameKey = account.username.toLowerCase();
  const verified = usernameKey === 'youpuro'
    ? ' <img class="account-search-verified" src="/assets/icons/verificacion-oficial.svg" alt="Cuenta oficial verificada" title="Cuenta oficial verificada" draggable="false">'
    : (usernameKey === 'weilis'
      ? ' <img class="account-search-verified" src="https://ik.imagekit.io/80uel7cu5/1798231635008.png" alt="Personaje oficial verificado" title="Personaje oficial verificado" draggable="false">'
      : '');
  const badge = account.role === 'owner'
    ? ' <span class="account-search-owner">OWNER</span>'
    : (account.is_character ? ' <span class="account-search-character">PERSONAJE</span>' : '');
  return `        <a class="account-search-result" href="${esc(href)}"><span class="account-search-avatar${avatarClass}">${avatar}</span><span class="account-search-name">@${esc(account.username)}${verified}${badge}</span><span class="account-search-arrow">↗</span></a>`;
}

async function renderExplore(context) {
  const { env, request } = context;
  const origin = new URL(request.url).origin;
  const canonical = `${origin}/perfil/`;
  const db = env?.PARATI_DB;
  const accounts = db ? await publicAccounts(db) : [];
  const links = accounts.map(account => accountLink(account, origin)).join('\n');
  const status = accounts.length ? 'Perfiles públicos' : 'Todavía no hay perfiles públicos.';
  const body = `<!doctype html>
<html lang="es">
<head>
  ${seoHead({
    title: 'Explorar perfiles | YouPuro Universe',
    description: 'Explora perfiles públicos de YouPuro Universe o busca a una persona por su usuario. No necesitas tener cuenta.',
    canonical,
    image: LOGO_URL
  })}
  <link rel="icon" href="https://i.postimg.cc/fRbFMHWx/file-000000000508821288d316ace8fa2965.png" type="image/png">
  <link rel="stylesheet" href="/css/style.css">
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@700;800&family=DM+Sans:wght@400;600;800&display=swap">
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
    <section class="profile-explore" data-explore>
      <h2>Explorar perfiles</h2>
      <p class="profile-explore-hint">Estos son los perfiles públicos. Toca uno para verlo, o busca a una persona por su usuario. No necesitas tener cuenta.</p>
      <form class="profile-explore-form" data-explore-form>
        <input type="search" data-explore-input maxlength="48" placeholder="Buscar usuario…" aria-label="Buscar usuario" autocomplete="off">
        <button type="submit">Buscar</button>
      </form>
      <p class="profile-explore-status" data-explore-status role="status">${esc(status)}</p>
      <div class="account-search-list" data-explore-results>
${links}
      </div>
    </section>
    <section class="profile-state" data-state role="status" hidden>
      <p data-state-text></p>
      <button type="button" data-retry hidden>Reintentar</button>
      <button type="button" data-login hidden>Iniciar sesión</button>
    </section>
    <section class="profile-card" data-card hidden>
      <div class="profile-banner"></div>
      <div class="profile-identity">
        <div class="profile-avatar-wrap">
          <img class="profile-avatar" data-avatar width="104" height="104" src="/assets/icons/avatar-default.svg" alt="">
          <button class="profile-avatar-action" data-avatar-action type="button" hidden aria-label="Abrir accesos de cuenta" aria-haspopup="menu"></button>
        </div>
        <div class="profile-avatar-menu" data-avatar-menu hidden role="menu" aria-label="Accesos administrativos"></div>
        <h1 data-username></h1>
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
      <p class="profile-bio" data-bio></p>
      <form class="profile-form" data-bio-form hidden>
        <label for="bio">Tu descripción</label>
        <textarea id="bio" maxlength="240" rows="3"></textarea>
        <div><small data-bio-count></small><button type="button" data-cancel>Cancelar</button><button type="submit">Guardar</button></div>
      </form>
    </section>
    <section class="profile-posts" data-posts hidden>
      <h2>Publicaciones <span data-total></span></h2>
      <form class="profile-form profile-compose" data-post-form hidden>
        <textarea id="post" maxlength="1200" rows="1" placeholder="Nuevo post" aria-label="Nuevo post"></textarea>
        <div><small data-post-count></small><button type="submit">Publicar</button></div>
      </form>
      <div data-list></div>
      <p class="profile-empty" data-empty hidden></p>
      <button type="button" class="profile-more" data-more hidden>Ver más</button>
    </section>
    <p class="profile-status" data-status role="status"></p>
  </main>
  <script src="/js/account.js" defer></script>
  <script src="/js/star-flight.js" defer></script>
  <script src="/js/profile.js" defer></script>
  <script src="/js/logo-aura.js" defer></script>
</body>
</html>`;
  return htmlResponse(body);
}

export async function onRequest(context) {
  const { request, next } = context;
  if (request.method === 'GET') return renderExplore(context);
  return next();
}
