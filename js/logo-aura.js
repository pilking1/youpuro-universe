/* Efecto de aura cromática para el logotipo principal. */
(() => {
  const bindLogoAura = () => {
    document.querySelectorAll(".topbar-brand").forEach((logo) => {
      if (logo.dataset.auraReady === "true") return;
      logo.dataset.auraReady = "true";
      logo.addEventListener("click", (event) => {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        if (logo.classList.contains("is-aura")) return;
        const destination = logo.href;
        logo.classList.remove("is-aura");
        void logo.offsetWidth;
        logo.classList.add("is-aura");
        window.setTimeout(() => {
          logo.classList.remove("is-aura");
          if (destination) window.location.href = destination;
        }, 1250);
      });
      logo.addEventListener("animationend", () => logo.classList.remove("is-aura"));
    });
  };
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bindLogoAura, { once: true });
  } else {
    bindLogoAura();
  }
})();