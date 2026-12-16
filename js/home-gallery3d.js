(() => {
  'use strict';

  const stage = document.getElementById('home-3d-stage');
  if (!stage) return;

  const count = document.getElementById('home-3d-count');
  const position = document.getElementById('home-3d-position');
  const preview = document.getElementById('gallery-preview');

  let cards = [];
  let rendered = [];
  let current = 0;
  let autoTimer = null;
  let pointerStartX = null;
  let pointerStartY = null;
  let suppressClick = false;
  let wrapIndex = -1;
  let wrapDirection = 0;

  const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[char]));

  function scheduleAutoAdvance() {
    clearTimeout(autoTimer);
    if (cards.length < 2 || document.hidden) return;
    autoTimer = setTimeout(() => move(1), 3000);
  }

  function collect() {
    const nextCards = Array.from(preview.querySelectorAll('.wallpaper-card'))
      .filter(card => card.querySelector('.artwork img'));
    const changed = nextCards.length !== cards.length ||
      nextCards.some((card, index) => card !== cards[index]);
    cards = nextCards;
    current = cards.length ? current % cards.length : 0;
    if (changed) buildCards();
    render();
    scheduleAutoAdvance();
  }

  function buildCards() {
    rendered = cards.map(source => {
      const image = source.querySelector('.artwork img');
      const opener = source.querySelector('[data-open]');
      const title = source.querySelector('.card-meta strong')?.textContent || 'Fondo YouPuro';
      const character = source.querySelector('.card-meta small')?.textContent || 'YouPuro Universe';
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'home-3d-card is-hidden';
      button.setAttribute('aria-label', 'Ver ' + title);
      button.dataset.open = opener?.dataset.open || '';
      button.innerHTML = '<img alt=""><span></span>';
      button.querySelector('img').src = image.currentSrc || image.src;
      button.querySelector('img').alt = title;
      button.querySelector('span').innerHTML = escapeHTML(character) + '<b>' + escapeHTML(title) + '</b>';
      return button;
    });
    stage.replaceChildren(...rendered);
  }

  function render() {
    if (!cards.length) {
      stage.innerHTML = "<p class='home-3d-empty'>No hay imágenes para mostrar.</p>";
      count.textContent = 'Colección vacía';
      position.textContent = '00 / 00';
      return;
    }

    rendered.forEach((button, index) => {
      let offset = (index - current + cards.length) % cards.length;
      if (offset > cards.length / 2) offset -= cards.length;
      const visible = Math.abs(offset) <= 2;
      const cls = !visible ? 'is-hidden' : offset === 0 ? 'is-center' :
        offset < 0 ? 'is-left-' + Math.abs(offset) : 'is-right-' + offset;
      button.className = 'home-3d-card ' + cls + (index === wrapIndex ? (wrapDirection > 0 ? ' is-wrap-next' : wrapDirection < 0 ? ' is-wrap-prev' : '') + (cards.length > 5 ? ' is-wrap-from-outside' : '') : '');
      button.tabIndex = visible ? 0 : -1;
      button.setAttribute('aria-hidden', visible ? 'false' : 'true');
    });

    count.textContent = cards.length + (cards.length === 1 ? ' imagen' : ' imágenes');
    position.textContent = String(current + 1).padStart(2, '0') + ' / ' + String(cards.length).padStart(2, '0');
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
    if (wrapIndex !== -1) {
      const animatedIndex = wrapIndex;
      setTimeout(() => {
        if (wrapIndex === animatedIndex) {
          wrapIndex = -1;
          wrapDirection = 0;
          render();
        }
      }, 760);
    }
    scheduleAutoAdvance();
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
    const deltaX = event.clientX - pointerStartX;
    const deltaY = event.clientY - pointerStartY;
    pointerStartX = null;
    pointerStartY = null;
    if (Math.abs(deltaX) > 38 && Math.abs(deltaX) > Math.abs(deltaY) * 1.15) {
      suppressClick = true;
      move(deltaX < 0 ? 1 : -1);
      setTimeout(() => { suppressClick = false; }, 350);
    } else scheduleAutoAdvance();
  }, { passive: true });

  stage.addEventListener('pointercancel', () => {
    pointerStartX = null;
    pointerStartY = null;
    scheduleAutoAdvance();
  }, { passive: true });

  stage.addEventListener('click', event => {
    if (!suppressClick) return;
    event.preventDefault();
    event.stopPropagation();
    suppressClick = false;
  }, true);

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) clearTimeout(autoTimer);
    else scheduleAutoAdvance();
  });

  const observer = new MutationObserver(collect);
  observer.observe(preview, { childList: true, subtree: true });
  collect();
})();