(() => {
  "use strict";
  const feed=document.getElementById("feed");
  const refreshIndicator=document.createElement("div");
  refreshIndicator.className="parati-refresh-indicator";
  refreshIndicator.setAttribute("role","status");
  refreshIndicator.setAttribute("aria-live","polite");
  refreshIndicator.textContent="↓ Desliza para actualizar";
  const savedView=document.getElementById("saved-view");
  const savedGrid=document.getElementById("saved-grid");
  const savedEmpty=document.getElementById("saved-empty");
  const feedTab=document.getElementById("feed-tab");
  const savedTab=document.getElementById("saved-tab");
  const totalNode=document.getElementById("star-total");
  const globalTotalNode=document.getElementById("star-global-total");
  const nav=document.getElementById("parati-tabs");
  let currentView="feed";
  const reduceMotion=window.matchMedia?matchMedia("(prefers-reduced-motion: reduce)"):{matches:false};
  const toastNode=document.getElementById("parati-toast");
  const prefsToggle=document.getElementById("parati-preferences-toggle");
  const prefsPanel=document.getElementById("parati-preferences");
  prefsToggle?.addEventListener("click",event=>{event.preventDefault();event.stopPropagation();const opening=prefsPanel?.hidden??false;if(!prefsPanel)return;prefsPanel.hidden=!opening;prefsPanel.style.display=opening?"block":"none";prefsToggle.setAttribute("aria-expanded",String(opening));if(opening)renderPreferences()});
  prefsPanel?.addEventListener("click",event=>event.stopPropagation());
  document.addEventListener("click",event=>{if(prefsPanel&&!prefsPanel.hidden&&!prefsPanel.contains(event.target)&&!prefsToggle?.contains(event.target)){prefsPanel.hidden=true;prefsPanel.style.display="none";prefsToggle?.setAttribute("aria-expanded","false")}});
  document.addEventListener("keydown",event=>{if(event.key==="Escape"&&prefsPanel&&!prefsPanel.hidden){prefsPanel.hidden=true;prefsPanel.style.display="none";prefsToggle?.setAttribute("aria-expanded","false")}});
  const PREFS_KEY="yu-preferences";
  const FEED_LAST_KEY="yu-parati-last-first";
  const FAV_KEY="yu-favorites",STAR_KEY="yu-parati-stars",VISITOR_KEY="yu-parati-visitor";
  const STATS_URL="/api/parati-stats";
  let wallpapers=[],feedItems=[],characters=[],favorites=readSet(FAV_KEY),stars=readSet(STAR_KEY);
  let preferences=readPreferences();
  let stats=new Map(),statsAvailable=false,toastTimer=0,hintShown=false;
  let pullStartY=0,pullDistance=0,pulling=false,refreshing=false;
  const inFlight=new Set();
  const historySeen=new Set();
  const visitorId=getVisitorId();
  let viewTracker=null;
  import("./views-tracker.js").then(({createViewTracker})=>{
    viewTracker=createViewTracker({root:feed,getVisitorId:()=>visitorId,onResult:result=>{
      const current=stats.get(result.contentId)||{stars:0,saves:0,starred:false,saved:false,views:0};
      if(Number.isFinite(result.views))current.views=result.views;
      stats.set(result.contentId,current);
      const item=wallpapers.find(entry=>entry.id===result.contentId);
      if(item)updatePost(item);
    },onError:()=>{}});
    feed.querySelectorAll(".parati-post").forEach(post=>viewTracker.observe(post,{contentType:"image",contentId:post.dataset.id}));
    viewTracker.flush();
  }).catch(()=>{});
  const palettes={
    weilis:["#8b5cf6","#39ff88"],
    pyrapuro:["#39ff88","#8b5cf6"],pexvell:["#ffc83d","#8b5cf6"],
    interguene:["#22d3ee","#8b5cf6"],embajador:["#6d4cff","#ffc83d"],
    "eztelion-7":["#c026d3","#39ff88"],zeltraunia:["#8b5cf6","#22d3ee"],
    "aqua-sirenin":["#22d3ee","#8b5cf6"]
  };
  // Avatar por personaje: utiliza la imagen cargada más recientemente en ImageKit.
  let characterAvatars=new Map();
  function imageTimestamp(item){
    const raw=item?.createdAt||item?.updatedAt||"";
    if(typeof raw==="number"&&Number.isFinite(raw))return raw;
    const parsed=Date.parse(String(raw));
    return Number.isFinite(parsed)?parsed:0;
  }
  function rebuildCharacterAvatars(){
    const latest=new Map();
    for(const item of wallpapers){
      if(!item||typeof item.character!=="string"||typeof item.image!=="string")continue;
      const timestamp=imageTimestamp(item);
      const current=latest.get(item.character);
      if(!current||timestamp>current.timestamp){
        latest.set(item.character,{src:item.thumbnail||item.image,timestamp});
      }
    }
    characterAvatars=new Map([...latest].map(([id,value])=>[id,value.src]));
  }
  function getCharacterAvatar(character){
    return characterAvatars.get(character)||"/assets/icons/icon.svg";
  }

  function readSet(key){try{const value=JSON.parse(localStorage.getItem(key)||"[]");return new Set(Array.isArray(value)?value.filter(x=>typeof x==="string"):[])}catch{return new Set()}}
  function readPreferences(){
    try{
      const value=JSON.parse(localStorage.getItem(PREFS_KEY)||"{}");
      return value&&typeof value==="object"&&!Array.isArray(value)&&Array.isArray(value.interests)
        ?{interests:value.interests.filter(id=>typeof id==="string").slice(0,30)}:{interests:[]};
    }catch{return {interests:[]}}
  }
  function savePreferences(){
    try{
      localStorage.setItem(PREFS_KEY,JSON.stringify(preferences));
      window.dispatchEvent(new CustomEvent("yu:account-preferences-changed",{detail:preferences}));
    }catch{notice("No se pudieron guardar tus gustos en este dispositivo.")}
  }
  function shuffle(items){
    const result=[...items];
    for(let i=result.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[result[i],result[j]]=[result[j],result[i]]}
    return result;
  }
  function buildFeedOrder(){
    const pool=[...wallpapers],total=pool.length;
    if(total<2)return pool;
    const personalCount=Math.floor(total*.4),recentCount=Math.round(total*.2),randomCount=total-personalCount-recentCount;
    const weights=new Map();
    const addWeight=(id,amount)=>{const item=wallpapers.find(entry=>entry.id===id);if(item)weights.set(item.character,(weights.get(item.character)||0)+amount)};
    preferences.interests.forEach(id=>weights.set(id,(weights.get(id)||0)+10));
    stars.forEach(id=>addWeight(id,5));
    favorites.forEach(id=>addWeight(id,3));
    readSet("yu-history").forEach(id=>addWeight(id,1));
    const personalized=shuffle(pool.filter(item=>(weights.get(item.character)||0)>0)
      .sort((a,b)=>(weights.get(b.character)||0)-(weights.get(a.character)||0))).slice(0,personalCount);
    const used=new Set(personalized.map(item=>item.id));
    const remaining=pool.filter(item=>!used.has(item.id));
    const dated=remaining.filter(item=>Number.isFinite(Date.parse(item.createdAt||"")));
    const recent=dated.sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt)).slice(0,recentCount);
    recent.forEach(item=>used.add(item.id));
    const rest=pool.filter(item=>!used.has(item.id));
    const random=shuffle(rest).slice(0,randomCount);
    const chosen=[...personalized,...recent,...random];
    if(chosen.length<total){
      const chosenIds=new Set(chosen.map(item=>item.id));
      chosen.push(...shuffle(pool.filter(item=>!chosenIds.has(item.id))));
    }
    const ordered=shuffle(chosen);
    // Evita que la primera recomendación sea la misma que se mostró en la visita anterior.
    // El orden completo sigue mezclándose en cada carga; esta pequeña memoria solo evita repetir la portada.
    try{
      const previousFirst=localStorage.getItem(FEED_LAST_KEY);
      if(ordered.length>1&&ordered[0].id===previousFirst){
        const nextIndex=ordered.findIndex(item=>item.id!==previousFirst);
        if(nextIndex>0)ordered.push(...ordered.splice(0,nextIndex));
      }
      if(ordered[0])localStorage.setItem(FEED_LAST_KEY,ordered[0].id);
    }catch{}
    return ordered;
  }
  function renderPreferences(){
    if(!prefsPanel)return;
    prefsPanel.innerHTML='<div class="parati-preferences-heading"><strong>Personaliza el Visor</strong><span>Elige los universos que quieres ver más.</span></div>'+
      '<div class="parati-interest-list">'+characters.map(item=>'<button type="button" class="parati-interest '+(preferences.interests.includes(item.id)?'selected':'')+'" data-interest="'+safe(item.id)+'" aria-pressed="'+String(preferences.interests.includes(item.id))+'">'+safe(item.name)+'</button>').join("")+'</div>'+
      '<button type="button" class="parati-interest-reset" id="parati-interest-reset">Restablecer gustos</button>';
    prefsPanel.querySelectorAll("[data-interest]").forEach(button=>button.addEventListener("click",()=>{
      const id=button.dataset.interest;
      preferences.interests=preferences.interests.includes(id)?preferences.interests.filter(value=>value!==id):[...preferences.interests,id];
      savePreferences();renderPreferences();feedItems=buildFeedOrder();render();feed.scrollTop=0;
    }));
    prefsPanel.querySelector("#parati-interest-reset")?.addEventListener("click",()=>{
      preferences={interests:[]};savePreferences();renderPreferences();feedItems=buildFeedOrder();render();feed.scrollTop=0;
    });
  }
  function writeSet(key,set){
    try{
      localStorage.setItem(key,JSON.stringify([...set]));
      if(key===FAV_KEY)window.dispatchEvent(new CustomEvent("yu:favorites-changed",{detail:{ids:[...set]}}));
      if(key===STAR_KEY)window.dispatchEvent(new CustomEvent("yu:stars-changed",{detail:{ids:[...set]}}));
    }catch{notice("No se pudo guardar el cambio en este dispositivo.")}
  }
  function getVisitorId(){
    try{
      let id=localStorage.getItem(VISITOR_KEY);
      if(id&&/^[a-f0-9-]{36}$/i.test(id))return id;
      id=typeof crypto!=="undefined"&&crypto.randomUUID?crypto.randomUUID():"xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g,c=>{const r=Math.random()*16|0;return(c==="x"?r:(r&3|8)).toString(16)});
      localStorage.setItem(VISITOR_KEY,id);
      return id;
    }catch{return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g,c=>{const r=Math.random()*16|0;return(c==="x"?r:(r&3|8)).toString(16)})}
  }
  function safe(value){return String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
  function normalize(value){return String(value||"").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]+/g," ").trim()}
  function notice(message){toastNode.textContent=message;toastNode.classList.add("show");clearTimeout(toastTimer);toastTimer=setTimeout(()=>toastNode.classList.remove("show"),2800)}
  function characterName(id){return characters.find(item=>item.id===id)?.name||id||"YouPuro Universe"}
  function palette(id){return palettes[id]||["#8b5cf6","#39ff88"]}
  // ---- Destello de estrella: flash, rayos, anillos, chispas y una estrella que vuela al contador ----
  function celebrate(post,origin){
    const stage=post.querySelector(".parati-stage");
    stage.classList.remove("go");void stage.offsetWidth;stage.classList.add("go");
    setTimeout(()=>stage.classList.remove("go"),1200);
    if(reduceMotion.matches)return;
    const rect=stage.getBoundingClientRect();
    const x=origin?origin.x:rect.left+rect.width/2,y=origin?origin.y:rect.top+rect.height*.45;
    const lx=x-rect.left,ly=y-rect.top;
    const colors=["#ffffff","#ffe9a0","#d9a8ff","#a855f7","#ffc83d"];
    let sparks="";
    for(let i=0;i<18;i++){
      const angle=Math.round((360/18)*i+(Math.random()*16-8));
      const dist=Math.round(70+Math.random()*(i%2?110:70));
      const size=i%3===0?Math.round(11+Math.random()*7):Math.round(3+Math.random()*4);
      sparks+='<i class="fx-spark'+(i%3===0?' k':'')+'" style="--a:'+angle+'deg;--d:'+dist+'px;--s:'+size+'px;--c:'+colors[i%colors.length]+';--t:'+(Math.random()*.12).toFixed(2)+'s;--dur:'+(.7+Math.random()*.5).toFixed(2)+'s"></i>';
    }
    const layer=document.createElement("div");
    layer.className="fx-layer";layer.setAttribute("aria-hidden","true");
    layer.innerHTML='<div class="fx-flash" style="--x:'+lx+'px;--y:'+ly+'px"></div>'+
      '<div class="fx-burst" style="left:'+lx+'px;top:'+ly+'px"><i class="fx-ring"></i><i class="fx-ring r2"></i>'+
      '<i class="fx-flare"></i><i class="fx-flare v"></i><i class="fx-flare d1"></i><i class="fx-flare d2"></i>'+sparks+'</div>';
    stage.appendChild(layer);
    setTimeout(()=>layer.remove(),1500);
    flyStar(post,x,y);
    if(navigator.vibrate)try{navigator.vibrate(12)}catch{}
  }
  function flyStar(post,x,y){
    const target=post.querySelector(".parati-star .parati-action-icon");
    if(!target||!target.animate)return;
    const tr=target.getBoundingClientRect();
    if(!tr.width)return;
    const tx=tr.left+tr.width/2,ty=tr.top+tr.height/2;
    const at=(scale,rot,px,py)=>"translate("+px+"px,"+py+"px) translate(-50%,-50%) scale("+scale+") rotate("+rot+"deg)";
    const trail=6;
    for(let i=trail;i>=0;i--){
      const lead=i===0,el=document.createElement("i");
      el.className="fx-flyer"+(lead?"":" ghost");el.setAttribute("aria-hidden","true");
      el.innerHTML="<b></b>";document.body.appendChild(el);
      const o=lead?1:Math.max(.08,.6-i*.09);
      const frames=[
        {transform:at(0,-40,x,y),opacity:0,offset:0},
        {transform:at(1.55,0,x,y),opacity:lead?1:0,offset:.28},
        {transform:at(1.3,24,x,y),opacity:lead?1:0,offset:.42},
        {transform:at(.5,400,tx,ty),opacity:lead?1:0,offset:1}
      ];
      if(!lead)frames[2].opacity=o,frames[3].opacity=0;
      const anim=el.animate(frames,{duration:1100,delay:i*40,easing:"cubic-bezier(.45,0,.2,1)",fill:"both"});
      anim.finished.then(()=>{el.remove();if(lead)landStar(post)}).catch(()=>el.remove());
    }
  }
  function landStar(post){
    const star=post.querySelector(".parati-star");
    if(!star)return;
    star.classList.remove("landed");void star.offsetWidth;star.classList.add("landed");
    setTimeout(()=>star.classList.remove("landed"),900);
  }
  function pop(button){button.classList.remove("pop");void button.offsetWidth;button.classList.add("pop")}
  function updateTotal(){totalNode.textContent=formatCount(stars.size);updateGlobalTotal()}
  function updateGlobalTotal(){if(globalTotalNode)globalTotalNode.textContent=formatCount([...stats.values()].reduce((sum,item)=>sum+(Number(item?.stars)||0),0))}
  function updateButtons(post,item){
    const star=post.querySelector(".parati-star"),heart=post.querySelector(".parati-heart");
    const hasStar=stars.has(item.id),hasFavorite=favorites.has(item.id),itemStats=stats.get(item.id);
    star.classList.toggle("starred",hasStar);star.querySelector(".action-label").textContent=hasStar?"Con estrella":"Estrella";
    star.setAttribute("aria-pressed",String(hasStar));star.setAttribute("aria-label",hasStar?"Quitar estrella":"Dar estrella");
    heart.classList.toggle("saved",hasFavorite);heart.querySelector(".action-label").textContent=hasFavorite?"Guardado":"Guardar";
    heart.setAttribute("aria-pressed",String(hasFavorite));heart.setAttribute("aria-label",hasFavorite?"Quitar de Favoritos":"Guardar en Favoritos");
    star.querySelector("[data-count]").textContent=statsAvailable?formatCount(itemStats?.stars||0):"—";
    heart.querySelector("[data-count]").textContent=statsAvailable?formatCount(itemStats?.saves||0):"—";
    const viewNode=post.querySelector('[data-count="views"]');
    if(viewNode)viewNode.textContent=statsAvailable?formatCount(itemStats?.views||0):"—";
    star.disabled=inFlight.has(item.id+"|star");heart.disabled=inFlight.has(item.id+"|save");
  }
  function formatCount(value){
    const n=Number(value)||0;
    if(n>=1000000)return (n/1000000).toFixed(n<10000000?1:0).replace(/\.0$/,"")+"M";
    if(n>=1000)return (n/1000).toFixed(n<10000?1:0).replace(/\.0$/,"")+"K";
    return String(n);
  }
  function updatePost(item){const post=feed.querySelector('.parati-post[data-id="'+CSS.escape(item.id)+'"]');if(post)updateButtons(post,item)}
  async function sendReaction(itemId,reaction,active){
    const response=await fetch(STATS_URL,{
      method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({imageId:itemId,reaction,active,visitorId})
    });
    const payload=await response.json().catch(()=>({}));
    if(payload.code==="account_suspended")location.replace("/cuenta-suspendida.html");
    if(!response.ok||!payload.item)throw new Error(payload.error||"No se pudo guardar la reacción.");
    return payload.item;
  }
  async function toggleReaction(item,post,reaction,force,origin){
    const key=item.id+"|"+reaction;
    if(inFlight.has(key))return;
    const set=reaction==="star"?stars:favorites;
    const wasActive=set.has(item.id);
    if(force&&wasActive){celebrate(post,origin);return}
    const next=!wasActive;
    if(next)set.add(item.id);else set.delete(item.id);
    writeSet(reaction==="star"?STAR_KEY:FAV_KEY,set);
    if(reaction==="star"&&next)celebrate(post,origin);
    updateButtons(post,item);updateTotal();
    if(!statsAvailable){
      notice(reaction==="save"?(next?"Guardado en este dispositivo. El contador compartido aún no está disponible.":"Eliminado de este dispositivo. El contador compartido aún no está disponible."):"El contador compartido aún no está disponible.");
      return;
    }
    inFlight.add(key);updateButtons(post,item);
    try{
      const itemStats=await sendReaction(item.id,reaction,next);
      stats.set(item.id,itemStats);
      if(itemStats.starred)stars.add(item.id);else stars.delete(item.id);
      if(itemStats.saved)favorites.add(item.id);else favorites.delete(item.id);
      writeSet(STAR_KEY,stars);writeSet(FAV_KEY,favorites);
      notice(reaction==="star"?(next?"¡Tu estrella quedó añadida!":"Quitaste tu estrella"):(next?"Guardado en Favoritos":"Eliminado de Favoritos"));
    }catch{
      if(wasActive)set.add(item.id);else set.delete(item.id);
      writeSet(reaction==="star"?STAR_KEY:FAV_KEY,set);
      notice("No se pudo actualizar el contador compartido. Inténtalo de nuevo.");
    }finally{
      inFlight.delete(key);updateButtons(post,item);updateTotal();
    }
  }
  function toggleStar(item,post,force,origin){toggleReaction(item,post,"star",force,origin)}
  function toggleFavorite(item,post){toggleReaction(item,post,"save",false)}
  function postMarkup(item,index,total){
    const title=safe(item.title||characterName(item.character));
    const handle=safe(String(item.character||"youpuro").toLowerCase().replace(/[^a-z0-9]/g,""));
    const avatar=safe(getCharacterAvatar(item.character));
    const colors=palette(item.character);
    const pinkVerified=["weilis","zeltraunia","aquasirenin","eztelion7"].includes(handle);
    const extra=item.description&&item.description!==item.title?'<p class="parati-description">'+safe(item.description)+'</p>':"";
    const tags=Array.isArray(item.tags)?item.tags.filter(x=>typeof x==="string").slice(0,3).map(x=>"#"+safe(x.replace(/^#/,"").replace(/\s+/g,""))).join(" "):"";
    const image=safe(item.thumbnail||item.image);
    const progress=Math.max(3,Math.round((index+1)/Math.max(total,1)*100));
    return '<article class="parati-post" data-id="'+safe(item.id)+'" style="--glow:'+colors[0]+'55;--tone-a:'+colors[0]+'66;--tone-b:'+colors[1]+'44;--shadow:'+colors[0]+';--progress:'+progress+'%">'+
      '<div class="parati-frame">'+
      '<div class="parati-stage"><div class="parati-art"><img class="parati-image" src="'+image+'" alt="'+title+'" loading="lazy" decoding="async" referrerpolicy="no-referrer"></div></div>'+
      '<div class="parati-scrim" aria-hidden="true"></div>'+
      '<div class="parati-rail">'+
        '<button class="parati-action parati-star" type="button" aria-label="Dar estrella"><span class="parati-action-icon" aria-hidden="true"><i class="parati-star-shape"></i><i class="parati-twinkle t1"></i><i class="parati-twinkle t2"></i><i class="parati-twinkle t3"></i></span><span class="action-label">Estrella</span><span class="action-count" data-count="stars">—</span></button>'+
        '<button class="parati-action parati-heart" type="button" aria-label="Guardar en Favoritos"><span class="parati-action-icon" aria-hidden="true"><i class="parati-heart-shape"></i></span><span class="action-label">Guardar</span><span class="action-count" data-count="saves">—</span></button>'+
        '<span class="parati-view-count" aria-label="Visualizaciones"><span data-count="views">—</span> vistas</span>'+
      '</div>'+
      '<div class="parati-info"><div class="parati-author"><span class="parati-avatar" aria-hidden="true"><img src="'+avatar+'" alt="" width="40" height="40" loading="lazy" decoding="async" referrerpolicy="no-referrer"></span><span class="parati-handle">@'+handle+'</span><span class="parati-verified'+(pinkVerified?" parati-verified--pink":"")+'" role="img" aria-label="Cuenta verificada"></span></div><h2 class="parati-title">'+title+'</h2>'+extra+(tags?'<div class="parati-tags">'+tags+'</div>':'')+'</div>'+
      (hintShown?'':'<div class="parati-hint">Toca dos veces la imagen para dar estrella</div>')+
      '<div class="parati-progress" aria-hidden="true"><i></i></div>'+
      '</div></article>';
  }
  const postObserver="IntersectionObserver" in window?new IntersectionObserver(entries=>{
    entries.forEach(entry=>entry.target.classList.toggle("in-view",entry.isIntersecting&&entry.intersectionRatio>=.6));
  },{root:feed,threshold:[0,.6,1]}):null;
  function render(){
    if(!wallpapers.length){feed.innerHTML='<div class="parati-loading">No hay imágenes disponibles en el catálogo.</div>';updateTotal();return}
    feedItems=feedItems.length?feedItems:buildFeedOrder();
    postObserver?.disconnect();
    feed.querySelectorAll(".parati-post").forEach(post=>viewTracker?.unobserve(post));
    feed.innerHTML="";
    feed.appendChild(refreshIndicator);
    feed.insertAdjacentHTML("beforeend",feedItems.map((item,index)=>postMarkup(item,index,feedItems.length)).join(""));
    feed.querySelectorAll(".parati-post").forEach(post=>{
      const item=wallpapers.find(entry=>entry.id===post.dataset.id);
      const stage=post.querySelector(".parati-stage"),star=post.querySelector(".parati-star"),heart=post.querySelector(".parati-heart");
      let lastTap=0,lastX=0,lastY=0;
      stage.addEventListener("click",event=>{
        const now=Date.now();
        if(now-lastTap<330&&Math.hypot(event.clientX-lastX,event.clientY-lastY)<64){lastTap=0;toggleStar(item,post,true,{x:event.clientX,y:event.clientY});hideHint()}
        else{lastTap=now;lastX=event.clientX;lastY=event.clientY}
      });
      star.addEventListener("click",()=>{pop(star);toggleStar(item,post,false);hideHint()});
      heart.addEventListener("click",()=>{pop(heart);toggleFavorite(item,post)});
      updateButtons(post,item);
      postObserver?.observe(post);
      viewTracker?.observe(post,{contentType:"image",contentId:item.id});
    });
    updateTotal();
  }
  function hideHint(){if(hintShown)return;hintShown=true;feed.querySelectorAll(".parati-hint").forEach(node=>node.classList.add("off"))}
  function drawSaved(){
    const items=wallpapers.filter(item=>favorites.has(item.id));
    savedGrid.innerHTML=items.map((item,index)=>'<button class="saved-card" type="button" style="--i:'+Math.min(index,12)+'" data-id="'+safe(item.id)+'"><img src="'+safe(item.thumbnail||item.image)+'" alt="" loading="lazy"><span>'+safe(item.title||characterName(item.character))+'</span></button>').join("");
    savedEmpty.hidden=items.length>0;
    savedGrid.querySelectorAll(".saved-card").forEach(card=>card.addEventListener("click",()=>{
      const target=feed.querySelector('[data-id="'+CSS.escape(card.dataset.id)+'"]');
      show("feed");if(target)target.scrollIntoView({block:"start"});
    }));
  }
  function placeIndicator(){
    const tab=currentView==="saved"?savedTab:feedTab;
    if(!nav||!tab)return;
    nav.style.setProperty("--ind-x",(tab.offsetLeft-4)+"px");
    nav.style.setProperty("--ind-w",(tab.offsetWidth+8)+"px");
  }
  function closePreferences(){
    if(!prefsPanel||prefsPanel.hidden)return;
    prefsPanel.hidden=true;prefsPanel.style.display="none";prefsToggle?.setAttribute("aria-expanded","false");
  }
  function show(which){
    const saved=which==="saved",target=saved?"saved":"feed";
    if(target===currentView)return;
    currentView=target;
    // El Visor queda a la derecha y Favoritos a la izquierda: al cambiar, los paneles se deslizan en horizontal.
    feed.classList.toggle("is-after",saved);
    savedView.classList.toggle("is-before",!saved);
    feed.inert=saved;savedView.inert=!saved;
    feed.setAttribute("aria-hidden",String(saved));savedView.setAttribute("aria-hidden",String(!saved));
    feedTab.classList.toggle("active",!saved);savedTab.classList.toggle("active",saved);
    feedTab.setAttribute("aria-selected",String(!saved));savedTab.setAttribute("aria-selected",String(saved));
    placeIndicator();closePreferences();
    if(saved){drawSaved();savedView.scrollTop=0}
  }
  window.addEventListener("yu:account-data-loaded",()=>{
    favorites=readSet(FAV_KEY);stars=readSet(STAR_KEY);preferences=readPreferences();renderPreferences();
    feed.querySelectorAll(".parati-post").forEach(post=>{
      const item=wallpapers.find(entry=>entry.id===post.dataset.id);
      if(item)updateButtons(post,item);
    });
    updateTotal();
    if(currentView==="saved")drawSaved();
    refreshVisibleStats();
  });
  feedTab.addEventListener("click",()=>show("feed"));savedTab.addEventListener("click",()=>show("saved"));
  // Deslizar en horizontal también cambia de sección.
  let swipeX=0,swipeY=0,swipeTrack=false;
  document.addEventListener("touchstart",event=>{
    if(event.touches.length!==1||event.target.closest?.("#parati-preferences,dialog"))return;
    swipeTrack=true;swipeX=event.touches[0].clientX;swipeY=event.touches[0].clientY;
  },{passive:true});
  document.addEventListener("touchend",event=>{
    if(!swipeTrack)return;swipeTrack=false;
    const touch=event.changedTouches[0],dx=touch.clientX-swipeX,dy=touch.clientY-swipeY;
    if(Math.abs(dx)<70||Math.abs(dx)<Math.abs(dy)*1.6)return;
    if(dx<0&&currentView==="saved")show("feed");
    else if(dx>0&&currentView==="feed")show("saved");
  },{passive:true});
  window.addEventListener("resize",placeIndicator);
  placeIndicator();
  if(document.fonts&&document.fonts.ready)document.fonts.ready.then(placeIndicator);
  setTimeout(placeIndicator,500);

  async function refreshFeed(){
    if(refreshing)return;
    refreshing=true;
    refreshIndicator.classList.add("refreshing");
    refreshIndicator.textContent="Actualizando el Visor…";
    try{
      await loadCatalog();
      feed.scrollTop=0;
      refreshIndicator.textContent="¡El Visor está actualizado!";
    }catch{
      refreshIndicator.textContent="No se pudo actualizar. Inténtalo de nuevo.";
    }finally{
      refreshing=false;
      refreshIndicator.classList.remove("refreshing");
      setTimeout(()=>{
        if(!pulling&&!refreshing)refreshIndicator.textContent="↓ Desliza para actualizar";
      },1800);
    }
  }

  feed.addEventListener("touchstart",event=>{
    if(refreshing||currentView==="saved"||feed.scrollTop>0)return;
    const touch=event.touches[0];
    pullStartY=touch.clientY;
    pullDistance=0;
    pulling=true;
  },{passive:true});
  feed.addEventListener("touchmove",event=>{
    if(!pulling||refreshing)return;
    const touch=event.touches[0];
    const delta=touch.clientY-pullStartY;
    if(delta<=0){pullDistance=0;refreshIndicator.style.setProperty("--pull-progress","0");return}
    if(feed.scrollTop>0){pulling=false;return}
    pullDistance=Math.min(delta*.55,110);
    refreshIndicator.style.setProperty("--pull-progress",String(pullDistance));
    refreshIndicator.classList.add("pulling");
    refreshIndicator.textContent=pullDistance>=78?"↑ Suelta para actualizar":"↓ Desliza para actualizar";
    if(delta>8)event.preventDefault();
  },{passive:false});
  const finishPull=()=>{
    if(!pulling)return;
    pulling=false;
    refreshIndicator.classList.remove("pulling");
    refreshIndicator.style.removeProperty("--pull-progress");
    if(pullDistance>=78)refreshFeed();
    else if(!refreshing)refreshIndicator.textContent="↓ Desliza para actualizar";
    pullDistance=0;
  };
  feed.addEventListener("touchend",finishPull,{passive:true});
  feed.addEventListener("touchcancel",finishPull,{passive:true});

  feed.addEventListener("error",event=>{
    const image=event.target;
    if(!(image instanceof HTMLImageElement)||!image.classList.contains("parati-image"))return;
    image.classList.add("image-unavailable");
    image.alt="Imagen no disponible";
    image.removeAttribute("src");
  },true);
  const imageRules=[
    ["weilis",/(?:^|[^a-z])weilis[a-z0-9]*(?:[^a-z]|$)/],
    ["pyrapuro",/(?:^|[^a-z])pyrapuro[a-z0-9]*(?:[^a-z]|$)/],
    ["pexvell",/(?:^|[^a-z])pexvell[a-z0-9]*(?:[^a-z]|$)/],
    ["interguene",/(?:^|[^a-z])interguene[a-z0-9]*(?:[^a-z]|$)/],
    ["embajador",/(?:^|[^a-z])(?:embajador|gueneponense)[a-z0-9]*(?:[^a-z]|$)/],
    ["eztelion-7",/\beztelion\s+7\b/],
    ["zeltraunia",/\bzeltraunia\b/],
    ["aqua-sirenin",/\baqua\s+sirenin\b/]
  ];
  function addImageKitFiles(data,files){
    const seen=new Set(data.wallpapers.map(item=>(item.image||"")+"|"+item.character)),ids=new Set(data.wallpapers.map(item=>item.id));
    for(const file of Array.isArray(files)?files:[]){
      if(!file||!file.fileId||!file.url||!/^https:\/\//i.test(file.url))continue;
      const name=String(file.name||"").trim();
      if(!name||! /\.(jpe?g|png|webp|avif|gif)$/i.test(name))continue;
      const searchable=normalize([name,...(Array.isArray(file.tags)?file.tags:[])].join(" "));
      const matches=imageRules.filter(([,pattern])=>pattern.test(searchable)).map(([id])=>id);
      for(const character of matches){
        const id="imagekit-"+String(file.fileId).replace(/[^a-z0-9_-]/gi,"")+"-"+character,pair=file.url+"|"+character;
        if(seen.has(pair)||ids.has(id))continue;
        const title=name.replace(/\.[^.]+$/,"").replace(/[_-]+/g," ").replace(/\s+/g," ").trim();
        data.wallpapers.push({id,character,title,image:file.url,download:file.url,tags:Array.isArray(file.tags)?file.tags:[],createdAt:file.createdAt||file.updatedAt||""});
        seen.add(pair);ids.add(id);
      }
    }
  }
  async function requestStats(ids){
    const result=new Map();
    const chunks=[];
    for(let i=0;i<ids.length;i+=70)chunks.push(ids.slice(i,i+70));
    for(const chunk of chunks){
      const query="?ids="+encodeURIComponent(chunk.join(","))+"&visitor="+encodeURIComponent(visitorId);
      const response=await fetch(STATS_URL+query,{cache:"no-store"});
      const payload=await response.json().catch(()=>({}));
      if(payload.code==="account_suspended")location.replace("/cuenta-suspendida.html");
      if(!response.ok||!payload.items)throw new Error(payload.error||"No se pudieron cargar los contadores.");
      Object.entries(payload.items).forEach(([id,value])=>result.set(id,value));
    }
    return result;
  }
  async function loadStats(){
    if(!wallpapers.length)return;
    try{
      let loaded=await requestStats(wallpapers.map(item=>item.id));
      const migrations=[];
      wallpapers.forEach(item=>{
        const value=loaded.get(item.id)||{};
        if(stars.has(item.id)&&!value.starred)migrations.push(sendReaction(item.id,"star",true));
        if(favorites.has(item.id)&&!value.saved)migrations.push(sendReaction(item.id,"save",true));
      });
      if(migrations.length){await Promise.all(migrations);loaded=await requestStats(wallpapers.map(item=>item.id))}
      stats=loaded;statsAvailable=true;
      wallpapers.forEach(item=>{
        const value=stats.get(item.id)||{};
        if(value.starred)stars.add(item.id);else stars.delete(item.id);
        if(value.saved)favorites.add(item.id);else favorites.delete(item.id);
      });
      writeSet(STAR_KEY,stars);writeSet(FAV_KEY,favorites);
      feed.querySelectorAll(".parati-post").forEach(post=>{
        const item=wallpapers.find(entry=>entry.id===post.dataset.id);
        if(item)updateButtons(post,item);
      });
      updateTotal();
      refreshVisibleStats();
    }catch{
      statsAvailable=false;
      feed.querySelectorAll(".parati-post").forEach(post=>{
        const item=wallpapers.find(entry=>entry.id===post.dataset.id);
        if(item)updateButtons(post,item);
      });
      notice("Los contadores compartidos necesitan conexión con el servidor.");
    }
  }
  function markViewed(id){
    if(!id||historySeen.has(id))return;
    historySeen.add(id);
    window.dispatchEvent(new CustomEvent("yu:history-viewed",{detail:{id}}));
  }
  async function refreshVisibleStats(){
    if(document.hidden)return;
    const ids=[...feed.querySelectorAll(".parati-post")].filter(post=>{
      const rect=post.getBoundingClientRect();
      return rect.top<window.innerHeight&&rect.bottom>0;
    }).map(post=>post.dataset.id).filter(Boolean);
    ids.forEach(markViewed);
    if(!statsAvailable||!ids.length)return;
    try{
      const fresh=await requestStats(ids);
      fresh.forEach((value,id)=>{stats.set(id,value);const item=wallpapers.find(entry=>entry.id===id);if(item)updatePost(item)});updateGlobalTotal();
    }catch{}
  }
  let scrollStatsTimer=0;
  feed.addEventListener("scroll",()=>{
    clearTimeout(scrollStatsTimer);
    scrollStatsTimer=setTimeout(refreshVisibleStats,450);
  },{passive:true});
  document.addEventListener("visibilitychange",()=>{if(!document.hidden)refreshVisibleStats()});
  window.addEventListener("focus",refreshVisibleStats);
  setInterval(refreshVisibleStats,8000);

  async function loadCatalog(){
    const [catalogResult,imageKitResult]=await Promise.allSettled([
      fetch("/data/wallpapers.json",{cache:"no-store"}).then(response=>{if(!response.ok)throw new Error("catalog");return response.json()}),
      fetch("/api/imagekit",{cache:"no-store"}).then(response=>{if(!response.ok)throw new Error("imagekit");return response.json()})
    ]);
    const data=catalogResult.status==="fulfilled"?catalogResult.value:{characters:[],wallpapers:[]};
    if(!Array.isArray(data.characters))data.characters=[];
    if(!Array.isArray(data.wallpapers))data.wallpapers=[];
    characters=data.characters;
    if(imageKitResult.status==="fulfilled")addImageKitFiles(data,imageKitResult.value.files);
    wallpapers=data.wallpapers.filter(item=>item&&typeof item.id==="string"&&typeof item.image==="string"&&(/^(https:\/\/|\/)/i).test(item.image));
    rebuildCharacterAvatars();
    renderPreferences();
    feedItems=buildFeedOrder();
    render();
    await loadStats();
  }
  loadCatalog().catch(()=>{feed.innerHTML='<div class="parati-loading">No pudimos cargar las imágenes. Vuelve a intentarlo.</div>'});
})();
