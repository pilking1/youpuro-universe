(() => {
  "use strict";
  const feed = document.getElementById("text-visor-feed");
  const empty = document.getElementById("text-visor-empty");
  const count = document.getElementById("text-visor-count");
  const refresh = document.getElementById("text-visor-refresh");
  const esc = value => String(value ?? "").replace(/[&<>"']/g, char => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" })[char]);
  const avatar = url => url || "/assets/icons/avatar-default.svg";
  const formatDate = value => {
    const date = new Date(Number(value) * 1000);
    return Number.isNaN(date.getTime()) ? "" : new Intl.DateTimeFormat("es", { dateStyle: "medium", timeStyle: "short" }).format(date);
  };
  function card(post) {
    const href = "/perfil/?u=" + encodeURIComponent(post.username);
    return '<article class="text-visor-card"><header><a class="text-visor-author" href="' + href + '"><img src="' + esc(avatar(post.avatarUrl)) + '" alt=""><span>@' + esc(post.username) + '<small>' + esc(formatDate(post.createdAt)) + '</small></span></a><span class="text-visor-mark" aria-hidden="true">✦</span></header><p>' + esc(post.body) + '</p><footer><a href="' + href + '">Ver perfil ↗</a><button type="button" data-copy="' + esc(location.origin + href + "&post=" + encodeURIComponent(post.id)) + '">Copiar enlace</button></footer></article>';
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
