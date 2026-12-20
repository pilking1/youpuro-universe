// js/views-tracker.js
// Registra visitas de forma fiable. Modulo independiente (no toca el DOM de Para ti):
// js/parati.js solo llama a observe() por tarjeta y pinta lo que llega a onResult().
//
// Reglas aprobadas: visible >= 1 s, una vez por contenido cada 30 min, eventId UUID obligatorio.
// El SERVIDOR decide de verdad (ventana de 30 min + UNIQUE(event_id)); el cliente solo evita ruido.
// Identidad: el navegador envia su visitorId (el UUID de localStorage 'yu-parati-visitor');
// el hash lo calcula SIEMPRE el servidor.

const SENT_KEY = 'yu-views-sent';       // { "tipo|id": timestamp } -> ventana de 30 min compartida entre pestanas
const PENDING_KEY = 'yu-views-pending'; // cola de envios fallidos (se reintentan con el MISMO eventId)
const MAX_PENDING = 20;
const MAX_ATTEMPTS = 5;
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

function safeStorage() {
  try {
    const s = globalThis.localStorage;
    s.getItem('__t');
    return s;
  } catch {
    const m = new Map();
    return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
  }
}

function readJSON(storage, key, fallback) {
  try {
    const v = JSON.parse(storage.getItem(key));
    return v ?? fallback;
  } catch {
    return fallback;
  }
}

// Cuerpo por defecto de POST /api/parati-stats. El servidor (functions/_lib/views.js) acepta
// camelCase y snake_case. AJUSTAR aqui los nombres si el endpoint actual usa otros.
export function defaultBuildBody(v) {
  return {
    action: 'view',
    imageId: v.contentId,
    contentType: v.contentType,
    eventId: v.eventId,
    visitorId: v.visitorId,
  };
}

