import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { webcrypto } from 'node:crypto';
import { onRequest } from '../functions/perfil/[usuario].js';

globalThis.crypto ??= webcrypto;

const sqlite = new DatabaseSync(':memory:');
sqlite.exec(`
  CREATE TABLE yu_accounts (id TEXT PRIMARY KEY, username TEXT NOT NULL COLLATE NOCASE UNIQUE, username_normalized TEXT NOT NULL, avatar_url TEXT, managed_by TEXT);
  CREATE TABLE reserved_names (normalized TEXT PRIMARY KEY, kind TEXT);
  CREATE TABLE yu_account_roles (user_id TEXT PRIMARY KEY, role TEXT);
  CREATE TABLE yu_account_bans (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT, reason TEXT, created_at INTEGER, expires_at INTEGER, revoked_at INTEGER);
  CREATE TABLE yu_account_profiles (user_id TEXT PRIMARY KEY, bio TEXT, updated_at INTEGER);
  CREATE TABLE yu_profile_posts (id TEXT PRIMARY KEY, user_id TEXT, body TEXT, created_at INTEGER);
  CREATE TABLE yu_preferences (user_id TEXT PRIMARY KEY, preferences_json TEXT);
  INSERT INTO yu_accounts VALUES ('u1','YouPuro','youpuro',NULL,NULL);
  INSERT INTO yu_accounts VALUES ('u2','prueba_01','prueba01',NULL,NULL);
  INSERT INTO yu_account_roles VALUES ('u1','owner');
  INSERT INTO yu_account_profiles VALUES ('u1','Cuenta oficial de YouPuro Universe.', 1700000000);
  INSERT INTO yu_account_profiles VALUES ('u2','Perfil de prueba para verificar el renderizado.', 1700000000);
  INSERT INTO yu_profile_posts VALUES ('p1','u2','Hola <script>alert(1)</script> mundo', 1700000100);
  INSERT INTO yu_profile_posts VALUES ('p2','u2','Segunda publicación pública', 1700000200);
`);
class Statement {
  constructor(db, sql) { this.db = db; this.sql = sql; this.params = []; }
  bind(...p) { this.params = p; return this; }
  async first() { return this.db.prepare(this.sql).get(...this.params) ?? null; }
  async all() { return { results: this.db.prepare(this.sql).all(...this.params) }; }
  async run() { const r = this.db.prepare(this.sql).run(...this.params); return { meta: { changes: Number(r.changes) } }; }
}
const env = { PARATI_DB: { prepare: sql => new Statement(sqlite, sql) } };
const interactive = async () => new Response('pagina-interactiva', { headers: { 'Content-Type': 'text/html' } });

function ctx(ua, usuario, accept) {
  const req = new Request(`https://youpuro-universe.pages.dev/perfil/${usuario}`, {
    headers: { 'User-Agent': ua, ...(accept ? { Accept: accept } : {}) }
  });
  return { request: req, env, params: { usuario }, next: interactive };
}

const BROWSER_UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120 Safari/537.36';
const CHATGPT_UA = 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ChatGPT-User/1.0; +https://openai.com/bot)';

test('un curl directo recibe el perfil completo en el HTML inicial', async () => {
  const res = await onRequest(ctx('curl/8.0', 'prueba_01', null));
  const html = await res.text();
  assert.equal(res.status, 200);
  assert.match(html, /<title>@prueba_01 \| YouPuro Universe<\/title>/);
  assert.match(html, /Perfil de prueba para verificar el renderizado/);
  assert.match(html, /Segunda publicación pública/);
  assert.match(html, /property="og:title"/);
  assert.match(html, /property="og:description"/);
  assert.match(html, /rel="canonical"/);
  assert.doesNotMatch(html, /noindex/);
  assert.equal(res.headers.get('X-Robots-Tag'), 'index, follow, max-image-preview:large');
  const ld = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)?.[1];
  assert.ok(ld, 'debe incluir JSON-LD');
  assert.equal(JSON.parse(ld)['@type'], 'ProfilePage');
});

