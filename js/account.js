(() => {
  "use strict";
  const FAV_KEY = "yu-favorites";
  const STAR_KEY = "yu-parati-stars";
  const HISTORY_KEY = "yu-history";
  const PREFS_KEY = "yu-preferences";
  let user = null;
  let pendingRecovery = false;
  let syncTimer = 0;
  let busy = false;

  const readArray = key => {
    try {
      const value = JSON.parse(localStorage.getItem(key) || "[]");
      return Array.isArray(value) ? value.filter(item => typeof item === "string") : [];
    } catch { return []; }
  };
  const writeArray = (key, value) => {
    try { localStorage.setItem(key, JSON.stringify([...new Set(value)])); } catch {}
  };
  const readPrefs = () => {
    try {
      const value = JSON.parse(localStorage.getItem(PREFS_KEY) || "{}");
      return value && typeof value === "object" && !Array.isArray(value) ? value : {};
    } catch { return {}; }
  };
  const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, char => ({
    "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
  })[char]);
  const dialog = document.createElement("dialog");
  dialog.className = "yu-account-dialog";
  dialog.setAttribute("aria-labelledby", "yu-account-title");
  document.body.appendChild(dialog);

  const header = document.querySelector(".topbar, .parati-top");
  let trigger = null;
  if (header) {
    trigger = document.createElement("button");
    trigger.type = "button";
    trigger.className = "yu-account-trigger";
    trigger.setAttribute("aria-label", "Abrir cuenta");
    trigger.title = "Cuenta";
    trigger.textContent = "♙";
    header.appendChild(trigger);
    trigger.addEventListener("click", openAccount);
  }

  function updateTrigger() {
    if (!trigger) return;
    trigger.textContent = user ? "@" + user.username.slice(0, 9) : "♙";
    trigger.setAttribute("aria-label", user ? "Cuenta de " + user.username : "Iniciar sesión");
    trigger.title = user ? "Cuenta: " + user.username : "Iniciar sesión";
    trigger.classList.toggle("is-signed-in", !!user);
  }

  function openAccount() {
    render(user ? "profile" : "welcome");
    if (!dialog.open) dialog.showModal();
  }

  function render(view, message = "") {
    if (view === "recovery-code") pendingRecovery = true;
    const close = pendingRecovery ? "" : '<button class="yu-account-close" type="button" data-close aria-label="Cerrar">×</button>';
    let content = "";
    if (view === "welcome") {
      content = '<p class="yu-account-subtitle">Guarda tu universo y continúa desde cualquier dispositivo.</p>' +
        '<button class="yu-account-primary" data-view="login">Iniciar sesión</button>' +
        '<button class="yu-account-secondary" data-view="register">Crear cuenta</button>' +
        '<button class="yu-account-link" data-view="recover">Olvidé mi contraseña</button>';
    } else if (view === "login") {
      content = '<p class="yu-account-subtitle">Entra con tu nombre de usuario y contraseña.</p>' +
        '<form data-action="login"><label>Nombre de usuario<input name="username" minlength="3" maxlength="20" autocomplete="username" required></label>' +
        '<label>Contraseña<input name="password" type="password" maxlength="128" autocomplete="current-password" required></label>' +
        '<button class="yu-account-primary" type="submit">Entrar</button></form>' +
        '<button class="yu-account-link" data-view="register">Crear cuenta</button>' +
        '<button class="yu-account-link" data-view="recover">Recuperar acceso con código</button>';
    } else if (view === "register") {
      content = '<p class="yu-account-subtitle">No pediremos correo, teléfono ni nombre real.</p>' +
        '<form data-action="register"><label>Nombre de usuario<input name="username" minlength="3" maxlength="20" pattern="[A-Za-z0-9_]{3,20}" autocomplete="username" required><small>3–20 caracteres: letras, números o guion bajo.</small><small data-username-status aria-live="polite"></small></label>' +
        '<label>Contraseña<input name="password" type="password" minlength="10" maxlength="128" autocomplete="new-password" required><small>Mínimo 10 caracteres.</small></label>' +
        '<details class="yu-security-questions"><summary>Preguntas de seguridad (opcional)</summary>' +
        '<p>Inventa dos preguntas y sus respuestas. Puedes usar letras, números, emojis y símbolos. Si las configuras, ambas serán necesarias para recuperar la cuenta.</p>' +
        '<label>Tu pregunta 1<input name="securityQuestion1" maxlength="120" placeholder="Ej. ¿Cómo te gusta el helado?"></label>' +
        '<label>Tu respuesta 1<input name="securityAnswer1" maxlength="200" autocomplete="off" placeholder="Puedes usar símbolos y emojis"></label>' +
        '<label>Tu pregunta 2<input name="securityQuestion2" maxlength="120" placeholder="Ej. ¿Cómo se llama tu mascota?"></label>' +
        '<label>Tu respuesta 2<input name="securityAnswer2" maxlength="200" autocomplete="off" placeholder="Puedes usar símbolos y emojis"></label></details>' +
        '<button class="yu-account-primary" type="submit">Crear cuenta</button></form>' +
        '<button class="yu-account-link" data-view="login">Ya tengo una cuenta</button>';
    } else if (view === "recover") {
      content = '<p class="yu-account-subtitle">Si configuraste preguntas, podrás responderlas. Si no, usa tu código de recuperación.</p>' +
        '<form data-action="recover"><label>Nombre de usuario<input name="username" minlength="3" maxlength="20" autocomplete="username" required></label>' +
        '<button class="yu-account-secondary" type="button" data-load-questions>Consultar preguntas</button>' +
        '<div data-question-fields></div>' +
        '<label data-recovery-label>Código de recuperación<input name="recoveryCode" autocomplete="off" autocapitalize="characters"></label>' +
        '<label>Nueva contraseña<input name="newPassword" type="password" minlength="10" maxlength="128" autocomplete="new-password" required></label>' +
        '<button class="yu-account-primary" type="submit">Restablecer contraseña</button></form>' +
        '<button class="yu-account-link" data-view="login">Volver a iniciar sesión</button>';
    } else if (view === "username") {
      content = '<p class="yu-account-subtitle">Elige un nombre nuevo para tu cuenta.</p>' +
        '<form data-action="username"><label>Nuevo nombre de usuario<input name="username" minlength="3" maxlength="20" pattern="[A-Za-z0-9_]{3,20}" autocomplete="username" required><small>3–20 caracteres: letras, números o guion bajo.</small><small data-username-status aria-live="polite"></small></label>' +
        '<button class="yu-account-primary" type="submit">Guardar nombre</button></form>' +
        '<button class="yu-account-link" data-view="profile">Cancelar</button>';
    } else if (view === "recovery-code") {
      content = '<p class="yu-account-subtitle">Guarda este código ahora. Por seguridad no volverá a mostrarse.</p>' +
        '<div class="yu-recovery-code" id="yu-recovery-code">' + escapeHtml(message) + '</div>' +
        '<button class="yu-account-secondary" type="button" data-copy>Copiar código</button>' +
        '<label class="yu-recovery-confirm"><input type="checkbox" id="yu-code-saved"> Ya guardé mi código de recuperación</label>' +
        '<button class="yu-account-primary" type="button" data-ack disabled>Continuar</button>';
    } else if (view === "profile") {
      content = '<p class="yu-account-subtitle">Sesión activa. Tus guardados, estrellas e historial se sincronizan en esta cuenta.</p>' +
        '<div class="yu-account-user">@' + escapeHtml(user?.username || "") + '</div>' +
        '<button class="yu-account-secondary" data-view="username">Cambiar nombre de usuario</button>' +
        '<button class="yu-account-secondary" data-close>Volver a YouPuro</button>' +
        '<button class="yu-account-link yu-account-logout" data-logout>Cerrar sesión</button>';
    }
    dialog.innerHTML = '<section class="yu-account-panel"><div class="yu-account-heading"><div><span>YOUPURO UNIVERSE</span><h2 id="yu-account-title">Tu cuenta</h2></div>' + close + '</div>' +
      (message && view !== "recovery-code" ? '<p class="yu-account-message" role="alert">' + escapeHtml(message) + '</p>' : '') +
      '<div class="yu-account-content">' + content + '</div></section>';
    dialog.querySelectorAll("[data-view]").forEach(button => button.addEventListener("click", () => render(button.dataset.view)));
    dialog.querySelectorAll("[data-close]").forEach(button => button.addEventListener("click", closeDialog));
    const form = dialog.querySelector("form");
    if (form) form.addEventListener("submit", submitForm);
    const usernameInput = form?.elements?.username;
    if (usernameInput && (view === "register" || view === "username")) {
      let checkTimer = 0;
      usernameInput.addEventListener("input", () => {
        clearTimeout(checkTimer);
        const status = form.querySelector("[data-username-status]");
        if (status) status.textContent = "";
        const value = usernameInput.value.trim();
        if (!/^[a-zA-Z0-9_]{3,20}$/.test(value)) return;
        checkTimer = setTimeout(async () => {
          try {
            const response = await fetch("/api/auth/username-availability?username=" + encodeURIComponent(value), { credentials: "same-origin", cache: "no-store" });
            const result = await response.json();
            if (status) status.textContent = result.available ? "Nombre disponible" : "Ese nombre no está disponible, el usuario está ocupado";
          } catch {
            if (status) status.textContent = "";
          }
        }, 250);
      });
    }
    const loadQuestions = dialog.querySelector("[data-load-questions]");
    if (loadQuestions) loadQuestions.addEventListener("click", loadSecurityQuestions);
    const copy = dialog.querySelector("[data-copy]");
    if (copy) copy.addEventListener("click", copyRecoveryCode);
    const saved = dialog.querySelector("#yu-code-saved");
    if (saved) saved.addEventListener("change", () => {
      const ack = dialog.querySelector("[data-ack]");
      if (ack) ack.disabled = !saved.checked;
    });
    const ack = dialog.querySelector("[data-ack]");
    if (ack) ack.addEventListener("click", () => { pendingRecovery = false; closeDialog(); });
    const logout = dialog.querySelector("[data-logout]");
    if (logout) logout.addEventListener("click", logoutUser);
  }

  dialog.addEventListener("cancel", event => {
    if (pendingRecovery) event.preventDefault();
  });

  function closeDialog() {
    if (pendingRecovery) return;
    if (dialog.open) dialog.close();
  }

  async function api(path, body) {
    const response = await fetch(path, {
      method: body === undefined ? "GET" : "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: body === undefined ? {} : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || "No se pudo completar la operación.");
    return payload;
  }

  function setLocalData(data) {
    writeArray(FAV_KEY, data.favorites || []);
    writeArray(STAR_KEY, data.stars || []);
    writeArray(HISTORY_KEY, data.history || []);
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(data.preferences || {})); } catch {}
    window.dispatchEvent(new Event("yu:account-data-loaded"));
  }

  async function syncNow() {
    if (!user || busy) return;
    busy = true;
    try {
      await api("/api/account/data", {
        favorites: readArray(FAV_KEY),
        stars: readArray(STAR_KEY),
        history: readArray(HISTORY_KEY).slice(0, 100),
        preferences: readPrefs()
      });
    } catch (error) {
      if (error.message.includes("Inicia sesión")) {
        user = null;
        updateTrigger();
      }
    } finally {
      busy = false;
    }
  }

  function scheduleSync() {
    if (!user) return;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(syncNow, 450);
  }

  function mergeData(remote) {
    const favorites = [...new Set([...readArray(FAV_KEY), ...(remote.favorites || [])])];
    const stars = [...new Set([...readArray(STAR_KEY), ...(remote.stars || [])])];
    const history = [...new Set([...readArray(HISTORY_KEY), ...(remote.history || [])])].slice(0, 100);
    const preferences = { ...(remote.preferences || {}), ...readPrefs() };
    setLocalData({ favorites, stars, history, preferences });
  }

  async function loadSecurityQuestions() {
    const form = dialog.querySelector('form[data-action="recover"]');
    const username = form?.elements.username.value.trim();
    const button = dialog.querySelector("[data-load-questions]");
    if (!username) { render("recover", "Escribe primero tu nombre de usuario."); return; }
    button.disabled = true;
    button.textContent = "Consultando…";
    try {
      const result = await api("/api/auth/questions", { username });
      const fields = dialog.querySelector("[data-question-fields]");
      const recovery = dialog.querySelector("[data-recovery-label]");
      if (result.questions?.length === 2) {
        fields.innerHTML = '<label>' + escapeHtml(result.questions[0]) + '<input name="securityAnswer1" maxlength="200" autocomplete="off"></label>' +
          '<label>' + escapeHtml(result.questions[1]) + '<input name="securityAnswer2" maxlength="200" autocomplete="off"></label>';
        recovery.hidden = false;
        form.elements.recoveryCode.required = false;
      } else {
        fields.innerHTML = '<p class="yu-account-subtitle">Esta cuenta no tiene preguntas configuradas. Usa tu código de recuperación.</p>';
        recovery.hidden = false;
        form.elements.recoveryCode.required = true;
      }
      button.textContent = "Preguntas cargadas";
    } catch (error) {
      button.disabled = false;
      button.textContent = "Consultar preguntas";
      const fields = dialog.querySelector("[data-question-fields]");
      if (fields) fields.textContent = error.message;
    }
  }

  async function submitForm(event) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const action = form.dataset.action;
    const values = Object.fromEntries(new FormData(form).entries());
    const submit = form.querySelector('button[type="submit"]');
    submit.disabled = true;
    submit.textContent = "Un momento…";
    try {
      const endpoint = action === "username" ? "/api/account/username" : "/api/auth/" + action;
      const result = await api(endpoint, values);
      user = result.user;
      updateTrigger();
      let syncError = "";
      try {
        const remote = await api("/api/account/data");
        mergeData(remote.data || {});
        await syncNow();
      } catch (error) {
        syncError = error.message;
      }
      if (result.recoveryCode) render("recovery-code", result.recoveryCode);
      else { render("profile", syncError); if (!dialog.open) dialog.showModal(); }
    } catch (error) {
      render(action, error.message);
    }
  }

  async function copyRecoveryCode() {
    const code = dialog.querySelector("#yu-recovery-code")?.textContent || "";
    try {
      await navigator.clipboard.writeText(code);
      const button = dialog.querySelector("[data-copy]");
      if (button) button.textContent = "Código copiado";
    } catch {
      const button = dialog.querySelector("[data-copy]");
      if (button) button.textContent = "Selecciona y copia el código";
    }
  }

  async function logoutUser() {
    try { await api("/api/auth/logout", {}); } catch {}
    user = null;
    writeArray(FAV_KEY, []);
    writeArray(STAR_KEY, []);
    writeArray(HISTORY_KEY, []);
    try { localStorage.removeItem(PREFS_KEY); } catch {}
    updateTrigger();
    window.dispatchEvent(new Event("yu:account-data-loaded"));
    closeDialog();
  }

  window.addEventListener("yu:favorites-changed", scheduleSync);
  window.addEventListener("yu:stars-changed", scheduleSync);
  window.addEventListener("yu:history-viewed", event => {
    const id = event.detail?.id;
    if (!id || typeof id !== "string") return;
    const history = [id, ...readArray(HISTORY_KEY).filter(item => item !== id)].slice(0, 100);
    writeArray(HISTORY_KEY, history);
    scheduleSync();
  });
  window.addEventListener("yu:account-preferences-changed", event => {
    if (!event.detail || typeof event.detail !== "object") return;
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(event.detail)); } catch {}
    scheduleSync();
  });

  async function restoreSession() {
    try {
      const result = await api("/api/auth/session");
      user = result.user || null;
      updateTrigger();
      if (!user) return;
      const remote = await api("/api/account/data");
      mergeData(remote.data || {});
      await syncNow();
    } catch {
      user = null;
      updateTrigger();
    }
  }

  updateTrigger();
  restoreSession();
})();