import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { webcrypto } from 'node:crypto';
import { esc, jsonLdScript, seoHead, htmlResponse, robotsForPath, isBotRequest } from '../functions/_lib/seo.js';
import { onRequest as middleware } from '../functions/_middleware.js';
import { onRequest as profileRequest } from '../functions/perfil/[usuario].js';
import { onRequest as exploreRequest } from '../functions/perfil/index.js';
import { onRequest as textoVisorRequest } from '../functions/texto-visor/index.js';

globalThis.crypto ??= webcrypto;

const read = rel => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');

test('la lib SEO escapa HTML y emite JSON-LD válido', () => {
  assert.equal(esc('<script>alert("x")</script>'), '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;');
  const ld = jsonLdScript({ '@type': 'ProfilePage', name: '</script><script>alert(1)</script>' });
  assert.doesNotMatch(ld, /<\/script><script>alert/);
  const inner = ld.replace(/^<script[^>]*>/, '').replace(/<\/script>$/, '');
  assert.equal(JSON.parse(inner)['@type'], 'ProfilePage');
});

test('seoHead incluye robots, canonical, Open Graph y Twitter', () => {
  const head = seoHead({
    title: '@prueba_01 | YouPuro Universe',
    description: 'Perfil de prueba',
    canonical: 'https://youpuro-universe.pages.dev/perfil/prueba_01',
    image: 'https://example.com/a.png',
    ogType: 'profile'
  });
  assert.match(head, /<meta name="robots" content="index, follow/);
  assert.match(head, /rel="canonical" href="https:\/\/youpuro-universe\.pages\.dev\/perfil\/prueba_01"/);
  assert.match(head, /property="og:title" content="@prueba_01 \| YouPuro Universe"/);
  assert.match(head, /property="og:type" content="profile"/);
  assert.match(head, /name="twitter:card"/);
});

test('robotsForPath separa zonas públicas, privadas y assets', () => {
  assert.match(robotsForPath('/perfil/prueba_01'), /^index, follow/);
  assert.match(robotsForPath('/texto-visor/'), /^index, follow/);
  assert.match(robotsForPath('/admin/'), /^noindex/);
  assert.match(robotsForPath('/cuenta-suspendida.html'), /^noindex/);
  assert.equal(robotsForPath('/api/profile'), null);
  assert.equal(robotsForPath('/js/profile.js'), null);
});

test('isBotRequest reconoce a ChatGPT y Claude en todas sus formas', () => {
  const mk = ua => new Request('https://example.com/', { headers: { 'User-Agent': ua } });
  assert.equal(isBotRequest(mk('ChatGPT-User/1.0; +https://openai.com/bot')), true);
  assert.equal(isBotRequest(mk('Mozilla/5.0 (compatible; Claude-User/1.0; +https://www.anthropic.com/bot)')), true);
  assert.equal(isBotRequest(mk('Mozilla/5.0 Chrome/120 Safari/537.36')), false);
});

test('el middleware añade X-Robots-Tag sin pisar políticas propias', async () => {
  const html = () => new Response('<html></html>', { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  const pub = await middleware({ request: new Request('https://youpuro-universe.pages.dev/perfil/prueba_01'), next: async () => html() });
  assert.match(pub.headers.get('X-Robots-Tag'), /^index, follow/);
  const priv = await middleware({ request: new Request('https://youpuro-universe.pages.dev/admin/'), next: async () => html() });
  assert.match(priv.headers.get('X-Robots-Tag'), /^noindex/);
  const own = await middleware({
    request: new Request('https://youpuro-universe.pages.dev/perfil/prueba_01'),
    next: async () => new Response('<html></html>', { headers: { 'Content-Type': 'text/html', 'X-Robots-Tag': 'noindex, nofollow' } })
  });
  assert.equal(own.headers.get('X-Robots-Tag'), 'noindex, nofollow');
  const api = await middleware({
    request: new Request('https://youpuro-universe.pages.dev/api/profile'),
    next: async () => new Response('{}', { headers: { 'Content-Type': 'application/json' } })
  });
  assert.equal(api.headers.get('X-Robots-Tag'), null);
});

test('robots.txt permite a buscadores e IAs y bloquea solo lo privado', () => {
  const robots = read('robots.txt');
  for (const token of ['Googlebot', 'ChatGPT-User', 'GPTBot', 'Claude-User', 'ClaudeBot', 'facebookexternalhit', 'WhatsApp', 'Twitterbot', 'TelegramBot']) {
    assert.ok(robots.includes(`User-agent: ${token}`), `falta ${token} en robots.txt`);
  }
  assert.match(robots, /Disallow: \/admin\//);
  assert.match(robots, /Disallow: \/api\//);
  // El avatar público sí puede leerse pese al bloqueo general de /api/.
  assert.match(robots, /Allow: \/api\/account\/avatar-image/);
  assert.match(robots, /Sitemap: https:\/\/youpuro-universe\.pages\.dev\/sitemap\.xml/);
});

test('existen llms.txt, la guía de bots y el verificador', () => {
  assert.ok(existsSync(new URL('../llms.txt', import.meta.url)));
  assert.match(read('llms.txt'), /# YouPuro Universe/);
  assert.match(read('llms.txt'), /sitemap\.xml/);
  assert.ok(existsSync(new URL('../GUIA_SEO_BOTS.md', import.meta.url)));
  assert.match(read('GUIA_SEO_BOTS.md'), /STATIC_PATHS/);
  assert.ok(existsSync(new URL('../scripts/verificar-bots.mjs', import.meta.url)));
  assert.match(read('scripts/verificar-bots.mjs'), /Claude-User/);
});

// --- HTML de perfil limpio para extractores simples ---

const sqlite = new DatabaseSync(':memory:');
sqlite.exec(`
  CREATE TABLE yu_accounts (id TEXT PRIMARY KEY, username TEXT NOT NULL COLLATE NOCASE UNIQUE, username_normalized TEXT NOT NULL, avatar_url TEXT, managed_by TEXT);
  CREATE TABLE reserved_names (normalized TEXT PRIMARY KEY, kind TEXT);
  CREATE TABLE yu_account_roles (user_id TEXT PRIMARY KEY, role TEXT);
  CREATE TABLE yu_account_bans (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT, reason TEXT, created_at INTEGER, expires_at INTEGER, revoked_at INTEGER);
  CREATE TABLE yu_account_profiles (user_id TEXT PRIMARY KEY, bio TEXT, updated_at INTEGER);
  CREATE TABLE yu_profile_posts (id TEXT PRIMARY KEY, user_id TEXT, body TEXT, created_at INTEGER);
  CREATE TABLE yu_preferences (user_id TEXT PRIMARY KEY, preferences_json TEXT);
  INSERT INTO yu_accounts VALUES ('u2','prueba_01','prueba01',NULL,NULL);
  INSERT INTO yu_account_profiles VALUES ('u2','Bio visible para bots.', 1700000000);
  INSERT INTO yu_profile_posts VALUES ('p1','u2','Publicación visible sin JavaScript', 1700000100);
  INSERT INTO yu_accounts VALUES ('u1','YouPuro','youpuro',NULL,NULL);
  INSERT INTO yu_accounts VALUES ('u3','suspendido_01','suspendido01',NULL,NULL);
  INSERT INTO yu_account_bans (user_id, created_at) VALUES ('u3', 1700000000);
  INSERT INTO yu_profile_posts VALUES ('p2','u3','Texto de cuenta suspendida que no debe verse', 1700000200);
  CREATE TABLE yu_text_visor_stars (post_id TEXT, visitor_hash TEXT, PRIMARY KEY (post_id, visitor_hash));
  INSERT INTO yu_text_visor_stars VALUES ('p1','hash-uno'), ('p1','hash-dos');
`);
class Statement {
  constructor(db, sql) { this.db = db; this.sql = sql; this.params = []; }
  bind(...p) { this.params = p; return this; }
  async first() { return this.db.prepare(this.sql).get(...this.params) ?? null; }
  async all() { return { results: this.db.prepare(this.sql).all(...this.params) }; }
  async run() { const r = this.db.prepare(this.sql).run(...this.params); return { meta: { changes: Number(r.changes) } }; }
}
const env = { PARATI_DB: { prepare: sql => new Statement(sqlite, sql) } };

test('el HTML de perfil no duplica contenido ni muestra textos de carga', async () => {
  const res = await profileRequest({
    request: new Request('https://youpuro-universe.pages.dev/perfil/prueba_01', { headers: { 'User-Agent': 'Claude-User/1.0' } }),
    env,
    params: { usuario: 'prueba_01' },
    next: async () => new Response('estatico')
  });
  const html = await res.text();
  assert.equal(res.status, 200);
  assert.doesNotMatch(html, /Cargando perfil/);
  assert.doesNotMatch(html, /<noscript>/);
  assert.equal((html.match(/Publicación visible sin JavaScript/g) || []).length, 1);
  // La bio aparece en metas/JSON-LD, pero visible una sola vez en el cuerpo.
  assert.equal((html.split('</head>')[1].match(/Bio visible para bots/g) || []).length, 1);
  assert.match(html, /property="og:title" content="@prueba_01 \| YouPuro Universe"/);
  assert.match(res.headers.get('X-Robots-Tag'), /^index, follow/);
});

test('htmlResponse fija la política de robots en cabecera', async () => {
  const res = htmlResponse('<html></html>', { robots: 'noindex, nofollow' });
  assert.equal(res.headers.get('X-Robots-Tag'), 'noindex, nofollow');
});

test('el explorador /perfil/ se sirve renderizado sin JavaScript', async () => {
  const res = await exploreRequest({
    request: new Request('https://youpuro-universe.pages.dev/perfil/', { headers: { 'User-Agent': 'Claude-User/1.0' } }),
    env,
    next: async () => new Response('estatico')
  });
  const html = await res.text();
  assert.equal(res.status, 200);
  // Listado público visible en el HTML inicial, con enlaces limpios.
  assert.match(html, /href="https:\/\/youpuro-universe\.pages\.dev\/perfil\/prueba_01"/);
  assert.match(html, /@prueba_01/);
  // YouPuro primero, como en la API de listado.
  assert.ok(html.indexOf('/perfil/YouPuro') < html.indexOf('/perfil/prueba_01'), 'YouPuro debe ir primero');
  // Las cuentas suspendidas nunca aparecen.
  assert.doesNotMatch(html, /suspendido_01/);
  // Sin cáscara de carga: el explorador viene visible y el estado oculto.
  assert.doesNotMatch(html, /Cargando perfil/);
  assert.match(html, /<section class="profile-explore" data-explore>/);
  assert.match(html, /data-state role="status" hidden/);
  // Controles que profile.js necesita al hidratar.
  assert.match(html, /data-avatar-input/);
  assert.match(html, /data-bio-form/);
  assert.match(html, /data-post-form/);
  assert.match(html, /property="og:title" content="Explorar perfiles \| YouPuro Universe"/);
  assert.match(res.headers.get('X-Robots-Tag'), /^index, follow/);
});

test('Texto Visor se sirve con los textos ya renderizados', async () => {
  const res = await textoVisorRequest({
    request: new Request('https://youpuro-universe.pages.dev/texto-visor/', { headers: { 'User-Agent': 'Claude-User/1.0' } }),
    env,
    next: async () => new Response('estatico')
  });
  const html = await res.text();
  assert.equal(res.status, 200);
  // El texto real está en el HTML inicial, sin la cáscara de carga.
  assert.match(html, /Publicación visible sin JavaScript/);
  assert.doesNotMatch(html, /Buscando palabras/);
  assert.match(html, /data-server-rendered/);
  assert.match(html, /class="text-visor-card" data-id="p1"/);
  assert.match(html, /href="https:\/\/youpuro-universe\.pages\.dev\/perfil\/prueba_01"/);
  // Estrellas reales del servidor (2 en la BD de prueba).
  assert.match(html, /data-star-count>2</);
  assert.match(html, /2 estrellas en Texto Visor/);
  // Las cuentas suspendidas no aportan textos al feed.
  assert.doesNotMatch(html, /Texto de cuenta suspendida/);
  assert.match(html, /property="og:title" content="Texto Visor · YouPuro Universe"/);
  assert.match(res.headers.get('X-Robots-Tag'), /^index, follow/);
});
