(() => {
  "use strict";

  const button = document.getElementById("yu-capture-button");
  const status = document.getElementById("yu-capture-status");
  if (!button || !status) return;

  const originalLabel = button.textContent || "Guardar como imagen";
  const params = new URLSearchParams(location.search);
  const postId = params.get("post") || "";
  const frame = document.querySelector(".yu-capture-frame");
  const card = document.querySelector(".yu-embed-post");
  const editOpen = document.querySelector("[data-yu-edit-open]");
  const editForm = document.querySelector("[data-yu-edit-form]");
  const editCancel = document.querySelector("[data-yu-edit-cancel]");
  const deleteButton = document.querySelector("[data-yu-delete]");
  const textArea = editForm?.querySelector("textarea");

  document.querySelectorAll("[data-yu-frame]").forEach(choice => choice.addEventListener("click", () => {
    if (!frame) return;
    const value = choice.dataset.yuFrame;
    frame.classList.remove("yu-frame-none", "yu-frame-purple", "yu-frame-gold");
    frame.classList.add("yu-frame-" + value);
    document.querySelectorAll("[data-yu-frame]").forEach(item => item.setAttribute("aria-pressed", String(item === choice)));
  }));
  editOpen?.addEventListener("click", () => {
    if (!card || !textArea || !editForm) return;
    textArea.value = card.querySelector(".yu-embed-body")?.textContent || "";
    editForm.hidden = false; textArea.focus();
  });
  editCancel?.addEventListener("click", () => { if (editForm) editForm.hidden = true; });

  editForm?.addEventListener("submit", async event => {
    event.preventDefault();
    const text = textArea?.value.trim() || "";
    if (!text || [...text].length > 1200) { status.textContent = "El texto debe tener entre 1 y 1200 caracteres."; return; }
    const save = editForm.querySelector('button[type="submit"]');
    save.disabled = true;
    try {
      const targetUsername = editForm.dataset.targetUsername || "";
      const response = await fetch("/api/profile", {
        method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "edit-post", post: postId, text, ...(targetUsername ? { targetUsername } : {}) })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.message || "No se pudo editar la publicación.");
      const body = card.querySelector(".yu-embed-body");
      if (body) body.textContent = data.post.body;
      editForm.hidden = true; status.textContent = "Publicación actualizada. Ya puedes guardar la imagen.";
    } catch (error) { status.textContent = error.message || "No se pudo editar la publicación."; }
    finally { save.disabled = false; }
  });

  deleteButton?.addEventListener("click", async () => {
    if (!confirm("¿Eliminar esta publicación? Esta acción no se puede deshacer.")) return;
    deleteButton.disabled = true;
    try {
      const targetUsername = editForm?.dataset.targetUsername || "";
      const query = "?id=" + encodeURIComponent(postId) + (targetUsername ? "&u=" + encodeURIComponent(targetUsername) : "");
      const response = await fetch("/api/profile" + query, { method: "DELETE", credentials: "same-origin" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.message || "No se pudo eliminar la publicación.");
      if (card) card.replaceChildren(Object.assign(document.createElement("p"), { textContent: "Esta publicación fue eliminada." }));
      status.textContent = "Publicación eliminada.";
      if (editOpen) editOpen.disabled = true;
      deleteButton.disabled = true;
    } catch (error) { status.textContent = error.message || "No se pudo eliminar la publicación."; deleteButton.disabled = false; }
  });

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
      await Promise.all(Array.from(card.querySelectorAll("img")).map((img) => {
        if (img.complete) return Promise.resolve();
        return new Promise((resolve) => {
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

      const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
      if (!blob) throw new Error("No se pudo crear el archivo PNG.");

      const safe = (value) => String(value || "").replace(/[^a-z0-9_-]/gi, "-").slice(0, 60) || "publicacion";
      const filename = "YouPuro-" + safe(params.get("u")) + "-" + safe(params.get("post")) + ".png";
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 2000);

      status.textContent = "Imagen generada. Revisa tus descargas o la carpeta de archivos.";
    } catch (error) {
      console.error("YouPuro image capture failed:", error);
      status.textContent = "No se pudo generar la imagen. Inténtalo de nuevo.";
    } finally {
      button.disabled = false;
      button.textContent = originalLabel;
    }
  });
})();
