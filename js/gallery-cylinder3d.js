(() => {
'use strict';
const gallery=document.getElementById('gallery'),stage=document.getElementById('cylinder-3d-stage');
if(!gallery||!stage)return;
const count=document.getElementById('cylinder-3d-count'),position=document.getElementById('cylinder-3d-position');
let items=[],active=0,startX=null,autoTimer=null,resizeTimer=null;
const reducedMotion=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function collect(){
const next=Array.from(gallery.querySelectorAll('.wallpaper-card')).map(card=>{const im=card.querySelector('.artwork img');if(!im)return null;return{id:card.dataset.id||'',src:im.currentSrc||im.src,fullSrc:im.dataset.fullSrc||im.src,alt:im.alt||'Fondo YouPuro',title:card.querySelector('.card-meta strong')?.textContent||'Fondo YouPuro',character:card.querySelector('.card-meta small')?.textContent||'YouPuro Universe'};}).filter(Boolean);
if(next.map(x=>x.id+'|'+x.src).join('||')===items.map(x=>x.id+'|'+x.src).join('||'))return;
// Mezcla aleatoria independiente para el visualizador cilindrico.
for(let i=next.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[next[i],next[j]]=[next[j],next[i]];}
items=next;active=items.length?Math.floor(Math.random()*items.length):0;build();render();
}
function build(){
stage.replaceChildren();if(!items.length)return;
const card=document.createElement('button');card.type='button';card.className='cylinder-3d-card floating-3d-card';card.innerHTML='<span class="floating-3d-image-wrap"><img alt="" loading="eager" fetchpriority="high" referrerpolicy="no-referrer"><i aria-hidden="true"></i></span><span class="floating-3d-caption"></span>';stage.append(card);
const heroImage=card.querySelector('img');
heroImage.addEventListener('error',()=>{
 const item=items[active];
 if(item?.fullSrc && heroImage.src!==item.fullSrc){heroImage.src=item.fullSrc;return;}
 if(!heroImage.dataset.referrerRetried){heroImage.dataset.referrerRetried='true';heroImage.referrerPolicy='no-referrer';heroImage.src=heroImage.src;return;}
 const placeholder=document.createElement('span');placeholder.className='floating-3d-fallback';placeholder.textContent='Imagen temporalmente no disponible';heroImage.replaceWith(placeholder);
});
card.addEventListener('click',()=>{const original=Array.from(gallery.querySelectorAll('.wallpaper-card')).find(x=>(x.dataset.id||'')===(items[active]?.id||''));if(original)original.click();});
card.addEventListener('pointermove',e=>{if(e.pointerType==='touch'||reducedMotion)return;const r=card.getBoundingClientRect(),x=(e.clientX-r.left)/r.width-.5,y=(e.clientY-r.top)/r.height-.5;card.style.setProperty('--tilt-y',(x*13)+'deg');card.style.setProperty('--tilt-x',(-y*10)+'deg');});
card.addEventListener('pointerleave',()=>{card.style.setProperty('--tilt-y','0deg');card.style.setProperty('--tilt-x','0deg');});
}
function render(){
const card=stage.querySelector('.floating-3d-card');if(!items.length||!card){count.textContent='No hay imágenes disponibles';position.textContent='00 / 00';return;}
const item=items[active];card.querySelector('img').src=item.src;card.querySelector('img').alt=item.alt;card.querySelector('.floating-3d-caption').innerHTML=esc(item.character)+'<b>'+esc(item.title)+'</b>';card.setAttribute('aria-label','Abrir '+item.title);
count.textContent=items.length+(items.length===1?' imagen':' imágenes');position.textContent=String(active+1).padStart(2,'0')+' / '+String(items.length).padStart(2,'0');
card.classList.remove('floating-arrive');void card.offsetWidth;card.classList.add('floating-arrive');
}
function move(step){if(items.length<2)return;active=(active+step+items.length)%items.length;render();schedule();}
function schedule(){clearTimeout(autoTimer);if(reducedMotion||document.hidden||items.length<2)return;autoTimer=setTimeout(()=>move(1),4800);}
document.addEventListener('click',e=>{if(e.target.closest('[data-cylinder-prev]'))move(-1);if(e.target.closest('[data-cylinder-next]'))move(1);});
stage.addEventListener('pointerdown',e=>{if(e.pointerType==='mouse'&&e.button!==0)return;startX=e.clientX;clearTimeout(autoTimer);},{passive:true});
stage.addEventListener('pointerup',e=>{if(startX===null)return;const d=e.clientX-startX;startX=null;if(Math.abs(d)>35)move(d<0?1:-1);else schedule();},{passive:true});
stage.addEventListener('pointercancel',()=>{startX=null;schedule();},{passive:true});
document.addEventListener('visibilitychange',()=>document.hidden?clearTimeout(autoTimer):schedule());
window.addEventListener('resize',()=>{clearTimeout(resizeTimer);resizeTimer=setTimeout(render,120);},{passive:true});
new MutationObserver(()=>{collect();schedule();}).observe(gallery,{childList:true,subtree:true});
collect();schedule();
})();