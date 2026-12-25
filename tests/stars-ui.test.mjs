// Requiere Playwright:  npm i -D playwright && npx playwright install chromium
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { chromium } from 'playwright';

const ORIGIN = 'http://youpuro.test';
const root = new URL('../', import.meta.url);
const types = { js: 'text/javascript', css: 'text/css', html: 'text/html' };
let browser;
before(async () => { browser = await chromium.launch(); });
after(() => browser?.close());

async function open(kind, { starred = false, signedIn = true, fail = false, motion = 'no-preference' } = {}) {
  const context = await browser.newContext({ viewport: { width: 390, height: 800 }, hasTouch: true, reducedMotion: motion });
  const page = await context.newPage(), posts = [], errors = [];
  let state = { stars: starred ? 3 : 2, starred };
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', async route => {
    const url = new URL(route.request().url()), path = url.pathname;
    const reply = (data, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) });
    if (url.origin !== ORIGIN) return route.fulfill({ body: '' });
    if (route.request().method() === 'POST') {
      const body = route.request().postDataJSON(); posts.push(body);
      await new Promise(resolve => setTimeout(resolve, 150));
      if (fail) return reply({ error: 'Fallo de prueba' }, 500);
      const active = kind === 'profile' ? body.action === 'star' : body.active;
      state = { stars: state.stars + (active === state.starred ? 0 : active ? 1 : -1), starred: active };
      return reply(kind === 'profile' ? { ok: true, comments: 0, ...state } : { ok: true, item: state, totalStars: state.stars });
    }
    if (path === '/api/profile') return reply({ ok: true, social: true, signedIn, storageReady: true, viewerIsOwner: false,
      profile: { username: 'Alice', bio: '', profileColor: 'violet' }, total: 1, nextCursor: null,
      posts: [{ id: 'p1', body: 'Un texto', created_at: 1, comments: 0, ...state }] });
    if (path === '/api/text-visor') return reply({ ok: true, totalStars: state.stars, posts: [{ id: 'p1', body: 'Un texto', createdAt: 1, username: 'Alice', ...state }] });
    const file = new URL('.' + (path.endsWith('/') ? path + 'index.html' : path), root);
    if (path.endsWith('account.js') || !existsSync(file)) return route.fulfill({ body: '', contentType: types[path.split('.').pop()] || 'text/plain' });
    return route.fulfill({ body: readFileSync(file), contentType: types[file.pathname.split('.').pop()] });
  });
  await page.goto(ORIGIN + (kind === 'profile' ? '/perfil/?u=Alice' : '/texto-visor/'));
  const card = page.locator(kind === 'profile' ? '.profile-post' : '.text-visor-card');
  const button = card.locator(kind === 'profile' ? '.profile-star' : '[data-star]');
  const count = card.locator(kind === 'profile' ? '.profile-star-count' : '[data-star-count]');
  await button.waitFor();
  const doubleTap = async () => { await card.locator('p').first().tap(); await card.locator('p').first().tap(); };
  return { page, context, card, button, count, posts, errors, doubleTap };
}
const settle = page => page.waitForTimeout(900);

for (const kind of ['profile', 'visor']) {
  test(`${kind}: doble toque envía un POST, vuela al botón y no altera la tarjeta`, async () => {
    const t = await open(kind), height = (await t.card.boundingBox()).height;
    await t.doubleTap(); await t.doubleTap();
    assert.equal(await t.page.locator('.yu-star-flight').count(), 1);
    assert.equal(await t.card.locator('.yu-star-flight').count(), 0);
    assert.equal((await t.card.boundingBox()).height, height);
    await settle(t.page);
    assert.equal(await t.page.locator('.yu-star-flight').count(), 0);
    assert.equal(t.posts.length, 1);
    assert.equal(await t.count.textContent(), '3');
    assert.equal(await t.button.getAttribute('aria-pressed'), 'true');
    assert.deepEqual(t.errors, []);
    await t.context.close();
  });

  test(`${kind}: el botón manual pone y quita; doble toque sobre marcada no envía nada`, async () => {
    const t = await open(kind);
    await t.button.tap(); await settle(t.page);
    assert.equal(await t.count.textContent(), '3');
    await t.doubleTap(); await settle(t.page);
    assert.equal(t.posts.length, 1);
    await t.button.tap(); await settle(t.page);
    assert.equal(await t.count.textContent(), '2');
    assert.equal(await t.button.getAttribute('aria-pressed'), 'false');
    assert.equal(t.posts.length, 2);
    await t.context.close();
  });

  test(`${kind}: sin animación con prefers-reduced-motion`, async () => {
    const t = await open(kind, { motion: 'reduce' });
    await t.doubleTap();
    assert.equal(await t.page.locator('.yu-star-flight').count(), 0);
    await settle(t.page);
    assert.equal(await t.count.textContent(), '3');
    await t.context.close();
  });

  test(`${kind}: si el servidor falla se restaura el estado`, async () => {
    const t = await open(kind, { fail: true });
    await t.doubleTap(); await settle(t.page);
    assert.equal(await t.count.textContent(), '2');
    assert.equal(await t.button.getAttribute('aria-pressed'), 'false');
    await t.context.close();
  });
}

test('profile: sin sesión no envía ni anima', async () => {
  const t = await open('profile', { signedIn: false });
  await t.doubleTap(); await t.button.tap(); await settle(t.page);
  assert.equal(t.posts.length, 0);
  assert.equal(await t.page.locator('.yu-star-flight').count(), 0);
  await t.context.close();
});
