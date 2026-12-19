(() => {
  "use strict";
  const feed=document.getElementById("feed");
  const savedView=document.getElementById("saved-view");
  const savedGrid=document.getElementById("saved-grid");
  const savedEmpty=document.getElementById("saved-empty");
  const feedTab=document.getElementById("feed-tab");
  const savedTab=document.getElementById("saved-tab");
  const toastNode=document.getElementById("parati-toast");
  const FAV_KEY="yu-favorites";
  const STAR_KEY="yu-parati-stars";
  const VISITOR_KEY="yu-parati-visitor";
  const STATS_URL="/api/parati-stats";
  let wallpapers=[];
  let favorites=readSet(FAV_KEY);
  let stars=readSet(STAR_KEY);
  let stats=new Map(),statsAvailable=false;
  const inFlight=new Set();
  const visitorId=getVisitorId();
  let toastTimer=0;
  const historySeen=new Set();
  function readSet(key){try{const v=JSON.parse(localStorage.getItem(key)||"[]");return new Set(Array.isArray(v)?v.filter(x=>typeof x==="string"):[])}catch{return new Set()}}
  function writeSet(key,set){
    try{
      const serialized=JSON.stringify([...set]);
      if(localStorage.getItem(key)===serialized)return;
      localStorage.setItem(key,serialized);
      if(key===FAV_KEY)window.dispatchEvent(new CustomEvent("yu:favorites-changed",{detail:{ids:[...set]}}));
      if(key===STAR_KEY)window.dispatchEvent(new CustomEvent("yu:stars-changed",{detail:{ids:[...set]}}));
    }catch{}
  }
  function getVisitorId(){
    try{
      let id=localStorage.getItem(VISITOR_KEY);
      if(id&&/^[a-f0-9-]{36}$/i.test(id))return id;
      id=crypto.randomUUID();
      localStorage.setItem(VISITOR_KEY,id);
      return id;
    }catch{return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g,c=>{const r=Math.random()*16|0;return(c==="x"?r:(r&3|8)).toString(16)})}
  }
  function safe(value){return String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
  function notice(message){toastNode.textContent=message;toastNode.classList.add("show");clearTimeout(toastTimer);toastTimer=setTimeout(()=>toastNode.classList.remove("show"),2400)}
  function characterName(id,data){return data.characters.find(x=>x.id===id)?.name||id||"YouPuro Universe"}
  const animationTimers=new WeakMap();
  function animate(post){post.classList.remove("animate-star");const oldTimer=animationTimers.get(post);if(oldTimer)clearTimeout(oldTimer);void post.offsetWidth;post.classList.add("animate-star");const timer=setTimeout(()=>{post.classList.remove("animate-star");animationTimers.delete(post)},1650);animationTimers.set(post,timer)}
  function markViewed(id){
    if(!id||historySeen.has(id))return;
    historySeen.add(id);
    window.dispatchEvent(new CustomEvent("yu:history-viewed",{detail:{id}}));
  }
  function markVisiblePosts(){
    if(document.hidden)return;
    feed.querySelectorAll(".parati-post").forEach(post=>{
      const rect=post.getBoundingClientRect();
      if(rect.top<window.innerHeight&&rect.bottom>0)markViewed(post.dataset.id);
    });
  }
  let historyTimer=0;
  feed.addEventListener("scroll",()=>{
    clearTimeout(historyTimer);
    historyTimer=setTimeout(markVisiblePosts,300);
  },{passive:true});
  function formatCount(value){return new Intl.NumberFormat("es-DO").format(Number(value)||0)}
  function updateButtons(post,item){
    const star=post.querySelector(".parati-star"),heart=post.querySelector(".parati-heart");
    const itemStats=stats.get(item.id)||{};
    star.classList.toggle("starred",stars.has(item.id));star.querySelector(".action-label").textContent=stars.has(item.id)?"Con estrella":"Estrella";
    heart.classList.toggle("saved",favorites.has(item.id));heart.querySelector(".action-label").textContent=favorites.has(item.id)?"Guardado":"Guardar";
    star.querySelector("[data-count]").textContent=statsAvailable?formatCount(itemStats.stars):"—";
    heart.querySelector("[data-count]").textContent=statsAvailable?formatCount(itemStats.saves):"—";
    star.disabled=inFlight.has(item.id+"|star");heart.disabled=inFlight.has(item.id+"|save");
  }
  async function sendReaction(imageId,reaction,active){
    const response=await fetch(STATS_URL,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({imageId,reaction,active,visitorId})});
    const payload=await response.json().catch(()=>({}));
    if(!response.ok||!payload.item)throw new Error(payload.error||"No se pudo guardar la reacción.");
    return payload.item;
  }
  async function toggleReaction(item,post,reaction){
    const key=item.id+"|"+reaction;if(inFlight.has(key))return;
    const set=reaction==="star"?stars:favorites,storageKey=reaction==="star"?STAR_KEY:FAV_KEY;
    const wasActive=set.has(item.id),next=!wasActive;
    if(next)set.add(item.id);else set.delete(item.id);
    writeSet(storageKey,set);
    if(reaction==="star"&&next)animate(post);
    updateButtons(post,item);
    if(!statsAvailable){notice("Guardado en este dispositivo. El contador compartido aún no está disponible.");return}
    inFlight.add(key);updateButtons(post,item);
    try{
      const value=await sendReaction(item.id,reaction,next);stats.set(item.id,value);
      if(value.starred)stars.add(item.id);else stars.delete(item.id);
      if(value.saved)favorites.add(item.id);else favorites.delete(item.id);
      writeSet(STAR_KEY,stars);writeSet(FAV_KEY,favorites);
      notice(reaction==="star"?(next?"¡Tu estrella quedó añadida!":"Quitaste tu estrella"):(next?"Guardado en Favoritos":"Eliminado de Favoritos"));
    }catch{
      if(wasActive)set.add(item.id);else set.delete(item.id);
      writeSet(storageKey,set);
      notice("No se pudo actualizar el contador compartido. Se conservará el cambio local para reintentarlo.");
    }finally{inFlight.delete(key);updateButtons(post,item)}
  }
  function toggleStar(item,post){toggleReaction(item,post,"star")}
  function toggleFavorite(item,post){toggleReaction(item,post,"save")}
  function postMarkup(item,data){
    const title=safe(item.title||characterName(item.character,data));
    const character=safe(characterName(item.character,data));
    const src=safe(item.image);
    return '<article class="parati-post" data-id="'+safe(item.id)+'"><div class="parati-image-fallback"></div><img class="parati-image" src="'+src+'" alt="'+title+'" loading="lazy" decoding="async" referrerpolicy="no-referrer"><div class="parati-orbit" aria-hidden="true"><svg class="parati-star-art" viewBox="0 0 240 240" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="yuGoldA" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#fff9cf"/><stop offset=".3" stop-color="#ffe58a"/><stop offset=".62" stop-color="#c58a32"/><stop offset="1" stop-color="#704014"/></linearGradient><linearGradient id="yuGoldB" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#fff4b0"/><stop offset=".45" stop-color="#e8b64d"/><stop offset="1" stop-color="#81501b"/></linearGradient><filter id="yuStarGlow" x="-100%" y="-100%" width="300%" height="300%"><feGaussianBlur stdDeviation="5" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs><g class="parati-star-trail" fill="none" stroke-linecap="round"><path d="M111 137 C164 115 211 76 204 43 C199 18 170 15 148 34" stroke="#ffbd45" stroke-width="13" opacity=".18" filter="url(#yuStarGlow)"/><path d="M111 137 C164 115 211 76 204 43 C199 18 170 15 148 34" stroke="#ffe9a1" stroke-width="4" opacity=".9"/><path d="M111 137 C164 115 211 76 204 43" stroke="#fff9df" stroke-width="1.5" opacity=".9"/><g fill="#ffe9a1" stroke="none"><circle cx="173" cy="91" r="2.3"/><circle cx="190" cy="67" r="1.5"/><circle cx="181" cy="37" r="2"/><circle cx="153" cy="30" r="1.5"/><circle cx="207" cy="91" r="1.2"/><circle cx="142" cy="112" r="1.3"/><circle cx="196" cy="47" r="1.1"/><circle cx="165" cy="54" r="1.2"/></g></g><g class="parati-star-model" filter="url(#yuStarGlow)"><path d="M120 15 L145 83 L219 88 L162 135 L179 211 L120 169 L61 211 L78 135 L21 88 L95 83 Z" fill="url(#yuGoldA)" stroke="#714a1c" stroke-width="3" stroke-linejoin="round"/><path d="M120 15 L120 119 L95 83 Z" fill="#fff0a4" opacity=".95"/><path d="M120 15 L145 83 L120 119 Z" fill="#b27a2d"/><path d="M95 83 L120 119 L21 88 Z" fill="#fff1b0"/><path d="M145 83 L219 88 L120 119 Z" fill="#ffe39a"/><path d="M21 88 L120 119 L78 135 Z" fill="#9c6828"/><path d="M219 88 L162 135 L120 119 Z" fill="#8b5a22"/><path d="M78 135 L120 119 L120 169 L61 211 Z" fill="#c18a38"/><path d="M120 119 L162 135 L179 211 L120 169 Z" fill="#f7d47b"/><path d="M120 119 L120 169 L78 135 Z" fill="#8e5d26"/><path d="M120 119 L162 135 L120 169 Z" fill="#d4a34b"/></g><g fill="#fff8d5"><path d="M120 47 l3 12 12 3-12 3-3 12-3-12-12-3 12-3z"/><path d="M60 91 l2 7 7 2-7 2-2 7-2-7-7-2 7-2z"/><path d="M169 103 l2 7 7 2-7 2-2 7-2-7-7-2 7-2z"/></g></svg></div><div class="parati-info"><div class="parati-character">'+character+'</div><h2>'+title+'</h2><p>'+safe((item.tags||[]).slice(0,3).join(" · "))+'</p></div><div class="parati-rail"><button class="parati-action parati-star" type="button" aria-label="Dar estrella"><span class="parati-action-icon">✦</span><span class="action-label">Estrella</span><span class="action-count" data-count="stars">—</span></button><button class="parati-action parati-heart" type="button" aria-label="Guardar en Favoritos"><span class="parati-action-icon">♥</span><span class="action-label">Guardar</span><span class="action-count" data-count="saves">—</span></button></div></article>';
  }
  function render(data){
    wallpapers=data.wallpapers.filter(item=>item&&typeof item.id==="string"&&typeof item.image==="string"&&/^https:\/\//.test(item.image));
    if(!wallpapers.length){feed.innerHTML='<div class="parati-loading">No hay imágenes disponibles en el catálogo.</div>';return}
    feed.innerHTML=wallpapers.map(item=>postMarkup(item,data)).join("");
    feed.querySelectorAll(".parati-post").forEach(post=>{
      const item=wallpapers.find(x=>x.id===post.dataset.id);
      post.querySelector(".parati-star").addEventListener("click",()=>toggleStar(item,post));
      post.querySelector(".parati-heart").addEventListener("click",()=>toggleFavorite(item,post));
      let lastTap=0,lastX=0,lastY=0;
      const postImage=post.querySelector(".parati-image");
      postImage.addEventListener("pointerup",event=>{
        if(event.pointerType==="mouse"&&event.button!==0)return;
        const now=Date.now(),x=event.clientX,y=event.clientY;
        const closeEnough=Math.hypot(x-lastX,y-lastY)<=64;
        if(lastTap&&now-lastTap<=750&&closeEnough){
          lastTap=0;
          if(stars.has(item.id))animate(post);else toggleStar(item,post);
        }else{
          lastTap=now;lastX=x;lastY=y;
        }
      });
      postImage.addEventListener("pointercancel",()=>{lastTap=0});
      updateButtons(post,item);
    });
    markVisiblePosts();
  }
  function drawSaved(){
    const items=wallpapers.filter(item=>favorites.has(item.id));
    savedGrid.innerHTML=items.map(item=>'<button class="saved-card" type="button" data-id="'+safe(item.id)+'"><img src="'+safe(item.image)+'" alt="" loading="lazy"><span>'+safe(item.title)+'</span></button>').join("");
    savedEmpty.hidden=items.length>0;
    savedGrid.querySelectorAll(".saved-card").forEach(card=>card.addEventListener("click",()=>{
      const target=feed.querySelector('[data-id="'+CSS.escape(card.dataset.id)+'"]');
      show("feed");if(target)target.scrollIntoView({behavior:"smooth"});
    }));
  }
  function show(which){
    const saved=which==="saved";
    feed.hidden=saved;savedView.hidden=!saved;
    feedTab.classList.toggle("active",!saved);savedTab.classList.toggle("active",saved);
    feedTab.setAttribute("aria-selected",String(!saved));savedTab.setAttribute("aria-selected",String(saved));
    if(saved)drawSaved();
  }
  async function requestStats(ids){
    const result=new Map();
    for(let i=0;i<ids.length;i+=70){
      const query="?ids="+encodeURIComponent(ids.slice(i,i+70).join(","))+"&visitor="+encodeURIComponent(visitorId);
      const response=await fetch(STATS_URL+query,{cache:"no-store"});
      const payload=await response.json().catch(()=>({}));
      if(!response.ok||!payload.items)throw new Error(payload.error||"No se pudieron cargar los contadores.");
      Object.entries(payload.items).forEach(([id,value])=>result.set(id,value));
    }
    return result;
  }
  async function loadStats(){
    if(!wallpapers.length)return;
    try{
      let loaded=await requestStats(wallpapers.map(item=>item.id));
      const pending=[];
      wallpapers.forEach(item=>{
        const value=loaded.get(item.id)||{};
        if(stars.has(item.id)&&!value.starred)pending.push(sendReaction(item.id,"star",true));
        if(favorites.has(item.id)&&!value.saved)pending.push(sendReaction(item.id,"save",true));
      });
      if(pending.length){await Promise.all(pending);loaded=await requestStats(wallpapers.map(item=>item.id))}
      stats=loaded;statsAvailable=true;
      wallpapers.forEach(item=>{
        const value=stats.get(item.id)||{};
        if(value.starred)stars.add(item.id);else stars.delete(item.id);
        if(value.saved)favorites.add(item.id);else favorites.delete(item.id);
      });
      writeSet(STAR_KEY,stars);writeSet(FAV_KEY,favorites);
      feed.querySelectorAll(".parati-post").forEach(post=>{const item=wallpapers.find(x=>x.id===post.dataset.id);if(item)updateButtons(post,item)});
    }catch{
      statsAvailable=false;
      feed.querySelectorAll(".parati-post").forEach(post=>{const item=wallpapers.find(x=>x.id===post.dataset.id);if(item)updateButtons(post,item)});
      notice("Los contadores compartidos aún no están disponibles.");
    }
  }
  window.addEventListener("yu:account-data-loaded",()=>{
    favorites=readSet(FAV_KEY);stars=readSet(STAR_KEY);
    feed.querySelectorAll(".parati-post").forEach(post=>{
      const item=wallpapers.find(entry=>entry.id===post.dataset.id);
      if(item)updateButtons(post,item);
    });
    if(!savedView.hidden)drawSaved();
    loadStats();
  });
  window.addEventListener("yu:account-data-synced",loadStats);
  document.addEventListener("visibilitychange",()=>{if(!document.hidden)markVisiblePosts()});
  feedTab.addEventListener("click",()=>show("feed"));
  savedTab.addEventListener("click",()=>show("saved"));
  fetch("/data/wallpapers.json",{cache:"no-cache"}).then(response=>{if(!response.ok)throw new Error("catalog");return response.json()}).then(async data=>{render(data);await loadStats()}).catch(()=>{
    feed.innerHTML='<div class="parati-loading">No pudimos cargar el catálogo. Vuelve a intentarlo.</div>';
  });
})();