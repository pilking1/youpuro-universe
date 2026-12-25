(() => {
  "use strict";
  const feed = document.getElementById("text-visor-feed"), empty = document.getElementById("text-visor-empty");
  const count = document.getElementById("text-visor-count"), refresh = document.getElementById("text-visor-refresh");
  const VISITOR_KEY = "yu-parati-visitor";
  let sessionVisitorId = null, visitorId = getVisitorId(), totalStars = 0;
  const esc = value => String(value ?? "").replace(/[&<>"']/g, char => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" })[char]);
  const avatar = url => url || "/assets/icons/avatar-default.svg";
  function randomVisitorId() {
    const bytes = new Uint8Array(16);
    try {
      if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(bytes);
      else for (let index = 0; index < bytes.length; index++) bytes[index] = Math.floor(Math.random() * 256);
    } catch { for (let index = 0; index < bytes.length; index++) bytes[index] = Math.floor(Math.random() * 256); }
    bytes[6] = (bytes[6] & 0x0f) | 0x40; bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = [...bytes].map(byte => byte.toString(16).padStart(2, "0")).join("");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }
  function getVisitorId() {
    try {
      const stored = localStorage.getItem(VISITOR_KEY);
      if (stored && /^[a-f0-9-]{36}$/i.test(stored)) return stored;
    } catch {}
    if (sessionVisitorId) return sessionVisitorId;
    let id;
    try { id = typeof crypto?.randomUUID === "function" ? crypto.randomUUID() : randomVisitorId(); }
    catch { id = randomVisitorId(); }
    try { localStorage.setItem(VISITOR_KEY, id); }
    catch { sessionVisitorId = id; }
    return id;
  }
  const formatDate = value => { const date = new Date(Number(value) * 1000); return Number.isNaN(date.getTime()) ? "" : new Intl.DateTimeFormat("es", { dateStyle: "medium", timeStyle: "short" }).format(date); };
  function card(post) {
    const href = "/perfil/" + encodeURIComponent(post.username), starred = !!post.starred;
    return '<article class="text-visor-card' + (starred ? ' is-starred' : '') + '" data-id="' + esc(post.id) + '"><header><a class="text-visor-author" href="' + href + '"><img src="' + esc(avatar(post.avatarUrl)) + '" alt=""><span>@' + esc(post.username) + '<small>' + esc(formatDate(post.createdAt)) + '</small></span></a><span class="text-visor-mark" aria-hidden="true">✦</span></header><p>' + esc(post.body) + '</p><footer><button type="button" class="text-visor-star" data-star aria-pressed="' + String(starred) + '" aria-label="' + (starred ? 'Quitar estrella' : 'Dar estrella') + '"><span class="text-visor-star-icon" data-star-icon aria-hidden="true">★</span> <span data-star-count>' + esc(post.stars || 0) + '</span></button><a href="' + href + '">Ver perfil ↗</a><button type="button" data-copy="' + esc(location.origin + href + "?post=" + encodeURIComponent(post.id)) + '">Copiar enlace</button></footer></article>';
  }
  function paintCard(cardNode, item) {
    cardNode.classList.toggle("is-starred", !!item.starred);
    const button = cardNode.querySelector("[data-star]");
    if (button) { button.disabled = false; button.setAttribute("aria-pressed", String(!!item.starred)); button.setAttribute("aria-label", item.starred ? "Quitar estrella" : "Dar estrella"); button.querySelector("[data-star-count]").textContent = String(item.stars || 0); }
  }
  // point: coordenadas del doble toque. Sin point es el botón manual (alterna).
  async function starCard(cardNode, point) {
    const id = cardNode?.dataset.id, button = cardNode?.querySelector("[data-star]");
    if (!id || !button) return;
    const icon = button.querySelector("[data-star-icon]");
    if (point) window.YuStarFlight?.fly(cardNode, icon, point);
    if (button.disabled) return;
    const wasStarred = cardNode.classList.contains("is-starred");
    if (point && wasStarred) return;
    const active = !wasStarred, previous = Number(button.querySelector("[data-star-count]").textContent) || 0;
    paintCard(cardNode, { starred: active, stars: Math.max(0, previous + (active ? 1 : -1)) });
    button.disabled = true;
    if (!point) window.YuStarFlight?.pulse(icon);
    if (navigator.vibrate) try { navigator.vibrate(10); } catch {}
    empty.hidden = true;
    try {
      const response = await fetch("/api/text-visor", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ post: id, active, visitorId }) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.item) throw new Error(data.error || "No se pudo guardar la estrella.");
      totalStars = Number(data.totalStars) || 0; paintCard(cardNode, data.item);
      count.textContent = totalStars ? totalStars + " estrellas en Texto Visor" : "";
    } catch (error) {
      paintCard(cardNode, { starred: wasStarred, stars: previous });
      empty.textContent = error.message || "No se pudo guardar la estrella."; empty.hidden = false;
    }
  }
  function bindDoubleTap() {
    feed.querySelectorAll(".text-visor-card").forEach(cardNode => { let lastTap = 0, lastX = 0, lastY = 0; cardNode.addEventListener("pointerup", event => {
      if (event.target.closest("a,button") || event.isPrimary === false || event.button > 0) return; const now = Date.now();
      if (now - lastTap < 330 && Math.hypot(event.clientX - lastX, event.clientY - lastY) < 64) { lastTap = 0; starCard(cardNode, { x: event.clientX, y: event.clientY }); }
      else { lastTap = now; lastX = event.clientX; lastY = event.clientY; }
    }); });
  }
  function bindStars() { feed.querySelectorAll("[data-star]").forEach(button => button.addEventListener("click", () => starCard(button.closest(".text-visor-card")))); }
  function bindCopy() { feed.querySelectorAll("[data-copy]").forEach(button => button.addEventListener("click", async () => { try { await navigator.clipboard.writeText(button.dataset.copy); button.textContent = "Enlace copiado"; } catch { button.textContent = button.dataset.copy; } })); }
  async function load() {
    refresh.disabled = true; refresh.textContent = "Buscando…"; feed.innerHTML = '<p class="text-visor-loading">Buscando palabras…</p>'; empty.hidden = true;
    try {
      const response = await fetch("/api/text-visor?visitor=" + encodeURIComponent(visitorId), { credentials: "same-origin", cache: "no-store" });
      const data = await response.json(); if (!response.ok || !Array.isArray(data.posts)) throw new Error(data.error || "No se pudieron cargar los textos.");
      totalStars = Number(data.totalStars) || 0; feed.innerHTML = data.posts.map(card).join(""); count.textContent = totalStars ? totalStars + " estrellas en Texto Visor" : (data.posts.length ? data.posts.length + " textos" : ""); empty.hidden = data.posts.length > 0;
      bindCopy(); bindStars(); bindDoubleTap();
    } catch (error) { feed.innerHTML = ""; empty.hidden = false; empty.textContent = error.message || "No se pudieron cargar los textos."; }
    finally { refresh.disabled = false; refresh.innerHTML = 'Descubrir otros textos <span aria-hidden="true">↻</span>'; }
  }
  refresh.addEventListener("click", load);
  // La URL llega renderizada desde el servidor: se enlazan los controles
  // de las tarjetas ya presentes sin recargar ni parpadear, y se pide el
  // estado de estrella de esos textos (las tarjetas del servidor salen
  // siempre sin marcar) para pintar solo ese estado, sin cambiar las
  // tarjetas por otras. Sin datos del servidor (cáscara), se carga como
  // siempre.
  async function syncServerStars() {
    const ids = [...feed.querySelectorAll(".text-visor-card")].map(node => node.dataset.id).filter(Boolean);
    if (!ids.length) return;
    try {
      const response = await fetch("/api/text-visor?ids=" + encodeURIComponent(ids.join(",")) + "&visitor=" + encodeURIComponent(visitorId), { credentials: "same-origin", cache: "no-store" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !Array.isArray(data.items)) return;
      totalStars = Number(data.totalStars) || 0;
      for (const item of data.items) {
        const node = feed.querySelector('.text-visor-card[data-id="' + CSS.escape(item.id) + '"]');
        if (node) paintCard(node, item);
      }
      count.textContent = totalStars ? totalStars + " estrellas en Texto Visor" : count.textContent;
    } catch {}
  }
  if (feed.hasAttribute("data-server-rendered") && feed.querySelector(".text-visor-card")) {
    bindCopy(); bindStars(); bindDoubleTap(); syncServerStars();
  } else load();
})();
