// YouPuro Universe — modo captura del embed (/embed/post?capture=1).
// Solo permite elegir marco decorativo y guardar la publicación como PNG.
// No edita ni elimina publicaciones y no escribe reacciones: los conteos
// ya vienen renderizados desde Turso/D1 según el entorno.
(() => {
  "use strict";

  const button = document.getElementById("yu-capture-button");
  const status = document.getElementById("yu-capture-status");
  if (!button || !status) return;

  const params = new URLSearchParams(location.search);
  const frame = document.querySelector(".yu-capture-frame");

  document.querySelectorAll("[data-yu-frame]").forEach(choice => choice.addEventListener("click", () => {
    if (!frame) return;
    frame.classList.remove("yu-frame-none", "yu-frame-purple", "yu-frame-gold");
    frame.classList.add("yu-frame-" + choice.dataset.yuFrame);
    document.querySelectorAll("[data-yu-frame]").forEach(item => item.setAttribute("aria-pressed", String(item === choice)));
  }));

  button.addEventListener("click", async () => {
    const captureTarget = document.querySelector(".yu-capture-frame");
    const card = document.querySelector(".yu-embed-post");
    if (!card || !captureTarget) {
      status.textContent = "La publicación no está disponible para capturar.";
      return;
    }
    if (typeof window.html2canvas !== "function") {
      status.textContent = "No se pudo cargar el generador de imagen. Comprueba tu conexión e inténtalo de nuevo.";
      return;
    }

    button.disabled = true;
    button.textContent = "Preparando imagen…";
    status.textContent = "Generando la publicación completa…";

    try {
      if (document.fonts && document.fonts.ready) await document.fonts.ready;
      await Promise.all(Array.from(card.querySelectorAll("img")).map(img => {
        if (img.complete) return Promise.resolve();
        return new Promise(resolve => {
          img.addEventListener("load", resolve, { once: true });
          img.addEventListener("error", resolve, { once: true });
        });
      }));

      const bounds = captureTarget.getBoundingClientRect();
      const canvas = await window.html2canvas(captureTarget, {
        backgroundColor: getComputedStyle(card).backgroundColor,
        scale: Math.min(3, Math.max(2, window.devicePixelRatio || 1)),
        useCORS: true,
        allowTaint: false,
        logging: false,
        width: Math.ceil(bounds.width),
        height: Math.ceil(captureTarget.scrollHeight),
        windowWidth: Math.max(document.documentElement.clientWidth, Math.ceil(bounds.width))
      });

      const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/png"));
      if (!blob) throw new Error("No se pudo crear el archivo PNG.");

      const safe = value => String(value || "").replace(/[^a-z0-9_-]/gi, "-").slice(0, 60) || "publicacion";
      const filename = "YouPuro-" + safe(params.get("u")) + "-" + safe(params.get("post")) + ".png";
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 2000);
      status.textContent = "Imagen guardada.";
    } catch {
      status.textContent = "No se pudo generar la imagen. Inténtalo de nuevo.";
    } finally {
      button.disabled = false;
      button.textContent = "Guardar como imagen";
    }
  });
})();