export function createViewTracker(options = {}) {
  const {
    getVisitorId,                           // () => string | Promise<string>: el MISMO visitorId que usan estrellas y guardados
    endpoint = '/api/parati-stats',
    buildBody = defaultBuildBody,
    credentials = 'same-origin',            // para que viaje la cookie de sesion si existe (identidad de cuenta)
    fetchImpl = globalThis.fetch && globalThis.fetch.bind(globalThis),
    send = null,                            // transporte alternativo (Fase 2: WebSocket). async (payload) => data
    onResult = () => {},                    // ({contentType, contentId, eventId, counted, views}) => void
    onError = () => {},
    minVisibleMs = 1000,
    threshold = 0.6,
    windowMs = 30 * 60 * 1000,
    now = () => Date.now(),
    setTimer = (fn, ms) => setTimeout(fn, ms),
    clearTimer = (id) => clearTimeout(id),
    randomUUID = () => crypto.randomUUID(),
    IntersectionObserverImpl = globalThis.IntersectionObserver,
    root = null,                              // contenedor desplazable del feed (Para ti)
    isPageVisible = () => !globalThis.document || globalThis.document.visibilityState !== 'hidden',
    onVisibilityChange = (cb) => {
      if (!globalThis.document) return () => {};
      globalThis.document.addEventListener('visibilitychange', cb);
      return () => globalThis.document.removeEventListener('visibilitychange', cb);
    },
    onOnline = (cb) => {
      if (!globalThis.addEventListener) return () => {};
      globalThis.addEventListener('online', cb);
      return () => globalThis.removeEventListener('online', cb);
    },
    storage = safeStorage(),
  } = options;

  if (typeof getVisitorId !== 'function') throw new TypeError('getVisitorId es obligatorio');

  const entries = new Map();   // elemento -> { contentType, contentId, inView, timer }
  const inFlight = new Set();  // eventIds en envio (evita doble envio simultaneo flush/registro)
  let observer = null;
  let flushing = false;

  const keyOf = (t, id) => `${t}|${id}`;

  function recentlySent(contentType, contentId) {
    const ts = readJSON(storage, SENT_KEY, {})[keyOf(contentType, contentId)];
    return typeof ts === 'number' && now() - ts < windowMs;
  }

  function markSent(contentType, contentId) {
    const sent = readJSON(storage, SENT_KEY, {});
    const t = now();
    for (const k of Object.keys(sent)) if (t - sent[k] >= windowMs) delete sent[k];
    sent[keyOf(contentType, contentId)] = t;
    storage.setItem(SENT_KEY, JSON.stringify(sent));
  }

  const loadPending = () => readJSON(storage, PENDING_KEY, []);
  const savePending = (list) => storage.setItem(PENDING_KEY, JSON.stringify(list.slice(-MAX_PENDING)));

  async function defaultSend(payload) {
    const res = await fetchImpl(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(buildBody(payload)),
      credentials,
      keepalive: true,
    });
    if (!res.ok) {
      const err = new Error(`HTTP ${res.status}`);
      // 4xx (salvo 408/429): el servidor lo rechaza para siempre, no reintentar.
      err.permanent = res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429;
      throw err;
    }
    return res.json();
  }

  async function deliver(item) {
    const visitorId = await getVisitorId();
    const payload = { eventId: item.eventId, contentType: item.contentType, contentId: item.contentId, visitorId };
    const data = await (send || defaultSend)(payload);
    return {
      contentType: item.contentType,
      contentId: item.contentId,
      eventId: item.eventId,
      counted: data && typeof data.counted === 'boolean' ? data.counted : undefined, // servidor antiguo: sin 'counted'
      views: data && Number.isFinite(Number(data.views)) ? Number(data.views) : undefined,
    };
  }

  async function attempt(item) {
    if (inFlight.has(item.eventId)) return false;
    inFlight.add(item.eventId);
    try {
      const result = await deliver(item);
      savePending(loadPending().filter((p) => p.eventId !== item.eventId));
      onResult(result);
      return true;
    } catch (err) {
      const list = loadPending();
      if (err && err.permanent) {
        savePending(list.filter((p) => p.eventId !== item.eventId));
      } else {
        const rec = list.find((p) => p.eventId === item.eventId);
        if (rec) rec.attempts = (rec.attempts || 0) + 1;
        savePending(list.filter((p) => (p.attempts || 0) <= MAX_ATTEMPTS));
      }
      onError(err, item);
      return false;
    } finally {
      inFlight.delete(item.eventId);
    }
  }

  async function registerView(contentType, contentId) {
    markSent(contentType, contentId); // evita re-disparos mientras el envio esta en curso
    const item = { eventId: randomUUID(), contentType, contentId, ts: now(), attempts: 0 };
    savePending([...loadPending(), item]); // primero a la cola: si se cierra la pestana, se reintenta
    return attempt(item);
  }

  // Reintenta pendientes con su eventId original (el servidor es idempotente por eventId).
  async function flush() {
    if (flushing) return;
    flushing = true;
    try {
      const fresh = loadPending().filter((p) => now() - p.ts < MAX_AGE_MS);
      savePending(fresh);
      for (const item of fresh) await attempt(item);
    } finally {
      flushing = false;
    }
  }

  function disarm(rec) {
    if (rec.timer != null) {
      clearTimer(rec.timer);
      rec.timer = null;
    }
  }

  function arm(rec) {
    if (rec.timer != null || !rec.inView || !isPageVisible()) return;
    if (recentlySent(rec.contentType, rec.contentId)) return;
    rec.timer = setTimer(() => {
      rec.timer = null;
      if (!rec.inView || !isPageVisible()) return; // dejo de verse antes de 1 s
      if (recentlySent(rec.contentType, rec.contentId)) return;
      registerView(rec.contentType, rec.contentId);
    }, minVisibleMs);
  }

  function ensureObserver() {
    if (observer || !IntersectionObserverImpl) return;
    observer = new IntersectionObserverImpl(
      (changes) => {
        for (const c of changes) {
          const rec = entries.get(c.target);
          if (!rec) continue;
          rec.inView = c.isIntersecting && c.intersectionRatio >= threshold;
          if (rec.inView) arm(rec);
          else disarm(rec);
        }
      },
      { root, threshold: [0, threshold, 1] },
    );
  }

  const offVisibility = onVisibilityChange(() => {
    if (isPageVisible()) flush();
    for (const rec of entries.values()) {
      if (isPageVisible()) arm(rec);
      else disarm(rec);
    }
  });
  const offOnline = onOnline(() => flush());
  // Recupera envios que quedaron pendientes antes de cerrar la pestaña.
  Promise.resolve().then(() => flush()).catch(() => {});

  return {
    observe(el, { contentType = 'image', contentId } = {}) {
      if (!el || !contentId) return;
      ensureObserver();
      if (!observer) return; // sin IntersectionObserver no se cuenta (mejor no contar que contar mal)
      entries.set(el, { contentType, contentId: String(contentId), inView: false, timer: null });
      observer.observe(el);
    },
    unobserve(el) {
      const rec = entries.get(el);
      if (rec) disarm(rec);
      entries.delete(el);
      if (observer) observer.unobserve(el);
    },
    flush,
    destroy() {
      for (const rec of entries.values()) disarm(rec);
      entries.clear();
      if (observer) observer.disconnect();
      observer = null;
      if (typeof offVisibility === 'function') offVisibility();
      if (typeof offOnline === 'function') offOnline();
    },
  };
}
