// YouPuro Universe — script de incrustación de posts en sitios web externos.
// Inclúyelo UNA vez en tu página junto a los <iframe class="youpuro-embed-post">
// generados desde el menú ≡ → “Embed this post”. Escucha el aviso de alto del
// iframe (postMessage) y ajusta cada marco a su contenido, sin scroll interno.
(() => {
  "use strict";
  const ORIGIN = "https://youpuro-universe.pages.dev";
  window.addEventListener("message", event => {
    if (event.origin !== ORIGIN) return;
    const data = event.data;
    if (!data || data.type !== "youpuro-embed-height") return;
    const height = Number(data.height);
    if (!Number.isFinite(height) || height < 80 || height > 8000) return;
    const frame = event.source && document.querySelectorAll("iframe.youpuro-embed-post");
    if (!frame) return;
    frame.forEach(el => {
      if (el.contentWindow === event.source) el.style.height = height + "px";
    });
  });
})();
