(() => {
  'use strict';
  const gallery = document.getElementById('gallery');
  const stage = document.getElementById('cylinder-3d-stage');
  if (!gallery || !stage) return;
  const count = document.getElementById('cylinder-3d-count');
  const position = document.getElementById('cylinder-3d-position');
  let items = [];
  let cards = [];
  let active = 0;
  let rotation = 0;
  let startX = null;
  let autoTimer = null;
  let resizeTimer = null;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, char => ({
    '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
  }[char]));

  function collect() {
    const next = Array.from(gallery.querySelectorAll('.wallpaper-card')).map(card => {
      const image = card.querySelector('.artwork img');
      if (!image) return null;
      return {
        id: card.dataset.id || '',
        src: image.currentSrc || image.src,
        alt: image.alt || 'Fondo YouPuro',
        title: card.querySelector('.card-meta strong')?.textContent || 'Fondo YouPuro',
        character: card.querySelector('.card-meta small')?.textContent || 'YouPuro Universe'
      };
    }).filter(Boolean);
    const signature = next.map(item => item.id + '|' + item.src).join('||');
    if (signature === items.map(item => item.id + '|' + item.src).join('||')) return;
    items = next;
    active = Math.min(active, Math.max(0, items.length - 1));
    build();
    render(false);
  }

  function build() {
    cards = items.map(item => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'cylinder-3d-card';
      button.dataset.open = item.id;
      button.setAttribute('aria-label', 'Abrir ' + item.title);
      button.innerHTML = '<img loading="lazy" decoding="async" alt=""><span></span>';
      button.querySelector('img').src = item.src;
      button.querySelector('img').alt = item.alt;
      button.querySelector('span').innerHTML = escapeHTML(item.character) + '<b>' + escapeHTML(item.title) + '</b>';
      return button;
    });
    stage.replaceChildren(...cards);
  }

  function render(animate = true) {
    const total = cards.length;
    if (!total) {
      stage.replaceChildren();
      count.textContent = 'No hay imágenes disponibles';
      position.textContent = '00 / 00';
      return;
    }
    const step = 360 / total;
    const width = Math.min(stage.clientWidth || window.innerWidth, 900);
    const cardWidth = Math.max(105, Math.min(190, width * (window.innerWidth <= 620 ? .31 : .16)));
    const radius = Math.max(cardWidth * 1.18, (cardWidth / 2) / Math.tan(Math.PI / total) * 1.08);
    rotation = -active * step;
    cards.forEach((card, index) => {
      const baseAngle = index * step;
      const relativeAngle = baseAngle - active * step;
      card.style.transform = 'rotateY(' + baseAngle + 'deg) translateZ(' + radius + 'px)';
      card.style.zIndex = String(Math.round(100 + Math.cos(relativeAngle * Math.PI / 180) * 100));
      card.classList.toggle('is-front', index === active);
      card.tabIndex = index === active ? 0 : -1;
      card.setAttribute('aria-hidden', index === active ? 'false' : 'true');
      card.style.opacity = total > 1 ? String(.48 + .52 * Math.max(0, Math.cos(relativeAngle * Math.PI / 180))) : '1';
    });
    stage.style.transform = 'translateZ(' + (-radius) + 'px) rotateY(' + (-active * step) + 'deg)';
    stage.style.transition = animate && !reducedMotion ? 'transform .75s cubic-bezier(.2,.75,.2,1)' : 'none';
    count.textContent = total + (total === 1 ? ' imagen' : ' imágenes');
    position.textContent = String(active + 1).padStart(2, '0') + ' / ' + String(total).padStart(2, '0');
  }

  function move(step) {
    if (items.length < 2) return;
    active = (active + step + items.length) % items.length;
    render(true);
    schedule();
  }
  function schedule() {
    clearTimeout(autoTimer);
    if (reducedMotion || document.hidden || items.length < 2) return;
    autoTimer = setTimeout(() => move(1), 4200);
  }

  document.addEventListener('click', event => {
    if (event.target.closest('[data-cylinder-prev]')) move(-1);
    if (event.target.closest('[data-cylinder-next]')) move(1);
  });
  stage.addEventListener('pointerdown', event => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    startX = event.clientX;
    clearTimeout(autoTimer);
  }, {passive:true});
  stage.addEventListener('pointerup', event => {
    if (startX === null) return;
    const delta = event.clientX - startX;
    startX = null;
    if (Math.abs(delta) > 35) move(delta < 0 ? 1 : -1);
    else schedule();
  }, {passive:true});
  stage.addEventListener('pointercancel', () => { startX = null; schedule(); }, {passive:true});
  document.addEventListener('visibilitychange', () => document.hidden ? clearTimeout(autoTimer) : schedule());
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => render(false), 120);
  }, {passive:true});
  new MutationObserver(() => { collect(); schedule(); }).observe(gallery, {childList:true,subtree:true});
  collect();
  schedule();
})();