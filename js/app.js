(() => {
  "use strict";

  const CATALOG_URL = "/data/wallpapers.json";
  const $ = selector => document.querySelector(selector);
  const gallery = $("#gallery");
  const filters = $("#filters");
  const favoritesGallery = $("#favorites-gallery");
  const dialog = $("#wallpaper-dialog");
  const searchPanel = $("#search-panel");
  const searchInput = $("#search-input");
  const gallery3dRing = $("#gallery3d-ring");
  const gallery3dStage = $("#gallery3d-stage");
  let gallery3dItems = [];
  let gallery3dIndex = 0;
  let gallery3dPointerStart = null;
  let gallery3dSuppressClick = false;

  let catalog = validCatalog(window.FALLBACK_CATALOG) || { version: 1, characters: [], wallpapers: [] };
  const initialParams = new URLSearchParams(location.search);
  let activeFilter = initialParams.get("character") || "all";
  let query = initialParams.get("q") || "";
  let selected = null;

  function readFavorites() {
    try {
      const stored = JSON.parse(localStorage.getItem("yu-favorites") || "[]");
      return new Set(Array.isArray(stored)
        ? stored.filter(id => typeof id === "string")
        : []);
    } catch {
      return new Set();
    }
  }

  let favorites = readFavorites();

  const esc = value => String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);

  const normalize = value => String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("es")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");

  function validCatalog(data) {
    if (!data || !Array.isArray(data.characters) || !Array.isArray(data.wallpapers)) return null;

    const characters = data.characters.filter(character =>
      character && typeof character.id === "string" &&
      character.id.trim() && typeof character.name === "string"
    );
    const characterIds = new Set(characters.map(character => character.id));
    const seen = new Set();

    const wallpapers = data.wallpapers.filter(wallpaper => {
      if (!wallpaper || typeof wallpaper.id !== "string" ||
          !wallpaper.id.trim() || seen.has(wallpaper.id) ||
          typeof wallpaper.title !== "string" ||
          !characterIds.has(wallpaper.character)) return false;

      if (wallpaper.image &&
          !(wallpaper.image.startsWith("https://") || wallpaper.image.startsWith("/"))) return false;
      if (wallpaper.thumbnail &&
          !(wallpaper.thumbnail.startsWith("https://") || wallpaper.thumbnail.startsWith("/"))) return false;

      seen.add(wallpaper.id);
      return true;
    });

    return { ...data, characters, wallpapers };
  }

  const characterName = id =>
    catalog.characters.find(character => character.id === id)?.name || id;

  const initials = name => String(name).split(/\s+/).slice(0, 2)
    .map(part => part[0] || "").join("").toUpperCase();

  function art(item) {
    if (!item.image) {
      return '<div class="art-placeholder"><b>' +
        esc(initials(characterName(item.character))) +
        '</b><small>YOUPURO UNIVERSE</small></div>';
    }
    return '<img src="' + esc(item.thumbnail || item.image) +
      '" alt="' + esc(item.title) + '" loading="lazy" decoding="async">';
  }

  function card(item) {
    const saved = favorites.has(item.id);
    return '<article class="wallpaper-card" data-id="' + esc(item.id) + '">' +
      '<div class="artwork" data-open="' + esc(item.id) +
      '" role="button" tabindex="0" aria-label="Ver fondo ' + esc(item.title) + '">' +
      art(item) + '</div><div class="card-meta"><div><strong>' +
      esc(item.title) + '</strong><small>' + esc(characterName(item.character)) +
      '</small></div><button class="heart ' + (saved ? "saved" : "") +
      '" data-heart="' + esc(item.id) + '" aria-label="' +
      (saved ? "Quitar de favoritos" : "Añadir a favoritos") +
      '" aria-pressed="' + saved + '">' + (saved ? "♥" : "♡") +
      '</button></div></article>';
  }

  function renderFilters() {
    filters.innerHTML =
      '<button class="filter ' + (activeFilter === "all" ? "active" : "") +
      '" data-filter="all" aria-pressed="' + (activeFilter === "all") + '">Todos</button>' +
      catalog.characters.map(character =>
        '<button class="filter ' + (activeFilter === character.id ? "active" : "") +
        '" data-filter="' + esc(character.id) + '" aria-pressed="' +
        (activeFilter === character.id) + '">' + esc(character.name) + '</button>'
      ).join("");
  }

  function filtered() {
    const terms = normalize(query).split(" ").filter(Boolean);
    return catalog.wallpapers.filter(wallpaper => {
      const matchesCharacter =
        activeFilter === "all" || wallpaper.character === activeFilter;
      const character = catalog.characters.find(item => item.id === wallpaper.character);
      const searchable = normalize([
        wallpaper.title,
        characterName(wallpaper.character),
        character?.description,
        (wallpaper.tags || []).join(" "),
        (wallpaper.keywords || []).join(" "),
        wallpaper.description,
        "fondo de pantalla wallpaper wallpapers móvil celular smartphone android",
        "youpuro universe"
      ].filter(Boolean).join(" "));
      const matchesQuery = terms.every(term => searchable.includes(term));
      return matchesCharacter && matchesQuery;
    });
  }

  function render() {
    const items = filtered();
    gallery.innerHTML = items.map(card).join("");
    const preview = $("#gallery-preview");
    if (preview) {
      preview.innerHTML = items.slice(0, 10).map(card).join("");
      $("#home-gallery-count").textContent =
        items.length + (items.length === 1 ? " imagen disponible" : " imágenes disponibles");
    }
    $("#wallpaper-count").textContent =
      items.length + (items.length === 1 ? " fondo" : " fondos");

    const emptyState = $("#empty-state");
    emptyState.textContent = query
      ? "No encontramos fondos con esa búsqueda."
      : activeFilter !== "all"
        ? "Todavía no hay fondos disponibles para este personaje."
        : "Todavía no hay fondos en esta colección.";
    emptyState.classList.toggle("hidden", items.length > 0);

    const availableIds = new Set(catalog.wallpapers.map(item => item.id));
    favorites = new Set([...favorites].filter(id => availableIds.has(id)));
    const favoriteItems = catalog.wallpapers.filter(item => favorites.has(item.id));
    favoritesGallery.innerHTML = favoriteItems.map(card).join("");
    $("#favorite-count").textContent = favoriteItems.length +
      (favoriteItems.length === 1 ? " guardado" : " guardados");
    $("#favorites-empty").classList.toggle("hidden", favoriteItems.length > 0);
    renderFilters();
  }

  function render3DGallery() {
    if (!gallery3dRing) return;
    const pool = catalog.wallpapers.filter(item => item.image);
    if (!pool.length) {
      $("#gallery3d-empty")?.classList.remove("hidden");
      $("#gallery3d-count").textContent = "0 fondos";
      gallery3dRing.innerHTML = "";
      return;
    }

    const shuffled = [...pool];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    gallery3dItems = shuffled.slice(0, Math.min(9, shuffled.length));
    gallery3dIndex = 0;
    $("#gallery3d-empty")?.classList.add("hidden");
    $("#gallery3d-count").textContent = pool.length + (pool.length === 1 ? " fondo disponible" : " fondos disponibles");

    const angle = 360 / gallery3dItems.length;
    gallery3dRing.innerHTML = gallery3dItems.map((item, index) =>
      '<button class="gallery3d-card" type="button" data-open="' + esc(item.id) +
      '" aria-label="Abrir ' + esc(item.title) + '" style="--card-angle:' + (index * angle) + 'deg">' +
      '<img src="' + esc(item.thumbnail || item.image) + '" alt="' + esc(item.title) +
      '" loading="eager" decoding="async">' +
      '<span class="gallery3d-card-shade"></span><span class="gallery3d-card-info"><strong>' +
      esc(item.title) + '</strong><small>' + esc(characterName(item.character)) +
      '</small></span></button>'
    ).join("");
    update3DGallery();
  }

  function update3DGallery() {
    if (!gallery3dRing || !gallery3dItems.length) return;
    const count = gallery3dItems.length;
    const angle = 360 / count;
    gallery3dRing.style.transform = "rotateY(" + (-gallery3dIndex * angle) + "deg)";
    gallery3dRing.querySelectorAll(".gallery3d-card").forEach((card, index) => {
      const rawDistance = Math.abs(index - gallery3dIndex);
      const distance = Math.min(rawDistance, count - rawDistance);
      const visible = distance <= Math.min(2, Math.floor((count - 1) / 2));
      const front = index === gallery3dIndex;
      card.classList.toggle("is-front", front);
      card.setAttribute("aria-hidden", String(!visible));
      card.inert = !visible;
      card.tabIndex = visible ? 0 : -1;
    });
    focusFront3DGallery();
  }

  function focusFront3DGallery() {
    if (!gallery3dRing || !gallery3dRing.contains(document.activeElement)) return;
    const front = gallery3dRing.querySelector(".gallery3d-card.is-front");
    front?.focus({ preventScroll: true });
  }

  function move3DGallery(direction) {
    if (!gallery3dItems.length) return;
    gallery3dIndex = (gallery3dIndex + direction + gallery3dItems.length) % gallery3dItems.length;
    update3DGallery();
  }

  function randomize3DGallery() {
    if (gallery3dItems.length > 1) {
      gallery3dIndex = Math.floor(Math.random() * gallery3dItems.length);
      update3DGallery();
    }
  }

  // Visualizador Coverflow adaptado del proyecto Cine neón a los fondos del catálogo.
  const coverflowTrack = $("#coverflow-track");
  const coverflowStage = $("#coverflow-stage");
  const coverflowDots = $("#coverflow-dots");
  let coverflowItems = [];
  let coverflowPos = 0;
  let coverflowTarget = 0;
  let coverflowFrom = 0;
  let coverflowStartTime = 0;
  let coverflowDuration = 0;
  let coverflowRAF = 0;
  let coverflowWidth = 300;
  let coverflowIndex = -1;
  let coverflowTimer = null;
  let coverflowVisible = false;
  let coverflowPaused = false;
  let coverflowStarted = false;
  let coverflowDown = false;
  let coverflowDragging = false;
  let coverflowSuppressClick = false;
  let coverflowStartX = 0;
  let coverflowStartPos = 0;
  let coverflowLastX = 0;
  let coverflowLastTime = 0;
  let coverflowVelocity = 0;
  let coverflowTiltX = 0;
  let coverflowTiltY = 0;
  let coverflowAimX = 0;
  let coverflowAimY = 0;
  const coverflowReduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const coverflowInterval = 5200;
  const coverflowMod = n => ((n % coverflowItems.length) + coverflowItems.length) % coverflowItems.length;

  function coverflowEscape(value) { return esc(value); }

  function renderCoverflow() {
    if (!coverflowTrack) return;
    const pool = catalog.wallpapers.filter(item => item.image);
    if (!pool.length) {
      $("#coverflow-empty")?.classList.remove("hidden");
      $("#coverflow-count").textContent = "0 fondos";
      coverflowTrack.innerHTML = "";
      coverflowDots.innerHTML = "";
      return;
    }
    const shuffled = [...pool];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    coverflowItems = shuffled.slice(0, Math.min(12, shuffled.length));
    coverflowPos = coverflowTarget = 0;
    coverflowIndex = -1;
    $("#coverflow-empty")?.classList.add("hidden");
    $("#coverflow-count").textContent = pool.length + (pool.length === 1 ? " fondos" : " fondos");
    coverflowTrack.innerHTML = coverflowItems.map((item, index) =>
      '<button class="coverflow-card" type="button" data-coverflow-id="' + coverflowEscape(item.id) +
      '" aria-label="Ver ' + coverflowEscape(item.title) + '" tabindex="-1" aria-hidden="true">' +
      '<span class="coverflow-poster"><img src="' + coverflowEscape(item.thumbnail || item.image) +
      '" alt="' + coverflowEscape(item.title) + '" loading="' + "lazy" +
      '" draggable="false"><i class="coverflow-glare"></i><b class="coverflow-play">✦</b></span>' +
      '<span class="coverflow-info"><strong>' + coverflowEscape(item.title) +
      '</strong><small>' + coverflowEscape(characterName(item.character)) +
      '</small><span>ABRIR FONDO ↗</span></span></button>'
    ).join("");
    coverflowDots.innerHTML = coverflowItems.map((item, index) =>
      '<button type="button" data-coverflow-dot="' + index + '" aria-label="Mostrar fondo ' +
      (index + 1) + '" aria-current="' + (index === 0 ? "true" : "false") + '"></button>'
    ).join("");
    $("#coverflow-position").textContent = "01 / " + String(coverflowItems.length).padStart(2,"0");
    coverflowMeasure();
    coverflowPlace();
    coverflowReveal();
  }

  function coverflowMeasure() {
    if (!coverflowTrack || !coverflowItems.length || !coverflowStage) return;
    const activeIndex = coverflowMod(Math.round(coverflowPos));
    const activeId = coverflowItems[activeIndex]?.id;
    const cards = [...coverflowTrack.querySelectorAll(".coverflow-card")];
    const card = cards.find(item => item.dataset.coverflowId === activeId) ||
      cards.find(item => item.offsetWidth && item.offsetHeight) || cards[0];
    if (!card) return;
    const width = card.offsetWidth || card.getBoundingClientRect().width || 300;
    const height = card.offsetHeight || card.getBoundingClientRect().height || 390;
    coverflowWidth = width;
    coverflowStage.style.setProperty("--coverflow-card-height", height + "px");
    coverflowStage.style.setProperty("--cf-stage-h", (height + 150) + "px");
    coverflowStage.style.height = "var(--cf-stage-h)";
  }

  function coverflowActivate(index) {
    coverflowIndex = index;
    const cards = coverflowTrack.querySelectorAll(".coverflow-card");
    cards.forEach((card, i) => {
      const active = i === index;
      card.classList.toggle("is-active", active);
      card.setAttribute("aria-hidden", active ? "false" : "true");
      card.tabIndex = active ? 0 : -1;
    });
    coverflowDots.querySelectorAll("button").forEach((dot, i) =>
      dot.setAttribute("aria-current", i === index ? "true" : "false")
    );
    $("#coverflow-position").textContent =
      String(index + 1).padStart(2,"0") + " / " + String(coverflowItems.length).padStart(2,"0");
    const image = cards[index]?.querySelector("img");
    const src = image?.currentSrc || image?.src;
    if (src) {
      const layers = coverflowStage.querySelectorAll(".coverflow-backdrop i");
      const next = layers[0].classList.contains("is-on") ? layers[1] : layers[0];
      next.style.backgroundImage = 'url("' + src.replace(/"/g,"%22") + '")';
      layers.forEach(layer => layer.classList.toggle("is-on", layer === next));
    }
    for (let step = 1; step <= 2; step++) {
      [cards[coverflowMod(index + step)], cards[coverflowMod(index - step)]].forEach(card => {
        const img = card?.querySelector("img");
        if (img && img.loading === "lazy") img.loading = "eager";
      });
    }
  }

  function coverflowPlace() {
    if (!coverflowItems.length) return;
    const nearest = coverflowMod(Math.round(coverflowPos));
    if (nearest !== coverflowIndex) coverflowActivate(nearest);
    const cards = coverflowTrack.querySelectorAll(".coverflow-card");
    const visible = 3;
    cards.forEach((card, index) => {
      let offset = index - coverflowPos;
      offset -= coverflowItems.length * Math.round(offset / coverflowItems.length);
      const distance = Math.abs(offset);
      if (distance > visible) {
        card.style.display = "none";
        return;
      }
      card.style.display = "";
      const sign = offset < 0 ? -1 : 1;
      const middle = Math.min(distance, 1);
      const outer = Math.max(0, distance - 1);
      const center = 1 - middle;
      const x = sign * (middle * coverflowWidth * .76 + outer * coverflowWidth * .30);
      const z = -(middle * 230 + outer * 130) + center * 80;
      const rotateY = -sign * (middle * 56 + outer * 5) + coverflowTiltY * center;
      const rotateX = coverflowTiltX * center;
      const scale = 1 - middle * .07 - outer * .05;
      const opacity = distance < 2.2 ? 1 : Math.max(0, 1 - (distance - 2.2) / .8);
      card.style.transform = "translate3d(" + x + "px,0," + z + "px) rotateX(" +
        rotateX + "deg) rotateY(" + rotateY + "deg) scale(" + scale + ")";
      card.style.opacity = opacity;
      card.style.zIndex = String(100 - Math.round(distance * 10));
      card.style.setProperty("--coverflow-dim", Math.min(.78, middle * .6 + outer * .12));
    });
  }

  function coverflowTick(now) {
    coverflowRAF = 0;
    let busy = false;
    if (!coverflowDragging && coverflowPos !== coverflowTarget) {
      const progress = coverflowDuration > 0
        ? Math.min(1, (now - coverflowStartTime) / coverflowDuration) : 1;
      if (progress >= 1) coverflowPos = coverflowTarget;
      else {
        const eased = 1 + 1.75 * Math.pow(progress - 1, 3) + .75 * Math.pow(progress - 1, 2);
        coverflowPos = coverflowFrom + (coverflowTarget - coverflowFrom) * eased;
        busy = true;
      }
    }
    coverflowTiltX += (coverflowAimX - coverflowTiltX) * .12;
    coverflowTiltY += (coverflowAimY - coverflowTiltY) * .12;
    if (Math.abs(coverflowAimX - coverflowTiltX) > .02 ||
        Math.abs(coverflowAimY - coverflowTiltY) > .02) busy = true;
    else { coverflowTiltX = coverflowAimX; coverflowTiltY = coverflowAimY; }
    coverflowPlace();
    if (busy || coverflowDragging) coverflowRAF = requestAnimationFrame(coverflowTick);
  }

  function coverflowLoop() {
    if (!coverflowRAF) coverflowRAF = requestAnimationFrame(coverflowTick);
  }

  function coverflowGo(target) {
    if (!coverflowItems.length) return;
    coverflowTarget = target;
    coverflowFrom = coverflowPos;
    coverflowStartTime = performance.now();
    coverflowDuration = coverflowReduced ? 0 :
      Math.min(1500, 850 + Math.abs(target - coverflowPos) * 160);
    coverflowLoop();
  }

  function coverflowStop() {
    if (coverflowTimer) clearInterval(coverflowTimer);
    coverflowTimer = null;
    $("#coverflow-progress")?.classList.add("is-hold");
  }

  function coverflowStart() {
    coverflowStop();
    if (coverflowReduced || coverflowItems.length < 2 || document.hidden ||
        coverflowPaused || !coverflowVisible || coverflowDown) return;
    coverflowTimer = setInterval(() => coverflowGo(Math.round(coverflowTarget) + 1), coverflowInterval);
    const progress = $("#coverflow-progress");
    if (progress) {
      progress.classList.remove("is-run", "is-hold");
      void progress.offsetWidth;
      progress.classList.add("is-run");
    }
  }

  function coverflowMove(delta) {
    coverflowGo(Math.round(coverflowTarget) + delta);
    coverflowStart();
  }

  function coverflowReveal() {
    if (coverflowStarted) return;
    coverflowStarted = true;
    coverflowVisible = true;
    $("#coverflow-shell")?.classList.add("is-ready");
    if (!coverflowReduced) {
      coverflowPos = coverflowFrom = -1.8;
      coverflowTarget = 0;
      coverflowStartTime = performance.now();
      coverflowDuration = 1900;
      coverflowLoop();
    } else coverflowPlace();
    coverflowStart();
  }

  function initCoverflow() {
    if (!coverflowStage || !coverflowItems.length) return;
    const prev = $("#coverflow-prev");
    const next = $("#coverflow-next");
    const shuffle = $("#coverflow-shuffle");
    prev.addEventListener("click", () => coverflowMove(-1));
    next.addEventListener("click", () => coverflowMove(1));
    shuffle.addEventListener("click", () => {
      coverflowStop();
      coverflowStarted = false;
      renderCoverflow();
    });
    coverflowDots.addEventListener("click", event => {
      const dot = event.target.closest("[data-coverflow-dot]");
      if (!dot) return;
      let offset = Number(dot.dataset.coverflowDot) - coverflowPos;
      offset -= coverflowItems.length * Math.round(offset / coverflowItems.length);
      coverflowGo(Math.round(coverflowPos) + Math.round(offset));
      coverflowStart();
    });
    coverflowStage.addEventListener("pointerdown", event => {
      if (event.button > 0) return;
      coverflowDown = true;
      coverflowDragging = false;
      coverflowSuppressClick = false;
      coverflowStartX = coverflowLastX = event.clientX;
      coverflowLastTime = performance.now();
      coverflowVelocity = 0;
      coverflowTarget = coverflowFrom = coverflowPos;
      coverflowStartPos = coverflowPos;
      coverflowStop();
    });
    coverflowStage.addEventListener("pointermove", event => {
      if (coverflowDown) {
        const dx = event.clientX - coverflowStartX;
        if (!coverflowDragging && Math.abs(dx) > 7) {
          coverflowDragging = true;
          coverflowSuppressClick = true;
          coverflowStage.classList.add("is-dragging");
          try { coverflowStage.setPointerCapture(event.pointerId); } catch {}
        }
        if (coverflowDragging) {
          const now = performance.now();
          const dt = Math.max(1, now - coverflowLastTime);
          coverflowVelocity = .8 * coverflowVelocity +
            .2 * ((coverflowLastX - event.clientX) / (coverflowWidth * .62)) / dt * 1000;
          coverflowLastX = event.clientX;
          coverflowLastTime = now;
          coverflowPos = coverflowStartPos - dx / (coverflowWidth * .62);
          coverflowAimX = coverflowAimY = 0;
          coverflowLoop();
        }
        return;
      }
      if (coverflowReduced || event.pointerType !== "mouse") return;
      const rect = coverflowStage.getBoundingClientRect();
      const nx = (event.clientX - rect.left) / rect.width - .5;
      const ny = (event.clientY - rect.top) / rect.height - .5;
      coverflowAimX = -ny * 9;
      coverflowAimY = nx * 12;
      const active = coverflowTrack.querySelector(".is-active");
      if (active) {
        active.style.setProperty("--px", (-nx * 14) + "px");
        active.style.setProperty("--py", (-ny * 10) + "px");
        const cardRect = active.getBoundingClientRect();
        active.style.setProperty("--gx", Math.max(0, Math.min(100,
          (event.clientX - cardRect.left) / cardRect.width * 100)) + "%");
        active.style.setProperty("--gy", Math.max(0, Math.min(100,
          (event.clientY - cardRect.top) / cardRect.height * 100)) + "%");
      }
      coverflowLoop();
    });
    const release = () => {
      if (!coverflowDown) return;
      coverflowDown = false;
      if (coverflowDragging) {
        coverflowDragging = false;
        coverflowStage.classList.remove("is-dragging");
        coverflowGo(Math.round(coverflowPos + Math.max(-2, Math.min(2, coverflowVelocity * .28))));
        setTimeout(() => { coverflowSuppressClick = false; }, 80);
      }
      coverflowStart();
    };
    coverflowStage.addEventListener("pointerup", release);
    coverflowStage.addEventListener("pointercancel", release);
    coverflowStage.addEventListener("pointerleave", event => {
      if (event.pointerType === "mouse" && !coverflowDown) {
        coverflowAimX = coverflowAimY = 0;
        coverflowLoop();
      }
    });
    coverflowStage.addEventListener("dragstart", event => event.preventDefault());
    coverflowStage.addEventListener("click", event => {
      if (coverflowSuppressClick) {
        event.preventDefault(); event.stopPropagation(); coverflowSuppressClick = false; return;
      }
      const card = event.target.closest(".coverflow-card");
      if (!card) return;
      const index = coverflowItems.findIndex(item => item.id === card.dataset.coverflowId);
      if (index < 0) return;
      if (index !== coverflowMod(Math.round(coverflowPos))) {
        event.preventDefault();
        let offset = index - coverflowPos;
        offset -= coverflowItems.length * Math.round(offset / coverflowItems.length);
        coverflowGo(Math.round(coverflowPos) + Math.round(offset));
        coverflowStart();
      } else openWallpaper(card.dataset.coverflowId);
    });
    coverflowStage.addEventListener("keydown", event => {
      if (event.key === "ArrowRight") { event.preventDefault(); coverflowMove(1); }
      else if (event.key === "ArrowLeft") { event.preventDefault(); coverflowMove(-1); }
      else if ((event.key === "Enter" || event.key === " ") &&
        event.target.matches(".coverflow-card.is-active")) {
        event.preventDefault(); openWallpaper(event.target.dataset.coverflowId);
      }
    });
    coverflowShellPause();
    document.addEventListener("visibilitychange", () => document.hidden ? coverflowStop() : coverflowStart());
    window.addEventListener("resize", () => { coverflowMeasure(); coverflowPlace(); });
    if ("IntersectionObserver" in window) {
      const observer = new IntersectionObserver(entries => {
        entries.forEach(entry => {
          coverflowVisible = entry.isIntersecting;
          if (coverflowVisible) {
            if (!coverflowStarted) coverflowReveal();
            else coverflowStart();
          } else coverflowStop();
        });
      }, { threshold: .2 });
      observer.observe(coverflowStage);
    } else coverflowReveal();
  }

  function coverflowShellPause() {
    const shell = $("#coverflow-shell");
    shell.addEventListener("mouseenter", () => { coverflowPaused = true; coverflowStop(); });
    shell.addEventListener("mouseleave", () => { coverflowPaused = false; coverflowStart(); });
    shell.addEventListener("focusin", () => { coverflowPaused = true; coverflowStop(); });
    shell.addEventListener("focusout", () => { coverflowPaused = false; coverflowStart(); });
  }

  function toast(message) {
    const element = $("#toast");
    element.textContent = message;
    element.classList.add("show");
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => element.classList.remove("show"), 2300);
  }

  function saveFavorites() {
    try {
      localStorage.setItem("yu-favorites", JSON.stringify([...favorites]));
    } catch {
      toast("No se pudieron guardar los favoritos en este dispositivo.");
    }
  }

  function toggleFavorite(id) {
    favorites.has(id) ? favorites.delete(id) : favorites.add(id);
    saveFavorites();
    render();
    if (selected?.id === id) updateDialogFavorite();
  }

  function updateDialogFavorite() {
    $("#dialog-favorite").textContent =
      favorites.has(selected?.id) ? "♥ Guardado" : "♡ Favorito";
  }

  function openWallpaper(id) {
    selected = catalog.wallpapers.find(item => item.id === id);
    if (!selected) return;

    $("#dialog-art").innerHTML = art(selected);
    $("#dialog-character").textContent = characterName(selected.character);
    $("#dialog-title").textContent = selected.title;
    $("#dialog-resolution").textContent =
      selected.resolution || "Resolución no especificada";
    $("#download-note").textContent = "";
    updateDialogFavorite();

    if (!dialog.open) {
      history.pushState({ ...(history.state || {}), yuDialog: true }, "", "#wallpaper-preview");
      dialog.showModal();
    }
  }

  function closeDialog() {
    if (dialog.open) dialog.close();
  }

  dialog.addEventListener("close", () => {
    if (history.state?.yuDialog) history.back();
  });
  window.addEventListener("popstate", () => {
    if (dialog.open) dialog.close();
  });

  function fileExtension(url, mimeType) {
    const byMime = {
      "image/png": ".png", "image/webp": ".webp",
      "image/jpeg": ".jpg", "image/avif": ".avif"
    };
    if (byMime[mimeType]) return byMime[mimeType];

    try {
      const match = new URL(url, location.href).pathname.match(/\.(png|webp|jpe?g|avif)$/i);
      if (match) return "." + match[1].toLowerCase().replace("jpeg", "jpg");
    } catch {}
    return ".jpg";
  }

  async function downloadSelected() {
    if (!selected?.image) {
      toast("Este fondo todavía no tiene una imagen asignada.");
      return;
    }

    const url = selected.download || selected.image;
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error("No se pudo descargar la imagen.");

      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      const safeName = (selected.title || "youpuro-wallpaper")
        .replace(/[^a-z0-9-_]/gi, "-");

      anchor.href = objectUrl;
      anchor.download = safeName + fileExtension(url, blob.type);
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
      $("#download-note").textContent = "Descarga iniciada.";
    } catch {
      window.open(url, "_blank", "noopener,noreferrer");
      $("#download-note").textContent =
        "La imagen se abrió en otra pestaña. Mantén pulsada la imagen para guardarla.";
    }
  }

  filters.addEventListener("click", event => {
    const button = event.target.closest("[data-filter]");
    if (!button) return;
    activeFilter = button.dataset.filter;
    render();
    filters.querySelector('[data-filter="' + CSS.escape(activeFilter) + '"]')?.focus({ preventScroll: true });
  });

  document.addEventListener("yu:open-wallpaper", event => {
    if (event.detail?.id) openWallpaper(event.detail.id);
  });

  document.addEventListener("click", event => {
    const heart = event.target.closest("[data-heart]");
    if (heart) {
      event.stopPropagation();
      toggleFavorite(heart.dataset.heart);
      return;
    }
    const target = event.target.closest("[data-open]");
    if (target) {
      if (target.classList.contains("gallery3d-card") && gallery3dSuppressClick) {
        event.preventDefault();
        gallery3dSuppressClick = false;
        return;
      }
      openWallpaper(target.dataset.open);
    }
  });

  document.addEventListener("keydown", event => {
    const target = event.target.closest("[data-open]");
    if (!target || (event.key !== "Enter" && event.key !== " ")) return;
    event.preventDefault();
    openWallpaper(target.dataset.open);
  });

  const menuToggle = $("#menu-toggle");
  const mainMenu = $("#menu-principal");
  function setMenuOpen(open) {
    mainMenu.classList.toggle("is-open", open);
    mainMenu.setAttribute("aria-hidden", String(!open));
    menuToggle.setAttribute("aria-expanded", String(open));
    menuToggle.setAttribute("aria-label", open ? "Cerrar menú" : "Abrir menú");
    menuToggle.textContent = open ? "×" : "☰";
  }
  menuToggle.addEventListener("click", () => {
    setMenuOpen(menuToggle.getAttribute("aria-expanded") !== "true");
  });
  mainMenu.addEventListener("click", event => {
    if (event.target.closest("a")) setMenuOpen(false);
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape") setMenuOpen(false);
  });

  $("#search-toggle").addEventListener("click", () => {
    const opening = searchPanel.classList.contains("hidden");
    searchPanel.classList.toggle("hidden", !opening);
    $("#search-toggle").setAttribute("aria-expanded", String(opening));
    if (opening) {
      searchInput.focus();
    } else {
      searchInput.value = "";
      query = "";
      render();
    }
  });

  searchInput.addEventListener("input", event => {
    query = event.target.value;
    render();
  });

  $("#gallery3d-prev")?.addEventListener("click", () => move3DGallery(-1));
  $("#gallery3d-next")?.addEventListener("click", () => move3DGallery(1));
  $("#gallery3d-random")?.addEventListener("click", randomize3DGallery);
  if (gallery3dStage) {
    gallery3dStage.addEventListener("pointerdown", event => {
      if (event.button > 0 || event.target.closest(".gallery3d-controls")) return;
      gallery3dPointerStart = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        dragging: false
      };
    });
    gallery3dStage.addEventListener("pointermove", event => {
      if (!gallery3dPointerStart || event.pointerId !== gallery3dPointerStart.id) return;
      const dx = event.clientX - gallery3dPointerStart.x;
      const dy = event.clientY - gallery3dPointerStart.y;
      if (Math.abs(dx) > 9 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        if (!gallery3dPointerStart.dragging) {
          gallery3dPointerStart.dragging = true;
          try { gallery3dStage.setPointerCapture(event.pointerId); } catch {}
        }
        event.preventDefault();
      }
    });
    const finish3DPointer = event => {
      if (!gallery3dPointerStart || event.pointerId !== gallery3dPointerStart.id) return;
      const drag = gallery3dPointerStart;
      gallery3dPointerStart = null;
      if (drag.dragging) {
        const delta = event.clientX - drag.x;
        if (Math.abs(delta) > 35) move3DGallery(delta < 0 ? 1 : -1);
        gallery3dSuppressClick = true;
        window.setTimeout(() => { gallery3dSuppressClick = false; }, 500);
      }
    };
    gallery3dStage.addEventListener("pointerup", finish3DPointer);
    gallery3dStage.addEventListener("pointercancel", () => {
      gallery3dPointerStart = null;
    });
    gallery3dStage.addEventListener("lostpointercapture", () => {
      gallery3dPointerStart = null;
    });
    gallery3dStage.addEventListener("keydown", event => {
      if (event.key === "ArrowRight") { event.preventDefault(); move3DGallery(1); }
      else if (event.key === "ArrowLeft") { event.preventDefault(); move3DGallery(-1); }
    });
  }

  $("#close-dialog").addEventListener("click", closeDialog);
  $("#dialog-favorite").addEventListener("click", () => {
    if (selected) toggleFavorite(selected.id);
  });
  $("#download-button").addEventListener("click", downloadSelected);
  dialog.addEventListener("click", event => {
    if (event.target === dialog) closeDialog();
  });

  document.querySelectorAll(".nav-link").forEach(link => {
    link.addEventListener("click", () => {
      document.querySelectorAll(".nav-link").forEach(item =>
        item.classList.toggle("active", item === link)
      );
    });
  });

  $("#year").textContent = new Date().getFullYear();
  if (searchInput) searchInput.value = query;
  if (query) { searchPanel.classList.remove("hidden"); $("#search-toggle").setAttribute("aria-expanded", "true"); }
  if (!catalog.characters.some(character => character.id === activeFilter)) activeFilter = "all";

  // Registrar sin esperar a load: init() realiza una petición de red asíncrona.
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("/service-worker.js")
      .catch(error => console.warn("No se pudo registrar el Service Worker:", error));
  }

  async function init() {
    try {
      const response = await fetch(CATALOG_URL, { cache: "no-store" });
      if (response.ok) {
        const remoteCatalog = validCatalog(await response.json());
        // No reemplazar el respaldo completo por una respuesta vacía o incompleta.
        if (remoteCatalog && remoteCatalog.wallpapers.length > 0) catalog = remoteCatalog;
      }
    } catch {
      console.info("Usando catálogo de respaldo.");
    }
    render();
    render3DGallery();
    renderCoverflow();
    initCoverflow();
  }

  init();
})();
