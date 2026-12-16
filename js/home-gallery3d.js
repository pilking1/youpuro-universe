(() => {
  'use strict';
  const stage = document.getElementById('home-3d-stage');
  if (!stage) return;
  const count = document.getElementById('home-3d-count');
  const position = document.getElementById('home-3d-position');
  const preview = document.getElementById('gallery-preview');
  let cards = [];
  let current = 0;
  const escapeHTML = value => String(value ?? '').replace(/[&<>\"']/g, char => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '\"':'&quot;', \"'\":'&#39;' }[char]));
  function collect() {
    cards = Array.from(preview.querySelectorAll('.wallpaper-card')).filter(card => card.querySelector('.artwork img'));
    current = cards.length ? current % cards.length : 0;
    render();
  }
  function render() {
    if (!cards.length) {
      stage.innerHTML = "<p class='home-3d-empty'>No hay imágenes para mostrar.</p>";
      count.textContent = 'Colección vacía';
      position.textContent = '00 / 00';
      return;
    }
    const offsets = cards.length === 1 ? [0] : cards.length === 2 ? [-1, 1] : cards.length === 3 ? [-1, 0, 1] : cards.length === 4 ? [-2, -1, 1, 2] : [-2, -1, 0, 1, 2];
    stage.innerHTML = offsets.map(offset => {
      const index = (current + offset + cards.length) % cards.length;
      const source = cards[index];
      const image = source.querySelector('.artwork img');
      const opener = source.querySelector('[data-open]');
      const title = source.querySelector('.card-meta strong')?.textContent || 'Fondo YouPuro';
      const character = source.querySelector('.card-meta small')?.textContent || 'YouPuro Universe';
      const cls = offset === 0 ? 'is-center' : offset < 0 ? 'is-left-' + Math.abs(offset) : 'is-right-' + offset;
      return `<button type='button' class='home-3d-card ${cls}' data-open='${escapeHTML(opener.dataset.open)}' aria-label='Ver ${escapeHTML(title)}'>` +
        `<img src='${escapeHTML(image.currentSrc || image.src)}' alt='${escapeHTML(title)}' loading='lazy' decoding='async'>` +
        `<span>${escapeHTML(character)}<b>${escapeHTML(title)}</b></span></button>`;
    }).join('');
    count.textContent = cards.length + (cards.length === 1 ? ' imagen' : ' imágenes');
    position.textContent = String(current + 1).padStart(2, '0') + ' / ' + String(cards.length).padStart(2, '0');
  }
  function move(step) { if (!cards.length) return; current = (current + step + cards.length) % cards.length; render(); }
  document.addEventListener('click', event => {
    if (event.target.closest('[data-home-3d-prev]')) move(-1);
    if (event.target.closest('[data-home-3d-next]')) move(1);
  });
  const observer = new MutationObserver(collect);
  observer.observe(preview, { childList: true, subtree: true });
  collect();
})();