(() => {
  'use strict';

  const cards = [...document.querySelectorAll('.home-visor-cards .visor-option')];
  if (!cards.length) return;

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  cards.forEach((card, index) => card.style.setProperty('--card-delay', `${index * 90}ms`));

  if (reduceMotion || !('IntersectionObserver' in window)) {
    cards.forEach(card => card.classList.add('is-visible'));
    return;
  }

  const observer = new IntersectionObserver(entries => {
    entries.forEach(entry => {
      if (!entry.isIntersecting) return;
      entry.target.classList.add('is-visible');
      observer.unobserve(entry.target);
    });
  }, { threshold: 0.16, rootMargin: '0px 0px -7% 0px' });

  cards.forEach(card => observer.observe(card));
})();
