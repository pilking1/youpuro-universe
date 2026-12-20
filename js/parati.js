(() => {
  "use strict";
  const feed=document.getElementById("feed");
  const savedView=document.getElementById("saved-view");
  const tastesView=document.getElementById("tastes-view");
  const tasteCharacters=document.getElementById("taste-characters");
  const tasteCategories=document.getElementById("taste-categories");
  const tasteThemes=document.getElementById("taste-themes");
  const tastesStatus=document.getElementById("tastes-status");
  const tastesReset=document.getElementById("tastes-reset");
  const savedGrid=document.getElementById("saved-grid");
  const savedEmpty=document.getElementById("saved-empty");
  const feedTab=document.getElementById("feed-tab");
  const savedTab=document.getElementById("saved-tab");
  const toastNode=document.getElementById("parati-toast");
  const globalStarsNode=document.getElementById("global-stars-count");
  const tastesTab=document.getElementById("tastes-tab");
  const FAV_KEY="yu-favorites";
  const STAR_KEY="yu-parati-stars";
  const VISITOR_KEY="yu-parati-visitor";
  const PREFS_KEY="yu-preferences";
  const CATEGORY_OPTIONS=["Música","Humor","Gaming","Ciencia ficción","Multiverso","Moda","Noticias","Aventuras","Investigación"];
  const THEME_OPTIONS=["Portales y dimensiones","Cultura pop","Universos futuristas","Entretenimiento","Misterios y anomalías","Estilo y moda","Videojuegos","Historias y personajes"];
  const STATS_URL="/api/parati-stats";
  let wallpapers=[];
  let catalogData=null;
  let preferences=readPreferences();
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
  let viewTracker={observe(){}};
  function readPreferences(){try{const value=JSON.parse(localStorage.getItem(PREFS_KEY)||"{}");return value&&typeof value==="object"&&!Array.isArray(value)?{characters:Array.isArray(value.characters)?value.characters:[],categories:Array.isArray(value.categories)?value.categories:[],themes:Array.isArray(value.themes)?value.themes:[]}: {characters:[],categories:[],themes:[]}}catch{return {characters:[],categories:[],themes:[]}}}
  function savePreferences(){preferences={characters:[...new Set(preferences.characters)],categories:[...new Set(preferences.categories)],themes:[...new Set(preferences.themes)]};try{localStorage.setItem(PREFS_KEY,JSON.stringify(preferences))}catch{};window.dispatchEvent(new CustomEvent("yu:account-preferences-changed",{detail:preferences}));if(tastesStatus)tastesStatus.textContent="Preferencias guardadas en este dispositivo.";}
  function safe(value){return String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
  function notice(message){toastNode.textContent=message;toastNode.classList.add("show");clearTimeout(toastTimer);toastTimer=setTimeout(()=>toastNode.classList.remove("show"),2400)}
  function characterName(id,data){return data.characters.find(x=>x.id===id)?.name||id||"YouPuro Universe"}
  function characterHandle(id){
    const handles={weilis:"@Weilis",pyrapuro:"@Pyrapuro",pexvell:"@Pexvell",embajador:"@EmbajadorMultiverso",interguene:"@Interguene",zeltraunia:"@Zeltraunia","eztelion-7":"@Eztelion7","aqua-sirenin":"@AquaSirenin"};
    return handles[id]||"@"+String(id||"YouPuro").replace(/[^a-z0-9]/gi,"");
  }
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
  function updateGlobalStars(value){if(typeof value==="number"&&Number.isFinite(value)){if(globalStarsNode)globalStarsNode.textContent=formatCount(globalStars)}}
  function updateButtons(post,item){
    const star=post.querySelector(".parati-star"),heart=post.querySelector(".parati-heart");
    const itemStats=stats.get(item.id)||{};
    star.classList.toggle("starred",stars.has(item.id));star.querySelector(".action-label").textContent=stars.has(item.id)?"Con estrella":"Estrella";
    heart.classList.toggle("saved",favorites.has(item.id));heart.querySelector(".action-label").textContent=favorites.has(item.id)?"En Favoritos":"Favoritos";
    star.querySelector("[data-count]").textContent=statsAvailable?formatCount(itemStats.stars):"—";
    heart.querySelector("[data-count]").textContent=statsAvailable?formatCount(itemStats.saves):"—";
    const viewCount=post.querySelector("[data-views]");
    if(viewCount)viewCount.textContent=statsAvailable?formatCount(itemStats.views):"—";
    star.disabled=inFlight.has(item.id+"|star");heart.disabled=inFlight.has(item.id+"|save");
  }
  function observePostViews(){
    feed.querySelectorAll(".parati-post").forEach(post=>{
      const item=wallpapers.find(entry=>entry.id===post.dataset.id);
      if(item)viewTracker.observe(post,{contentType:"image",contentId:item.id});
    });
  }
  function initViewTracker(createViewTracker){
    viewTracker=createViewTracker({
      getVisitorId:()=>visitorId,
      root:feed,
      threshold:.65,
      minVisibleMs:1000,
      onResult:result=>{
        const item=wallpapers.find(entry=>entry.id===result.contentId);
        if(!item)return;
        const current=stats.get(item.id)||{stars:0,saves:0,views:0};
        if(typeof result.views==="number")current.views=result.views;
        else if(result.counted)current.views=(Number(current.views)||0)+1;
        stats.set(item.id,current);
        const post=feed.querySelector('.parati-post[data-id="'+CSS.escape(item.id)+'"]');
        if(post)updateButtons(post,item);
      }
    });
    observePostViews();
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
    const src=safe(item.image);
    return '<article class="parati-post" data-id="'+safe(item.id)+'"><div class="parati-image-fallback"></div><img class="parati-image" src="'+src+'" alt="'+title+'" loading="lazy" decoding="async" referrerpolicy="no-referrer"><div class="parati-orbit" aria-hidden="true"><span class="parati-comet-trail"></span><span class="parati-star-art"></span></div><div class="parati-info"><div class="parati-author"><span class="parati-handle">'+safe(characterHandle(item.character))+'<span class="verified-badge" aria-label="Cuenta verificada">✓</span></span></div><h2>'+title+'</h2><p>'+safe((item.tags||[]).slice(0,3).join(" · "))+'</p></div><div class="parati-rail"><button class="parati-action parati-star" type="button" aria-label="Dar estrella"><span class="parati-action-icon">✦</span><span class="action-label">Estrella</span><span class="action-count" data-count="stars">—</span></button><button class="parati-action parati-heart" type="button" aria-label="Añadir a Favoritos"><span class="parati-action-icon">♥</span><span class="action-label">Favoritos</span><span class="action-count" data-count="saves">—</span></button><div class="parati-action parati-views" aria-label="Visualizaciones"><span class="parati-action-icon">◉</span><span class="action-label">Vistas</span><span class="action-count" data-views>—</span></div></div></article>';
  }
  function renderTasteGroup(container,items,selected,group){
    if(!container)return;
    container.innerHTML=items.map(item=>{const value=typeof item==="string"?item:item.id;const label=typeof item==="string"?item:item.name;return '<button type="button" class="taste-chip'+(selected.includes(value)?" selected":"")+'" data-group="'+group+'" data-value="'+safe(value)+'" aria-pressed="'+selected.includes(value)+'">'+safe(label)+'</button>'}).join("");
    container.querySelectorAll(".taste-chip").forEach(button=>button.addEventListener("click",()=>{
      const key=button.dataset.group,value=button.dataset.value,set=new Set(preferences[key]||[]);
      if(set.has(value))set.delete(value);else set.add(value);
      preferences={...preferences,[key]:[...set]};button.classList.toggle("selected",set.has(value));button.setAttribute("aria-pressed",String(set.has(value)));
      savePreferences();
    }));
  }
  function renderTastes(){
    if(!catalogData)return;
    renderTasteGroup(tasteCharacters,catalogData.characters||[],preferences.characters,"characters");
    renderTasteGroup(tasteCategories,CATEGORY_OPTIONS,preferences.categories,"categories");
    renderTasteGroup(tasteThemes,THEME_OPTIONS,preferences.themes,"themes");
  }
  let activeView="feed";
  const viewOrder=["feed","tastes","saved"];
  function show(which){
    const saved=which==="saved",tastes=which==="tastes";
    activeView=which;
    [feed,savedView,tastesView].forEach(view=>{
      view.hidden=view!==(saved?savedView:(tastes?tastesView:feed));
      view.classList.remove("parati-view-enter-forward","parati-view-enter-back");
      view.style.removeProperty("position");view.style.removeProperty("inset");
      view.style.removeProperty("width");view.style.removeProperty("height");
      view.style.removeProperty("z-index");view.style.removeProperty("transform");
      view.style.removeProperty("transition");view.style.removeProperty("pointer-events");
      view.style.removeProperty("will-change");
    });
    feedTab.classList.toggle("active",!saved&&!tastes);savedTab.classList.toggle("active",saved);tastesTab.classList.toggle("active",tastes);
    feedTab.setAttribute("aria-selected",String(!saved&&!tastes));savedTab.setAttribute("aria-selected",String(saved));tastesTab.setAttribute("aria-selected",String(tastes));
    if(saved)drawSaved();if(tastes)renderTastes();
  }
  /* Navegación horizontal continua entre Gustos, Favoritos y VISOR. */
  const viewsRoot=document.querySelector("main");
  const tabsByView={feed:feedTab,tastes:tastesTab,saved:savedTab};
  let horizontalGesture=null;
  const viewElement=name=>name==="feed"?feed:(name==="saved"?savedView:tastesView);
  function prepareDragView(view,z){
    view.hidden=false;
    Object.assign(view.style,{position:"fixed",inset:"0",width:"100%",height:"100dvh",zIndex:String(z),transition:"none",willChange:"transform",pointerEvents:"none"});
  }
  function clearDragStyles(){
    [feed,savedView,tastesView].forEach(view=>{
      ["position","inset","width","height","z-index","transform","transition","pointer-events","will-change"].forEach(prop=>view.style.removeProperty(prop));
    });
  }
  function setActiveTab(which){
    Object.entries(tabsByView).forEach(([name,tab])=>{
      const active=name===which;
      tab.classList.toggle("active",active);
      tab.setAttribute("aria-selected",String(active));
    });
  }
  function finishGesture(commit){
    const state=horizontalGesture;
    if(!state)return;
    horizontalGesture=null;
    if(!state.dragging)return;
    const width=window.innerWidth;
    const direction=state.dx<0?-1:1;
    const duration=commit?230:180;
    if(commit)setActiveTab(state.destination);
    state.current.style.transition="transform "+duration+"ms cubic-bezier(.22,.72,.18,1)";
    state.next.style.transition="transform "+duration+"ms cubic-bezier(.22,.72,.18,1)";
    state.current.style.transform=commit?"translate3d("+(-direction*width)+"px,0,0)":"translate3d(0,0,0)";
    state.next.style.transform=commit?"translate3d(0,0,0)":"translate3d("+(direction*width)+"px,0,0)";
    let completed=false;
    const complete=()=>{
      if(completed)return;
      completed=true;
      if(commit)show(state.destination);
      else{clearDragStyles();state.next.hidden=true;}
    };
    state.next.addEventListener("transitionend",event=>{
      if(event.target===state.next&&event.propertyName==="transform")complete();
    },{once:true});
    window.setTimeout(complete,duration+70);
  }
  viewsRoot.addEventListener("pointerdown",event=>{
    if(!event.isPrimary||(event.pointerType==="mouse"&&event.button!==0))return;
    if(event.target.closest("button,a,[role='button'],input,textarea,select"))return;
    const view=event.target.closest("#feed,#saved-view,#tastes-view");
    if(!view)return;
    horizontalGesture={x:event.clientX,y:event.clientY,lastX:event.clientX,lastTime:performance.now(),dx:0,id:event.pointerId,view:activeView,dragging:false};
  },{passive:true});
  document.addEventListener("pointermove",event=>{
    const state=horizontalGesture;
    if(!state||state.id!==event.pointerId||state.view!==activeView)return;
    const dx=event.clientX-state.x,dy=event.clientY-state.y;
    if(!state.dragging){
      if(Math.abs(dy)>12&&Math.abs(dy)>Math.abs(dx)*1.15){horizontalGesture=null;return;}
      if(Math.abs(dx)<9||Math.abs(dx)<=Math.abs(dy)*1.2)return;
      state.dragging=true;
      const index=viewOrder.indexOf(state.view);
      const nextIndex=(index+(dx<0?1:viewOrder.length-1))%viewOrder.length;
      state.destination=viewOrder[nextIndex];
      state.current=viewElement(state.view);
      state.next=viewElement(state.destination);
      prepareDragView(state.current,3);
      prepareDragView(state.next,2);
    }
    state.dx=dx;
    const width=window.innerWidth;
    const bounded=Math.max(-width,Math.min(width,dx));
    const nextOffset=bounded+(dx<0?width:-width);
    state.current.style.transform="translate3d("+bounded+"px,0,0)";
    state.next.style.transform="translate3d("+nextOffset+"px,0,0)";
    state.velocity=(event.clientX-state.lastX)/Math.max(1,performance.now()-state.lastTime);
    state.lastX=event.clientX;
    state.lastTime=performance.now();
  },{passive:true});
  document.addEventListener("pointerup",event=>{
    const state=horizontalGesture;
    if(!state||state.id!==event.pointerId)return;
    const dx=event.clientX-state.x,dy=event.clientY-state.y;
    const distance=Math.abs(dx);
    const threshold=Math.max(58,Math.min(112,window.innerWidth*.16));
    const fastEnough=distance>34&&Math.abs(state.velocity||0)>.48;
    const commit=state.dragging&&(distance>=threshold||fastEnough)&&distance>Math.abs(dy)*1.2;
    finishGesture(commit);
  },{passive:true});
  document.addEventListener("pointercancel",()=>{
    if(horizontalGesture?.dragging)finishGesture(false);
    else horizontalGesture=null;
  },{passive:true});
  function preferenceScore(item){
    const tags=(item.tags||[]).concat(item.keywords||[]).map(value=>String(value).toLocaleLowerCase("es"));
    const characterMatch=preferences.characters.includes(item.character)?5:0;
    const categoryTerms={"Música":["música","musica","dj"],"Humor":["humor","sátira","satira"],"Gaming":["gaming","videojuego","gamer","battle"],"Ciencia ficción":["ciencia ficción","ciencia ficcion","futurista"],"Multiverso":["multiverso","dimensiones","dimensional","portal"],"Moda":["moda","estilo","ropa"],"Noticias":["noticias","reportero","investigación","investigacion"],"Aventuras":["aventuras","historia"]};
    const themeTerms={"Portales y dimensiones":["portal","dimensión","dimension","multiverso"],"Cultura pop":["pop","música","musica","entretenimiento"],"Universos futuristas":["futurista","ciencia ficción","ciencia ficcion","espacial"],"Entretenimiento":["humor","entretenimiento","show"],"Misterios y anomalías":["anomalía","anomalia","misterio","investigación"],"Estilo y moda":["moda","estilo"],"Videojuegos":["gaming","videojuego","gamer","battle"],"Historias y personajes":["historia","personaje","aventura"]};
    let score=characterMatch;
    preferences.categories.forEach(key=>{if((categoryTerms[key]||[]).some(term=>tags.some(tag=>tag.includes(term))))score+=3});
    preferences.themes.forEach(key=>{if((themeTerms[key]||[]).some(term=>tags.some(tag=>tag.includes(term))))score+=2});
    return score;
  }
  function personalizeFeed(items){
    if(!preferences.characters.length&&!preferences.categories.length&&!preferences.themes.length)return items;
    return items.map(item=>({item,score:preferenceScore(item),shuffle:Math.random()})).sort((a,b)=>b.score-a.score||a.shuffle-b.shuffle).map(entry=>entry.item);
  }
  function render(data){
    catalogData=data;
    preferences=readPreferences();
    wallpapers=personalizeFeed(data.wallpapers.filter(item=>item&&typeof item.id==="string"&&typeof item.image==="string"&&/^https:\/\//.test(item.image)));
    renderTastes();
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
      show("feed");const target=feed.querySelector('[data-id="'+CSS.escape(card.dataset.id)+'"]');if(target)target.scrollIntoView({behavior:"smooth"});
    }));
  }
  async function requestStats(ids){
    const result=new Map();
    for(let i=0;i<ids.length;i+=70){
      const query="?ids="+encodeURIComponent(ids.slice(i,i+70).join(","))+"&visitor="+encodeURIComponent(visitorId)+(i===0?"&global=1":"");
      const response=await fetch(STATS_URL+query,{cache:"no-store"});
      const payload=await response.json().catch(()=>({}));
      if(!response.ok||!payload.items)throw new Error(payload.error||"No se pudieron cargar los contadores.");
      if(typeof payload.globalStars==="number")updateGlobalStars(payload.globalStars);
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
    favorites=readSet(FAV_KEY);stars=readSet(STAR_KEY);preferences=readPreferences();renderTastes();
    if(catalogData)render(catalogData);
    else feed.querySelectorAll(".parati-post").forEach(post=>{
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
  if(tastesTab)tastesTab.addEventListener("click",()=>show("tastes"));
  if(tastesReset)tastesReset.addEventListener("click",()=>{preferences={characters:[],categories:[],themes:[]};savePreferences();renderTastes();notice("Tus gustos se restablecieron.");});
  import("./views-tracker.js").then(({createViewTracker})=>initViewTracker(createViewTracker)).catch(()=>{});
  fetch("/data/wallpapers.json",{cache:"no-cache"}).then(response=>{if(!response.ok)throw new Error("catalog");return response.json()}).then(async data=>{render(data);await loadStats()}).catch(()=>{
    feed.innerHTML='<div class="parati-loading">No pudimos cargar el catálogo. Vuelve a intentarlo.</div>';
  });
})();