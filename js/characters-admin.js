(()=>{
"use strict";
const $=s=>document.querySelector(s), list=$("#character-list"), select=$("#character-name"), message=$("#character-message");
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
async function api(url,options){const r=await fetch(url,{credentials:"same-origin",cache:"no-store",...options,headers:{"Content-Type":"application/json",...(options?.headers||{})}});const p=await r.json().catch(()=>({}));if(!r.ok)throw new Error(p.error||"No se pudo completar la operación.");return p}
function say(t,error=false){message.textContent=t;message.classList.toggle("error",error)}
function render(items){
 $("#character-count").textContent=items.length+" personajes reservados";
 const available=items.filter(x=>!x.exists);
 select.innerHTML='<option value="">Selecciona un personaje…</option>'+available.map(x=>'<option value="'+esc(x.name)+'">'+esc(x.name)+'</option>').join("");
 select.disabled=!available.length;
 $("#character-form button").disabled=!available.length;
 list.innerHTML=items.map(x=>'<article class="user-card"><div class="user-head"><div class="user-info"><img class="user-avatar" src="'+esc(x.avatarUrl||"/assets/icons/avatar-default.svg")+'" alt=""><div><div class="username">'+esc(x.name)+'</div><div class="user-meta">'+(x.exists?'Cuenta creada: @'+esc(x.username):'Todavía no tiene cuenta')+'</div></div></div><span class="role character-label">PERSONAJE</span></div><div class="character-card-actions">'+(x.exists?'<a href="'+esc(x.profileUrl)+'">Abrir perfil ↗</a>'+(x.name.toLowerCase()==="weilis"?' · <a href="/admin/personajes/weilis/">Centro de aprendizaje AI ↗</a>':''):'<span class="user-meta">Disponible para crear</span>')+'</div></article>').join("");
 if(!items.length)list.innerHTML='<div class="empty">No hay personajes reservados.</div>';
}
async function load(){
 say("");list.innerHTML='<div class="loading">Cargando personajes…</div>';
 try{const p=await api("/api/admin/characters");render(p.characters||[])}
 catch(e){say(e.message,true);list.innerHTML='<div class="empty">No se pudo cargar el catálogo.</div>'}
}
async function start(){
 try{const p=await api("/api/auth/session");if(!p.user||p.user.username.toLowerCase()!=="youpuro"||p.access?.role!=="owner"){location.replace("/");return}
 $("#character-identity").textContent="@"+p.user.username+" · OWNER";
 await load();
 }catch{location.replace("/")}
}
$("#character-form").addEventListener("submit",async e=>{
 e.preventDefault();if(!select.value)return;
 const button=e.submitter;button.disabled=true;say("Creando cuenta…");
 try{const p=await api("/api/admin/characters",{method:"POST",body:JSON.stringify({name:select.value})});say("Cuenta @"+p.username+" creada. Ya puedes abrir su perfil y administrarlo desde allí.");await load()}
 catch(error){say(error.message,true)}
 finally{button.disabled=false}
});
$("#character-refresh").addEventListener("click",load);start();
})();