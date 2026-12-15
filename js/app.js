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

  let catalog = window.FALLBACK_CATALOG;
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
    renderThreeD();
  }


  // Carrusel 3D integrado: reutiliza el catálogo y el visor nativo de la app.
  const threeDTrack = $("#three-d-track");
  const threeDStage = $("#three-d-stage");
  const threeDDots = $("#three-d-dots");
  const threeDCount = $("#three-d-count");
  let threeDItems = [];
  let threeDIndex = 0;
  let threeDTimer = null;
  let threeDPaused = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let threeDPointerStart = null;

  function renderThreeD() {
    if (!threeDTrack) return;
    threeDItems = (catalog?.wallpapers || []).filter(item => item.image);
    if (!threeDItems.length) {
      threeDTrack.innerHTML = '<p class="muted">Pronto llegarán nuevas imágenes a esta dimensión.</p>';
      threeDDots.innerHTML = "";
      threeDCount.textContent = "0 fondos";
      return;
    }
    threeDIndex = ((threeDIndex % threeDItems.length) + threeDItems.length) % threeDItems.length;
    threeDTrack.innerHTML = threeDItems.map((item, index) =>
      '<button class="three-d-card" type="button" data-three-d-index="' + index +
      '" aria-label="Abrir ' + esc(item.title) + '">' +
      '<img src="' + esc(item.thumbnail || item.image) + '" alt="' + esc(item.title) +
      '" loading="' + (Math.abs(index - threeDIndex) < 3 ? "eager" : "lazy") +
      '" decoding="async"><span class="three-d-label"><strong>' + esc(item.title) +
      '</strong><small>' + esc(characterName(item.character)) + '</small></span></button>'
    ).join("");
    threeDDots.innerHTML = threeDItems.map((item, index) =>
      '<button type="button" data-three-d-dot="' + index + '" aria-label="Ir a imagen ' +
      (index + 1) + '" aria-current="' + (index === threeDIndex ? "true" : "false") + '"></button>'
    ).join("");
    threeDCount.textContent = threeDItems.length + (threeDItems.length === 1 ? " fondo" : " fondos");
    updateThreeD();
    startThreeDAutoplay();
  }

  function updateThreeD() {
    if (!threeDTrack || !threeDItems.length) return;
    const cards = threeDTrack.querySelectorAll(".three-d-card");
    cards.forEach((card, index) => {
      let offset = index - threeDIndex;
      const total = threeDItems.length;
      if (offset > total / 2) offset -= total;
      if (offset < -total / 2) offset += total;
      const distance = Math.abs(offset);
      card.style.transform = "translateX(" + (offset * 63) + "%) translateZ(" +
        (-distance * 155) + "px) rotateY(" + (offset * -28) + "deg) scale(" +
        Math.max(.62, 1 - distance * .16) + ")";
      card.style.opacity = distance > 2 ? "0" : String(1 - distance * .19);
      card.style.zIndex = String(10 - distance);
      card.style.pointerEvents = distance > 2 ? "none" : "auto";
      card.classList.toggle("is-active", offset === 0);
      card.setAttribute("aria-hidden", distance > 2 ? "true" : "false");
      card.tabIndex = distance > 2 ? -1 : 0;
    });
    threeDDots.querySelectorAll("button").forEach((dot, index) =>
      dot.setAttribute("aria-current", index === threeDIndex ? "true" : "false")
    );
  }

  function moveThreeD(step) {
    if (!threeDItems.length) return;
    threeDIndex = (threeDIndex + step + threeDItems.length) % threeDItems.length;
    updateThreeD();
  }

  function stopThreeDAutoplay() {
    if (threeDTimer) window.clearInterval(threeDTimer);
    threeDTimer = null;
  }

  function startThreeDAutoplay() {
    stopThreeDAutoplay();
    if (threeDPaused || threeDItems.length < 2 || document.hidden) return;
    threeDTimer = window.setInterval(() => moveThreeD(1), 5000);
  }

  if (threeDTrack) {
    $("#three-d-pause").textContent = threeDPaused ? "▶ Reanudar" : "Ⅱ Pausar";
    $("#three-d-pause").setAttribute("aria-pressed", String(threeDPaused));
    threeDTrack.addEventListener("click", event => {
      const card = event.target.closest("[data-three-d-index]");
      if (card) openWallpaper(threeDItems[Number(card.dataset.threeDIndex)]?.id);
    });
    $("#three-d-prev").addEventListener("click", () => { moveThreeD(-1); startThreeDAutoplay(); });
    $("#three-d-next").addEventListener("click", () => { moveThreeD(1); startThreeDAutoplay(); });
    threeDDots.addEventListener("click", event => {
      const dot = event.target.closest("[data-three-d-dot]");
      if (!dot) return;
      threeDIndex = Number(dot.dataset.threeDDot);
      updateThreeD();
      startThreeDAutoplay();
    });
    $("#three-d-pause").addEventListener("click", event => {
      threeDPaused = !threeDPaused;
      event.currentTarget.textContent = threeDPaused ? "▶ Reanudar" : "Ⅱ Pausar";
      event.currentTarget.setAttribute("aria-pressed", String(threeDPaused));
      startThreeDAutoplay();
    });
    threeDStage.addEventListener("pointerdown", event => {
      threeDPointerStart = event.clientX;
    });
    threeDStage.addEventListener("pointerup", event => {
      if (threeDPointerStart === null) return;
      const delta = event.clientX - threeDPointerStart;
      threeDPointerStart = null;
      if (Math.abs(delta) > 45) {
        moveThreeD(delta < 0 ? 1 : -1);
        startThreeDAutoplay();
      }
    });
    threeDStage.addEventListener("pointercancel", () => { threeDPointerStart = null; });
    threeDStage.addEventListener("mouseenter", stopThreeDAutoplay);
    threeDStage.addEventListener("mouseleave", startThreeDAutoplay);
    threeDStage.addEventListener("focusin", stopThreeDAutoplay);
    threeDStage.addEventListener("focusout", startThreeDAutoplay);
    document.addEventListener("visibilitychange", startThreeDAutoplay);
    startThreeDAutoplay();
  }

  const portalTrigger = $("#portal-trigger");
  const portalRandomImage = $("#portal-random-image");
  if (portalTrigger) {
    portalTrigger.addEventListener("click", () => {
      const candidates = (catalog?.wallpapers || []).filter(item => item.image);
      if (!candidates.length) {
        toast("Este portal todavía no tiene destinos disponibles.");
        return;
      }
      const randomItem = candidates[Math.floor(Math.random() * candidates.length)];
      portalRandomImage.src = randomItem.image;
      portalRandomImage.alt = randomItem.title || "Fondo aleatorio";
      portalRandomImage.hidden = false;
      portalRandomImage.classList.remove("revealed");
      portalTrigger.classList.remove("portal-ripple");
      void portalTrigger.offsetWidth;
      portalRandomImage.classList.add("revealed");
      portalTrigger.classList.add("portal-ripple");
      window.setTimeout(() => openWallpaper(randomItem.id), 720);
      window.setTimeout(() => portalTrigger.classList.remove("portal-ripple"), 950);
    });
  }

  const emptyHome = $("#empty-home");
  if (emptyHome) {
    emptyHome.addEventListener("click", () => {
      query = "";
      activeFilter = "all";
      if (searchInput) searchInput.value = "";
      searchPanel.classList.add("hidden");
      $("#search-toggle").setAttribute("aria-expanded", "false");
      render();
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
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
    filters.querySelector('[data-filter="' + CSS.escape(activeFilter) + '"]')?.focus();
  });

  document.addEventListener("click", event => {
    const heart = event.target.closest("[data-heart]");
    if (heart) {
      event.stopPropagation();
      toggleFavorite(heart.dataset.heart);
      return;
    }
    const target = event.target.closest("[data-open]");
    if (target) openWallpaper(target.dataset.open);
  });

  document.addEventListener("keydown", event => {
    const target = event.target.closest("[data-open]");
    if (!target || (event.key !== "Enter" && event.key !== " ")) return;
    event.preventDefault();
    openWallpaper(target.dataset.open);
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
        if (remoteCatalog) catalog = remoteCatalog;
      }
    } catch {
      console.info("Usando catálogo de respaldo.");
    }
    render();
  }

  init();
})();
