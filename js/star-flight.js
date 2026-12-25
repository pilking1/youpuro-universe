// Estrella que viaja desde el doble toque hasta el botón de SU publicación.
// Va fuera de la tarjeta, así que no cambia su flujo ni su altura.
(() => {
  "use strict";
  const flying = new WeakSet();
  const reduced = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;

  function pulse(target) {
    if (reduced() || !target?.animate) return;
    target.animate([{ transform: "scale(1)" }, { transform: "scale(1.6)" }, { transform: "scale(1)" }], { duration: 320, easing: "ease-out" });
  }

  function fly(card, target, point) {
    if (!card || !target?.animate || flying.has(card) || reduced()) return;
    const box = card.getBoundingClientRect(), end = target.getBoundingClientRect();
    // Sin coordenadas (teclado) sale del centro de la tarjeta.
    const x = point?.x ?? box.left + box.width / 2, y = point?.y ?? box.top + box.height / 2;
    const dx = end.left + end.width / 2 - x, dy = end.top + end.height / 2 - y;
    const star = document.createElement("span");
    star.className = "yu-star-flight";
    star.setAttribute("aria-hidden", "true");
    star.textContent = "★";
    star.style.cssText = "position:absolute;width:28px;height:28px;margin:0;display:grid;place-items:center;font:28px/1 sans-serif;color:#e2b8ff;text-shadow:0 0 12px #8b5cf6;pointer-events:none;z-index:2147483000";
    // Coordenadas de documento: la estrella sigue a la tarjeta si se hace scroll.
    star.style.left = x + window.scrollX - 14 + "px";
    star.style.top = y + window.scrollY - 14 + "px";
    document.documentElement.append(star);
    flying.add(card);
    const done = () => { star.remove(); flying.delete(card); };
    star.animate([
      { opacity: 0, transform: "translate(0,0) scale(.6)" },
      { opacity: 1, transform: `translate(${dx * .1}px,${dy * .1 - 14}px) scale(1.3)`, offset: .25 },
      { opacity: .9, transform: `translate(${dx}px,${dy}px) scale(.5)` }
    ], { duration: 650, easing: "cubic-bezier(.45,0,.2,1)", fill: "forwards" })
      .finished.then(() => { done(); pulse(target); }, done);
  }

  window.YuStarFlight = { fly, pulse };
})();
