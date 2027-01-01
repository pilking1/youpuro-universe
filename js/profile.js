(() => {
  "use strict";
  const $ = name => document.querySelector(`[data-${name}]`);
  const params = new URLSearchParams(location.search);
  const pathUser = location.pathname.replace(/^\/perfil\//, "").replace(/\/$/, "").split("/")[0];
  const username = (pathUser && pathUser !== "index.html" ? decodeURIComponent(pathUser) : null) || params.get("u"), only = params.get("post");
  let canSocial = false, signedIn = false, managesCharacter = false, avatarPreviewUrl = "";
  // La URL limpia llega renderizada desde el servidor con el contenido
  // visible ya presente; los controles que solo existen en la página
  // interactiva (estado, formularios) se crean aquí al hidratar. En la
  // cáscara de /perfil/ ya existen y no se toca nada.
  if (username && !document.querySelector("[data-state]")) {
    const main = document.querySelector("main") || document.body;
    const state = document.createElement("section");
    state.className = "profile-state"; state.dataset.state = ""; state.setAttribute("role", "status"); state.hidden = true;
    const stateText = document.createElement("p"); stateText.dataset.stateText = ""; stateText.textContent = "Cargando perfil…";
    const retry = document.createElement("button"); retry.type = "button"; retry.dataset.retry = ""; retry.hidden = true; retry.textContent = "Reintentar";
    const login = document.createElement("button"); login.type = "button"; login.dataset.login = ""; login.hidden = true; login.textContent = "Iniciar sesión";
    state.append(stateText, retry, login);
    const back = main.querySelector(".profile-back");
    if (back?.nextSibling) main.insertBefore(state, back.nextSibling); else main.prepend(state);
    const card = document.querySelector("[data-card]");
    const bioForm = document.createElement("form");
    bioForm.className = "profile-form"; bioForm.dataset.bioForm = ""; bioForm.hidden = true;
    bioForm.innerHTML = '<label for="bio">Tu descripción</label><textarea id="bio" maxlength="240" rows="3"></textarea><div><small data-bio-count></small><button type="button" data-cancel>Cancelar</button><button type="submit">Guardar</button></div>';
    card?.append(bioForm);
    const postsSection = document.querySelector("[data-posts]");
    const postForm = document.createElement("form");
    postForm.className = "profile-form profile-compose"; postForm.dataset.postForm = ""; postForm.hidden = true;
    postForm.innerHTML = '<textarea id="post" maxlength="1200" rows="1" placeholder="Nuevo post" aria-label="Nuevo post"></textarea><div><small data-post-count></small><button type="submit">Publicar</button></div>';
    const list = document.querySelector("[data-list]");
    if (list) list.before(postForm); else postsSection?.append(postForm);
    const empty = document.createElement("p");
    empty.className = "profile-empty"; empty.dataset.empty = ""; empty.hidden = true;
    const more = document.createElement("button");
    more.type = "button"; more.className = "profile-more"; more.dataset.more = ""; more.hidden = true; more.textContent = "Ver más";
    if (list) { list.after(empty, more); } else { postsSection?.append(empty, more); }
  }
  const bioInput = document.getElementById("bio"), postInput = document.getElementById("post");
  let profile, posts = [], owner = false, cursor = null, total = 0, run = 0;

  const say = (text, error = false) => { const el = $("status"); if (!el) return; el.textContent = text; el.classList.toggle("error", error); };
  const exploreState = { timer: null, run: 0 };
  const exploreSay = (text, error = false) => {
    const el = $("explore-status");
    if (!el) return;
    el.textContent = text;
    el.classList.toggle("error", error);
  };
  const explorePhoto = account => {
    const wrap = node("span", "account-search-avatar");
    if (account.avatarUrl) {
      const img = node("img");
      img.src = account.avatarUrl;
      img.alt = "";
      img.loading = "lazy";
      img.onerror = () => { img.remove(); wrap.textContent = (account.username || "?").slice(0, 1).toUpperCase(); };
      wrap.append(img);
    } else {
      wrap.classList.add("account-search-avatar-fallback");
      wrap.textContent = (account.username || "?").slice(0, 1).toUpperCase();
    }
    return wrap;
  };
  async function runExploreSearch() {
    const input = $("explore-input");
    const results = $("explore-results");
    if (!input || !results) return;
    const query = input.value.trim().replace(/^@/, "");
    const current = ++exploreState.run;
    if (query.length < 2) {
      if (!query) { loadExploreList(); return; }
      results.replaceChildren();
      exploreSay("Escribe al menos 2 caracteres.");
      return;
    }
    exploreSay("Buscando…");
    try {
      const data = await api("/api/account/search?q=" + encodeURIComponent(query));
      if (current !== exploreState.run) return;
      const accounts = Array.isArray(data.accounts) ? data.accounts : [];
      renderExploreAccounts(accounts);
      exploreSay(accounts.length ? "" : "No se encontró ningún perfil con ese usuario.");
    } catch (error) {
      if (current !== exploreState.run) return;
      results.replaceChildren();
      exploreSay(error.message || "No se pudo buscar.", true);
    }
  }
  function renderExploreAccounts(accounts) {
    const results = $("explore-results");
    if (!results) return;
    results.replaceChildren(...accounts.map(account => {
      const link = node("a", "account-search-result");
      link.href = "/perfil/" + encodeURIComponent(account.username);
      const name = node("span", "account-search-name", "@" + account.username);
      const badge = verificationBadge(account.username, account.role === "owner" || !!account.isCharacter, !!account.isCharacter, account.role, "search");
      if (badge) name.append(" ", badge);
      if (account.role === "owner") name.append(" ", node("span", "account-search-owner", "OWNER"));
      else if (account.isCharacter) name.append(" ", node("span", "account-search-character", "PERSONAJE"));
      link.append(explorePhoto(account), name, node("span", "account-search-arrow", "↗"));
      return link;
    }));
  }
  async function loadExploreList() {
    const results = $("explore-results");
    if (!results) return;
    const current = ++exploreState.run;
    exploreSay("Cargando perfiles…");
    try {
      const data = await api("/api/account/search?list=1");
      if (current !== exploreState.run) return;
      const accounts = Array.isArray(data.accounts) ? data.accounts : [];
      renderExploreAccounts(accounts);
      exploreSay(accounts.length ? "Perfiles públicos" : "Todavía no hay perfiles públicos.");
    } catch (error) {
      if (current !== exploreState.run) return;
      results.replaceChildren();
      exploreSay("No se pudieron cargar los perfiles. Escribe un usuario para buscarlo.");
    }
  }
  function showExplore() {
    const box = $("explore");
    if (!box) return;
    $("card").hidden = $("posts").hidden = $("state").hidden = true;
    $("retry").hidden = $("login").hidden = true;
    box.hidden = false;
    document.title = "Explorar perfiles | YouPuro Universe";
    // Si el servidor ya renderizó el listado, se muestra tal cual.
    if (!document.querySelector("[data-explore-results]")?.children.length) loadExploreList();
    $("explore-input")?.focus();
  }
  $("explore-form")?.addEventListener("submit", event => { event.preventDefault(); runExploreSearch(); });
  $("explore-input")?.addEventListener("input", () => {
    clearTimeout(exploreState.timer);
    exploreState.timer = setTimeout(runExploreSearch, 350);
  });
  async function api(url, options) {
    const response = await fetch(url, { credentials: "same-origin", cache: "no-store", ...options });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw Object.assign(new Error(data.error || "No se pudo completar la operación."), { status: response.status });
    return data;
  }
  const send = body => api("/api/profile", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(profile?.character && owner ? { ...body, targetUsername: profile.username } : body) });
  const address = before => {
    const query = new URLSearchParams();
    if (username) query.set("u", username);
    if (only) query.set("post", only);
    if (before) query.set("before", before);
    return "/api/profile?" + query;
  };
  const count = () => {
    $("bio-count").textContent = [...bioInput.value].length + "/240";
    $("post-count").textContent = [...postInput.value].length + "/1200";
    $("post-form").classList.toggle("has-text", !!postInput.value);
    postInput.style.height = "";
    if (postInput.value) postInput.style.height = postInput.scrollHeight + 2 + "px";
  };
  const showBio = () => {
    $("bio").textContent = profile.bio || (owner ? "Añade una descripción para presentarte." : "Sin descripción todavía.");
    $("bio").hidden = false; $("bio-form").hidden = true; $("edit-bio").hidden = !owner;
  };
  const node = (tag, className = "", text = "") => Object.assign(document.createElement(tag), { className, textContent: text });
  async function loadRelevantPeople(profileRun) {
    const postsSection = $("posts");
    if (!postsSection || !profile?.username) return;
    let section = document.querySelector("[data-relevant-people]");
    if (!section) {
      section = node("section", "profile-relevant");
      section.dataset.relevantPeople = "";
      const heading = node("h2", "", "Perfiles relevantes");
      const grid = node("div", "profile-relevant-grid");
      grid.dataset.relevantGrid = "";
      section.append(heading, grid);
      postsSection.before(section);
    }
    section.hidden = true;
    try {
      const data = await api("/api/account/search?list=1");
      if (profileRun !== run) return;
      const currentName = profile.username.toLowerCase();
      const accounts = (Array.isArray(data.accounts) ? data.accounts : [])
        .filter(account => account.username && account.username.toLowerCase() !== currentName);
      // YouPuro (cuenta oficial, no personaje) siempre entra en la fila cuando
      // se visita otro perfil; los lugares restantes se eligen al azar entre
      // los personajes. En el propio perfil de YouPuro se muestran 3 personajes.
      const youpuro = accounts.find(account => account.username.toLowerCase() === "youpuro") || null;
      const characters = accounts.filter(account => account.isCharacter && account.username.toLowerCase() !== "youpuro");
      // Fisher–Yates: cada visita muestra una selección aleatoria, sin repetir perfiles.
      for (let i = characters.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [characters[i], characters[j]] = [characters[j], characters[i]];
      }
      const selected = youpuro ? [youpuro, ...characters].slice(0, 3) : characters.slice(0, 3);
      if (!selected.length) return;
      const grid = section.querySelector("[data-relevant-grid]");
      grid.replaceChildren(...selected.map(account => {
        const key = account.username.toLowerCase();
        const isYoupuro = key === "youpuro";
        const link = node("a", "profile-relevant-person");
        link.href = "/perfil/" + encodeURIComponent(account.username);
        link.setAttribute("aria-label", isYoupuro
          ? "Ver perfil de " + account.username + ", cuenta oficial verificada"
          : "Ver perfil de " + account.username + ", personaje oficial verificado");
        const badge = node("img", "profile-relevant-verification");
        badge.src = key === "pexvell" || key === "pyrapuro"
          ? "https://ik.imagekit.io/80uel7cu5/1798273035369.png"
          : key === "weilis"
            ? "https://ik.imagekit.io/80uel7cu5/1798231635008.png"
            : "https://ik.imagekit.io/80uel7cu5/1798273027541.png";
        badge.alt = "Insignia de verificación";
        badge.title = isYoupuro ? "Cuenta oficial verificada" : "Personaje oficial verificado";
        badge.draggable = false;
        const avatar = explorePhoto(account);
        avatar.classList.add("profile-relevant-avatar");
        avatar.alt = "Avatar de " + account.username;
        const identity = node("span", "profile-relevant-identity");
        identity.append(node("strong", "", account.username), node("small", "", isYoupuro ? "CUENTA OFICIAL" : "PERSONAJE"));
        link.append(badge, avatar, identity, node("span", "profile-relevant-arrow", "↗"));
        return link;
      }));
      section.hidden = false;
    } catch {
      // Las recomendaciones son complementarias: si la búsqueda falla, el perfil sigue funcionando.
    }
  }
  const button = (label, onClick, className = "") => {
    const el = node("button", className, label); el.type = "button"; el.addEventListener("click", () => onClick(el)); return el;
  };
  const photo = url => Object.assign(node("img"), { src: url || "/assets/icons/avatar-default.svg", alt: "", width: 44, height: 44 });
  const PROFILE_PALETTE = {
    violet: ["#4c1d95", "#8b5cf6", "#8b5cf655"],
    green: ["#164e25", "#39ff88", "#39ff8855"],
    cyan: ["#164e63", "#22d3ee", "#22d3ee55"],
    gold: ["#654b12", "#f5b942", "#f5b94255"],
    pink: ["#651b4d", "#ec4899", "#ec489955"],
    blue: ["#1e3a5f", "#38bdf8", "#38bdf855"],
    red: ["#5f1e1e", "#f87171", "#f8717155"],
    orange: ["#5f3410", "#fb923c", "#fb923c55"],
    teal: ["#0f4c4c", "#2dd4bf", "#2dd4bf55"],
    lime: ["#3a4d0f", "#a3e635", "#a3e63555"],
    magenta: ["#5f1e5a", "#e879f9", "#e879f955"],
    ice: ["#2b3a4a", "#a5c8dd", "#a5c8dd55"],
  };
  const applyProfileColor = color => {
    const values = PROFILE_PALETTE[color] || PROFILE_PALETTE.violet;
    const root = document.querySelector(".yu-public-profile");
    root?.style.setProperty("--profile-dark", values[0]);
    root?.style.setProperty("--profile-accent", values[1]);
    root?.style.setProperty("--profile-glow", values[2]);
    $("card")?.style.setProperty("--profile-dark", values[0]);
    $("card")?.style.setProperty("--profile-accent", values[1]);
    $("card")?.style.setProperty("--profile-glow", values[2]);
  };
  const avatarAction = $("avatar-action"), avatarMenu = $("avatar-menu");
  const avatarManager = $("avatar-manager"), avatarInput = $("avatar-input");
  const avatarSave = $("avatar-save"), avatarRemove = $("avatar-remove"), avatarStatus = $("avatar-status");
  const clearAvatarPreview = () => { if (avatarPreviewUrl) URL.revokeObjectURL(avatarPreviewUrl); avatarPreviewUrl = ""; };
  const setAvatarStatus = (text, error = false) => { avatarStatus.textContent = text; avatarStatus.classList.toggle("error", error); };
  function clearAvatarManager() {
    managesCharacter = false;
    avatarManager.hidden = true;
    avatarInput.value = "";
    avatarSave.disabled = true;
    avatarRemove.hidden = true;
    setAvatarStatus("");
    clearAvatarPreview();
  }
  function clearAvatarAccess() {
    avatarAction.hidden = true;
    avatarAction.setAttribute("aria-expanded", "false");
    avatarMenu.hidden = true;
    avatarMenu.replaceChildren();
    clearAvatarManager();
  }
  function setupAvatarAccess(session) {
    clearAvatarAccess();
    if (!owner || !session?.user) return;
    const viewerUsername = session.user.username.toLowerCase();
    const isOwnProfile = viewerUsername === profile.username.toLowerCase();
    managesCharacter = profile.character && viewerUsername === "youpuro" && session.access?.role === "owner";
    if (managesCharacter) {
      avatarManager.hidden = false;
      avatarRemove.hidden = !profile.avatarUrl;
    }
    if (!isOwnProfile && !managesCharacter) return;
    const role = session.access?.role;
    if (!["owner", "admin", "moderator"].includes(role)) return;
    const links = [];
    if (role === "owner" && session.user.username.toLowerCase() === "youpuro") links.push(["Centro de Personajes ↗", "/personajes/"]);
    links.push([role === "moderator" ? "Panel de moderación ↗" : "Administración ↗", "/admin/"]);
    avatarMenu.replaceChildren(...links.map(([label, href]) => {
      const link = document.createElement("a");
      link.href = href; link.textContent = label; link.setAttribute("role", "menuitem");
      return link;
    }));
    avatarAction.hidden = false;
    avatarAction.setAttribute("aria-expanded", "false");
  }
  avatarInput.addEventListener("change", () => {
    const file = avatarInput.files?.[0];
    if (!file) return;
    if (!/^(image\/jpeg|image\/png|image\/webp)$/.test(file.type) || file.size < 1 || file.size > 5 * 1024 * 1024) {
      avatarInput.value = "";
      avatarSave.disabled = true;
      setAvatarStatus("Elige un JPEG, PNG o WebP de hasta 5 MB.", true);
      return;
    }
    clearAvatarPreview();
    avatarPreviewUrl = URL.createObjectURL(file);
    $("avatar").src = avatarPreviewUrl;
    avatarSave.disabled = false;
    setAvatarStatus("Vista previa lista. Pulsa «Guardar fotografía».");
  });
  avatarSave.addEventListener("click", () => act(avatarSave, async () => {
    const file = avatarInput.files?.[0];
    if (!file || !managesCharacter) return;
    const form = new FormData();
    form.append("file", file, file.name || "avatar");
    form.append("targetUsername", profile.username);
    const data = await api("/api/account/avatar", { method: "POST", body: form });
    profile.avatarUrl = data.avatarUrl;
    clearAvatarPreview();
    $("avatar").src = data.avatarUrl;
    avatarInput.value = "";
    avatarSave.disabled = true;
    avatarRemove.hidden = false;
    setAvatarStatus("Fotografía guardada.");
  }));
  avatarRemove.addEventListener("click", () => {
    if (!managesCharacter || !confirm("¿Quitar la foto de este personaje?")) return;
    act(avatarRemove, async () => {
      await api("/api/account/avatar?targetUsername=" + encodeURIComponent(profile.username), { method: "DELETE" });
      profile.avatarUrl = null;
      $("avatar").src = "/assets/icons/avatar-default.svg";
      avatarRemove.hidden = true;
      setAvatarStatus("Fotografía eliminada.");
    });
  });
  avatarAction.addEventListener("click", event => {
    event.stopPropagation();
    const open = avatarMenu.hidden;
    avatarMenu.hidden = !open;
    avatarAction.setAttribute("aria-expanded", String(open));
  });
  document.addEventListener("click", event => {
    if (!event.target.closest(".profile-avatar-action, .profile-avatar-menu")) {
      avatarMenu.hidden = true;
      avatarAction.setAttribute("aria-expanded", "false");
    }
  });
  const social = body => api("/api/account/profile-social", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  // --- Menú ≡ de cada post y código para incrustarlo en otros sitios web ---
  const EMBED_ORIGIN = location.origin;
  let embedDialog = null, embedState = { theme: "dark", lang: "es" };
  const embedUrlFor = (post, theme, lang) => {
    const q = new URLSearchParams({ u: profile.username, post: post.id, theme: theme === "light" ? "light" : "dark" });
    if (lang === "en" || lang === "es") q.set("lang", lang);
    return EMBED_ORIGIN + "/embed/post?" + q.toString();
  };
  const embedCodeFor = (post, theme, lang) => {
    const src = embedUrlFor(post, theme, lang);
    return '<blockquote class="youpuro-embed-post" data-youpuro-embed>\n'
      + '  <p lang="' + (lang === "en" ? "en" : "es") + '"><a href="' + EMBED_ORIGIN + "/perfil/" + encodeURIComponent(profile.username) + "?post=" + encodeURIComponent(post.id) + '">Ver publicación de @' + profile.username + ' en YouPuro Universe</a></p>\n'
      + '</blockquote>\n'
      + '<iframe class="youpuro-embed-post" src="' + src + '" title="Post de @' + profile.username + ' en YouPuro Universe" loading="lazy" scrolling="no" referrerpolicy="strict-origin-when-cross-origin" style="width:100%;max-width:640px;height:280px;border:0;border-radius:18px;overflow:hidden;display:block"></iframe>\n'
      + '<script async src="' + EMBED_ORIGIN + '/js/youpuro-embed.js"><' + '/script>';
  };
  function buildEmbedDialog() {
    const dialog = node("dialog", "yu-embed-dialog");
    dialog.setAttribute("aria-labelledby", "yu-embed-dialog-title");
    const panel = node("div", "yu-embed-dialog-panel");
    const head = node("div", "yu-embed-dialog-head");
    const title = node("h2", "", "Incrustar este post");
    title.id = "yu-embed-dialog-title";
    const close = button("×", () => dialog.close(), "yu-embed-dialog-close");
    close.setAttribute("aria-label", "Cerrar");
    head.append(title, close);
    const previewWrap = node("div", "yu-embed-preview-wrap");
    const preview = node("iframe", "yu-embed-preview");
    preview.title = "Vista previa del post incrustado";
    preview.setAttribute("loading", "lazy");
    preview.setAttribute("scrolling", "no");
    previewWrap.append(preview);
    const themeLabel = node("p", "yu-embed-label", "Tema");
    const themeRow = node("div", "yu-embed-theme-row");
    const themeLight = button("Claro", () => setEmbedTheme("light"));
    const themeDark = button("Oscuro", () => setEmbedTheme("dark"));
    themeLight.dataset.embedTheme = "light"; themeDark.dataset.embedTheme = "dark";
    themeRow.append(themeLight, themeDark);
    const langLabel = node("p", "yu-embed-label", "Idioma");
    const langSelect = node("select", "yu-embed-lang");
    langSelect.setAttribute("aria-label", "Idioma");
    [["es", "Español"], ["en", "Inglés"], ["auto", "Automático"]].forEach(([value, label]) => {
      const opt = node("option", "", label); opt.value = value; langSelect.append(opt);
    });
    langSelect.value = "es";
    langSelect.addEventListener("change", () => { embedState.lang = langSelect.value; refreshEmbed(); });
    const codeLabel = node("p", "yu-embed-label", "Código");
    const codeBox = node("textarea", "yu-embed-code");
    codeBox.readOnly = true;
    codeBox.setAttribute("aria-label", "Código para incrustar el post");
    const copyRow = node("div", "yu-embed-copy-row");
    const copyBtn = button("Copiar código", async () => {
      try { await navigator.clipboard.writeText(codeBox.value); say("Código copiado."); }
      catch { codeBox.select(); say("Código listo para copiar."); }
    }, "yu-embed-copy");
    const captureBtn = button("Abrir modo captura", () => {
      if (!embedPost) return;
      const lang = embedState.lang === "auto"
        ? ((navigator.language || "es").toLowerCase().startsWith("en") ? "en" : "es")
        : embedState.lang;
      const captureUrl = new URL(embedUrlFor(embedPost, embedState.theme, lang));
      captureUrl.searchParams.set("capture", "1");
      window.open(captureUrl.href, "_blank", "noopener");
    }, "yu-embed-capture-open");
    copyRow.append(copyBtn, captureBtn);
    const note = node("p", "yu-embed-note", "Al incrustar contenido de YouPuro Universe en tu sitio web o aplicación, aceptas el Acuerdo de Desarrollador y la Política de Desarrollador de YouPuro Universe.");
    panel.append(head, previewWrap, themeLabel, themeRow, langLabel, langSelect, codeLabel, codeBox, copyRow, note);
    dialog.append(panel);
    dialog.addEventListener("click", event => { if (event.target === dialog) dialog.close(); });
    document.body.append(dialog);
    return { dialog, preview, codeBox, themeLight, themeDark, langSelect };
  }
  let embedRefs = null, embedPost = null;
  function setEmbedTheme(theme) { embedState.theme = theme; refreshEmbed(); }
  function refreshEmbed() {
    if (!embedRefs || !embedPost) return;
    const lang = embedState.lang === "auto" ? (navigator.language || "es").toLowerCase().startsWith("en") ? "en" : "es" : embedState.lang;
    embedRefs.preview.src = embedUrlFor(embedPost, embedState.theme, lang);
    embedRefs.codeBox.value = embedCodeFor(embedPost, embedState.theme, lang);
    embedRefs.themeLight.classList.toggle("is-active", embedState.theme === "light");
    embedRefs.themeDark.classList.toggle("is-active", embedState.theme === "dark");
    embedRefs.themeLight.setAttribute("aria-pressed", String(embedState.theme === "light"));
    embedRefs.themeDark.setAttribute("aria-pressed", String(embedState.theme === "dark"));
  }
  window.addEventListener("message", event => {
    if (event.origin !== EMBED_ORIGIN) return;
    const data = event.data;
    if (!data || data.type !== "youpuro-embed-height") return;
    const height = Number(data.height);
    if (!Number.isFinite(height) || height < 80 || height > 8000) return;
    document.querySelectorAll("iframe.yu-embed-preview").forEach(el => {
      if (el.contentWindow === event.source) el.style.height = height + "px";
    });
  });
  function openEmbed(post) {
    if (!embedRefs) { embedRefs = buildEmbedDialog(); embedDialog = embedRefs.dialog; }
    embedPost = post;
    embedState = { theme: "dark", lang: "es" };
    embedRefs.langSelect.value = "es";
    refreshEmbed();
    if (!embedDialog.open) embedDialog.showModal();
  }
  let editDialogRefs = null, editPost = null;
  function buildEditDialog() {
    const dialog = node("dialog", "yu-edit-post-dialog");
    dialog.setAttribute("aria-labelledby", "yu-edit-post-title");
    const panel = node("form", "yu-edit-post-panel");
    const head = node("div", "yu-edit-post-head");
    const title = node("h2", "", "Editar");
    title.id = "yu-edit-post-title";
    const close = button("×", () => dialog.close(), "yu-edit-post-close");
    close.setAttribute("aria-label", "Cerrar");
    head.append(title, close);
    const textarea = node("textarea", "yu-edit-post-text");
    textarea.maxLength = 1200;
    textarea.rows = 6;
    textarea.setAttribute("aria-label", "Texto de la publicación");
    textarea.placeholder = "Escribe tu publicación…";
    const count = node("small", "yu-edit-post-count", "0/1200");
    textarea.addEventListener("input", () => { count.textContent = [...textarea.value].length + "/1200"; });
    const footer = node("div", "yu-edit-post-footer");
    const cancel = button("Cancelar", () => dialog.close(), "yu-edit-post-cancel");
    const save = button("Guardar cambios", () => {}, "yu-edit-post-save");
    save.type = "submit";
    footer.append(cancel, save);
    panel.append(head, textarea, count, footer);
    panel.addEventListener("submit", event => {
      event.preventDefault();
      if (!editPost) return;
      const text = textarea.value.trim();
      if (!text) { say("La publicación no puede estar vacía.", true); textarea.focus(); return; }
      act(save, async () => {
        const data = await send({ action: "edit-post", post: editPost.id, text });
        editPost.body = data.post.body;
        renderPosts();
        dialog.close();
        say("Publicación actualizada.");
      });
    });
    dialog.append(panel);
    dialog.addEventListener("click", event => { if (event.target === dialog) dialog.close(); });
    document.body.append(dialog);
    return { dialog, textarea, count };
  }
  function openEdit(post) {
    if (!editDialogRefs) editDialogRefs = buildEditDialog();
    editPost = post;
    editDialogRefs.textarea.value = post.body || "";
    editDialogRefs.count.textContent = [...editDialogRefs.textarea.value].length + "/1200";
    if (!editDialogRefs.dialog.open) editDialogRefs.dialog.showModal();
    requestAnimationFrame(() => editDialogRefs.textarea.focus());
  }
  function postMenu(post) {
    const wrap = node("div", "profile-post-menu-wrap");
    const toggle = button("•••", () => {
      const willOpen = menu.hidden;
      document.querySelectorAll(".profile-post-menu:not([hidden])").forEach(m => { m.hidden = true; });
      document.querySelectorAll(".profile-post-menu-toggle").forEach(b => b.setAttribute("aria-expanded", "false"));
      menu.hidden = !willOpen;
      toggle.setAttribute("aria-expanded", String(willOpen));
    }, "profile-post-menu-toggle");
    toggle.setAttribute("aria-label", "Más opciones del post");
    toggle.setAttribute("aria-haspopup", "menu");
    toggle.setAttribute("aria-expanded", "false");
    const menu = node("div", "profile-post-menu");
    menu.hidden = true;
    menu.setAttribute("role", "menu");
    const closeMenu = () => { menu.hidden = true; toggle.setAttribute("aria-expanded", "false"); };
    const item = button("Incrustar este post", () => { closeMenu(); openEmbed(post); }, "profile-post-menu-item");
    item.setAttribute("role", "menuitem");
    menu.append(item);
    if (owner) {
      const edit = button("Editar publicación", () => {
        closeMenu();
        openEdit(post);
      }, "profile-post-menu-item");
      edit.setAttribute("role", "menuitem");
      menu.append(edit);
      const remove = button("Eliminar publicación", () => {
        closeMenu();
        if (!confirm("¿Eliminar esta publicación? Esta acción no se puede deshacer.")) return;
        act(remove, async () => {
          await api("/api/profile?id=" + encodeURIComponent(post.id) + (profile?.character && owner ? "&u=" + encodeURIComponent(profile.username) : ""), { method: "DELETE" });
          posts = posts.filter(item => item.id !== post.id);
          total--;
          renderPosts();
          say("Publicación eliminada.");
        });
      }, "profile-post-menu-item profile-post-menu-danger");
      remove.setAttribute("role", "menuitem");
      menu.append(remove);
    }
    wrap.append(toggle, menu);
    return wrap;
  }
  document.addEventListener("click", event => {
    if (!event.target.closest(".profile-post-menu-wrap")) {
      document.querySelectorAll(".profile-post-menu:not([hidden])").forEach(m => { m.hidden = true; });
      document.querySelectorAll(".profile-post-menu-toggle").forEach(b => b.setAttribute("aria-expanded", "false"));
    }
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape") {
      document.querySelectorAll(".profile-post-menu:not([hidden])").forEach(m => { m.hidden = true; });
      document.querySelectorAll(".profile-post-menu-toggle").forEach(b => b.setAttribute("aria-expanded", "false"));
    }
  });
  function verificationBadge(username, verified, isCharacter = false, role = "user", variant = "profile") {
    if (!verified) return null;
    const key = String(username || "").toLowerCase();
    const badgeClass = variant === "inline"
      ? "yu-verified-badge yu-inline-verified-badge"
      : variant === "search"
        ? "yu-verified-badge account-search-verified"
        : "yu-verified-badge";
    const badge = node("img", badgeClass);
    // En posts y comentarios se conservan los tres artes originales de ImageKit.
    badge.src = key === "weilis"
      ? "https://ik.imagekit.io/80uel7cu5/1798231635008.png"
      : key === "pexvell" || key === "pyrapuro"
        ? "https://ik.imagekit.io/80uel7cu5/1798273035369.png"
        : key === "youpuro" || role === "owner"
          ? "https://ik.imagekit.io/80uel7cu5/1798273027541.png"
          : "https://ik.imagekit.io/80uel7cu5/1798273027541.png";
    badge.alt = isCharacter ? "Personaje oficial verificado" : "Cuenta oficial verificada";
    badge.title = badge.alt;
    badge.draggable = false;
    badge.setAttribute("aria-label", badge.alt);
    return badge;
  }
  function card(post) {
    const article = node("article", "profile-post"), header = node("header"), who = node("div");
    const date = new Date(Number(post.created_at) * 1000);
    const time = node("time", "", new Intl.DateTimeFormat("es", { dateStyle: "medium", timeStyle: "short" }).format(date));
    time.dateTime = date.toISOString();
    const authorName = node("strong", "", "@" + profile.username);
    const authorBadge = verificationBadge(profile.username, !!profile.verified, !!profile.character, profile.role, "inline");
    if (authorBadge) {
      // Fijar el tamaño antes de insertar la insignia evita el destello grande
      // mientras el navegador aplica las reglas CSS del perfil recién cargado.
      authorBadge.style.cssText = "width:16px;height:16px;min-width:16px;min-height:16px;max-width:16px;max-height:16px;margin:0 0 0 2px;padding:0;border:0;border-radius:0;background:none;box-shadow:none;object-fit:contain;vertical-align:middle;flex:none";
      authorName.append(" ", authorBadge);
    }
    who.append(authorName);
    header.append(photo(profile.avatarUrl), who);
    // Botón ≡ en la esquina superior derecha del post, fuera del encabezado:
    // así no queda pegado al nombre ni al botón Eliminar.
    const footer = node("footer"), actions = node("div", "profile-post-actions"), box = node("div", "profile-comments");
    time.className = "profile-post-date";
    box.hidden = true;
    article.append(header, node("p", "", post.body), footer, box);
    if (canSocial) {
      const star = button("", () => setStar(!post.starred), "profile-star");
      const icon = node("span", "profile-star-icon"), counter = node("span", "profile-star-count");
      icon.setAttribute("aria-hidden", "true");
      star.append(icon, counter);
      const open = button("", () => { box.hidden = !box.hidden; if (!box.hidden) comments(); }, "profile-comment-action");
      open.innerHTML = '<svg viewBox="0 0 48 48" aria-hidden="true" focusable="false"><path d="M7 17.5 11.5 9h25L41 17.5v21H7z" fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round"/><path d="M7 18h12l3 5h4l3-5h12M17 4h14v13H17zM20 8h8M20 12h8" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>';
      open.setAttribute("aria-label", "Abrir comentarios" + (post.comments ? " (" + post.comments + ")" : ""));
      const paint = () => {
        const stars = Number(post.stars) || 0, starred = !!post.starred;
        icon.textContent = starred ? "★" : "☆";
        counter.textContent = String(stars);
        star.disabled = !!post.starPending;
        star.setAttribute("aria-pressed", String(starred));
        star.setAttribute("aria-label", (starred ? "Quitar estrella" : "Dar estrella") + " (" + stars + ")");
        open.setAttribute("aria-label", "Abrir comentarios" + (post.comments ? " (" + post.comments + ")" : ""));
      };
      // El estado vive en el objeto post, así sobrevive si la lista se vuelve a pintar.
      post.paint = paint;
      const setStar = async active => {
        if (!signedIn) return say("Inicia sesión para dar una estrella.", true);
        const before = { stars: Number(post.stars) || 0, starred: !!post.starred };
        if (post.starPending || before.starred === active) return;
        Object.assign(post, { starPending: true, starred: active, stars: Math.max(0, before.stars + (active ? 1 : -1)) });
        post.paint(); say("");
        try {
          const data = await social({ post: post.id, action: active ? "star" : "unstar" });
          Object.assign(post, { stars: data.stars, starred: !!data.starred, comments: data.comments });
        } catch (error) { Object.assign(post, before); say(error.message, true); }
        finally { post.starPending = false; post.paint(); }
      };
      const comments = () => act(open, async () => {
        const data = await api("/api/account/profile-social?post=" + encodeURIComponent(post.id));
        post.comments = data.comments.length; paint();
        box.replaceChildren(...data.comments.map(item => {
          const row = node("div", "profile-comment"), text = node("div");
          const link = Object.assign(node("a", "profile-comment-author", "@" + item.username), { href: "/perfil/" + encodeURIComponent(item.username) });
          const badge = verificationBadge(item.username, !!item.verified, !!item.character, item.role, "inline");
          if (badge) {
            badge.style.cssText = "width:18px;height:18px;min-width:18px;min-height:18px;max-width:18px;max-height:18px;margin:0 0 0 3px;padding:0;border:0;border-radius:0;background:none;box-shadow:none;object-fit:contain;vertical-align:middle;flex:none";
            link.append(" ", badge);
          }
          text.append(link, node("p", "", item.body));
          row.append(photo(item.avatarUrl), text);
          if (item.canDelete) row.append(button("×", el => act(el, async () => {
            await api("/api/account/profile-social?comment=" + encodeURIComponent(item.id), { method: "DELETE" }); comments();
          }), "profile-remove"));
          return row;
        }));
        if (!signedIn) return box.append(node("p", "", "Inicia sesión para comentar."));
        const form = node("form"), input = Object.assign(node("input"), { maxLength: 500, required: true, placeholder: "Escribe un comentario" });
        input.setAttribute("aria-label", "Comentario");
        form.append(input, node("button", "", "Enviar"));
        form.addEventListener("submit", event => {
          event.preventDefault();
          act(event.submitter, async () => { await social({ post: post.id, action: "comment", text: input.value }); comments(); });
        });
        box.append(form);
      });
      const giveStar = point => {
        if (!signedIn) return say("Inicia sesión para dar una estrella.", true);
        window.YuStarFlight?.fly(article, icon, point);
        setStar(true);
      };
      let last = 0, lastX = 0, lastY = 0;
      article.tabIndex = 0;
      article.addEventListener("pointerup", event => {
        if (event.target.closest("button, a, input, form, .profile-comments") || event.isPrimary === false || event.button > 0) return;
        const point = { x: event.clientX, y: event.clientY };
        if (last && event.timeStamp - last < 330 && Math.hypot(point.x - lastX, point.y - lastY) < 64) { last = 0; giveStar(point); }
        else { last = event.timeStamp; lastX = point.x; lastY = point.y; }
      });
      article.addEventListener("keydown", event => { if (event.key === "Enter" && !event.repeat && event.target === article) giveStar(); });
      paint(); actions.append(star, open);
    }
    const share = button("", async () => {
      const url = `${location.origin}/perfil/${encodeURIComponent(profile.username)}?post=${encodeURIComponent(post.id)}`;
      try {
        if (navigator.share) await navigator.share({ url });
        else { await navigator.clipboard.writeText(url); say("Enlace copiado."); }
      } catch (error) { if (error.name !== "AbortError") { try { await navigator.clipboard.writeText(url); say("Enlace copiado."); } catch { say(url); } } }
    }, "profile-share-action");
    share.innerHTML = '<svg viewBox="0 0 48 48" aria-hidden="true" focusable="false"><path d="m16 24 16-10M16 24l16 10" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round"/><circle cx="12" cy="24" r="6" fill="none" stroke="currentColor" stroke-width="3.5"/><circle cx="36" cy="10" r="6" fill="none" stroke="currentColor" stroke-width="3.5"/><circle cx="36" cy="38" r="6" fill="none" stroke="currentColor" stroke-width="3.5"/></svg>';
    share.setAttribute("aria-label", "Compartir publicación");
    actions.append(share, postMenu(post));
    footer.append(actions, time);
    return article;
  }
  function renderPosts() {
    $("list").replaceChildren(...posts.map(card));
    const totalEl = $("total");
    if (totalEl) totalEl.textContent = total || "";
    const emptyEl = $("empty");
    if (emptyEl) {
      emptyEl.hidden = posts.length > 0;
      emptyEl.textContent = only ? "Esa publicación ya no está disponible." : owner ? "Tu primera publicación aparecerá aquí." : "Aún no hay publicaciones.";
    }
    $("more").hidden = !cursor && !only;
    if (only) $("more").textContent = "Ver todas las publicaciones";
  }
  async function act(button, task) {
    button.disabled = true; say("");
    try { await task(); } catch (error) { say(error.message, true); }
    finally { button.disabled = false; }
  }
  async function load() {
    const current = ++run;
    // La URL limpia llega ya renderizada desde el servidor: se hidrata sin
    // parpadeo. La cáscara de /perfil/ sigue mostrando «Cargando perfil…».
    const serverRendered = !!$("card") && !$("card").hidden && !!$("username")?.textContent.trim();
    if (!serverRendered) {
      $("card").hidden = $("posts").hidden = $("retry").hidden = $("login").hidden = true;
      $("state").hidden = false; $("state-text").textContent = "Cargando perfil…";
    }
    say("");
    try {
      const data = await api(address());
      if (current !== run) return;
      ({ profile, posts } = data);
      owner = data.viewerIsOwner; canSocial = data.social; signedIn = data.signedIn; cursor = data.nextCursor; total = data.total || 0;
      loadRelevantPeople(current);
      $("state").hidden = true; $("card").hidden = false;
      document.title = `@${profile.username} | YouPuro Universe`;
      $("username").replaceChildren(document.createTextNode("@" + profile.username));
      const profileBadge = verificationBadge(profile.username, !!profile.verified, !!profile.character, profile.role, "profile");
      if (profileBadge) {
        if (["youpuro", "weilis", "pexvell"].includes(profile.username.toLowerCase())) {
          profileBadge.tabIndex = 0;
          profileBadge.dataset.verifiedInfo = profile.username.toLowerCase();
          profileBadge.setAttribute("role", "button");
          profileBadge.setAttribute("aria-label", "Más información sobre la verificación de " + profile.username);
          profileBadge.setAttribute("aria-haspopup", "dialog");
        }
        $("username").append(profileBadge);
      }
      if (profile.role === "owner") {
        const ownerBadge = node("span", "yu-owner-badge", "OWNER");
        ownerBadge.setAttribute("aria-label", "Propietario de YouPuro Universe");
        ownerBadge.title = "Propietario de YouPuro Universe";
        $("username").append(ownerBadge);
      } else if (profile.character) {
        const characterBadge = node("span", "yu-character-badge", "PERSONAJE");
        characterBadge.setAttribute("aria-label", "Cuenta oficial de personaje");
        characterBadge.title = "Cuenta oficial de personaje";
        $("username").append(characterBadge);
      }
      $("avatar").onerror = () => { $("avatar").onerror = null; $("avatar").src = "/assets/icons/avatar-default.svg"; };
      $("avatar").src = profile.avatarUrl || "/assets/icons/avatar-default.svg";
      applyProfileColor(profile.profileColor);
      $("avatar").alt = "Foto de perfil de @" + profile.username;
      let session = null;
      if (owner && signedIn) {
        try { session = await api("/api/auth/session"); } catch {}
      }
      setupAvatarAccess(session);
      showBio();
      if (data.storageReady === false) {
        $("bio").hidden = true; $("edit-bio").hidden = true;
        return say("La descripción y las publicaciones aún no están disponibles.");
      }
      $("posts").hidden = false; $("post-form").hidden = !owner || !!only;
      renderPosts(); count();
    } catch (error) {
      if (current !== run) return;
      clearAvatarAccess();
      if (error.status === 401 && !username) {
        showExplore();
        return;
      }
      $("state").hidden = false;
      const stateText = $("state-text");
      if (stateText) stateText.textContent = error.message;
      $("login").hidden = error.status !== 401;
      $("retry").hidden = error.status === 401 || error.status === 404;
    }
  }
  bioInput.addEventListener("input", count);
  postInput.addEventListener("input", count);
  $("retry").addEventListener("click", load);
  $("login").addEventListener("click", () => document.querySelector(".yu-account-trigger")?.click());
  $("share").addEventListener("click", async () => {
    const url = location.origin + "/perfil/" + encodeURIComponent(profile.username);
    try {
      if (navigator.share) await navigator.share({ url });
      else { await navigator.clipboard.writeText(url); say("Enlace copiado."); }
    } catch (error) { if (error.name !== "AbortError") say(url); }
  });
  $("edit-bio").addEventListener("click", () => {
    bioInput.value = profile.bio; count();
    $("bio-form").hidden = false; $("bio").hidden = $("edit-bio").hidden = true; bioInput.focus();
  });
  $("cancel").addEventListener("click", () => { showBio(); $("edit-bio").focus(); });
  $("bio-form").addEventListener("submit", event => {
    event.preventDefault();
    act(event.submitter, async () => {
      profile.bio = (await send({ action: "bio", bio: bioInput.value })).bio; showBio(); say("Descripción guardada.");
    });
  });
  $("post-form").addEventListener("submit", event => {
    event.preventDefault();
    if (!postInput.value.trim()) return say("Escribe algo antes de publicar.", true);
    act(event.submitter, async () => {
      posts.unshift((await send({ action: "post", text: postInput.value })).post);
      total++; postInput.value = ""; count(); renderPosts(); say("Publicación creada.");
    });
  });
  $("more").addEventListener("click", () => act($("more"), async () => {
    if (only) return location.assign("/perfil/" + encodeURIComponent(profile.username));
    const current = run, data = await api(address(cursor));
    if (current !== run) return;
    posts.push(...data.posts.filter(post => !posts.some(item => item.id === post.id)));
    cursor = data.nextCursor; renderPosts();
  }));
  // Ficha informativa de las dos insignias oficiales actuales.
  const verifiedInfo = {
    youpuro: {
      title: "Cuenta oficial de YouPuro",
      label: "Identidad oficial de la plataforma",
      description: "Esta es la cuenta oficial de YouPuro Universe. Representa a la plataforma y está administrada por su propietario (OWNER)."
    },
    weilis: {
      title: "Weilis",
      label: "Personaje oficial verificado",
      description: "Weilis es un personaje oficial de YouPuro Universe y cantante originaria de Guenepó City."
    },
    pexvell: {
      title: "PexVell",
      label: "Personaje oficial verificado",
      description: "PexVell es un personaje oficial de YouPuro Universe. Gamer experto y DJ, combina los videojuegos y la música en transmisiones en directo a través de Youflexing TV."
    }
  };
  let verifiedDialog;
  function showVerifiedInfo(key) {
    const info = verifiedInfo[key];
    if (!info) return;
    if (!verifiedDialog) {
      verifiedDialog = node("dialog", "yu-verified-dialog");
      verifiedDialog.setAttribute("aria-labelledby", "yu-verified-dialog-title");
      const panel = node("div", "yu-verified-dialog-panel");
      const eyebrow = node("p", "yu-verified-dialog-label");
      const title = node("h2");
      title.id = "yu-verified-dialog-title";
      const description = node("p", "yu-verified-dialog-description");
      const footer = node("div", "yu-verified-dialog-footer");
      if (key === "weilis" || key === "pexvell") {
        const source = node("a", "", key === "weilis" ? "Conoce a la Señorita Weilis ↗" : "Conoce a PexVell ↗");
        source.href = key === "weilis" ? "https://youpuro.blogspot.com/2026/11/la-senorita-weilis.html" : "https://youpuro.blogspot.com/2026/11/pexvell.html";
        source.target = "_blank";
        source.rel = "noopener noreferrer";
        footer.append(source);
      }
      const close = button("Cerrar", () => verifiedDialog.close(), "yu-verified-dialog-close");
      footer.append(close);
      panel.append(eyebrow, title, description, footer);
      verifiedDialog.append(panel);
      verifiedDialog.addEventListener("click", event => {
        if (event.target === verifiedDialog) verifiedDialog.close();
      });
      verifiedDialog.addEventListener("cancel", () => {});
      document.body.append(verifiedDialog);
    }
    verifiedDialog.querySelector(".yu-verified-dialog-label").textContent = info.label;
    verifiedDialog.querySelector("h2").textContent = info.title;
    verifiedDialog.querySelector(".yu-verified-dialog-description").textContent = info.description;
    if (!verifiedDialog.open) verifiedDialog.showModal();
  }
  document.addEventListener("click", event => {
    const trigger = event.target.closest("[data-verified-info]");
    if (trigger) showVerifiedInfo(trigger.dataset.verifiedInfo);
  });
  document.addEventListener("keydown", event => {
    const trigger = event.target.closest?.("[data-verified-info]");
    if (trigger && (event.key === "Enter" || event.key === " ")) {
      event.preventDefault();
      showVerifiedInfo(trigger.dataset.verifiedInfo);
    }
  });
  document.addEventListener("contextmenu", event => {
    if (event.target.closest(".yu-verified-badge")) event.preventDefault();
  }, true);
  document.addEventListener("dragstart", event => {
    if (event.target.closest(".yu-verified-badge")) event.preventDefault();
  }, true);
  window.addEventListener("yu:profile-changed", load);
  window.addEventListener("yu:account-preferences-changed", event => applyProfileColor(event.detail?.profileColor));
  load();
})();
