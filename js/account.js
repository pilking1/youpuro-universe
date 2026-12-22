// Interfaz de cuenta y sincronización local/remota de YouPuro Universe.
(() => {
  "use strict";
  const KEYS = { saved:"yu-favorites", liked:"yu-parati-stars", history:"yu-history", preferences:"yu-preferences" };
  let user = null, accessRole = "user", syncing = false, syncTimer = 0;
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
    header.appendChild(trigger); trigger.addEventListener("click", openAccount);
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
    trigger.textContent = user ? "@" + user.username.slice(0, 10) : "♙";
    trigger.title = user ? "Cuenta: " + user.username : "Iniciar sesión";
    trigger.setAttribute("aria-label", trigger.title);
    trigger.classList.toggle("is-signed-in", !!user);
  }
  function openAccount() { render(user ? "profile" : "welcome"); if (!dialog.open) dialog.showModal(); }
  function closeDialog() { if (dialog.open) dialog.close(); }
  function render(view, message = "") {
    const close = '<button class="yu-account-close" type="button" data-close aria-label="Cerrar">×</button>';
    let content = "";
    if (view === "welcome") {
      content = '<p class="yu-account-subtitle">Guarda tu universo y continúa desde cualquier dispositivo.</p><button class="yu-account-primary" data-view="login">Iniciar sesión</button><button class="yu-account-secondary" data-view="register">Crear cuenta</button>';
    } else if (view === "login") {
      content = '<p class="yu-account-subtitle">Entra con tu nombre de usuario y contraseña.</p><form data-action="login"><label>Nombre de usuario<input name="username" minlength="3" maxlength="24" autocomplete="username" required></label><label>Contraseña<input name="password" type="password" minlength="8" maxlength="128" autocomplete="current-password" required></label><button class="yu-account-primary" type="submit">Entrar</button></form><button class="yu-account-link" data-view="register">Crear cuenta</button>';
    } else if (view === "register") {
      content = '<p class="yu-account-subtitle">Crea tu cuenta con un nombre de usuario y una contraseña.</p><form data-action="register"><label>Nombre de usuario<input name="username" minlength="3" maxlength="24" pattern="[A-Za-z0-9._-]{3,24}" autocomplete="username" required><small>3–24 caracteres: letras, números, punto, guion o guion bajo.</small><small data-username-status aria-live="polite"></small></label><label>Contraseña<input name="password" type="password" minlength="8" maxlength="128" autocomplete="new-password" required><small>Mínimo 8 caracteres.</small></label><p class="yu-account-warning">Si olvidas tu contraseña no se podrá recuperar la cuenta.</p><button class="yu-account-primary" type="submit">Crear cuenta</button></form><button class="yu-account-link" data-view="login">Ya tengo una cuenta</button>';
    } else {
      content = '<p class="yu-account-subtitle">Tus guardados, Me gusta e historial se sincronizan con esta cuenta.</p><div class="yu-account-user">@' + esc(user?.username || "") + '</div>' +
        (["owner","admin","moderator"].includes(accessRole) ? '<button class="yu-account-secondary" data-admin>Administración ↗</button>' : '') +
        '<button class="yu-account-secondary" data-close>Volver a YouPuro</button><button class="yu-account-link yu-account-logout" data-logout>Cerrar sesión</button>';
    }
    dialog.innerHTML = '<section class="yu-account-panel"><div class="yu-account-heading"><div><span>YOUPURO UNIVERSE</span><h2>Tu cuenta</h2></div>' + close + '</div>' +
      (message ? '<p class="yu-account-message" role="alert">' + esc(message) + '</p>' : '') + '<div class="yu-account-content">' + content + '</div></section>';
    dialog.querySelectorAll("[data-view]").forEach(b => b.addEventListener("click", () => render(b.dataset.view)));
    dialog.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", closeDialog));
    const form = dialog.querySelector("form");
    if (form) form.addEventListener("submit", submitForm);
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
      try { const session = await api("/api/auth/session"); accessRole = session.access?.role || "user"; } catch { accessRole = "user"; }
      let warning = "";
      try { const remote = await api("/api/account/data"); mergeData(remote.data || {}); await syncNow(); }
      catch (error) { warning = error.message; }
      render("profile", warning);
    } catch (error) { if (!redirectIfSuspended(error)) render(action, error.message); }
  }
  async function logout() {
    try { await api("/api/auth/logout", {}); } catch {}
    user = null; accessRole = "user"; updateTrigger();
    writeList(KEYS.saved, []); writeList(KEYS.liked, []); writeList(KEYS.history, []);
    try { localStorage.removeItem(KEYS.preferences); } catch {}
    window.dispatchEvent(new Event("yu:account-data-loaded")); closeDialog();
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
})();