test('ChatGPT-User recibe el SSR aunque se presente como navegador', async () => {
  const res = await onRequest(ctx(CHATGPT_UA, 'prueba_01', 'text/html'));
  const html = await res.text();
  assert.equal(res.status, 200);
  assert.match(html, /@prueba_01 \| YouPuro Universe/);
  assert.match(html, /Hola &lt;script&gt;alert\(1\)&lt;\/script&gt; mundo/);
  assert.doesNotMatch(html, /<script>alert\(1\)<\/script>/);
});

test('un navegador normal recibe el HTML renderizado e hidratable', async () => {
  const res = await onRequest(ctx(BROWSER_UA, 'YouPuro', 'text/html'));
  const html = await res.text();
  assert.equal(res.status, 200);
  assert.match(html, /<title>@YouPuro \| YouPuro Universe<\/title>/);
  assert.match(html, /Cuenta oficial de YouPuro Universe/);
  // Estructura data-* que profile.js necesita para hidratar.
  assert.match(html, /data-card/);
  assert.match(html, /data-username/);
  assert.match(html, /data-list/);
  assert.match(html, /data-share/);
  assert.match(html, /\/js\/profile\.js/);
});

test('bots sociales reciben título, descripción y publicaciones', async () => {
  for (const ua of ['GPTBot/1.0', 'ClaudeBot/1.0', 'facebookexternalhit/1.1', 'WhatsApp/2.26', 'Twitterbot/1.0', 'TelegramBot (like TwitterBot)', 'Mozilla/5.0 (compatible; Googlebot/2.1)']) {
    const res = await onRequest(ctx(ua, 'prueba_01', null));
    const html = await res.text();
    assert.equal(res.status, 200, ua);
    assert.match(html, /@prueba_01 \| YouPuro Universe/, ua);
    assert.match(html, /property="og:title"/, ua);
    assert.match(html, /Segunda publicación pública/, ua);
  }
});

test('la cuenta oficial muestra insignias gráficas, no texto plano', async () => {
  const res = await onRequest(ctx('curl/8.0', 'YouPuro', null));
  const html = await res.text();
  assert.equal(res.status, 200);
  // Insignia verde de verificación como componente gráfico independiente.
  assert.match(html, /<img class="yu-verified-badge" src="https:\/\/ik\.imagekit\.io\/80uel7cu5\/1798273027541\.png" alt="Cuenta oficial verificada"[^>]*draggable="false">/);
  // OWNER como chip dorado independiente, dependiente del rol real (u1 es owner).
  assert.match(html, /<span class="yu-owner-badge"[^>]*>OWNER<\/span>/);
  // Nada de texto plano descriptivo junto al nombre.
  assert.doesNotMatch(html, /@YouPuro Cuenta oficial verificada/);
  assert.doesNotMatch(html, /<h1[^>]*>@YouPuro OWNER<\/h1>/);
  // El h1 lleva el nombre y las insignias como elementos separados.
  const h1 = html.match(/<h1 data-username>([\s\S]*?)<\/h1>/)?.[1] || '';
  assert.ok(h1.startsWith('@YouPuro'), h1);
  assert.match(h1, /yu-verified-badge/);
  assert.match(h1, /yu-owner-badge/);
});

test('Weilis muestra la insignia gráfica propia y conserva PERSONAJE sin OWNER', async () => {
  sqlite.exec(`INSERT INTO yu_accounts VALUES ('u5','Weilis','weilis',NULL,NULL);
    INSERT INTO reserved_names VALUES ('weilis','personaje');
    INSERT INTO yu_account_profiles VALUES ('u5','Cantante ficticia oficial.', 1700000000);`);
  const res = await onRequest(ctx('curl/8.0', 'Weilis', null));
  const html = await res.text();
  assert.equal(res.status, 200);
  assert.match(html, /src="https:\/\/ik\.imagekit\.io\/80uel7cu5\/1798231635008\.png" alt="Personaje oficial verificado"/);
  assert.match(html, /<span class="yu-character-badge"[^>]*>PERSONAJE<\/span>/);
  assert.doesNotMatch(html, /yu-owner-badge/);
});

