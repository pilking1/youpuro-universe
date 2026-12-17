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
 if(!surprise||!layer||reducedMotion)return;
 clearTimeout(effectTimer);
 layer.replaceChildren();
 document.body.classList.remove('ypu-shake-screen');
 const effects=['shake','code-rain','error-404','corrupt-text'];
 const type=effects[Math.floor(Math.random()*effects.length)];
 const scene=document.createElement('div');
 scene.className='weather-scene ypu-surprise-scene effect-'+type;
 const add=(tag,cls,textValue)=>{
  const el=document.createElement(tag);
  el.className=cls;
  if(textValue!==undefined)el.textContent=textValue;
  scene.append(el);
  return el;
 };
 if(type==='shake'){
  document.body.classList.add('ypu-shake-screen');
  add('div','ypu-shake-flash');
 }else if(type==='code-rain'){
  for(let i=0;i<34;i++){
   const column=add('i','ypu-code-column');
   column.textContent=Array.from({length:8+Math.floor(Math.random()*12)},()=>Math.random()<.5?'0':'1').join('\n');
   column.style.setProperty('--x',(i/34*100)+'%');
   column.style.setProperty('--delay',(Math.random()*1.4)+'s');
   column.style.setProperty('--speed',(1.5+Math.random()*1.8)+'s');
  }
  add('div','ypu-matrix-flash');
 }else if(type==='error-404'){
  add('div','ypu-error-scanlines');
  for(let i=0;i<9;i++){const bar=add('i','ypu-error-tear');bar.style.setProperty('--y',(8+i*10+Math.random()*5)+'%');bar.style.setProperty('--delay',(Math.random()*.35)+'s');}
  const panel=add('div','ypu-error-panel');
  const code=add('strong','ypu-error-code','404');
  const title=add('b','ypu-error-title','UNIVERSO NO ENCONTRADO');
  const detail=add('span','ypu-error-detail','La realidad solicitada no responde.');
  const status=add('small','ypu-error-status','REINICIANDO SISTEMA…');
  panel.append(code,title,detail,status);
 }else{
  add('div','ypu-corrupt-noise');
  for(let i=0;i<12;i++){const bar=add('i','ypu-corrupt-slice');bar.style.setProperty('--y',(Math.random()*100)+'%');bar.style.setProperty('--delay',(Math.random()*.4)+'s');}
  const panel=add('div','ypu-corrupt-panel');
  add('strong','ypu-corrupt-heading','SIGNAL CORRUPTED');
  const words=['Y0UPUR0_UN1VERSE','R3AL1DAD//FR4GM3NT4D','ERR0R_D1M3NS10NAL','S1ST3MA_N0_ENC0NTR4D0'];
  for(let i=0;i<4;i++)add('span','ypu-corrupt-line',words[Math.floor(Math.random()*words.length)]+' ▓▒░ '+Math.random().toString(16).slice(2,8).toUpperCase());
  panel.append(add('small','ypu-corrupt-footer','RECUPERANDO SEÑAL…'));
 }
 layer.append(scene);
 layer.classList.add('is-active');
 surprise.classList.add('is-surprising');
 if(type==='shake')document.querySelector('.cylinder-3d-shell')?.classList.add('ypu-shell-shake');
 if(type==='corrupt-text')document.querySelector('.cylinder-3d-shell')?.classList.add('ypu-glitch-active');
 effectTimer=setTimeout(()=>{
  layer.classList.remove('is-active');
  surprise.classList.remove('is-surprising');
  document.body.classList.remove('ypu-shake-screen');
  document.querySelector('.cylinder-3d-shell')?.classList.remove('ypu-shell-shake','ypu-glitch-active');
  setTimeout(()=>layer.replaceChildren(),500);
 },type==='shake'?1900:3600);
}
surprise?.addEventListener('click',launchSurprise);
collect();schedule();
})();