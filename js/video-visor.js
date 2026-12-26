(() => {
  "use strict";
  const feed = document.getElementById("video-visor-feed");
  const status = document.getElementById("video-visor-status");
  const empty = document.getElementById("video-visor-empty");
  const publisher = document.getElementById("video-visor-publisher");
  const form = document.getElementById("video-visor-form");
  const fileInput = document.getElementById("video-visor-file");
  const titleInput = document.getElementById("video-visor-title");
  const total = document.getElementById("video-visor-total");
  const videoTab = document.getElementById("video-tab");
  const savedTab = document.getElementById("saved-tab");
  let savedOnly = false;
  const VISITOR_KEY = "yu-video-visor-visitor";
  const verifiedNames = new Set(["youpuro","weilis","pexvell","pyrapuro"]);
  let visitorId = "";
  try {
    visitorId = localStorage.getItem(VISITOR_KEY) || crypto.randomUUID();
    localStorage.setItem(VISITOR_KEY, visitorId);
  } catch { visitorId = crypto.randomUUID(); }
  let totalStars = 0, observer;
  let canModerate = false;
  const canModerateNow = () => canModerate;
  const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const defaultAvatar = "/assets/icons/avatar-default.svg";
  async function api(path, options = {}) {
    const response = await fetch(path, { credentials:"same-origin", cache:"no-store", ...options });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.ok === false) throw new Error(data.error || "No se pudo completar la solicitud.");
    return data;
  }
  function setStatus(message, error = false) { status.textContent = message; status.style.color = error ? "#ff8b9e" : ""; }
  function makeCard(post) {
    const article = document.createElement("article"); article.className = "video-visor-card"; article.dataset.id = post.id;
    const video = document.createElement("video");
    video.src = post.videoUrl; video.playsInline = true; video.loop = true; video.muted = true; video.preload = "metadata";
    video.setAttribute("playsinline",""); video.setAttribute("webkit-playsinline","");
    // Error visible y renovación: si la URL caduca o la carga falla, la tarjeta
    // muestra un estado con botón de reintento en lugar de quedarse en negro.
    const loadError = document.createElement("div");
    loadError.className = "video-visor-error"; loadError.hidden = true;
    const loadErrorText = document.createElement("p"); loadErrorText.textContent = "No se pudo cargar el vídeo.";
    const retry = document.createElement("button"); retry.type = "button"; retry.className = "video-visor-retry"; retry.textContent = "Reintentar";
    retry.addEventListener("click", async () => {
      retry.disabled = true;
      try {
        const data = await api("/api/video-visor?post=" + encodeURIComponent(post.id));
        if (data.videoUrl) { video.src = data.videoUrl; loadError.hidden = true; video.play().catch(() => {}); }
        else loadErrorText.textContent = "Este vídeo ya no está disponible.";
      } catch { loadErrorText.textContent = "No se pudo renovar el vídeo. Inténtalo de nuevo."; }
      finally { retry.disabled = false; }
    });
    loadError.append(loadErrorText, retry);
    let renewAttempted = false;
    video.addEventListener("error", async () => {
      if (loadError.hidden) loadError.hidden = false;
      // Un solo intento automático de renovación por tarjeta (URLs B2 de 1 h).
      if (renewAttempted) return;
      renewAttempted = true;
      try {
        const data = await api("/api/video-visor?post=" + encodeURIComponent(post.id));
        if (data.videoUrl && data.videoUrl !== video.getAttribute("src")) {
          video.src = data.videoUrl; loadError.hidden = true; video.play().catch(() => {});
        }
      } catch { /* queda el estado de error con reintento manual */ }
    });
    video.addEventListener("loadeddata", () => { loadError.hidden = true; });
    const sound = document.createElement("button"); sound.className = "video-visor-sound"; sound.type = "button"; sound.textContent = "🔇"; sound.setAttribute("aria-label","Activar sonido");
    sound.addEventListener("click", () => { video.muted = !video.muted; sound.textContent = video.muted ? "🔇" : "🔊"; sound.setAttribute("aria-label",video.muted ? "Activar sonido" : "Silenciar"); });
    const overlay = document.createElement("div"); overlay.className = "video-visor-overlay";
    const author = document.createElement("div"); author.className = "video-visor-author";
    const avatar = document.createElement("img"); avatar.src = post.avatarUrl || defaultAvatar; avatar.alt = "";
    const name = document.createElement("span"); name.textContent = "@" + post.username + (verifiedNames.has(String(post.username).toLowerCase()) ? "  ✓" : "");
    author.append(avatar,name);
    const title = document.createElement("p"); title.className = "video-visor-title"; title.textContent = post.title || "";
    overlay.append(author,title);
    const actions = document.createElement("div"); actions.className = "video-visor-actions";
    const star = document.createElement("button"); star.type = "button"; star.textContent = post.starred ? "★" : "☆"; star.setAttribute("aria-pressed",String(!!post.starred)); star.setAttribute("aria-label","Dar o quitar estrella");
    const starCount = document.createElement("small"); starCount.textContent = String(post.stars || 0);
    const save = document.createElement("button"); save.type = "button"; save.textContent = post.saved ? "♥" : "♡"; save.setAttribute("aria-pressed",String(!!post.saved)); save.setAttribute("aria-label","Guardar en favoritos");
    const saveLabel = document.createElement("small"); saveLabel.textContent = "Guardar";
    star.addEventListener("click", () => react(post, "star", !star.matches('[aria-pressed="true"]'), star, starCount));
    save.addEventListener("click", () => react(post, "save", !save.matches('[aria-pressed="true"]'), save, saveLabel));
    actions.append(star,starCount,save,saveLabel);
    // Moderación: solo owner/admin (el servidor vuelve a comprobar el rol).
    if (canModerateNow()) {
      const remove = document.createElement("button");
      remove.type = "button"; remove.className = "video-visor-remove"; remove.textContent = "Retirar";
      remove.setAttribute("aria-label","Retirar este vídeo");
      remove.addEventListener("click", async () => {
        if (!window.confirm("¿Retirar este vídeo? Dejará de mostrarse en el Vídeo Visor.")) return;
        remove.disabled = true;
        try {
          await api("/api/video-visor?id=" + encodeURIComponent(post.id), { method:"DELETE" });
          article.remove();
          setStatus("Vídeo retirado.");
        } catch (error) { setStatus(error.message || "No se pudo retirar el vídeo.", true); remove.disabled = false; }
      });
      actions.append(remove);
    }
    article.append(video,sound,loadError,overlay,actions);
    let lastTap = 0, lastX = 0, lastY = 0;
    article.addEventListener("pointerup", event => {
      if (event.target.closest("button") || event.isPrimary === false || event.button > 0) return;
      const now = Date.now();
      if (now - lastTap < 330 && Math.hypot(event.clientX-lastX,event.clientY-lastY) < 64) {
        if (!star.matches('[aria-pressed="true"]')) react(post,"star",true,star,starCount);
        lastTap = 0;
      } else { lastTap = now; lastX = event.clientX; lastY = event.clientY; }
    });
    return article;
  }
  async function react(post, reaction, active, button, countNode) {
    if (button.disabled) return;
    button.disabled = true;
    try {
      const data = await api("/api/video-visor", {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"react",post:post.id,reaction,active,visitorId})});
      button.setAttribute("aria-pressed",String(reaction === "star" ? data.item.starred : data.item.saved));
      button.textContent = reaction === "star" ? (data.item.starred ? "★" : "☆") : (data.item.saved ? "♥" : "♡");
      if (reaction === "star") countNode.textContent = String(data.item.stars);
      totalStars = data.totalStars; total.textContent = totalStars ? totalStars + " estrellas" : "";
    } catch (error) { setStatus(error.message,true); }
    finally { button.disabled = false; }
  }
  function observeVideos() {
    observer?.disconnect();
    observer = new IntersectionObserver(entries => entries.forEach(entry => {
      const video = entry.target.querySelector("video");
      if (!video) return;
      if (entry.isIntersecting && entry.intersectionRatio >= .65) video.play().catch(() => {});
      else video.pause();
    }), {threshold:[0,.25,.65,1]});
    feed.querySelectorAll(".video-visor-card").forEach(card => observer.observe(card));
  }
  async function load() {
    setStatus("Cargando vídeos…");
    try {
      const data = await api("/api/video-visor?visitor=" + encodeURIComponent(visitorId) + (savedOnly ? "&saved=1" : ""));
      if (data.storageReady === false) { publisher.hidden = true; feed.replaceChildren(); empty.hidden = true; setStatus("Vídeo Visor está preparado; falta activar su tabla en la base de datos."); return; }
      canModerate = !!data.canModerate;
      feed.replaceChildren(...data.posts.map(makeCard));
      totalStars = data.totalStars || 0; total.textContent = totalStars ? totalStars + " estrellas" : "";
      publisher.hidden = !data.canPublish;
      empty.hidden = data.posts.length > 0;
      setStatus(data.posts.length ? "" : "Todavía no hay publicaciones.");
      observeVideos();
    } catch (error) { setStatus(error.message,true); }
  }
  function readDuration(file) {
    return new Promise((resolve,reject) => {
      const url = URL.createObjectURL(file), video = document.createElement("video");
      video.preload = "metadata";
      video.onloadedmetadata = () => { const duration = video.duration; URL.revokeObjectURL(url); resolve(duration); };
      video.onerror = () => { URL.revokeObjectURL(url); reject(new Error("No se pudo leer el vídeo.")); };
      video.src = url;
    });
  }
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const file = fileInput.files?.[0];
    if (!file) return;
    if (!["video/mp4","video/webm","video/quicktime"].includes(file.type) || file.size < 1 || file.size > 50*1024*1024) {
      setStatus("Elige un MP4, WebM o MOV de hasta 50 MB.",true); return;
    }
    const submit = form.querySelector("button[type=submit]"); submit.disabled = true;
    try {
      const duration = await readDuration(file);
      if (!Number.isFinite(duration) || duration > 90) throw new Error("El vídeo no puede superar los 90 segundos.");
      const extByType = {"video/mp4":"mp4","video/webm":"webm","video/quicktime":"mov"};
      const extension = extByType[file.type];
      if (!extension) throw new Error("Elige un MP4, WebM o MOV de hasta 50 MB.");
      setStatus("Preparando subida segura…");
      const auth = await api("/api/video-visor-upload",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({extension,sizeBytes:file.size})});
      if (!auth.uploadUrl || !auth.objectKey) throw new Error("No se pudo autorizar la subida.");
      setStatus("Subiendo vídeo…");
      await new Promise((resolve,reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open("PUT", auth.uploadUrl);
        xhr.setRequestHeader("Content-Type", auth.contentType || file.type);
        xhr.upload.onprogress = event => { if (event.lengthComputable && event.total) setStatus("Subiendo vídeo… " + Math.round(event.loaded * 100 / event.total) + "%"); };
        xhr.onload = () => (xhr.status >= 200 && xhr.status < 300) ? resolve() : reject(new Error("El almacenamiento no pudo recibir el vídeo."));
        xhr.onerror = () => reject(new Error("No se pudo subir el vídeo. Comprueba tu conexión."));
        xhr.send(file);
      });
      setStatus("Publicando vídeo…");
      await api("/api/video-visor",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"publish",objectKey:auth.objectKey,title:titleInput.value})});
      form.reset(); setStatus("Vídeo publicado correctamente."); await load();
    } catch (error) { setStatus(error.message || "No se pudo publicar el vídeo.",true); }
    finally { submit.disabled = false; }
  });
  function paintTabs() {
    videoTab.setAttribute("aria-pressed", String(!savedOnly));
    savedTab.setAttribute("aria-pressed", String(savedOnly));
  }
  videoTab.addEventListener("click", () => { if (savedOnly) { savedOnly = false; paintTabs(); load(); } });
  savedTab.addEventListener("click", () => { if (!savedOnly) { savedOnly = true; paintTabs(); load(); } });
  paintTabs();
  load();
})();