test('un personaje conserva su insignia plateada y sin OWNER', async () => {
  sqlite.exec(`INSERT INTO yu_accounts VALUES ('u4','guene','guene',NULL,NULL);
    INSERT INTO reserved_names VALUES ('guene','personaje');
    INSERT INTO yu_account_profiles VALUES ('u4','Personaje oficial de prueba.', 1700000000);`);
  const res = await onRequest(ctx('curl/8.0', 'guene', null));
  const html = await res.text();
  assert.equal(res.status, 200);
  assert.match(html, /<span class="yu-character-badge"[^>]*>PERSONAJE<\/span>/);
  assert.doesNotMatch(html, /yu-owner-badge/);
  assert.doesNotMatch(html, /yu-verified-badge/);
});

test('el explorador SSR usa insignias gráficas sin dependencias externas', async () => {
  const { onRequest: explore } = await import('../functions/perfil/index.js');
  const res = await explore({ request: new Request('https://youpuro-universe.pages.dev/perfil/'), env, next: interactive });
  const html = await res.text();
  assert.equal(res.status, 200);
  assert.match(html, /<img class="account-search-verified" src="\/assets\/icons\/verificacion-oficial\.svg" alt="Cuenta oficial verificada"[^>]*draggable="false">/);
  assert.match(html, /<span class="account-search-owner">OWNER<\/span>/);
  assert.doesNotMatch(html, /NM5DSvRm/);
  assert.doesNotMatch(html, /i\.postimg\.cc[^"]*account-search-verified/);
});

test('el SSR incluye los nodos que profile.js necesita para hidratar sin errores', async () => {
  const res = await onRequest(ctx('curl/8.0', 'YouPuro', null));
  const html = await res.text();
  // Sin estos nodos, profile.js lanza TypeError al cargar (avatarInput null)
  // y la página compartida nunca llega a hidratarse.
  for (const needle of ['id="bio"', 'id="post"', 'data-bio-form', 'data-post-form', 'data-bio-count', 'data-post-count', 'data-cancel', 'data-empty', 'data-more', 'data-avatar-input', 'data-avatar-save', 'data-avatar-remove', 'data-avatar-status']) {
    assert.ok(html.includes(needle), `falta ${needle} en el SSR`);
  }
});

test('el SSR siempre incluye data-total aunque la cuenta tenga 0 publicaciones', async () => {
  // Regresión: sin el span, profile.js lanzaba "Cannot set properties of
  // null (setting 'textContent')" al hidratar cuentas sin publicaciones.
  const res = await onRequest(ctx('curl/8.0', 'YouPuro', null));
  const html = await res.text();
  assert.equal(res.status, 200);
  assert.match(html, /<h2>Publicaciones <span data-total><\/span><\/h2>/);
});

test('un usuario inexistente devuelve 404 renderizado', async () => {
  const res = await onRequest(ctx('GPTBot/1.0', 'nadie123', null));
  assert.equal(res.status, 404);
  assert.match(await res.text(), /Perfil no encontrado/);
});

test('una cuenta suspendida no expone su contenido', async () => {
  sqlite.exec(`INSERT INTO yu_accounts VALUES ('u3','suspendido','suspendido',NULL,NULL);
    INSERT INTO yu_account_bans (user_id, reason, created_at, expires_at, revoked_at) VALUES ('u3','Spam',1700000000,NULL,NULL);
    INSERT INTO yu_account_profiles VALUES ('u3','Bio secreta que no debe verse',1700000000);
    INSERT INTO yu_profile_posts VALUES ('p9','u3','Post que no debe verse',1700000300);`);
  const res = await onRequest(ctx('GPTBot/1.0', 'suspendido', null));
  const html = await res.text();
  assert.equal(res.status, 404);
  assert.doesNotMatch(html, /Bio secreta/);
  assert.doesNotMatch(html, /Post que no debe verse/);
});
