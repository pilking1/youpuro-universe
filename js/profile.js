(() => {
  "use strict";
  const $ = selector => document.querySelector(selector);
  const params = new URLSearchParams(location.search);
  const requestedUsername = params.get("u");
  const status = $("[data-global-status]");
  let profile = null;
  let posts = [];
  let owner = false;

  function showStatus(message, isError = false) {
    status.textContent = message || "";
    status.classList.toggle("error", isError);
  }
  async function api(url, options = {}) {
    const response = await fetch(url, { credentials:"same-origin", cache:"no-store", ...options });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "No se pudo completar la operación.");
    return data;
  }
  function formatDate(seconds) {
    const date = new Date(Number(seconds) * 1000);
    return new Intl.DateTimeFormat("es", { dateStyle:"medium", timeStyle:"short" }).format(date);
  }
  function renderPosts() {
    const list = $("[data-post-list]");
    list.replaceChildren();
    posts.forEach(post => {
      const article = document.createElement("article");
      article.className = "profile-post";
      const paragraph = document.createElement("p");
      paragraph.textContent = post.body;
      const footer = document.createElement("footer");
      const date = document.createElement("time");
      date.dateTime = new Date(Number(post.created_at) * 1000).toISOString();
      date.textContent = formatDate(post.created_at);
      footer.append(date);
      if (owner) {
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "profile-post-delete";
        remove.textContent = "Eliminar";
        remove.addEventListener("click", () => deletePost(post.id));
        footer.append(remove);
      }
      article.append(paragraph, footer);
      list.append(article);
    });
    $("[data-empty]").hidden = posts.length > 0;
    $("[data-post-count]").textContent = String(posts.length);
  }
  function renderProfile(data) {
    profile = data.profile;
    posts = data.posts || [];
    owner = !!data.viewerIsOwner;
    $("[data-status]").hidden = true;
    $("[data-identity]").hidden = false;
    $("[data-bio-section]").hidden = false;
    $("[data-posts-section]").hidden = false;
    document.title = "@" + profile.username + " | YouPuro Universe";
    $("[data-username]").textContent = "@" + profile.username;
    const avatar = $("[data-avatar]");
    avatar.src = profile.avatarUrl || "/assets/icons/avatar-default.svg";
    avatar.alt = "Foto de perfil de @" + profile.username;
    avatar.addEventListener("error", () => { avatar.src = "/assets/icons/avatar-default.svg"; }, { once:true });
    $("[data-bio]").textContent = profile.bio || (owner ? "Añade una descripción para presentarte." : "Este usuario aún no ha escrito una descripción.");
    $("[data-edit-bio]").hidden = !owner;
    $("[data-post-form]").hidden = !owner;
    $("[data-bio-form]").hidden = true;
    renderPosts();
    if (data.storageReady === false) {
      $("[data-bio-section]").hidden = true;
      $("[data-posts-section]").hidden = true;
      showStatus("La descripción y las publicaciones aún no están disponibles.");
      return;
    }
    if (owner) {
      $("[data-bio-form] textarea").value = profile.bio || "";
      updateCount("[data-bio-count]", $("[data-bio-form] textarea"));
    }
  }
  function updateCount(output, input) { $(output).textContent = String([...input.value].length); }
  const bioInput = $("[data-bio-form] textarea");
  const postInput = $("[data-post-form] textarea");
  bioInput.addEventListener("input", () => updateCount("[data-bio-count]", bioInput));
  postInput.addEventListener("input", () => updateCount("[data-post-count-input]", postInput));
  $("[data-edit-bio]").addEventListener("click", () => {
    $("[data-bio-form]").hidden = false;
    $("[data-edit-bio]").hidden = true;
    bioInput.focus();
  });
  $("[data-bio-form]").addEventListener("submit", async event => {
    event.preventDefault();
    const button = event.currentTarget.querySelector("button[type=submit]");
    button.disabled = true;
    try {
      const result = await api("/api/profile", { method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({ action:"bio", bio:bioInput.value }) });
      profile.bio = result.bio;
      $("[data-bio]").textContent = result.bio || "Añade una descripción para presentarte.";
      $("[data-bio-form]").hidden = true;
      $("[data-edit-bio]").hidden = false;
      showStatus("Descripción guardada.");
    } catch (error) { showStatus(error.message, true); }
    finally { button.disabled = false; }
  });
  $("[data-post-form]").addEventListener("submit", async event => {
    event.preventDefault();
    const button = event.currentTarget.querySelector("button[type=submit]");
    if (!postInput.value.trim()) return;
    button.disabled = true;
    try {
      const result = await api("/api/profile", { method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({ action:"post", text:postInput.value }) });
      posts.unshift(result.post);
      postInput.value = "";
      updateCount("[data-post-count-input]", postInput);
      renderPosts();
      showStatus("Publicación creada.");
    } catch (error) { showStatus(error.message, true); }
    finally { button.disabled = false; }
  });
  async function deletePost(id) {
    if (!confirm("¿Eliminar esta publicación?")) return;
    try {
      await api("/api/profile?id=" + encodeURIComponent(id), { method:"DELETE" });
      posts = posts.filter(post => post.id !== id);
      renderPosts();
      showStatus("Publicación eliminada.");
    } catch (error) { showStatus(error.message, true); }
  }
  async function load() {
    try {
      const query = requestedUsername ? "?u=" + encodeURIComponent(requestedUsername) : "";
      const data = await api("/api/profile" + query);
      renderProfile(data);
    } catch (error) {
      $("[data-status]").textContent = error.message;
      showStatus(error.message, true);
    }
  }
  load();
})();
