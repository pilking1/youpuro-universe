(() => {
'use strict';
const gallery=document.getElementById('gallery'),stage=document.getElementById('cylinder-3d-stage');
if(!gallery||!stage)return;
const count=document.getElementById('cylinder-3d-count'),position=document.getElementById('cylinder-3d-position');
let items=[],active=0,startX=null,autoTimer=null,resizeTimer=null,effectTimer=null;
const reducedMotion=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function collect(){
 const next=Array.from(gallery.querySelectorAll('.wallpaper-card')).map(card=>{const im=card.querySelector('.artwork img');if(!im)return null;return{id:card.dataset.id||'',src:im.currentSrc||im.src,fullSrc:im.dataset.fullSrc||im.src,alt:im.alt||'Fondo YouPuro',title:card.querySelector('.card-meta strong')?.textContent||'Fondo YouPuro',character:card.querySelector('.card-meta small')?.textContent||'YouPuro Universe'};}).filter(Boolean);
 if(next.map(x=>x.id+'|'+x.src).join('||')===items.map(x=>x.id+'|'+x.src).join('||'))return;
 for(let i=next.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[next[i],next[j]]=[next[j],next[i]];}
 items=next;active=items.length?Math.floor(Math.random()*items.length):0;build();render();
}
function makeCard(role){
 const card=document.createElement('button');card.type='button';card.className='cylinder-3d-card floating-3d-card '+(role==='center'?'floating-center':'floating-side floating-'+role);card.dataset.role=role;
 card.innerHTML='<span class="floating-3d-image-wrap"><img alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer"><i aria-hidden="true"></i></span><span class="floating-3d-caption"></span>';
 card.addEventListener('click',()=>{if(role!=='center'){move(role==='left'?-1:1);return;}const original=Array.from(gallery.querySelectorAll('.wallpaper-card')).find(x=>(x.dataset.id||'')===(items[active]?.id||''));if(original)original.click();});
 card.addEventListener('pointermove',e=>{if(e.pointerType==='touch'||reducedMotion||role!=='center')return;const r=card.getBoundingClientRect(),x=(e.clientX-r.left)/r.width-.5,y=(e.clientY-r.top)/r.height-.5;card.style.setProperty('--tilt-y',(x*10)+'deg');card.style.setProperty('--tilt-x',(-y*8)+'deg');});
 card.addEventListener('pointerleave',()=>{card.style.setProperty('--tilt-y','0deg');card.style.setProperty('--tilt-x','0deg');});
 return card;
}
function build(){stage.replaceChildren();if(!items.length)return;stage.append(makeCard('left'),makeCard('center'),makeCard('right'));}
function paintCard(card,index){
 const item=items[(index+items.length)%items.length];if(!item)return;
 const img=card.querySelector('img');img.src=item.src;img.alt=item.alt;card.querySelector('.floating-3d-caption').innerHTML=esc(item.character)+'<b>'+esc(item.title)+'</b>';card.setAttribute('aria-label','Abrir '+item.title);
}
function render(){
 if(!items.length){count.textContent='No hay imágenes disponibles';position.textContent='00 / 00';return;}
 if(stage.querySelectorAll('.floating-3d-card').length!==3)build();
 paintCard(stage.querySelector('[data-role="left"]'),active-1);
 paintCard(stage.querySelector('[data-role="center"]'),active);
 paintCard(stage.querySelector('[data-role="right"]'),active+1);
 count.textContent=items.length+(items.length===1?' imagen':' imágenes');position.textContent=String(active+1).padStart(2,'0')+' / '+String(items.length).padStart(2,'0');
 const center=stage.querySelector('[data-role="center"]');center.classList.remove('floating-arrive');void center.offsetWidth;center.classList.add('floating-arrive');
}
function move(step){if(items.length<2)return;active=(active+step+items.length)%items.length;render();schedule();}
function schedule(){clearTimeout(autoTimer);if(reducedMotion||document.hidden||items.length<2)return;autoTimer=setTimeout(()=>move(1),5200);}
document.addEventListener('click',e=>{if(e.target.closest('[data-cylinder-prev]'))move(-1);if(e.target.closest('[data-cylinder-next]'))move(1);});
stage.addEventListener('pointerdown',e=>{if(e.pointerType==='mouse'&&e.button!==0)return;startX=e.clientX;clearTimeout(autoTimer);},{passive:true});
stage.addEventListener('pointerup',e=>{if(startX===null)return;const d=e.clientX-startX;startX=null;if(Math.abs(d)>35)move(d<0?1:-1);else schedule();},{passive:true});
stage.addEventListener('pointercancel',()=>{startX=null;schedule();},{passive:true});
document.addEventListener('visibilitychange',()=>document.hidden?clearTimeout(autoTimer):schedule());
window.addEventListener('resize',()=>{clearTimeout(resizeTimer);resizeTimer=setTimeout(render,160);},{passive:true});
new MutationObserver(()=>{collect();schedule();}).observe(gallery,{childList:true,subtree:true});
const surprise=document.getElementById('surprise-weather'),layer=document.getElementById('weather-surprise-layer');
function launchSurprise(){
 if(!surprise||!layer)return;
 clearTimeout(effectTimer);layer.replaceChildren();
 const type=Math.floor(Math.random()*3),scene=document.createElement('div');scene.className='weather-scene '+(type===0?'scene-fireworks':type===1?'scene-rain':'scene-lightning');
 if(type===0){for(let i=0;i<4;i++){const burst=document.createElement('i');burst.className='firework-burst';burst.style.setProperty('--x',(15+Math.random()*70)+'%');burst.style.setProperty('--y',(15+Math.random()*55)+'%');burst.style.setProperty('--delay',(Math.random()*.65)+'s');scene.append(burst);}}
 else {const cloud=document.createElement('i');cloud.className='storm-cloud';scene.append(cloud);if(type===1){const rain=document.createElement('i');rain.className='rain-curtain';scene.append(rain);}else{const bolt=document.createElement('i');bolt.className='lightning-bolt';scene.append(bolt);}}
 layer.append(scene);layer.classList.add('is-active');surprise.classList.add('is-surprising');
 effectTimer=setTimeout(()=>{layer.classList.remove('is-active');surprise.classList.remove('is-surprising');setTimeout(()=>layer.replaceChildren(),650);},type===0?3000:4200);
}
surprise?.addEventListener('click',launchSurprise);
collect();schedule();
})();