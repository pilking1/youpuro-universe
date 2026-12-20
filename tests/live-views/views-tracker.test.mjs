import test from 'node:test';
import assert from 'node:assert/strict';
import { createViewTracker } from '../../js/views-tracker.js';

const VID = '123e4567-e89b-42d3-a456-426614174000';
function env(over = {}) {
  let t = 1_000_000, visible = true, ioCb = null; const timers = []; const mem = new Map(); const sent = [], results = [];
  class FakeIO { constructor(cb) { ioCb = cb; } observe() {} unobserve() {} disconnect() {} }
  const tracker = createViewTracker({
    getVisitorId: async () => VID,
    send: over.send === null ? null : (over.send || (async (p) => { sent.push(p); return { counted: true, views: sent.length }; })),
    fetchImpl: over.fetchImpl,
    onResult: (r) => results.push(r),
    now: () => t,
    setTimer: (fn, ms) => { timers.push({ fn, ms, live: true }); return timers.length - 1; },
    clearTimer: (id) => { if (timers[id]) timers[id].live = false; },
    randomUUID: (() => { let n = 0; return () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`; })(),
    IntersectionObserverImpl: FakeIO,
    isPageVisible: () => visible,
    onVisibilityChange: (cb) => { env.vis = cb; return () => { env.visOff = true; }; },
    onOnline: () => () => {},
    storage: { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) },
  });
  const el = {};
  tracker.observe(el, { contentType: 'image', contentId: 'img-1' });
  return {
    tracker, sent, results, mem,
    show: (ratio = 1) => ioCb([{ target: el, isIntersecting: ratio > 0, intersectionRatio: ratio }]),
    hide: () => ioCb([{ target: el, isIntersecting: false, intersectionRatio: 0 }]),
    fire: async () => { for (const x of timers.splice(0)) if (x.live) x.fn(); await new Promise((r) => setImmediate(r)); },
    advance: (ms) => { t += ms; }, setVisible: (v) => { visible = v; env.vis(); },
  };
}

test('visible 1 s -> una sola visita con event_id UUID y hash', async () => {
  const e = env(); e.show(); await e.fire();
  assert.equal(e.sent.length, 1);
  assert.match(e.sent[0].eventId, /^[0-9a-f-]{36}$/);
  assert.equal(e.sent[0].visitorId, VID);
  assert.equal('visitorHash' in e.sent[0], false);
  assert.deepEqual([e.results[0].counted, e.results[0].views], [true, 1]);
});

test('si deja de verse antes de 1 s, no cuenta', async () => {
  const e = env(); e.show(); e.hide(); await e.fire();
  assert.equal(e.sent.length, 0);
});

test('visibilidad por debajo del umbral no cuenta; pestana oculta cancela', async () => {
  const e = env(); e.show(0.3); await e.fire(); assert.equal(e.sent.length, 0);
  e.show(1); e.setVisible(false); await e.fire(); assert.equal(e.sent.length, 0);
});

test('no repite dentro de 30 min; si pasados 30 min con otro event_id', async () => {
  const e = env(); e.show(); await e.fire();
  e.hide(); e.advance(10 * 60 * 1000); e.show(); await e.fire();
  assert.equal(e.sent.length, 1);
  e.hide(); e.advance(21 * 60 * 1000); e.show(); await e.fire();
  assert.equal(e.sent.length, 2);
  assert.notEqual(e.sent[0].eventId, e.sent[1].eventId);
});

test('fallo de red: queda pendiente y el reintento reutiliza el MISMO event_id', async () => {
  let fail = true; const seen = [];
  const e = env({ send: async (p) => { seen.push(p.eventId); if (fail) throw new Error('offline'); return { counted: true, views: 1 }; } });
  e.show(); await e.fire();
  assert.equal(JSON.parse(e.mem.get('yu-views-pending')).length, 1);
  fail = false; await e.tracker.flush();
  assert.equal(seen.length, 2); assert.equal(seen[0], seen[1]);
  assert.equal(JSON.parse(e.mem.get('yu-views-pending')).length, 0);
});

test('rechazo permanente (4xx): se descarta, no se reintenta', async () => {
  const e = env({ send: async () => { const err = new Error('HTTP 400'); err.permanent = true; throw err; } });
  e.show(); await e.fire(); await e.tracker.flush();
  assert.equal(JSON.parse(e.mem.get('yu-views-pending')).length, 0);
});

test('envio por defecto: POST con visitorId (camelCase), sin hash, con credenciales', async () => {
  const calls = [];
  const e = env({ send: null, fetchImpl: async (url, init) => { calls.push({ url, init }); return { ok: true, json: async () => ({ ok: true, counted: true, views: 7 }) }; } });
  e.show(); await e.fire();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/api/parati-stats');
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.credentials, 'same-origin');
  const body = JSON.parse(calls[0].init.body);
  assert.deepEqual(Object.keys(body).sort(), ['action', 'contentType', 'eventId', 'imageId', 'visitorId']);
  assert.equal(body.action, 'view'); assert.equal(body.visitorId, VID); assert.equal(body.imageId, 'img-1');
  assert.equal(e.results[0].views, 7);
});

test('flush mientras el envio esta en curso no duplica el envio del mismo eventId', async () => {
  let release; const gate = new Promise((r) => { release = r; }); let calls = 0;
  const e = env({ send: async () => { calls++; await gate; return { counted: true, views: 1 }; } });
  e.show(); await e.fire();            // primer envio queda en vuelo
  await e.tracker.flush();             // flush no debe reenviarlo
  release(); await new Promise((r) => setImmediate(r));
  assert.equal(calls, 1);
});

test('destroy retira los listeners', () => {
  const e = env(); e.tracker.destroy();
  assert.equal(env.visOff, true);
});

test('servidor antiguo sin counted/views: no rompe y no anima', async () => {
  const e = env({ send: async () => ({ ok: true }) });
  e.show(); await e.fire();
  assert.deepEqual([e.results[0].counted, e.results[0].views], [undefined, undefined]);
});
