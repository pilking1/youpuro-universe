(() => {
  "use strict";
  const $ = (selector, root = document) => root.querySelector(selector);
  const stage = $("#yu3d-stage");
  const ring = $("#yu3d-ring");
  if (!stage || !ring) return;

  let items = [];
  let active = 0;
  let drag = null;
  let suppressClick = false;
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const escapeHTML = value => String(value ?? "").replace(/[&<>"']/g, c => ({
    "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
  })[c]);

  function render(catalog) {
    const pool = Array.isArray(catalog?.wallpapers)
      ? catalog.wallpapers.filter(item => item && item.image && typeof item.image === "string")
      : [];
    if (!pool.length) {
      ring.innerHTML = "";
      $("#yu3d-count").textContent = "0 fondos";
      $("#yu3d-empty")?.classList.remove("hidden");
      return;
    }
    const shuffled = [...pool];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    items = shuffled.slice(0, Math.min(9, shuffled.length));
    active = 0;
    $("#yu3d-count").textContent = pool.length + (pool.length === 1 ? " fondo disponible" : " fondos disponibles");
    $("#yu3d-empty")?.classList.add("hidden");
    const angle = 360 / items.length;
    ring.innerHTML = items.map((item, index) => {
      const title = escapeHTML(item.title || "Fondo YouPuro");
      const character = escapeHTML(catalog.characters?.find(c => c.id === item.character)?.name || item.character || "YouPuro Universe");
      const src = escapeHTML(item.thumbnail || item.image);
      return '<button class="yu3d-card" type="button" data-yu3d-index="' + index +
        '" aria-label="Abrir ' + title + '" style="transform:rotateY(' + (index * angle) +
        'deg) translateZ(var(--yu3d-depth, 210px))"><img src="' + src +
        '" alt="' + title + '" loading="' + (index < 5 ? "eager" : "lazy") +
        '" decoding="async"><span class="yu3d-card-info"><strong>' + title +
        '</strong><small>' + character + '</small></span></button>';
    }).join("");
    update();
  }

  function update() {
    if (!items.length) return;
    const angle = 360 / items.length;
    ring.style.transform = "rotateY(" + (-active * angle) + "deg)";
    ring.querySelectorAll(".yu3d-card").forEach((card, index) => {
      const raw = Math.abs(index - active);
      const distance = Math.min(raw, items.length - raw);
      const visible = distance <= 2;
      card.classList.toggle("is-front", index === active);
      card.setAttribute("aria-hidden", String(!visible));
      card.tabIndex = visible ? 0 : -1;
      card.inert = !visible;
    });
  }

  function move(delta) {
    if (!items.length) return;
    active = (active + delta + items.length) % items.length;
    update();
  }

  function shuffle() {
    if (!items.length) return;
    const previous = active;
    let next = Math.floor(Math.random() * items.length);
    if (items.length > 1 && next === previous) next = (next + 1) % items.length;
    active = next;
    update();
  }

  $("#yu3d-prev")?.addEventListener("click", () => move(-1));
  $("#yu3d-next")?.addEventListener("click", () => move(1));
  $("#yu3d-shuffle")?.addEventListener("click", shuffle);

  stage.addEventListener("pointerdown", event => {
    if (event.button > 0 || event.target.closest("button")) return;
    drag = { id:event.pointerId, x:event.clientX, y:event.clientY, moved:false };
  });
  stage.addEventListener("pointermove", event => {
    if (!drag || event.pointerId !== drag.id) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.15) {
      drag.moved = true;
      stage.classList.add("is-dragging");
      try { stage.setPointerCapture(event.pointerId); } catch {}
    }
  });
  const release = event => {
    if (!drag || event.pointerId !== drag.id) return;
    const current = drag;
    drag = null;
    stage.classList.remove("is-dragging");
    if (current.moved) {
      const dx = event.clientX - current.x;
      if (Math.abs(dx) > 28) move(dx < 0 ? 1 : -1);
      suppressClick = true;
      window.setTimeout(() => { suppressClick = false; }, 250);
    }
  };
  stage.addEventListener("pointerup", release);
  stage.addEventListener("pointercancel", () => { drag = null; stage.classList.remove("is-dragging"); });
  stage.addEventListener("lostpointercapture", () => { drag = null; stage.classList.remove("is-dragging"); });
  stage.addEventListener("keydown", event => {
    if (event.key === "ArrowRight") { event.preventDefault(); move(1); }
    if (event.key === "ArrowLeft") { event.preventDefault(); move(-1); }
  });
  ring.addEventListener("click", event => {
    if (suppressClick) { event.preventDefault(); event.stopPropagation(); return; }
    const card = event.target.closest("[data-yu3d-index]");
    if (!card) return;
    const index = Number(card.dataset.yu3dIndex);
    if (index !== active) {
      active = index;
      update();
      return;
    }
    const item = items[index];
    if (item?.id) {
      document.dispatchEvent(new CustomEvent("yu:open-wallpaper", { detail: { id:item.id } }));
      const fallback = document.querySelector('[data-open="' + CSS.escape(item.id) + '"]');
      if (fallback) fallback.click();
    }
  });

  window.addEventListener("yu:catalog-ready", event => render(event.detail?.catalog));
  if (window.YU_CATALOG) render(window.YU_CATALOG);
  if (reducedMotion) ring.style.transition = "none";
})();