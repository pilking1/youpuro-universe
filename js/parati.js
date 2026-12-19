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
  let wallpapers=[];
  let favorites=readSet(FAV_KEY);
  let stars=readSet(STAR_KEY);
  let toastTimer=0;
  function readSet(key){try{const v=JSON.parse(localStorage.getItem(key)||"[]");return new Set(Array.isArray(v)?v.filter(x=>typeof x==="string"):[])}catch{return new Set()}}
  function writeSet(key,set){try{localStorage.setItem(key,JSON.stringify([...set]))}catch{}}
  function safe(value){return String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
  function notice(message){toastNode.textContent=message;toastNode.classList.add("show");clearTimeout(toastTimer);toastTimer=setTimeout(()=>toastNode.classList.remove("show"),2400)}
  function characterName(id,data){return data.characters.find(x=>x.id===id)?.name||id||"YouPuro Universe"}
  function animate(post){post.classList.remove("animate-star");void post.offsetWidth;post.classList.add("animate-star");setTimeout(()=>post.classList.remove("animate-star"),1200)}
  function updateButtons(post,item){
    const star=post.querySelector(".parati-star"),heart=post.querySelector(".parati-heart");
    star.classList.toggle("starred",stars.has(item.id));star.querySelector(".action-label").textContent=stars.has(item.id)?"Con estrella":"Estrella";
    heart.classList.toggle("saved",favorites.has(item.id));heart.querySelector(".action-label").textContent=favorites.has(item.id)?"Guardado":"Guardar";
  }
  function toggleStar(item,post){if(stars.has(item.id)){stars.delete(item.id);notice("Quitaste tu estrella");}else{stars.add(item.id);animate(post);notice("¡Tu estrella quedó añadida!");}writeSet(STAR_KEY,stars);updateButtons(post,item)}
  function toggleFavorite(item,post){if(favorites.has(item.id)){favorites.delete(item.id);notice("Eliminado de Favoritos");}else{favorites.add(item.id);notice("Guardado en Favoritos");}writeSet(FAV_KEY,favorites);updateButtons(post,item)}
  function postMarkup(item,data){
    const title=safe(item.title||characterName(item.character,data));
    const character=safe(characterName(item.character,data));
    const src=safe(item.image);
    return '<article class="parati-post" data-id="'+safe(item.id)+'"><div class="parati-image-fallback"></div><img class="parati-image" src="'+src+'" alt="'+title+'" loading="lazy" decoding="async" referrerpolicy="no-referrer"><div class="parati-orbit" aria-hidden="true"></div><div class="parati-info"><div class="parati-character">'+character+'</div><h2>'+title+'</h2><p>'+safe((item.tags||[]).slice(0,3).join(" · "))+'</p></div><div class="parati-rail"><button class="parati-action parati-star" type="button" aria-label="Dar estrella"><span class="parati-action-icon">✦</span><span class="action-label">Estrella</span></button><button class="parati-action parati-heart" type="button" aria-label="Guardar en Favoritos"><span class="parati-action-icon">♥</span><span class="action-label">Guardar</span></button></div></article>';
  }
  function render(data){
    wallpapers=data.wallpapers.filter(item=>item&&typeof item.id==="string"&&typeof item.image==="string"&&/^https:\/\//.test(item.image));
    if(!wallpapers.length){feed.innerHTML='<div class="parati-loading">No hay imágenes disponibles en el catálogo.</div>';return}
    feed.innerHTML=wallpapers.map(item=>postMarkup(item,data)).join("");
    feed.querySelectorAll(".parati-post").forEach(post=>{
      const item=wallpapers.find(x=>x.id===post.dataset.id);
      post.querySelector(".parati-star").addEventListener("click",()=>toggleStar(item,post));
      post.querySelector(".parati-heart").addEventListener("click",()=>toggleFavorite(item,post));
      let lastTap=0;
      post.querySelector(".parati-image").addEventListener("click",()=>{
        const now=Date.now();
        if(now-lastTap<330){toggleStar(item,post);lastTap=0}else lastTap=now;
      });
      updateButtons(post,item);
    });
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
  feedTab.addEventListener("click",()=>show("feed"));
  savedTab.addEventListener("click",()=>show("saved"));
  const normalize=value=>String(value||"").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]+/g," ").trim();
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
    const seen=new Set(data.wallpapers.map(item=>(item.image||"")+"|"+item.character));
    const ids=new Set(data.wallpapers.map(item=>item.id));
    for(const file of Array.isArray(files)?files:[]){
      if(!file||!file.fileId||!file.url||!file.url.startsWith("https://"))continue;
      const name=String(file.name||"").trim();
      if(!name||!/\.(jpe?g|png|webp|avif|gif)$/i.test(name))continue;
      const searchable=normalize([name,...(Array.isArray(file.tags)?file.tags:[])].join(" "));
      const matches=imageRules.filter(([,pattern])=>pattern.test(searchable)).map(([id])=>id);
      for(const character of matches){
        const id="imagekit-"+String(file.fileId).replace(/[^a-z0-9_-]/gi,"")+"-"+character;
        const pair=file.url+"|"+character;
        if(seen.has(pair)||ids.has(id))continue;
        const title=name.replace(/\.[^.]+$/,"").replace(/[_-]+/g," ").replace(/\s+/g," ").trim();
        data.wallpapers.push({id,character,title,image:file.url,download:file.url,tags:Array.isArray(file.tags)?file.tags:[]});
        seen.add(pair);ids.add(id);
      }
    }
  }
  async function loadCatalog(){
    const [catalogResult,imageKitResult]=await Promise.allSettled([
      fetch("/data/wallpapers.json",{cache:"no-store"}).then(r=>{if(!r.ok)throw new Error("catalog");return r.json()}),
      fetch("/api/imagekit",{cache:"no-store"}).then(r=>{if(!r.ok)throw new Error("imagekit");return r.json()})
    ]);
    let data=catalogResult.status==="fulfilled"?catalogResult.value:{characters:[],wallpapers:[]};
    if(!Array.isArray(data.characters))data.characters=[];
    if(!Array.isArray(data.wallpapers))data.wallpapers=[];
    if(imageKitResult.status==="fulfilled")addImageKitFiles(data,imageKitResult.value.files);
    render(data);
  }
  loadCatalog().catch(()=>{
    feed.innerHTML='<div class="parati-loading">No pudimos cargar las imágenes. Vuelve a intentarlo.</div>';
  });
})();