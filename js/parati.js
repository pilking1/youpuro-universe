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
  const viewTimers=new WeakMap();
  const viewVisible=new WeakSet();
  let viewObserver=null;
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
  function animate(post){post.classList.remove("animate-star");const oldTimer=animationTimers.get(post);if(oldTimer)clearTimeout(oldTimer);void post.offsetWidth;post.classList.add("animate-star");const timer=setTimeout(()=>{post.classList.remove("animate-star");animationTimers.delete(post)},1950);animationTimers.set(post,timer)}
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
    const viewCount=post.querySelector("[data-views]");
    if(viewCount)viewCount.textContent=statsAvailable?formatCount(itemStats.views):"—";
    star.disabled=inFlight.has(item.id+"|star");heart.disabled=inFlight.has(item.id+"|save");
  }
  async function registerView(item,post){
    if(!statsAvailable)return;
    const current=stats.get(item.id)||{stars:0,saves:0,views:0};
    current.views=(Number(current.views)||0)+1;
    stats.set(item.id,current);
    updateButtons(post,item);
    try{
      const response=await fetch(STATS_URL,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"view",imageId:item.id,visitorId})});
      const payload=await response.json().catch(()=>({}));
      if(!response.ok||typeof payload.views!=="number")throw new Error(payload.error||"view");
      current.views=payload.views;
      stats.set(item.id,current);
      updateButtons(post,item);
    }catch{
      current.views=Math.max(0,(Number(current.views)||1)-1);
      stats.set(item.id,current);
      updateButtons(post,item);
    }
  }
  function observePostViews(){
    if(!("IntersectionObserver" in window))return;
    if(viewObserver)viewObserver.disconnect();
    viewObserver=new IntersectionObserver(entries=>{
      for(const entry of entries){
        const post=entry.target;
        if(entry.isIntersecting&&entry.intersectionRatio>=.65){
          if(viewVisible.has(post))continue;
          viewVisible.add(post);
          const timer=setTimeout(()=>{
            viewTimers.delete(post);
            const rect=post.getBoundingClientRect();
            const visibleHeight=Math.max(0,Math.min(rect.bottom,window.innerHeight)-Math.max(rect.top,0));
            if(visibleHeight/Math.max(1,rect.height)>=.65){
              const item=wallpapers.find(x=>x.id===post.dataset.id);
              if(item)registerView(item,post);
            }
          },1000);
          viewTimers.set(post,timer);
        }else{
          viewVisible.delete(post);
          const timer=viewTimers.get(post);
          if(timer){clearTimeout(timer);viewTimers.delete(post)}
        }
      }
    },{root:feed,threshold:[0,.65,1]});
    feed.querySelectorAll(".parati-post").forEach(post=>viewObserver.observe(post));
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
    return '<article class="parati-post" data-id="'+safe(item.id)+'"><div class="parati-image-fallback"></div><img class="parati-image" src="'+src+'" alt="'+title+'" loading="lazy" decoding="async" referrerpolicy="no-referrer"><div class="parati-orbit" aria-hidden="true"><span class="parati-comet-trail"></span><span class="parati-star-art"></span></div><div class="parati-info"><div class="parati-character">'+character+'</div><h2>'+title+'</h2><p>'+safe((item.tags||[]).slice(0,3).join(" · "))+'</p></div><div class="parati-rail"><button class="parati-action parati-star" type="button" aria-label="Dar estrella"><span class="parati-action-icon">✦</span><span class="action-label">Estrella</span><span class="action-count" data-count="stars">—</span></button><button class="parati-action parati-heart" type="button" aria-label="Guardar en Favoritos"><span class="parati-action-icon">♥</span><span class="action-label">Guardar</span><span class="action-count" data-count="saves">—</span></button><div class="parati-action parati-views" aria-label="Visualizaciones"><span class="parati-action-icon">◉</span><span class="action-label">Vistas</span><span class="action-count" data-views>—</span></div></div></article>';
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
    observePostViews();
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
      markVisiblePosts();
      observePostViews();
    }catch{
      statsAvailable=false;
      feed.querySelectorAll(".parati-post").forEach(post=>{const item=wallpapers.find(x=>x.id===post.dataset.id);if(item)updateButtons(post,item)});
      notice("Los contadores compartidos aún no están disponibles.");
    }
  }
  async function refreshStats(){
    if(document.hidden||!wallpapers.length||!statsAvailable)return;
    try{
      const latest=await requestStats(wallpapers.map(item=>item.id));
      stats=latest;
      feed.querySelectorAll(".parati-post").forEach(post=>{
        const item=wallpapers.find(x=>x.id===post.dataset.id);
        if(item)updateButtons(post,item);
      });
    }catch{}
  }
  setInterval(refreshStats,8000);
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
  document.addEventListener("visibilitychange",()=>{if(!document.hidden){markVisiblePosts();refreshStats()}});
  feedTab.addEventListener("click",()=>show("feed"));
  savedTab.addEventListener("click",()=>show("saved"));
  fetch("/data/wallpapers.json",{cache:"no-cache"}).then(response=>{if(!response.ok)throw new Error("catalog");return response.json()}).then(async data=>{render(data);await loadStats()}).catch(()=>{
    feed.innerHTML='<div class="parati-loading">No pudimos cargar el catálogo. Vuelve a intentarlo.</div>';
  });
})();