// Interfaz de cuenta y sincronización local/remota de YouPuro Universe.
(() => {
  "use strict";
  const KEYS = { saved:"yu-favorites", liked:"yu-parati-stars", history:"yu-history", preferences:"yu-preferences" };
  let user = null, accessRole = "user", syncing = false, syncTimer = 0, avatarPreviewUrl = "";
  const DEFAULT_AVATAR = "/assets/icons/avatar-default.svg";
  const MAX_AVATAR_BYTES = 5 * 1024 * 1024;
  const AVATAR_MIME_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
  const readList = key => {
    try { const v = JSON.parse(localStorage.getItem(key) || "[]"); return Array.isArray(v) ? v.filter(x => typeof x === "string") : []; }
    catch { return []; }
  };
  const writeList = (key, values) => { try { localStorage.setItem(key, JSON.stringify([...new Set(values)])); } catch {} };
  const readPreferences = () => {
    try { const v = JSON.parse(localStorage.getItem(KEYS.preferences) || "{}"); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; }
    catch { return {}; }
  };
  const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" })[c]);
  const dialog = document.createElement("dialog");
  dialog.className = "yu-account-dialog";
  document.body.appendChild(dialog);
  const header = document.querySelector(".topbar, .parati-top");
  let trigger = null;
  if (header) {
    trigger = document.createElement("button");
    trigger.type = "button"; trigger.className = "yu-account-trigger";
    trigger.textContent = "♙"; trigger.setAttribute("aria-label", "Abrir cuenta");
    header.appendChild(trigger); trigger.addEventListener("click", () => openAccount());
  }
  async function api(path, body) {
    const response = await fetch(path, {
      method: body === undefined ? "GET" : "POST", credentials:"same-origin", cache:"no-store",
      headers: body === undefined ? {} : { "Content-Type":"application/json" },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const code = payload.code ? " (" + payload.code + ")" : " (HTTP " + response.status + ")";
      throw new Error((payload.error || "No se pudo completar la operación.") + code);
    }
    return payload;
  }
  function updateTrigger() {
    if (!trigger) return;
    trigger.innerHTML = user
      ? avatarImage(user.avatarUrl, "yu-account-trigger-avatar", "Foto de perfil de @" + user.username) + '<span class="yu-account-name-popover" hidden>@' + esc(user.username) + '</span>'
      : '<span class="yu-account-trigger-guest" aria-hidden="true">♙</span>';
    trigger.title = user ? "Cuenta: " + user.username : "Iniciar sesión";
    trigger.setAttribute("aria-label", trigger.title);
    trigger.classList.toggle("is-signed-in", !!user);
    bindAvatarFallbacks(trigger);
  }
  function openAccount() { render(user ? "profile" : "welcome"); if (!dialog.open) dialog.showModal(); }
  function closeDialog() { if (dialog.open) dialog.close(); }
  function render(view, message = "") {
    clearAvatarPreview();
    const close = '<button class="yu-account-close" type="button" data-close aria-label="Cerrar">×</button>';
    let content = "";
    if (view === "welcome") {
      content = '<p class="yu-account-subtitle">Guarda tu universo y continúa desde cualquier dispositivo.</p><button class="yu-account-primary" data-view="login">Iniciar sesión</button><button class="yu-account-secondary" data-view="register">Crear cuenta</button>';
    } else if (view === "login") {
      content = '<p class="yu-account-subtitle">Entra con tu nombre de usuario y contraseña.</p><form data-action="login"><label>Nombre de usuario<input name="username" minlength="3" maxlength="24" autocomplete="username" required></label><label>Contraseña<input name="password" type="password" minlength="8" maxlength="128" autocomplete="current-password" required></label><button class="yu-account-primary" type="submit">Entrar</button></form><button class="yu-account-link" data-view="register">Crear cuenta</button>';
    } else if (view === "register") {
      content = '<p class="yu-account-subtitle">Crea tu cuenta con un nombre de usuario y una contraseña.</p><form data-action="register"><label>Nombre de usuario<input name="username" minlength="3" maxlength="24" pattern="[A-Za-z0-9._-]{3,24}" autocomplete="username" required><small>3–24 caracteres: letras, números, punto, guion o guion bajo.</small><small data-username-status aria-live="polite"></small></label><label>Contraseña<input name="password" type="password" minlength="8" maxlength="128" autocomplete="new-password" required><small>Mínimo 8 caracteres.</small></label><p class="yu-account-warning">Si olvidas tu contraseña no se podrá recuperar la cuenta.</p><button class="yu-account-primary" type="submit">Crear cuenta</button></form><button class="yu-account-link" data-view="login">Ya tengo una cuenta</button>';
    } else {
      content = '<p class="yu-account-subtitle">Administra tu perfil desde este menú.</p><button class="yu-account-primary yu-account-profile-link" type="button" data-open-public-profile>Ver mi perfil público ↗</button><nav class="yu-account-quick-menu" aria-label="Opciones de cuenta"><button class="yu-account-secondary" type="button" data-home>Inicio ↗</button><button class="yu-account-secondary" type="button" data-focus-avatar>Cambiar foto de perfil</button><button class="yu-account-secondary" type="button" data-profile-color>Color del perfil</button><button class="yu-account-secondary" type="button" data-username-edit>Cambiar nombre de usuario</button></nav><div class="yu-account-profile-card"><div class="yu-account-avatar-frame">' + avatarImage(user?.avatarUrl, "yu-account-avatar", "Foto de perfil de @" + (user?.username || "")) + '</div><div class="yu-account-avatar-fields"><div class="yu-account-user">@' + esc(user?.username || "") + '</div><label class="yu-account-file-label" for="yu-avatar-input">Elegir fotografía</label><input id="yu-avatar-input" class="yu-account-file-input" data-avatar-input type="file" accept="image/jpeg,image/png,image/webp"><small>JPEG, PNG o WebP. Máximo 5 MB.</small></div></div><p class="yu-account-avatar-status" data-avatar-status role="status" aria-live="polite"></p><button class="yu-account-primary" type="button" data-avatar-save disabled>Guardar fotografía</button>' +
        (user?.avatarUrl ? '<button class="yu-account-secondary" type="button" data-avatar-remove>Quitar fotografía</button>' : '') +
        '<div class="yu-account-color-picker" data-color-picker hidden><label for="yu-profile-color">Color del perfil<select id="yu-profile-color" data-color-input><option value="violet">Violeta</option><option value="green">Verde</option><option value="cyan">Cian</option><option value="gold">Dorado</option><option value="pink">Rosa</option><option value="blue">Azul</option><option value="red">Rojo</option><option value="orange">Naranja</option><option value="teal">Verde azulado</option><option value="lime">Lima</option><option value="magenta">Magenta</option><option value="ice">Hielo</option></select></label><div class="yu-account-color-preview" data-color-preview aria-hidden="true"></div><button class="yu-account-primary" type="button" data-color-save>Guardar color</button></div><form class="yu-account-username-form" data-username-form hidden><label for="yu-new-username">Nuevo nombre de usuario<input id="yu-new-username" name="username" minlength="3" maxlength="24" pattern="[A-Za-z0-9._-]{3,24}" autocomplete="off" required><small>3–24 caracteres: letras, números, punto, guion o guion bajo.</small></label><button class="yu-account-primary" type="submit">Guardar nombre</button></form>' +
        (["owner","admin","moderator"].includes(accessRole) ? '<button class="yu-account-secondary" data-admin>Administración ↗</button>' : '') +
        '<button class="yu-account-secondary" data-close>Volver a YouPuro</button><button class="yu-account-link yu-account-logout" data-logout>Cerrar sesión</button>';
    }
    dialog.innerHTML = '<section class="yu-account-panel"><div class="yu-account-heading"><div><span>YOUPURO UNIVERSE</span><h2>Tu cuenta</h2></div>' + close + '</div>' +
      (message ? '<p class="yu-account-message" role="alert">' + esc(message) + '</p>' : '') + '<div class="yu-account-content">' + content + '</div></section>';
    bindAvatarFallbacks(dialog);
    dialog.querySelectorAll("[data-view]").forEach(b => b.addEventListener("click", () => render(b.dataset.view)));
    dialog.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", closeDialog));
    const form = dialog.querySelector("form");
    if (form) form.addEventListener("submit", submitForm);
    dialog.querySelector("[data-avatar-input]")?.addEventListener("change", selectAvatar);
    dialog.querySelector("[data-avatar-save]")?.addEventListener("click", saveAvatar);
    dialog.querySelector("[data-avatar-remove]")?.addEventListener("click", removeAvatar);
    dialog.querySelector("[data-home]")?.addEventListener("click", () => location.assign("/"));
    dialog.querySelector("[data-focus-avatar]")?.addEventListener("click", () => dialog.querySelector("[data-avatar-input]")?.click());
    dialog.querySelector("[data-profile-color]")?.addEventListener("click", () => {
      const picker = dialog.querySelector("[data-color-picker]");
      picker.hidden = !picker.hidden;
      if (!picker.hidden) {
        const input = picker.querySelector("[data-color-input]");
        input.value = readPreferences().profileColor || "violet";
        paintColorPreview(input.value);
      }
    });
    dialog.querySelector("[data-color-input]")?.addEventListener("change", event => paintColorPreview(event.target.value));
    dialog.querySelector("[data-color-save]")?.addEventListener("click", saveProfileColor);
    dialog.querySelector("[data-username-edit]")?.addEventListener("click", () => {
      if (user?.username.toLowerCase() === "youpuro" || accessRole === "owner") { render("profile", "El nombre oficial YouPuro no se puede cambiar."); return; }
      const form = dialog.querySelector("[data-username-form]");
      form.hidden = !form.hidden;
      if (!form.hidden) { form.elements.username.value = user.username; form.elements.username.focus(); }
    });
    dialog.querySelector("[data-username-form]")?.addEventListener("submit", changeUsername);
    const input = form?.elements?.username;
    if (view === "register" && input) {
      let timer;
      input.addEventListener("input", () => {
        clearTimeout(timer);
        const status = form.querySelector("[data-username-status]");
        status.textContent = "";
        const value = input.value.trim();
        if (!/^[A-Za-z0-9._-]{3,24}$/.test(value)) return;
        timer = setTimeout(async () => {
          try {
            const result = await api("/api/auth/username-availability?username=" + encodeURIComponent(value));
            status.textContent = result.available ? "Nombre disponible" : "Ese nombre no está disponible, el usuario está ocupado";
          } catch (error) { status.textContent = error.message; }
        }, 300);
      });
    }
    dialog.querySelector("[data-logout]")?.addEventListener("click", logout);
    dialog.querySelector("[data-admin]")?.addEventListener("click", () => { location.href = "/admin/"; });
    dialog.querySelector("[data-open-public-profile]")?.addEventListener("click", () => { closeDialog(); location.assign(user?.username ? "/perfil/" + encodeURIComponent(user.username) : "/perfil/"); });
  }
const PROFILE_COLOR_PREVIEW = {
    violet: "#8b5cf6", green: "#39ff88", cyan: "#22d3ee", gold: "#f5b942", pink: "#ec4899",
    blue: "#38bdf8", red: "#f87171", orange: "#fb923c", teal: "#2dd4bf", lime: "#a3e635",
    magenta: "#e879f9", ice: "#a5c8dd"
  };
  function paintColorPreview(color) {
    const preview = dialog.querySelector("[data-color-preview]");
    if (!preview) return;
    preview.style.background = PROFILE_COLOR_PREVIEW[color] || PROFILE_COLOR_PREVIEW.violet;
  }
  async function saveProfileColor() {
    const input = dialog.querySelector("[data-color-input]");
    if (!input) return;
    const preferences = { ...readPreferences(), profileColor: input.value };
    try {
      localStorage.setItem(KEYS.preferences, JSON.stringify(preferences));
      window.dispatchEvent(new CustomEvent("yu:account-preferences-changed", { detail: preferences }));
      dialog.querySelector("[data-color-picker]").hidden = true;
      dialog.querySelector("[data-avatar-status]").textContent = "Color del perfil guardado.";
      scheduleSync();
    } catch { dialog.querySelector("[data-avatar-status]").textContent = "No se pudo guardar el color."; }
  }
  async function changeUsername(event) {
    event.preventDefault();
    const form = event.currentTarget, submit = form.querySelector("button[type=submit]");
    submit.disabled = true;
    try {
      const result = await api("/api/auth/username", Object.fromEntries(new FormData(form).entries()));
      user = { ...user, username: result.user.username };
      updateTrigger(); render("profile", "Nombre de usuario actualizado.");
      window.dispatchEvent(new Event("yu:profile-changed"));
    } catch (error) { render("profile", error.message); }
    finally { submit.disabled = false; }
  }
  function selectAvatar(event) {
    const input = event.currentTarget, file = input.files?.[0];
    const status = dialog.querySelector("[data-avatar-status]"), save = dialog.querySelector("[data-avatar-save]");
    if (!file) return;
    if (!AVATAR_MIME_TYPES.has(file.type) || file.size < 1 || file.size > MAX_AVATAR_BYTES) {
      input.value = "";
      clearAvatarPreview();
      const currentImage = dialog.querySelector(".yu-account-avatar");
      if (currentImage) currentImage.src = user?.avatarUrl || DEFAULT_AVATAR;
      save.disabled = true;
      status.textContent = "Elige un JPEG, PNG o WebP de hasta 5 MB.";
      status.classList.add("error");
      return;
    }
    clearAvatarPreview();
    avatarPreviewUrl = URL.createObjectURL(file);
    dialog.querySelector(".yu-account-avatar").src = avatarPreviewUrl;
    save.disabled = false;
    status.textContent = "Vista previa lista. Pulsa «Guardar fotografía» para subirla.";
    status.classList.remove("error");
  }
  // Recodifica la imagen en el navegador: elimina EXIF/GPS y reduce el tamaño antes de subirla.
  async function prepareAvatar(file) {
    const bitmap = await createImageBitmap(file, { imageOrientation:"from-image" });
    try {
      const side = Math.min(bitmap.width, bitmap.height);
      const sx = Math.round((bitmap.width - side) / 2);
      const sy = Math.round((bitmap.height - side) / 2);
      const scale = Math.min(1, 512 / side);
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(side * scale));
      canvas.height = canvas.width;
      canvas.getContext("2d").drawImage(bitmap, sx, sy, side, side, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise(resolve => canvas.toBlob(resolve, file.type, 0.9));
      if (!blob || !AVATAR_MIME_TYPES.has(blob.type) || blob.size > MAX_AVATAR_BYTES) throw new Error("encode");
      return blob;
    } finally { bitmap.close(); }
  }
  async function saveAvatar() {
    const input = dialog.querySelector("[data-avatar-input]");
    const file = input?.files?.[0];
    const save = dialog.querySelector("[data-avatar-save]");
    const status = dialog.querySelector("[data-avatar-status]");

    if (!file || !AVATAR_MIME_TYPES.has(file.type) || file.size < 1 || file.size > MAX_AVATAR_BYTES) return;

    save.disabled = true;
    status.textContent = "Subiendo y verificando la fotografía…";
    status.classList.remove("error");

    try {
      const image = await prepareAvatar(file).catch(() => {
        throw new Error("No se pudo procesar esa imagen. Prueba con otra.");
      });

      const formData = new FormData();
      formData.append("file", image, "avatar");

      const response = await fetch("/api/account/avatar", {
        method: "POST",
        body: formData,
        credentials: "same-origin",
        cache: "no-store"
      });

      const saved = await response.json().catch(() => ({}));

      if (!response.ok || !saved.avatarUrl) {
        const message = saved.error || "No se pudo guardar la fotografía.";
        throw new Error(message);
      }

      user = { ...user, avatarUrl: saved.avatarUrl };
      window.dispatchEvent(new Event("yu:profile-changed"));
      updateTrigger();
      render("profile");

      dialog.querySelector("[data-avatar-status]").textContent = "Fotografía guardada.";
    } catch (error) {
      if (redirectIfSuspended(error)) return;
      status.textContent = error.message || "No se pudo guardar la fotografía.";
      status.classList.add("error");
      save.disabled = false;
    }
  }
  async function removeAvatar(event) {
    const remove = event.currentTarget;
    const save = dialog.querySelector("[data-avatar-save]");
    const status = dialog.querySelector("[data-avatar-status]");
    const saveWasDisabled = save.disabled;

    remove.disabled = true;
    save.disabled = true;
    status.textContent = "Quitando la fotografía…";
    status.classList.remove("error");

    try {
      const response = await fetch("/api/account/avatar", {
        method: "DELETE",
        credentials: "same-origin",
        cache: "no-store"
      });

      const result = await response.json().catch(() => ({}));

      if (!response.ok || !result.ok) {
        throw new Error(result.code === "account_suspended" ? result.code : result.error || "No se pudo quitar la fotografía.");
      }

      user = { ...user, avatarUrl: null };
      window.dispatchEvent(new Event("yu:profile-changed"));
      updateTrigger();
      render("profile");

      dialog.querySelector("[data-avatar-status]").textContent = "Fotografía eliminada.";
    } catch (error) {
      if (redirectIfSuspended(error)) return;
      status.textContent = error.message || "No se pudo quitar la fotografía.";
      status.classList.add("error");
      remove.disabled = false;
      save.disabled = saveWasDisabled;
    }
  }
  function setLocalData(data) {
    writeList(KEYS.saved, data.favorites || []); writeList(KEYS.liked, data.stars || []);
    writeList(KEYS.history, data.history || []);
    try { localStorage.setItem(KEYS.preferences, JSON.stringify(data.preferences || {})); } catch {}
    window.dispatchEvent(new Event("yu:account-data-loaded"));
  }
  function mergeData(remote) {
    setLocalData({
      favorites:[...new Set([...readList(KEYS.saved), ...(remote.favorites || [])])],
      stars:[...new Set([...readList(KEYS.liked), ...(remote.stars || [])])],
      history:[...new Set([...readList(KEYS.history), ...(remote.history || [])])].slice(0,100),
      preferences:{ ...(remote.preferences || {}), ...readPreferences() }
    });
  }
  async function syncNow() {
    if (!user || syncing) return;
    syncing = true;
    try {
      await api("/api/account/data", { favorites:readList(KEYS.saved), stars:readList(KEYS.liked), history:readList(KEYS.history).slice(0,100), preferences:readPreferences() });
    } catch (error) {
      if (redirectIfSuspended(error)) return;
      if (error.message.includes("Inicia sesión")) { user = null; updateTrigger(); }
    } finally { syncing = false; }
  }
  function scheduleSync() { if (!user) return; clearTimeout(syncTimer); syncTimer = setTimeout(syncNow, 500); }
  function redirectIfSuspended(error) {
    if (String(error?.message || error).includes("account_suspended")) {
      location.replace("/cuenta-suspendida.html");
      return true;
    }
    return false;
  }
  async function submitForm(event) {
    event.preventDefault();
    const form = event.currentTarget, action = form.dataset.action;
    const values = Object.fromEntries(new FormData(form).entries());
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true; button.textContent = "Un momento…";
    try {
      const result = await api("/api/auth/" + action, values);
      user = result.user; updateTrigger();
      try { const session = await api("/api/auth/session"); accessRole = session.access?.role || "user"; user = session.user || user; updateTrigger(); } catch { accessRole = "user"; }
      let warning = "";
      try { const remote = await api("/api/account/data"); mergeData(remote.data || {}); await syncNow(); }
      catch (error) { warning = error.message; }
      render("profile", warning);
      window.dispatchEvent(new Event("yu:profile-changed"));
    } catch (error) { if (!redirectIfSuspended(error)) render(action, error.message); }
  }
  async function logout() {
    try { await api("/api/auth/logout", {}); } catch {}
    user = null; accessRole = "user"; updateTrigger();
    writeList(KEYS.saved, []); writeList(KEYS.liked, []); writeList(KEYS.history, []);
    try { localStorage.removeItem(KEYS.preferences); } catch {}
    window.dispatchEvent(new Event("yu:account-data-loaded")); closeDialog();
    window.dispatchEvent(new Event("yu:profile-changed"));
  }
  window.addEventListener("yu:favorites-changed", scheduleSync);
  window.addEventListener("yu:stars-changed", scheduleSync);
  window.addEventListener("yu:history-viewed", event => {
    const id = event.detail?.id;
    if (!id || typeof id !== "string") return;
    writeList(KEYS.history, [id, ...readList(KEYS.history).filter(x => x !== id)].slice(0,100)); scheduleSync();
  });
  window.addEventListener("yu:account-preferences-changed", event => {
    if (!event.detail || typeof event.detail !== "object") return;
    try { localStorage.setItem(KEYS.preferences, JSON.stringify(event.detail)); } catch {}
    scheduleSync();
  });
  async function restoreSession() {
    try {
      const result = await api("/api/auth/session");
      user = result.user || null; accessRole = result.access?.role || "user"; updateTrigger();
      if (user && result.access?.isBanned) {
        location.replace("/cuenta-suspendida.html");
        return;
      }
      if (!user) return;
      const remote = await api("/api/account/data"); mergeData(remote.data || {}); await syncNow();
    } catch (error) { user = null; updateTrigger(); redirectIfSuspended(error); }
  }
  updateTrigger(); restoreSession();

  function avatarImage(url, className, alt) {
    return '<img class="' + esc(className) + '" src="' + esc(url || DEFAULT_AVATAR) + '" alt="' + esc(alt || "") + '" data-avatar-image loading="lazy" decoding="async">';
  }
  function bindAvatarFallbacks(root) {
    root?.querySelectorAll("[data-avatar-image]").forEach(image => image.addEventListener("error", () => {
      image.src = DEFAULT_AVATAR;
    }, { once:true }));
  }
  function clearAvatarPreview() {
    if (!avatarPreviewUrl) return;
    URL.revokeObjectURL(avatarPreviewUrl);
    avatarPreviewUrl = "";
  }
})();
