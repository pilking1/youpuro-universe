(() => {
  "use strict";
  const feed = document.getElementById("text-visor-feed");
  const empty = document.getElementById("text-visor-empty");
  const count = document.getElementById("text-visor-count");
  const refresh = document.getElementById("text-visor-refresh");
  const STAR_KEY = "yu-text-visor-stars";
  let stars = readStars();
  const esc = value => String(value ?? "").replace(/[&<>"']/g, char => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" })[char]);
  const avatar = url => url || "/assets/icons/avatar-default.svg";
  function readStars() {
    try {
      const value = JSON.parse(localStorage.getItem(STAR_KEY) || "[]");
      return new Set(Array.isArray(value) ? value.filter(item => typeof item === "string") : []);
    } catch { return new Set(); }
  }
  function saveStars() {
    try { localStorage.setItem(STAR_KEY, JSON.stringify([...stars])); } catch {}
  }
  const formatDate = value => {
    const date = new Date(Number(value) * 1000);
    return Number.isNaN(date.getTime()) ? "" : new Intl.DateTimeFormat("es", { dateStyle: "medium", timeStyle: "short" }).format(date);
  };
  function card(post) {
    const href = "/perfil/?u=" + encodeURIComponent(post.username);
    const starred = stars.has(post.id);
    return '<article class="text-visor-card' + (starred ? ' is-starred' : '') + '" data-id="' + esc(post.id) + '"><span class="text-visor-star-burst" aria-hidden="true"><i></i></span><header><a class="text-visor-author" href="' + href + '"><img src="' + esc(avatar(post.avatarUrl)) + '" alt=""><span>@' + esc(post.username) + '<small>' + esc(formatDate(post.createdAt)) + '</small></span></a><span class="text-visor-mark" aria-hidden="true">✦</span></header><p>' + esc(post.body) + '</p><footer><a href="' + href + '">Ver perfil ↗</a><button type="button" data-copy="' + esc(location.origin + href + "&post=" + encodeURIComponent(post.id)) + '">Copiar enlace</button></footer></article>';
  }
  function starCard(cardNode) {
    const id = cardNode.dataset.id;
    if (!id) return;
    stars.add(id);
    saveStars();
    cardNode.classList.add("is-starred");
    cardNode.classList.remove("star-pop");
    void cardNode.offsetWidth;
    cardNode.classList.add("star-pop");
    window.clearTimeout(cardNode._starAnimationTimer);
    cardNode._starAnimationTimer = window.setTimeout(() => {
      cardNode.classList.remove("star-pop");
    }, 900);
    if (navigator.vibrate) try { navigator.vibrate(10); } catch {}
  }
  function bindDoubleTap() {
    feed.querySelectorAll(".text-visor-card").forEach(cardNode => {
      let lastTap = 0, lastX = 0, lastY = 0;
      cardNode.addEventListener("pointerup", event => {
        if (event.target.closest("a,button")) return;
        const now = Date.now();
        if (now - lastTap < 330 && Math.hypot(event.clientX - lastX, event.clientY - lastY) < 64) {
          lastTap = 0;
          starCard(cardNode);
        } else {
          lastTap = now;
          lastX = event.clientX;
          lastY = event.clientY;
        }
      });
    });
  }
  function bindCopy() {
    feed.querySelectorAll("[data-copy]").forEach(button => button.addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(button.dataset.copy); button.textContent = "Enlace copiado"; }
      catch { button.textContent = button.dataset.copy; }
    }));
  }
  async function load() {
    refresh.disabled = true;
    refresh.textContent = "Buscando…";
    feed.innerHTML = '<p class="text-visor-loading">Buscando palabras…</p>';
    empty.hidden = true;
    try {
      const response = await fetch("/api/text-visor", { credentials: "same-origin", cache: "no-store" });
      const data = await response.json();
      if (!response.ok || !Array.isArray(data.posts)) throw new Error(data.error || "No se pudieron cargar los textos.");
      feed.innerHTML = data.posts.map(card).join("");
      count.textContent = data.posts.length ? data.posts.length + " textos" : "";
      empty.hidden = data.posts.length > 0;
      bindCopy();
      bindDoubleTap();
    } catch (error) {
      feed.innerHTML = "";
      empty.hidden = false;
      empty.textContent = error.message || "No se pudieron cargar los textos.";
    } finally {
      refresh.disabled = false;
      refresh.innerHTML = 'Descubrir otros textos <span aria-hidden="true">↻</span>';
    }
  }
  refresh.addEventListener("click", load);
  load();
})();
