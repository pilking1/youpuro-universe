// YouPuro Universe — Service Worker
// Red primero; caché como respaldo para una experiencia rápida y tolerante a fallos.
const CACHE_NAME = "youpuro-universe-v62";
const NETWORK_TIMEOUT_WITH_CACHE = 4000;
const NETWORK_TIMEOUT_WITHOUT_CACHE = 10000;

const APP_SHELL = [
  "/",
  "/manifest.json",
  "/css/style.css",
  "/js/catalog.js",
  "/js/app.js",
  "/js/home-motion.js",
  "/js/gallery-cylinder3d.js",
  "/js/home-gallery3d.js",
  "/galeria/",
  "/parati/",
  "/video-visor/",
  "/css/video-visor.css",
  "/js/video-visor.js",
  "/css/logo-brand.css",
  "/js/logo-aura.js",
  "/css/parati.css",
  "/js/parati.js",
  "/js/views-tracker.js",
  "/js/star-flight.js",
  "/js/account.js",
  "/css/account.css",
  "/data/wallpapers.json",
  "/assets/icons/icon.svg"
];

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => Promise.allSettled(APP_SHELL.map(url => cache.add(url))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

async function fetchWithTimeout(request, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(new Request(request, { signal: controller.signal }));
  } finally {
    clearTimeout(timer);
  }
}

async function networkFirst(event) {
  const request = event.request;
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request, { ignoreSearch: true });

  try {
    const timeout = cached
      ? NETWORK_TIMEOUT_WITH_CACHE
      : NETWORK_TIMEOUT_WITHOUT_CACHE;
    const response = await fetchWithTimeout(request, timeout);

    if (response.ok && response.type === "basic") {
      await cache.put(request, response.clone()).catch(() => {});
    }
    return response;
  } catch {
    if (cached) return cached;
    if (request.mode === "navigate") {
      return (await cache.match("/")) || Response.error();
    }
    return Response.error();
  }
}

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (
    /^\/perfil\/[^/]+\/?$/.test(url.pathname) ||
    url.pathname.startsWith("/embed/") ||
    url.pathname === "/api/parati-stats" ||
    url.pathname === "/api/profile" ||
    url.pathname === "/api/video-visor" ||
    url.pathname === "/api/video-visor-upload" ||
    url.pathname.startsWith("/api/auth/") ||
    url.pathname.startsWith("/api/account/") ||
    url.pathname === "/service-worker.js" ||
    url.pathname.startsWith("/.well-known/")
  ) return;

  event.respondWith(networkFirst(event));
});
