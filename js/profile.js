(() => {
  "use strict";
  const $ = name => document.querySelector(`[data-${name}]`);
  const username = new URLSearchParams(location.search).get("u");
  const bioInput = document.getElementById("bio"), postInput = document.getElementById("post");
  let profile, posts = [], owner = false, cursor = null, total = 0, run = 0;

  const say = (text, error = false) => { $("status").textContent = text; $("status").classList.toggle("error", error); };
  async function api(url, options) {
    const response = await fetch(url, { credentials: "same-origin", cache: "no-store", ...options });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw Object.assign(new Error(data.error || "No se pudo completar la operación."), { status: response.status });
    return data;
  }
  const send = body => api("/api/profile", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const address = before => {
    const query = new URLSearchParams();
    if (username) query.set("u", username);
    if (before) query.set("before", before);
    return "/api/profile?" + query;
  };
  const count = () => {
    $("bio-count").textContent = [...bioInput.value].length + "/240";
    $("post-count").textContent = [...postInput.value].length + "/1200";
  };
  const showBio = () => {
    $("bio").textContent = profile.bio || (owner ? "Añade una descripción para presentarte." : "Sin descripción todavía.");
    $("bio").hidden = false; $("bio-form").hidden = true; $("edit-bio").hidden = !owner;
  };
  function renderPosts() {
    $("list").replaceChildren(...posts.map(post => {
      const article = document.createElement("article"), header = document.createElement("header");
      const time = document.createElement("time"), text = document.createElement("p");
      const date = new Date(Number(post.created_at) * 1000);
      article.className = "profile-post";
      time.dateTime = date.toISOString();
      time.textContent = new Intl.DateTimeFormat("es", { dateStyle: "long", timeStyle: "short" }).format(date);
      text.textContent = post.body;
      header.append(time);
      if (owner) {
        const remove = document.createElement("button");
        remove.type = "button"; remove.textContent = "Eliminar";
        remove.addEventListener("click", () => act(remove, async () => {
          if (!confirm("¿Eliminar esta publicación?")) return;
          await api("/api/profile?id=" + encodeURIComponent(post.id), { method: "DELETE" });
          posts = posts.filter(item => item.id !== post.id); total--; renderPosts(); say("Publicación eliminada.");
        }));
        header.append(remove);
      }
      article.append(header, text);
      return article;
    }));
    $("total").textContent = total || "";
    $("empty").hidden = posts.length > 0;
    $("empty").textContent = owner ? "Tu primera publicación aparecerá aquí." : "Aún no hay publicaciones.";
    $("more").hidden = !cursor;
  }
  async function act(button, task) {
    button.disabled = true; say("");
    try { await task(); } catch (error) { say(error.message, true); }
    finally { button.disabled = false; }
  }
  async function load() {
    const current = ++run;
    $("card").hidden = $("posts").hidden = $("retry").hidden = $("login").hidden = true;
    $("state").hidden = false; $("state-text").textContent = "Cargando perfil…"; say("");
    try {
      const data = await api(address());
      if (current !== run) return;
      ({ profile, posts } = data);
      owner = data.viewerIsOwner; cursor = data.nextCursor; total = data.total || 0;
      $("state").hidden = true; $("card").hidden = false;
      document.title = `@${profile.username} | YouPuro Universe`;
      $("username").textContent = "@" + profile.username;
      $("avatar").onerror = () => { $("avatar").onerror = null; $("avatar").src = "/assets/icons/avatar-default.svg"; };
      $("avatar").src = profile.avatarUrl || "/assets/icons/avatar-default.svg";
      $("avatar").alt = "Foto de perfil de @" + profile.username;
      showBio();
      if (data.storageReady === false) {
        $("bio").hidden = true; $("edit-bio").hidden = true;
        return say("La descripción y las publicaciones aún no están disponibles.");
      }
      $("posts").hidden = false; $("post-form").hidden = !owner;
      renderPosts(); count();
    } catch (error) {
      if (current !== run) return;
      $("state-text").textContent = error.message;
      $("login").hidden = error.status !== 401;
      $("retry").hidden = error.status === 401 || error.status === 404;
    }
  }
  bioInput.addEventListener("input", count);
  postInput.addEventListener("input", count);
  $("retry").addEventListener("click", load);
  $("login").addEventListener("click", () => document.querySelector(".yu-account-trigger")?.click());
  $("share").addEventListener("click", async () => {
    const url = location.origin + "/perfil/?u=" + encodeURIComponent(profile.username);
    try {
      if (navigator.share) await navigator.share({ url });
      else { await navigator.clipboard.writeText(url); say("Enlace copiado."); }
    } catch (error) { if (error.name !== "AbortError") say(url); }
  });
  $("edit-bio").addEventListener("click", () => {
    bioInput.value = profile.bio; count();
    $("bio-form").hidden = false; $("bio").hidden = $("edit-bio").hidden = true; bioInput.focus();
  });
  $("cancel").addEventListener("click", () => { showBio(); $("edit-bio").focus(); });
  $("bio-form").addEventListener("submit", event => {
    event.preventDefault();
    act(event.submitter, async () => {
      profile.bio = (await send({ action: "bio", bio: bioInput.value })).bio; showBio(); say("Descripción guardada.");
    });
  });
  $("post-form").addEventListener("submit", event => {
    event.preventDefault();
    if (!postInput.value.trim()) return say("Escribe algo antes de publicar.", true);
    act(event.submitter, async () => {
      posts.unshift((await send({ action: "post", text: postInput.value })).post);
      total++; postInput.value = ""; count(); renderPosts(); say("Publicación creada.");
    });
  });
  $("more").addEventListener("click", () => act($("more"), async () => {
    const current = run, data = await api(address(cursor));
    if (current !== run) return;
    posts.push(...data.posts.filter(post => !posts.some(item => item.id === post.id)));
    cursor = data.nextCursor; renderPosts();
  }));
  window.addEventListener("yu:profile-changed", load);
  load();
})();