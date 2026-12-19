(() => {
  'use strict';

  const stage = document.getElementById('home-3d-stage');
  if (!stage) return;

  const count = document.getElementById('home-3d-count');
  const position = document.getElementById('home-3d-position');
  const preview = document.getElementById('gallery-preview');
  const PORTAL_IMAGE = 'https://ik.imagekit.io/4xirynotr/Weilis%20Oficial/Reverso%20de%20la%20carta%203d.png?updatedAt=1797597321143';

  let cards = [];
  let rendered = [];
  let current = 0;
  let autoTimer = null;
  let pointerStartX = null;
  let pointerStartY = null;
  let suppressClick = false;
  let wrapIndex = -1;
  let wrapDirection = 0;
  let turnTimer = null;
  const revealedCards = new Set();

  function turnCurrentCard() {
    clearTimeout(turnTimer);
    const inner = rendered[current]?.querySelector('.home-3d-card-inner');
    if (!inner) return;
    inner.classList.remove('is-revealed', 'is-turning');
    revealedCards.add(current);
    void inner.offsetWidth;
    inner.classList.add('is-turning');
    turnTimer = setTimeout(() => {
      inner.classList.remove('is-turning');
      inner.classList.add('is-revealed');
    }, 1180);
  }

  const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[char]));

  function normalize(items) {
    return (Array.isArray(items) ? items : [])
      .filter(item => item && typeof item.image === 'string' && /^https?:\/\//i.test(item.image))
      .map(item => ({
        id: String(item.id || ''),
        title: item.title || 'Fondo YouPuro',
        character: item.character || 'YouPuro Universe',
        image: item.image
      }));
  }

  function getPreviewItems() {
    return normalize(Array.from(preview?.querySelectorAll('.wallpaper-card') || []).map(card => ({
      id: card.dataset.id,
      title: card.querySelector('.card-meta strong')?.textContent,
      character: card.querySelector('.card-meta small')?.textContent,
      image: card.querySelector('.artwork img')?.dataset.fullSrc || card.querySelector('.artwork img')?.src
    })));
  }

  function scheduleAuto() {
    clearTimeout(autoTimer);
    if (cards.length > 1 && !document.hidden) {
      autoTimer = setTimeout(() => move(1), 3000);
    }
  }

  function buildCards() {
    rendered = cards.map(item => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'home-3d-card is-hidden';
      button.dataset.open = item.id;
      button.setAttribute('aria-label', 'Ver ' + item.title);
      button.innerHTML =
        '<span class="home-3d-card-inner">' +
          '<span class="home-3d-card-face home-3d-card-front">' +
            '<img alt=""><span class="home-3d-caption">' +
              esc(item.character) + '<b>' + esc(item.title) + '</b>' +
            '</span>' +
          '</span>' +
          '<span class="home-3d-card-face home-3d-card-back" aria-hidden="true">' +
            '<img alt="" loading="lazy" decoding="async">' +
            '<span class="home-3d-portal-label">YOUPURO UNIVERSE</span>' +
          '</span>' +
        '</span>';

      const front = button.querySelector('.home-3d-card-front img');
      front.src = item.image;
      front.alt = item.title;
      front.loading = 'eager';
      front.decoding = 'async';

      const back = button.querySelector('.home-3d-card-back img');
      back.src = PORTAL_IMAGE;
      back.onerror = () => {
        back.style.display = 'none';
      };

      return button;
    });

    stage.replaceChildren(...rendered);
  }

  function render() {
    if (!cards.length) {
      stage.innerHTML = "<p class='home-3d-empty'>No hay imágenes para mostrar.</p>";
      if (count) count.textContent = 'Colección vacía';
      if (position) position.textContent = '00 / 00';
      return;
    }

    rendered.forEach((button, index) => {
      let offset = (index - current + cards.length) % cards.length;
      if (offset > cards.length / 2) offset -= cards.length;

      const visible = Math.abs(offset) <= 2;
      const cls = !visible
        ? 'is-hidden'
        : offset === 0
          ? 'is-center'
          : offset < 0
            ? 'is-left-' + Math.abs(offset)
            : 'is-right-' + offset;

      const inner = button.querySelector('.home-3d-card-inner');
      if (inner) {
        inner.classList.remove('is-turning');
        inner.classList.toggle('is-revealed', revealedCards.has(index));
      }
      button.className = 'home-3d-card ' + cls +
        (index === wrapIndex
          ? (wrapDirection > 0 ? ' is-wrap-next' : wrapDirection < 0 ? ' is-wrap-prev' : '') +
            (cards.length > 5 ? ' is-wrap-from-outside' : '')
          : '');

      button.tabIndex = visible ? 0 : -1;
      button.setAttribute('aria-hidden', visible ? 'false' : 'true');
    });

    if (count) count.textContent = cards.length + (cards.length === 1 ? ' imagen' : ' imágenes');
    if (position) {
      position.textContent =
        String(current + 1).padStart(2, '0') + ' / ' +
        String(cards.length).padStart(2, '0');
    }
  }

  function move(step) {
    if (cards.length < 2) return;

    const previous = current;
    current = (current + step + cards.length) % cards.length;
    wrapIndex = -1;
    wrapDirection = 0;

    if (cards.length >= 5 && step > 0) {
      wrapIndex = (previous + 3) % cards.length;
      wrapDirection = 1;
    } else if (cards.length >= 5 && step < 0) {
      wrapIndex = (previous - 3 + cards.length) % cards.length;
      wrapDirection = -1;
    }

    render();

    turnCurrentCard();

    if (wrapIndex !== -1) {
      const index = wrapIndex;
      setTimeout(() => {
        if (wrapIndex === index) {
          wrapIndex = -1;
          wrapDirection = 0;
          render();
        }
      }, 760);
    }

    scheduleAuto();
  }

  function applyCatalog(items) {
    const nextCards = normalize(items);
    if (!nextCards.length) return false;

    // Mezcla aleatoria independiente para el visualizador de inicio.
    for (let index = nextCards.length - 1; index > 0; index--) {
      const randomIndex = Math.floor(Math.random() * (index + 1));
      [nextCards[index], nextCards[randomIndex]] = [nextCards[randomIndex], nextCards[index]];
    }

    cards = nextCards;
    current = Math.floor(Math.random() * cards.length);
    revealedCards.clear();
    buildCards();
    render();
    scheduleAuto();
    return true;
  }

  // Mostrar una colección inmediatamente: la portada no debe depender de que
  // la petición de red termine para dibujar las primeras tarjetas.
  const localCatalog = normalize(window.FALLBACK_CATALOG?.wallpapers);
  applyCatalog(localCatalog.length ? localCatalog : getPreviewItems());

  // Apertura: la tarjeta central enseña primero la portada del universo
  // y gira hacia adelante para revelar la primera imagen de la colección.
  if (cards.length) {
    requestAnimationFrame(turnCurrentCard);
  }

  if (!cards.length) {
    stage.innerHTML = "<p class='home-3d-empty'>Cargando colección…</p>";
    if (count) count.textContent = 'Preparando galería';
  }

  function imageKitItems(files) {
    const rules = [
      ["weilis", /(?:^|[^a-z])weilis[a-z0-9]*(?:[^a-z]|$)/ii, "Weilis"],
      ["pyrapuro", /(?:^|[^a-z])pyrapuro[a-z0-9]*(?:[^a-z]|$)/ii, "Pyrapuro"],
      ["pexvell", /(?:^|[^a-z])pexvell[a-z0-9]*(?:[^a-z]|$)/ii, "Pexvell"],
      ["interguene", /(?:^|[^a-z])interguene[a-z0-9]*(?:[^a-z]|$)/ii, "Interguene"],
      ["embajador", /(?:^|[^a-z])(?:embajador|gueneponense)[a-z0-9]*(?:[^a-z]|$)/i, "Embajador del Multiverso"],
      ["zeltraunia", /(?:^|[^a-z])zeltraunia[a-z0-9]*(?:[^a-z]|$)/ii, "Zeltraunia Eztélion 7"]
    ];
    return (Array.isArray(files) ? files : []).flatMap(file => {
      if (!file || !file.fileId || !file.url || !/^https:\/\//i.test(file.url)) return [];
      const name = String(file.name || "").trim();
      if (!/\.(jpe?g|png|webp|avif|gif)$/i.test(name)) return [];
      const tags = Array.isArray(file.tags) ? file.tags.join(" ") : "";
      const searchable = (name + " " + tags).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
      const match = rules.find(([, pattern]) => pattern.test(searchable));
      if (!match) return [];
      return [{
        id: "imagekit-" + String(file.fileId).replace(/[^a-z0-9_-]/gi, ""),
        title: name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim(),
        character: match[2],
        image: file.url
      }];
    });
  }

  async function refreshCatalog() {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);

    try {
      const response = await fetch('/api/imagekit', {
        cache: 'no-store',
        signal: controller.signal
      });
      if (!response.ok) throw new Error('ImageKit HTTP ' + response.status);
      const data = await response.json();
      const items = imageKitItems(data.files);
      if (items.length) {
        applyCatalog(items);
      } else {
        console.warn('YouPuro 3D: ImageKit respondió, pero no hay imágenes clasificadas.');
      }
    } catch (error) {
      console.warn('YouPuro 3D: no se pudo cargar la colección desde ImageKit.', error);
    } finally {
      clearTimeout(timeout);
      if (cards.length) scheduleAuto();
    }
  }

  document.addEventListener('click', event => {
    if (event.target.closest('[data-home-3d-prev]')) move(-1);
    if (event.target.closest('[data-home-3d-next]')) move(1);
  });

  stage.addEventListener('pointerdown', event => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    pointerStartX = event.clientX;
    pointerStartY = event.clientY;
    clearTimeout(autoTimer);
  }, { passive: true });

  stage.addEventListener('pointerup', event => {
    if (pointerStartX === null || pointerStartY === null) return;

    const dx = event.clientX - pointerStartX;
    const dy = event.clientY - pointerStartY;
    pointerStartX = null;
    pointerStartY = null;

    if (Math.abs(dx) > 38 && Math.abs(dx) > Math.abs(dy) * 1.15) {
      suppressClick = true;
      move(dx < 0 ? 1 : -1);
      setTimeout(() => { suppressClick = false; }, 350);
    } else {
      scheduleAuto();
    }
  }, { passive: true });

  stage.addEventListener('pointercancel', () => {
    pointerStartX = null;
    pointerStartY = null;
    scheduleAuto();
  }, { passive: true });

  stage.addEventListener('click', event => {
    if (!suppressClick) return;
    event.preventDefault();
    event.stopPropagation();
    suppressClick = false;
  }, true);

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) clearTimeout(autoTimer);
    else scheduleAuto();
  });

  refreshCatalog();
})();
