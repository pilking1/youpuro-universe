import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { webcrypto } from 'node:crypto';
import { onRequestGet } from '../functions/sitemap.xml.js';

globalThis.crypto ??= webcrypto;

const sqlite = new DatabaseSync(':memory:');
sqlite.exec(`
  CREATE TABLE yu_accounts (id TEXT PRIMARY KEY, username TEXT NOT NULL COLLATE NOCASE UNIQUE, username_normalized TEXT NOT NULL);
  CREATE TABLE yu_account_bans (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT, reason TEXT, created_at INTEGER, expires_at INTEGER, revoked_at INTEGER);
  INSERT INTO yu_accounts VALUES ('u1','YouPuro','youpuro');
  INSERT INTO yu_accounts VALUES ('u2','prueba_01','prueba01');
  INSERT INTO yu_accounts VALUES ('u3','suspendido','suspendido');
  INSERT INTO yu_account_bans (user_id, reason, created_at, expires_at, revoked_at) VALUES ('u3','Spam',1700000000,NULL,NULL);
`);
class Statement {
  constructor(db, sql) { this.db = db; this.sql = sql; this.params = []; }
  bind(...p) { this.params = p; return this; }
  async first() { return this.db.prepare(this.sql).get(...this.params) ?? null; }
  async all() { return { results: this.db.prepare(this.sql).all(...this.params) }; }
  async run() { const r = this.db.prepare(this.sql).run(...this.params); return { meta: { changes: Number(r.changes) } }; }
}
const env = { PARATI_DB: { prepare: sql => new Statement(sqlite, sql) } };

test('el sitemap incluye las páginas públicas y los perfiles', async () => {
  const res = await onRequestGet({ env, request: new Request('https://youpuro-universe.pages.dev/sitemap.xml') });
  const xml = await res.text();
  assert.equal(res.status, 200);
  assert.match(res.headers.get('Content-Type'), /application\/xml/);
  for (const path of ['/', '/personajes/', '/galeria/', '/favoritos/', '/texto-visor/', '/video-visor/', '/visor/', '/parati/', '/perfil/']) {
    assert.ok(xml.includes(`<loc>https://youpuro-universe.pages.dev${path}</loc>`), `falta ${path}`);
  }
  assert.ok(xml.includes('<loc>https://youpuro-universe.pages.dev/perfil/YouPuro</loc>'));
  assert.ok(xml.includes('<loc>https://youpuro-universe.pages.dev/perfil/prueba_01</loc>'));
});

test('el sitemap excluye cuentas suspendidas y páginas privadas', async () => {
  const res = await onRequestGet({ env, request: new Request('https://youpuro-universe.pages.dev/sitemap.xml') });
  const xml = await res.text();
  assert.doesNotMatch(xml, /suspendido/);
  assert.doesNotMatch(xml, /\/admin\//);
  assert.doesNotMatch(xml, /cuenta-suspendida/);
  assert.doesNotMatch(xml, /\/404/);
});

test('/perfil/ ya no bloquea el descubrimiento de perfiles', () => {
  const html = readFileSync(new URL('../perfil/index.html', import.meta.url), 'utf8');
  assert.doesNotMatch(html, /noindex/);
  assert.match(html, /<meta name="robots" content="index, follow/);
  assert.match(html, /rel="canonical" href="https:\/\/youpuro-universe\.pages\.dev\/perfil\/"/);
  assert.match(html, /property="og:title"/);
});

test('texto-visor y visor tienen SEO base indexable', () => {
  for (const [file, path] of [['../texto-visor/index.html', '/texto-visor/'], ['../video-visor/index.html', '/video-visor/'], ['../visor/index.html', '/visor/']]) {
    const html = readFileSync(new URL(file, import.meta.url), 'utf8');
    assert.match(html, /<meta name="robots" content="index, follow/, file);
    assert.match(html, new RegExp(`rel="canonical" href="https://youpuro-universe\\.pages\\.dev${path}"`), file);
    assert.match(html, /property="og:title"/, file);
    assert.match(html, /property="og:url"/, file);
  }
});

test('las páginas privadas siguen fuera de la indexación', () => {
  const privatePages = ['../admin/index.html', '../admin/personajes/index.html', '../cuenta-suspendida.html'];
  for (const file of privatePages) {
    const html = readFileSync(new URL(file, import.meta.url), 'utf8');
    assert.doesNotMatch(html, /<meta name="robots" content="index/, file);
  }
});
