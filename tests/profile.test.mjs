import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { webcrypto } from 'node:crypto';
import { createSession } from '../functions/api/_account.js';
import { onRequestGet, onRequestPost, onRequestDelete } from '../functions/api/profile.js';

globalThis.crypto ??= webcrypto;
const ORIGIN = 'https://youpuro-profile-test.example';
let sqlite, db, env, aliceToken, bobToken;

class Statement {
  constructor(database, sql) { this.database = database; this.sql = sql; this.params = []; }
  bind(...params) { this.params = params; return this; }
  async first() { return this.database.prepare(this.sql).get(...this.params) ?? null; }
  async all() { return { results: this.database.prepare(this.sql).all(...this.params) }; }
  async run() { const r = this.database.prepare(this.sql).run(...this.params); return { meta: { changes: Number(r.changes) } }; }
}
class D1 {
  constructor(database) { this.database = database; }
  prepare(sql) { return new Statement(this.database, sql); }
}
function request(path, method, token, body, origin = ORIGIN) {
  return new Request(ORIGIN + path, {
    method,
    headers: {
      Origin: origin,
      ...(token ? { Cookie: 'yu_session=' + token } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' })
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
}
function context(req) { return { request: req, env }; }

before(async () => {
  sqlite = new DatabaseSync(':memory:');
  sqlite.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE yu_accounts (
      id TEXT PRIMARY KEY, username TEXT NOT NULL COLLATE NOCASE UNIQUE,
      username_normalized TEXT NOT NULL, password_hash TEXT NOT NULL,
      recovery_hash TEXT NOT NULL, created_at INTEGER NOT NULL,
      security_question_1 TEXT, security_answer_hash_1 TEXT,
      security_question_2 TEXT, security_answer_hash_2 TEXT
    );
    CREATE TABLE yu_sessions (
      token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES yu_accounts(id),
      expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL
    );
    CREATE TABLE yu_account_roles (
      user_id TEXT PRIMARY KEY, role TEXT NOT NULL, granted_by TEXT, created_at INTEGER NOT NULL
    );
    CREATE TABLE yu_account_bans (
      id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, actor_id TEXT,
      reason TEXT, created_at INTEGER NOT NULL, expires_at INTEGER, revoked_at INTEGER
    );
    CREATE TABLE yu_auth_limits (
      limit_key TEXT PRIMARY KEY, attempts INTEGER NOT NULL, window_start INTEGER NOT NULL
    );
  `);
  const now = Math.floor(Date.now() / 1000);
  sqlite.prepare('INSERT INTO yu_accounts (id,username,username_normalized,password_hash,recovery_hash,created_at) VALUES (?,?,?,?,?,?)')
    .run('alice-id','Alice','alice','hash','',now);
  sqlite.prepare('INSERT INTO yu_accounts (id,username,username_normalized,password_hash,recovery_hash,created_at) VALUES (?,?,?,?,?,?)')
    .run('bob-id','Bob','bob','hash','',now);
  sqlite.exec(readFileSync(new URL('../migrations/0009_account_avatar.sql', import.meta.url), 'utf8'));
  sqlite.exec(readFileSync(new URL('../migrations/0010_public_profiles.sql', import.meta.url), 'utf8'));
  db = new D1(sqlite);
  env = { PARATI_DB: db };
  aliceToken = await createSession(db, 'alice-id');
  bobToken = await createSession(db, 'bob-id');
});

after(() => sqlite?.close());

test('perfil público carga sin iniciar sesión y no expone controles de edición', async () => {
  const response = await onRequestGet(context(request('/api/profile?u=Alice', 'GET')));
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.profile.username, 'Alice');
  assert.equal(data.profile.bio, '');
  assert.equal(data.viewerIsOwner, false);
});

test('propietario puede guardar descripción y publicar solo texto', async () => {
  const bioResponse = await onRequestPost(context(request('/api/profile', 'POST', aliceToken, { action:'bio', bio:'Hola, soy Alice.' })));
  assert.equal(bioResponse.status, 200);
  const postResponse = await onRequestPost(context(request('/api/profile', 'POST', aliceToken, { action:'post', text:'Mi primera publicación.' })));
  assert.equal(postResponse.status, 201);
  const post = (await postResponse.json()).post;
  assert.equal(post.body, 'Mi primera publicación.');
  assert.ok(post.id);
});

test('solo el propietario puede editar una publicación y el cambio se refleja en el perfil', async () => {
  const created = await onRequestPost(context(request('/api/profile', 'POST', aliceToken, { action:'post', text:'Texto original.' })));
  const post = (await created.json()).post;
  const denied = await onRequestPost(context(request('/api/profile', 'POST', bobToken, { action:'edit-post', post:post.id, text:'Intento ajeno.' })));
  assert.equal(denied.status, 404);
  const updated = await onRequestPost(context(request('/api/profile', 'POST', aliceToken, { action:'edit-post', post:post.id, text:'Texto actualizado.' })));
  assert.equal(updated.status, 200);
  assert.equal((await updated.json()).post.body, 'Texto actualizado.');
  const profile = await onRequestGet(context(request('/api/profile?u=Alice&post=' + post.id, 'GET')));
  const data = await profile.json();
  assert.equal(data.posts[0].body, 'Texto actualizado.');
});

test('el contenido se entrega como texto y solo el propietario puede borrar publicaciones', async () => {
  const postResponse = await onRequestPost(context(request('/api/profile', 'POST', aliceToken, { action:'post', text:'<img src=x onerror=alert(1)>' })));
  const post = (await postResponse.json()).post;
  const publicResponse = await onRequestGet(context(request('/api/profile?u=Alice', 'GET', bobToken)));
  const data = await publicResponse.json();
  assert.equal(data.profile.bio, 'Hola, soy Alice.');
  assert.equal(data.posts.find(item => item.id === post.id)?.body, '<img src=x onerror=alert(1)>');
  assert.equal(data.viewerIsOwner, false);
  const denied = await onRequestDelete(context(request('/api/profile?id=' + post.id, 'DELETE', bobToken)));
  assert.equal(denied.status, 404);
  const removed = await onRequestDelete(context(request('/api/profile?id=' + post.id, 'DELETE', aliceToken)));
  assert.equal(removed.status, 200);
});

test('mutaciones rechazan origen externo y publicaciones vacías', async () => {
  const badOrigin = await onRequestPost(context(request('/api/profile', 'POST', aliceToken, { action:'post', text:'hola' }, 'https://evil.example')));
  assert.equal(badOrigin.status, 403);
  const empty = await onRequestPost(context(request('/api/profile', 'POST', aliceToken, { action:'post', text:'   ' })));
  assert.equal(empty.status, 400);
});


test('sin la migración 0010 el perfil muestra la identidad y rechaza escrituras', async () => {
  sqlite.exec('DROP TABLE yu_profile_posts; DROP TABLE yu_account_profiles;');
  const response = await onRequestGet(context(request('/api/profile', 'GET', aliceToken)));
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.storageReady, false);
  assert.equal(data.profile.username, 'Alice');
  assert.deepEqual(data.posts, []);
  const write = await onRequestPost(context(request('/api/profile', 'POST', aliceToken, { action:'bio', bio:'x' })));
  assert.equal(write.status, 503);
});

test('paginación sin repetidos y perfil suspendido oculto con motivo', async () => {
  sqlite.exec(readFileSync(new URL('../migrations/0010_public_profiles.sql', import.meta.url), 'utf8'));
  const add = sqlite.prepare('INSERT INTO yu_profile_posts VALUES (?, ?, ?, ?)');
  for (let i = 0; i < 35; i++) add.run('p' + i, 'bob-id', 'texto', 100);
  const get = async query => (await onRequestGet(context(request('/api/profile?u=Bob' + query, 'GET')))).json();
  const first = await get('');
  const second = await get('&before=' + first.nextCursor);
  assert.equal(new Set([...first.posts, ...second.posts].map(p => p.id)).size, 35);
  assert.equal(first.total, 35);
  assert.equal(second.nextCursor, null);
  sqlite.prepare('INSERT INTO yu_account_bans (user_id, reason, created_at) VALUES (?, ?, ?)').run('bob-id', 'Incumplimiento de las normas de la comunidad', 1);
  const suspended = await get('');
  assert.equal(suspended.code, 'profile_unavailable');
  assert.match(suspended.error, /Incumplimiento de las normas/);
});

 
test('comentarios y estrellas: pendiente sin 0011, permisos y borrado en cascada', async () => {
  const social = await import('../functions/api/account/profile-social.js');
  const made = await (await onRequestPost(context(request('/api/profile', 'POST', aliceToken, { action:'post', text:'hola' })))).json();
  const profile = async () => (await onRequestGet(context(request('/api/profile?u=Alice&post=' + made.post.id, 'GET', bobToken)))).json();
  assert.equal((await profile()).social, false);
  sqlite.exec(readFileSync(new URL('../migrations/0011_profile_social.sql', import.meta.url), 'utf8'));
  sqlite.exec('DELETE FROM yu_account_bans');
  const send = body => social.onRequestPost(context(request('/api/account/profile-social', 'POST', bobToken, { post: made.post.id, ...body })));
  await send({ action:'like' }); await send({ action:'like' });
  assert.equal((await send({ action:'comment', text:'<b>x</b>' })).status, 201);
  const data = await profile();
  assert.deepEqual([data.posts[0].stars, data.posts[0].likes, data.posts[0].comments, data.posts[0].starred], [1, 1, 1, 1]);
  await onRequestDelete(context(request('/api/profile?id=' + made.post.id, 'DELETE', aliceToken)));
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM yu_profile_comments').get().n, 0);
});


test('el menú de tres rayas conserva incrustar y coloca editar y eliminar al final solo para el propietario', () => {
  const source = readFileSync(new URL('../js/profile.js', import.meta.url), 'utf8');
  const menuStart = source.indexOf('function postMenu(post)');
  const menuEnd = source.indexOf('document.addEventListener("click"', menuStart);
  const menu = source.slice(menuStart, menuEnd);
  assert.ok(menu.includes('button("Incrustar este post"'));
  assert.ok(menu.includes('if (owner)'));
  assert.ok(menu.includes('button("Editar publicación"'));
  assert.ok(menu.includes('openEdit(post)'));
  assert.ok(menu.includes('button("Eliminar publicación"'));
  assert.ok(menu.indexOf('button("Editar publicación"') < menu.indexOf('button("Eliminar publicación"'));
  assert.ok(menu.indexOf('button("Eliminar publicación"') < menu.indexOf('wrap.append(toggle, menu)'));
  assert.doesNotMatch(source, /header\.append\(button\("Eliminar"/);
});


test('editar publicación abre un diálogo titulado Editar y guarda desde el formulario', () => {
  const source = readFileSync(new URL('../js/profile.js', import.meta.url), 'utf8');
  const start = source.indexOf('function buildEditDialog()');
  const end = source.indexOf('function openEdit(post)', start);
  const dialog = source.slice(start, end);
  assert.ok(dialog.includes('node("dialog", "yu-edit-post-dialog")'));
  assert.ok(dialog.includes('"Editar"'));
  assert.ok(dialog.includes('textarea.maxLength = 1200'));
  assert.ok(dialog.includes('button("Cancelar"'));
  assert.ok(dialog.includes('button("Guardar cambios"'));
  assert.ok(dialog.includes('action: "edit-post"'));
  assert.doesNotMatch(source, /window\.prompt\("Editar publicación/);
});


test('las insignias de posts y comentarios reciben su tamaño antes de insertarse', () => {
  const source = readFileSync(new URL('../js/profile.js', import.meta.url), 'utf8');
  const postStart = source.indexOf('function card(post)');
  const commentStart = source.indexOf('const comments = () =>');
  const post = source.slice(postStart, commentStart);
  assert.match(post, /authorBadge\.style\.cssText = "width:16px;height:16px/);
  const css = readFileSync(new URL("../css/profile.css", import.meta.url), "utf8");
  assert.match(css, /profile-post header img\.yu-inline-verified-badge\{[\s\S]*?width:16px!important;height:16px!important/);
  const commentEnd = source.indexOf('const giveStar =', commentStart);
  const comments = source.slice(commentStart, commentEnd);
  assert.match(comments, /badge\.style\.cssText = "width:18px;height:18px/);
});


test('la barra de acciones del post usa solo iconos de estrella, buzón, compartir y menú dentro del marco', () => {
  const source = readFileSync(new URL('../js/profile.js', import.meta.url), 'utf8');
  const start = source.indexOf('function card(post)');
  const end = source.indexOf('function renderPosts()', start);
  const card = source.slice(start, end);
  assert.match(card, /profile-post-actions/);
  assert.match(card, /profile-comment-action/);
  assert.match(card, /<svg viewBox="0 0 48 48"/);
  assert.match(card, /profile-share-action/);
  assert.match(card, /Compartir publicación/);
  assert.match(card, /header\.append\(photo\(profile\.avatarUrl\), who, postMenu\(post\)\)/);
  assert.match(card, /actions\.append\(share\)/);
  assert.doesNotMatch(card, /actions\.append\([^;]*postMenu/);
  assert.match(card, /footer\.append\(actions, time\)/);
  assert.match(source, /button\("≡"/);
  const css = readFileSync(new URL('../css/profile.css', import.meta.url), 'utf8');
  assert.match(css, /profile-post-menu-wrap\{position:absolute;z-index:31;top:10px;right:10px/);
  assert.doesNotMatch(css, /profile-post-actions \.profile-post-menu-toggle/);
  assert.match(css, /profile-post-actions[\s\S]*?border:1px solid #8b5cf6aa/);
  assert.match(css, /profile-star-count\{display:none\}/);
});


test('el modo incrustado y captura muestran la misma barra de reacciones solo con iconos', () => {
  const source = readFileSync(new URL('../functions/embed/post.js', import.meta.url), 'utf8');
  assert.match(source, /class="yu-embed-actions" aria-label=/);
  assert.match(source, /yu-embed-star-icon/);
  assert.match(source, /Comments.*Comentarios/);
  assert.match(source, /Share post.*Compartir publicación/);
  assert.match(source, /viewBox="0 0 48 48"/);
  assert.match(source, /border:1px solid #8b5cf6aa/);
  assert.match(source, /yu-capture-frame/);
  assert.doesNotMatch(source, /<a href="\\$\\{esc\\(postUrl\\)\\}" target="_top" rel="noopener">★ \\$\\{stars\\}/);
});

test('embed y captura fusionados: estrellas vía interacciones (Turso/D1) sin duplicar y con controles de main', async () => {
  const source = readFileSync(new URL('../functions/embed/post.js', import.meta.url), 'utf8');
  assert.match(source, /interactionsDb\(env\)\.prepare\('SELECT COUNT\(\*\) AS n FROM yu_profile_stars/);
  assert.doesNotMatch(source, /db\.prepare\('SELECT COUNT\(\*\) AS n FROM yu_profile_stars/);
  assert.match(source, /yu-embed-count/);
  assert.match(source, /canManage/);
  assert.match(source, /data-yu-edit-open/);
  const captureJs = readFileSync(new URL('../js/youpuro-embed-capture.js', import.meta.url), 'utf8');
  assert.match(captureJs, /html2canvas/);
  assert.match(captureJs, /data-yu-delete/);
  assert.match(captureJs, /edit-post/);
  const profileJs = readFileSync(new URL('../js/profile.js', import.meta.url), 'utf8');
  assert.match(profileJs, /Abrir modo captura/);
  assert.match(profileJs, /searchParams\.set\("capture", "1"\)/);
  const embed = await import('../functions/embed/post.js');
  sqlite.exec('DELETE FROM yu_account_bans');
  // El embed de main selecciona yu_accounts.managed_by (migración 0012), que
  // el setup de este archivo no aplica; se añade aquí sin tocar el before().
  try { sqlite.exec(readFileSync(new URL('../migrations/0012_managed_character_accounts.sql', import.meta.url), 'utf8')); } catch {}
  const madeRes = await onRequestPost(context(request('/api/profile', 'POST', aliceToken, { action:'post', text:'post embed' })));
  assert.equal(madeRes.status, 201);
  const made = await madeRes.json();
  const social = await import('../functions/api/account/profile-social.js');
  const send = body => social.onRequestPost(context(request('/api/account/profile-social', 'POST', bobToken, { post: made.post.id, ...body })));
  await send({ action: 'like' }); await send({ action: 'like' });
  await send({ action: 'comment', text: 'hola embed' });
  const res = await embed.onRequest(context(request('/embed/post?u=Alice&post=' + made.post.id, 'GET')));
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /yu-embed-actions/);
  assert.match(html, /Me gusta/);
  assert.match(html, /yu-embed-count">1</);
  assert.doesNotMatch(html, /id="yu-capture-button"/);
  const cap = await embed.onRequest(context(request('/embed/post?u=Alice&post=' + made.post.id + '&capture=1', 'GET')));
  assert.equal(cap.status, 200);
  const capHtml = await cap.text();
  assert.match(capHtml, /id="yu-capture-button"/);
  assert.match(capHtml, /yu-capture-frame/);
  assert.match(capHtml, /yu-embed-count">1</);
  assert.equal(cap.headers.get('Cache-Control'), 'private, no-store');
});
