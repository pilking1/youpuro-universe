(() => {
  'use strict';
  const stage=document.getElementById('home-3d-stage');
  if(!stage)return;
  const count=document.getElementById('home-3d-count');
  const position=document.getElementById('home-3d-position');
  const preview=document.getElementById('gallery-preview');
  const PORTAL_IMAGE='https://i.postimg.cc/BQVBgWX5/file-0000000036e88212888d91f1c88f59a7.png';
  let cards=[],rendered=[],current=0,autoTimer=null,pointerStartX=null,pointerStartY=null,suppressClick=false,wrapIndex=-1,wrapDirection=0,turnTimer=null;

  const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  function scheduleAuto(){clearTimeout(autoTimer);if(cards.length>1&&!document.hidden)autoTimer=setTimeout(()=>move(1),3000);}

  function normalize(items){
    return (Array.isArray(items)?items:[]).filter(item=>item&&item.image).map(item=>({
      id:item.id||'',title:item.title||'Fondo YouPuro',character:item.character||'YouPuro Universe',image:item.image
    }));
  }

  function buildCards(){
    rendered=cards.map(item=>{
      const button=document.createElement('button');
      button.type='button';
      button.className='home-3d-card is-hidden';
      button.dataset.open=item.id;
      button.setAttribute('aria-label','Ver '+item.title);
      button.innerHTML='<span class="home-3d-card-inner">'+
        '<span class="home-3d-card-face home-3d-card-front"><img alt=""><span class="home-3d-caption">'+esc(item.character)+'<b>'+esc(item.title)+'</b></span></span>'+
        '<span class="home-3d-card-face home-3d-card-back" aria-hidden="true"><img alt="" loading="lazy" decoding="async"><span class="home-3d-portal-label">YOUPURO UNIVERSE</span></span>'+
        '</span>';
      const front=button.querySelector('.home-3d-card-front img');
      front.src=item.image;front.alt=item.title;front.loading='eager';front.decoding='async';
      button.querySelector('.home-3d-card-back img').src=PORTAL_IMAGE;
      return button;
    });
    stage.replaceChildren(...rendered);
  }

  function render(){
    if(!cards.length){
      stage.innerHTML="<p class='home-3d-empty'>No hay imágenes para mostrar.</p>";
      if(count)count.textContent='Colección vacía';
      if(position)position.textContent='00 / 00';
      return;
    }
    rendered.forEach((button,index)=>{
      let offset=(index-current+cards.length)%cards.length;
      if(offset>cards.length/2)offset-=cards.length;
      const visible=Math.abs(offset)<=2;
      const cls=!visible?'is-hidden':offset===0?'is-center':offset<0?'is-left-'+Math.abs(offset):'is-right-'+offset;
      button.className='home-3d-card '+cls+
        (index===wrapIndex?(wrapDirection>0?' is-wrap-next':wrapDirection<0?' is-wrap-prev':'')+(cards.length>5?' is-wrap-from-outside':''):'');
      button.tabIndex=visible?0:-1;
      button.setAttribute('aria-hidden',visible?'false':'true');
    });
    if(count)count.textContent=cards.length+(cards.length===1?' imagen':' imágenes');
    if(position)position.textContent=String(current+1).padStart(2,'0')+' / '+String(cards.length).padStart(2,'0');
  }

  function move(step){
    if(cards.length<2)return;
    const previous=current;
    current=(current+step+cards.length)%cards.length;
    wrapIndex=-1;wrapDirection=0;
    if(cards.length>=5&&step>0){wrapIndex=(previous+3)%cards.length;wrapDirection=1;}
    else if(cards.length>=5&&step<0){wrapIndex=(previous-3+cards.length)%cards.length;wrapDirection=-1;}
    render();
    clearTimeout(turnTimer);
    const inner=rendered[current]?.querySelector('.home-3d-card-inner');
    if(inner){inner.classList.remove('is-turning');void inner.offsetWidth;inner.classList.add('is-turning');turnTimer=setTimeout(()=>inner.classList.remove('is-turning'),1250);}
    if(wrapIndex!==-1){const index=wrapIndex;setTimeout(()=>{if(wrapIndex===index){wrapIndex=-1;wrapDirection=0;render();}},760);}
    scheduleAuto();
  }

  async function init(){
    try{
      const response=await fetch('/data/wallpapers.json',{cache:'no-store'});
      if(!response.ok)throw new Error('No se pudo cargar el catálogo');
      const data=await response.json();
      cards=normalize(data.wallpapers);
    }catch(error){
      console.warn('YouPuro 3D: usando las tarjetas visibles como respaldo.',error);
      cards=normalize(Array.from(preview?.querySelectorAll('.wallpaper-card')||[]).map(card=>({
        id:card.dataset.id,
        title:card.querySelector('.card-meta strong')?.textContent,
        character:card.querySelector('.card-meta small')?.textContent,
        image:card.querySelector('.artwork img')?.dataset.fullSrc||card.querySelector('.artwork img')?.src
      })));
    }
    if(!cards.length){
      stage.innerHTML="<p class='home-3d-empty'>No se pudo cargar la colección. Intenta recargar.</p>";
      if(count)count.textContent='No se pudo cargar';
      return;
    }
    buildCards();render();scheduleAuto();
  }

  document.addEventListener('click',event=>{
    if(event.target.closest('[data-home-3d-prev]'))move(-1);
    if(event.target.closest('[data-home-3d-next]'))move(1);
  });
  stage.addEventListener('pointerdown',event=>{
    if(event.pointerType==='mouse'&&event.button!==0)return;
    pointerStartX=event.clientX;pointerStartY=event.clientY;clearTimeout(autoTimer);
  },{passive:true});
  stage.addEventListener('pointerup',event=>{
    if(pointerStartX===null||pointerStartY===null)return;
    const dx=event.clientX-pointerStartX,dy=event.clientY-pointerStartY;
    pointerStartX=null;pointerStartY=null;
    if(Math.abs(dx)>38&&Math.abs(dx)>Math.abs(dy)*1.15){
      suppressClick=true;move(dx<0?1:-1);setTimeout(()=>{suppressClick=false;},350);
    }else scheduleAuto();
  },{passive:true});
  stage.addEventListener('pointercancel',()=>{pointerStartX=null;pointerStartY=null;scheduleAuto();},{passive:true});
  stage.addEventListener('click',event=>{
    if(!suppressClick)return;
    event.preventDefault();event.stopPropagation();suppressClick=false;
  },true);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)clearTimeout(autoTimer);else scheduleAuto();});
  init();
})();