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

  let catalog = validCatalog(window.FALLBACK_CATALOG) || { version: 1, characters: [], wallpapers: [] };
  const initialParams = new URLSearchParams(location.search);
  let activeFilter = initialParams.get("character") || "all";
  let query = initialParams.get("q") || "";
  let selected = null;
  let artworkTapTimer = null;
  let artworkTapId = null;

  document.addEventListener("contextmenu", event => {
    if (event.target.closest(".account-search-verified")) event.preventDefault();
  }, true);
  document.addEventListener("dragstart", event => {
    if (event.target.closest(".account-search-verified")) event.preventDefault();
  }, true);

  function shuffleCatalog() {
    const shuffled = [...catalog.wallpapers];
    for (let index = shuffled.length - 1; index > 0; index--) {
      const randomIndex = Math.floor(Math.random() * (index + 1));
      [shuffled[index], shuffled[randomIndex]] = [shuffled[randomIndex], shuffled[index]];
    }
    catalog = { ...catalog, wallpapers: shuffled };
  }

  function paratiVisitorId() {
    try {
      let id = localStorage.getItem("yu-parati-visitor");
      if (id && /^[a-f0-9-]{36}$/i.test(id)) return id;
      id = crypto.randomUUID();
      localStorage.setItem("yu-parati-visitor", id);
      return id;
    } catch {
      return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, char => {
        const random = Math.random() * 16 | 0;
        return (char === "x" ? random : (random & 3 | 8)).toString(16);
      });
    }
  }

  function syncFavoriteCount(id, active) {
    fetch("/api/parati-stats", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        imageId: id, reaction: "save", active,
        visitorId: paratiVisitorId()
      })
    }).catch(() => {});
  }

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


  function mergeImageKitFiles(files) {
    if (!Array.isArray(files) || !files.length) return 0;
    const rules = [
      ["weilis", /(?:^|[^a-z])weilis[a-z0-9]*(?:[^a-z]|$)/],
      ["pyrapuro", /(?:^|[^a-z])pyrapuro[a-z0-9]*(?:[^a-z]|$)/],
      ["pexvell", /(?:^|[^a-z])pexvell[a-z0-9]*(?:[^a-z]|$)/],
      ["interguene", /(?:^|[^a-z])interguene[a-z0-9]*(?:[^a-z]|$)/],
      ["embajador", /(?:^|[^a-z])(?:embajador|gueneponense)[a-z0-9]*(?:[^a-z]|$)/],
      ["eztelion-7", /\beztelion\s+7\b/],
      ["zeltraunia", /\bzeltraunia\b/],
      ["aqua-sirenin", /\baqua\s+sirenin\b/]
    ];
    const existingPairs = new Set(catalog.wallpapers.map(item => (item.image || "") + "|" + item.character));
    const existingIds = new Set(catalog.wallpapers.map(item => item.id));
    let added = 0;
    for (const file of files) {
      if (!file || !file.fileId || !file.url || !/^https:\/\//i.test(file.url)) continue;
      const fileName = String(file.name || "").trim();
      if (!fileName || !/\.(jpe?g|png|webp|avif|gif)$/i.test(fileName)) continue;
      const searchable = normalize([fileName, ...(Array.isArray(file.tags) ? file.tags : [])].join(" "));
      const matches = rules.filter(([, pattern]) => pattern.test(searchable)).map(([character]) => character);
      if (!matches.length) continue;
      const baseId = "imagekit-" + String(file.fileId).replace(/[^a-z0-9_-]/gi, "");
      const title = fileName.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
      const tags = Array.isArray(file.tags) ? file.tags.filter(tag => typeof tag === "string") : [];
      for (const character of matches) {
        const pair = file.url + "|" + character;
        const id = baseId + "-" + character;
        if (existingPairs.has(pair) || existingIds.has(id)) continue;
        catalog.wallpapers.push({
          id, character, title, image: file.url, download: file.url,
          resolution: file.width && file.height ? file.width + " × " + file.height : "Resolución original",
          tags: [...new Set([characterName(character), "youpuro universe", "fondo de pantalla", "wallpaper", ...tags])],
          keywords: [...new Set([characterName(character), title, ...tags])]
        });
        existingPairs.add(pair);
        existingIds.add(id);
        added++;
      }
    }
    return added;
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
      '" data-full-src="' + esc(item.image || "") +
      '" alt="' + esc(item.title) + '" loading="lazy" decoding="async" referrerpolicy="no-referrer">';
  }

  function card(item) {
    const saved = favorites.has(item.id);
    const title = String(item.title || "");
    const longTitle = title.length > 34;
    return '<article class="wallpaper-card" data-id="' + esc(item.id) + '">' +
      '<div class="artwork">' +
      '<div class="artwork-image" data-open="' + esc(item.id) +
      '" role="button" tabindex="0" aria-label="Ver fondo ' + esc(title) + '">' +
      art(item) + '</div>' +
      '<div class="card-overlay"><div class="card-copy">' +
      '<strong>' + esc(title) + '</strong><small>' + esc(characterName(item.character)) + '</small>' +
      (longTitle ? '<button class="card-more" type="button" data-expand aria-expanded="false">Ver más</button>' : '') +
      '</div><button class="heart ' + (saved ? "saved" : "") +
      '" data-heart="' + esc(item.id) + '" aria-label="' +
      (saved ? "Quitar de favoritos" : "Añadir a favoritos") +
      '" aria-pressed="' + saved + '"><span class="heart-icon" aria-hidden="true"></span></button></div>' +
      '</div></article>';
  }

  function renderFilters() {
    filters.innerHTML =
      '<button class="filter ' + (activeFilter === "all" ? "active" : "") +
      '" data-filter="all" aria-pressed="' + (activeFilter === "all") + '">Todo</button>' +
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


  let accountSearchTimer = null;
  let accountSearchSequence = 0;

  async function renderAccountSearch(term, container) {
    const sequence = ++accountSearchSequence;
    if (term.length < 2) {
      container.innerHTML = '<p class="search-hint">Escribe al menos 2 caracteres para buscar cuentas.</p>';
      return;
    }
    container.innerHTML = '<p class="search-hint">Buscando cuentas…</p>';
    try {
      const response = await fetch('/api/account/search?q=' + encodeURIComponent(term), {
        credentials: 'same-origin',
        cache: 'no-store'
      });
      const data = await response.json();
      if (sequence !== accountSearchSequence) return;
      if (!response.ok || !data.ok) throw new Error('search_failed');
      const accounts = Array.isArray(data.accounts) ? data.accounts : [];
      container.innerHTML = accounts.length
        ? accounts.map(account => {
            const username = String(account.username || '');
            const avatar = account.avatarUrl
              ? '<img src="' + esc(account.avatarUrl) + '" alt="" loading="lazy">'
              : '<span class="account-search-avatar-fallback">' + esc(initials(username)) + '</span>';
            return '<a class="account-search-result" href="/perfil/?u=' + encodeURIComponent(username) + '">' +
              '<span class="account-search-avatar">' + avatar + '</span>' +
              '<span class="account-search-name">@' + esc(username) + (username.toLowerCase() === 'youpuro' ? '<img class="account-search-verified" draggable="false" src="https://i.postimg.cc/NM5DSvRm/file-00000000fbd482a7bc5674644b6612d4.png" alt="Cuenta oficial verificada" title="Cuenta oficial verificada">' : '') + (account.role === 'owner' ? '<span class="account-search-owner" aria-label="Propietario" title="Propietario">OWNER</span>' : (account.isCharacter ? '<span class="account-search-character" aria-label="Personaje" title="Cuenta oficial de personaje">PERSONAJE</span>' : '')) + '</span><span class="account-search-arrow">↗</span></a>';
          }).join('')
        : '<p class="search-hint">No encontramos cuentas coincidentes.</p>';
    } catch {
      if (sequence === accountSearchSequence) {
        container.innerHTML = '<p class="search-hint">No se pudieron cargar las cuentas.</p>';
      }
    }
  }

  function renderSearchSuggestions() {
    const results = $("#search-suggestions");
    if (!results) return;
    const term = normalize(searchInput.value.trim());
    if (!term) {
      accountSearchSequence++;
      results.innerHTML = '<p class="search-hint">Escribe un nombre o una inicial para descubrir fondos y cuentas.</p>';
      return;
    }
    const matchingCharacters = catalog.characters.filter(character => normalize(character.name).startsWith(term));
    let matches;
    if (matchingCharacters.length) {
      const ids = new Set(matchingCharacters.map(character => character.id));
      matches = catalog.wallpapers.filter(item => ids.has(item.character));
    } else {
      const terms = term.split(" ").filter(Boolean);
      matches = catalog.wallpapers.filter(item => {
        const character = catalog.characters.find(entry => entry.id === item.character);
        const haystack = normalize([item.title, characterName(item.character), character && character.description, (item.tags || []).join(" "), (item.keywords || []).join(" "), item.description].filter(Boolean).join(" "));
        return terms.every(word => haystack.includes(word));
      });
    }
    const shuffled = [...matches];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    const chosen = shuffled.slice(0, 8);
    const label = matchingCharacters.length ? matchingCharacters.map(item => item.name).join(" · ") : "Resultados de búsqueda";
    results.innerHTML =
      '<div class="search-results-columns">' +
        '<section class="search-results-section search-wallpapers-section">' +
          '<div class="search-results-heading"><span>FONDOS DE PANTALLA</span><small>' + matches.length + ' resultados</small></div>' +
          (chosen.length ? '<div class="search-suggestion-grid">' + chosen.map(card).join("") + '</div>' : '<p class="search-hint">No encontramos fondos coincidentes.</p>') +
        '</section>' +
        '<section class="search-results-section search-accounts-section">' +
          '<div class="search-results-heading"><span>CUENTAS</span><small>Perfiles públicos</small></div>' +
          '<div class="account-search-list" id="account-search-list"><p class="search-hint">Buscando cuentas…</p></div>' +
        '</section>' +
      '</div>';
    const accountList = $("#account-search-list");
    if (accountSearchTimer) clearTimeout(accountSearchTimer);
    accountSearchTimer = setTimeout(() => renderAccountSearch(searchInput.value.trim(), accountList), 220);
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

    // La galería principal y la biblioteca no contienen el panel de Favoritos.
    // Actualizarlo solo cuando sus elementos existen evita detener render()
    // antes de dibujar las pestañas de personajes.
    if (favoritesGallery) {
      const favoriteItems = catalog.wallpapers.filter(item => favorites.has(item.id));
      favoritesGallery.innerHTML = favoriteItems.map(card).join("");
      const favoriteCount = $("#favorite-count");
      const favoritesEmpty = $("#favorites-empty");
      if (favoriteCount) {
        favoriteCount.textContent = favoriteItems.length +
          (favoriteItems.length === 1 ? " guardado" : " guardados");
      }
      if (favoritesEmpty) {
        favoritesEmpty.classList.toggle("hidden", favoriteItems.length > 0);
      }
    }

    renderFilters();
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
      window.dispatchEvent(new CustomEvent("yu:favorites-changed", { detail: { ids: [...favorites] } }));
    } catch {
      toast("No se pudieron guardar los favoritos en este dispositivo.");
    }
  }

  window.addEventListener("yu:account-data-loaded", () => {
    favorites = readFavorites();
    render();
    if (selected) updateDialogFavorite();
  });

  function toggleFavorite(id, animate = false) {
    favorites.has(id) ? favorites.delete(id) : favorites.add(id);
    saveFavorites();
    syncFavoriteCount(id, favorites.has(id));
    render();
    if (selected?.id === id) updateDialogFavorite();
    if (animate && favorites.has(id)) {
      const heart = document.querySelector('.heart[data-heart="' + CSS.escape(id) + '"]');
      if (heart) {
        heart.classList.remove("heart-pop");
        void heart.offsetWidth;
        heart.classList.add("heart-pop");
      }
    }
  }

  function showDialogToast(message) {
    const element = $("#dialog-toast");
    if (!element) return;
    try {
      if (sessionStorage.getItem("yu-favorite-hint-shown") === "1") return;
      sessionStorage.setItem("yu-favorite-hint-shown", "1");
    } catch {
      if (showDialogToast.shown) return;
      showDialogToast.shown = true;
    }
    element.textContent = message;
    element.classList.add("show");
    clearTimeout(showDialogToast.timer);
    showDialogToast.timer = setTimeout(() => element.classList.remove("show"), 5200);
  }

  function updateDialogFavorite() {
    $("#dialog-favorite").textContent =
      favorites.has(selected?.id) ? "♥ Guardado" : "♡ Favorito";
  }

  function openWallpaper(id) {
    selected = catalog.wallpapers.find(item => item.id === id);
    if (!selected) return;
    window.dispatchEvent(new CustomEvent("yu:history-viewed", { detail: { id: selected.id } }));

    $("#dialog-art").innerHTML = art(selected);
    showDialogToast("Toca 2 veces para dar me gusta ❤️");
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
    shuffleCatalog();
    render();
    filters.querySelector('[data-filter="' + CSS.escape(activeFilter) + '"]')?.focus({ preventScroll: true });
  });


  // Sustituir imágenes que fallen por un marcador visible, sin romper la galería.
  document.addEventListener("error", event => {
    const image = event.target;
    if (!(image instanceof HTMLImageElement) ||
        !image.closest(".artwork, #dialog-art")) return;

    const fullSource = image.dataset.fullSrc;
    if (fullSource && image.src !== fullSource && !image.dataset.fullTried) {
      image.dataset.fullTried = "true";
      image.src = fullSource;
      return;
    }
    if (!image.dataset.referrerRetried) {
      image.dataset.referrerRetried = "true";
      image.referrerPolicy = "no-referrer";
      image.src = image.src;
      return;
    }
    const cardElement = image.closest(".wallpaper-card");
    const itemId = cardElement?.dataset.id || selected?.id;
    const item = catalog.wallpapers.find(wallpaper => wallpaper.id === itemId);
    const placeholder = document.createElement("div");
    placeholder.className = "art-placeholder image-unavailable";
    const initialsElement = document.createElement("b");
    initialsElement.textContent = initials(characterName(item?.character || "YouPuro"));
    const message = document.createElement("small");
    message.textContent = "IMAGEN NO DISPONIBLE";
    placeholder.append(initialsElement, message);
    image.replaceWith(placeholder);
  }, true);

  document.addEventListener("click", event => {
    const more = event.target.closest("[data-expand]");
    if (more) {
      event.preventDefault();
      event.stopPropagation();
      const artwork = more.closest(".artwork");
      const expanded = artwork.classList.toggle("text-expanded");
      more.setAttribute("aria-expanded", String(expanded));
      more.textContent = expanded ? "Ver menos" : "Ver más";
      return;
    }
    const heart = event.target.closest("[data-heart]");
    if (heart) {
      event.preventDefault();
      event.stopPropagation();
      toggleFavorite(heart.dataset.heart);
      return;
    }
    const target = event.target.closest("[data-open]");
    if (target) {
      event.preventDefault();
      const id = target.dataset.open;
      // Un toque abre el fondo; dos toques rápidos seguidos guardan el corazón.
      if (artworkTapTimer && artworkTapId === id) {
        clearTimeout(artworkTapTimer);
        artworkTapTimer = null;
        artworkTapId = null;
        toggleFavorite(id, true);
        return;
      }
      if (artworkTapTimer) {
        clearTimeout(artworkTapTimer);
        artworkTapTimer = null;
        artworkTapId = null;
      }
      artworkTapId = id;
      artworkTapTimer = setTimeout(() => {
        artworkTapTimer = null;
        artworkTapId = null;
        openWallpaper(id);
        if (target.closest(".search-panel")) {
          searchPanel.classList.add("hidden");
          $("#search-toggle").setAttribute("aria-expanded", "false");
        }
      }, 280);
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
  // Cerrar el menú al tocar cualquier zona fuera del panel y del botón.
  document.addEventListener("click", event => {
    if (menuToggle.getAttribute("aria-expanded") !== "true") return;
    if (mainMenu.contains(event.target) || menuToggle.contains(event.target)) return;
    setMenuOpen(false);
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape") setMenuOpen(false);
  });

  $("#search-toggle").addEventListener("click", () => {
    const opening = searchPanel.classList.contains("hidden");
    searchPanel.classList.toggle("hidden", !opening);
    $("#search-toggle").setAttribute("aria-expanded", String(opening));
    if (opening) {
      renderSearchSuggestions();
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
    renderSearchSuggestions();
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
  if (query) { searchPanel.classList.remove("hidden"); $("#search-toggle").setAttribute("aria-expanded", "true"); renderSearchSuggestions(); }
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
        if (remoteCatalog && remoteCatalog.wallpapers.length > 0) catalog = remoteCatalog;
      }
    } catch {
      console.info("Usando catálogo de respaldo.");
    }
    try {
      const imageKitResponse = await fetch("/api/imagekit", { cache: "no-store" });
      if (imageKitResponse.ok) {
        const imageKitData = await imageKitResponse.json();
        const added = mergeImageKitFiles(imageKitData.files);
        console.info("ImageKit sincronizado:", imageKitData.total, "archivos revisados;", added, "imágenes nuevas añadidas.");
      } else {
        console.warn("ImageKit no respondió correctamente:", imageKitResponse.status);
      }
    } catch (error) {
      console.warn("No se pudo sincronizar ImageKit; se conserva el catálogo existente.", error);
    }
    shuffleCatalog();
    render();
  }

  init();
})();
