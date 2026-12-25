(()=>{
"use strict";
const $=s=>document.querySelector(s),usersNode=$("#admin-users"),message=$("#admin-message");
let actor=null,role=null;
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
async function api(url,options){const r=await fetch(url,{credentials:"same-origin",cache:"no-store",...options,headers:{"Content-Type":"application/json",...(options?.headers||{})}});const p=await r.json().catch(()=>({}));if(!r.ok)throw new Error(p.error||"No se pudo completar la operación.");return p}
function say(text,error=false){message.textContent=text;message.classList.toggle("error",error)}
function roleName(v){return ({owner:"Owner",admin:"Administrador",moderator:"Moderador",user:"Usuario"})[v]||v}
function actions(u){
 if(u.id===actor.id||u.role==="owner"||u.managed&&role!=="owner")return "";
 const a=[];
 if(role==="owner"&&!u.managed){
  if(u.role==="admin")a.push('<button class="action" data-action="revoke_role" data-role="admin">Quitar admin</button>');
  else a.push('<button class="action primary" data-action="grant_role" data-role="admin">Hacer admin</button>');
  if(u.role==="moderator")a.push('<button class="action" data-action="revoke_role" data-role="moderator">Quitar moderador</button>');
  else a.push('<button class="action primary" data-action="grant_role" data-role="moderator">Hacer moderador</button>');
 }else if(role==="admin"){
  if(u.role==="moderator")a.push('<button class="action" data-action="revoke_role" data-role="moderator">Quitar moderador</button>');
  else if(u.role==="user")a.push('<button class="action primary" data-action="grant_role" data-role="moderator">Hacer moderador</button>');
 }
 if(u.suspension&&(role==="owner"||role==="admin"))a.push('<button class="action" data-action="revoke_ban" data-ban="'+u.suspension.id+'">Levantar suspensión</button>');
 else if(!u.suspension&&(u.role==="user"&&(role==="owner"||role==="admin"||role==="moderator")||u.role==="moderator"&&(role==="owner"||role==="admin")))a.push('<button class="action danger" data-action="ban">Suspender</button>');
 return a.join("");
}
function render(users){
 $("#admin-count").textContent=users.length+" cuentas mostradas (máximo 200)";
 if(!users.length){usersNode.innerHTML='<div class="empty">No hay cuentas visibles para tu rol.</div>';return}
 usersNode.innerHTML=users.map(u=>'<article class="user-card" data-user="'+esc(u.id)+'"><div class="user-head"><div class="user-info">'+avatarImage(u.avatarUrl,'Foto de perfil de @'+u.username,'user-avatar')+'<div><div class="username">@'+esc(u.username)+'</div><div class="user-meta">Creada: '+(u.createdAt?new Date(u.createdAt*1000).toLocaleDateString():"—")+'</div></div></div><span class="role '+esc(u.role)+'">'+roleName(u.role)+'</span>'+(u.managed?'<span class="role character-label">PERSONAJE</span>':'')+'</div>'+
 (u.suspension?'<div class="suspension"><strong>Cuenta suspendida</strong>'+esc(u.suspension.reason)+'<br>Hasta: '+(u.suspension.expiresAt?new Date(u.suspension.expiresAt*1000).toLocaleString():"Permanente")+'</div>':'')+
 '<div class="user-actions">'+actions(u)+'</div></article>').join("");
 bindAvatarFallbacks(usersNode);
 usersNode.querySelectorAll("button[data-action]").forEach(b=>b.addEventListener("click",()=>act(b.closest("[data-user]").dataset.user,b)));
}
async function load({clearMessage=true}={}){
 if(clearMessage)say("");usersNode.innerHTML='<div class="loading">Cargando cuentas…</div>';
 try{const p=await api("/api/admin");render(p.users||[])}
 catch(e){say(e.message,true);usersNode.innerHTML='<div class="empty">No se pudo abrir la administración.</div>'}
}
async function act(userId,b){
 const action=b.dataset.action,body={action,userId};
 if(action==="ban"){const reason=prompt("Motivo de la suspensión:");if(!reason)return;const duration=prompt(role==="owner"||role==="admin"?"Duración en días o escribe PERMANENTE:":"Duración en días (máximo 7):","1");if(duration===null)return;body.reason=reason;if((role==="owner"||role==="admin")&&duration.trim().toUpperCase()==="PERMANENTE"){body.permanent=true}else{const days=Number(duration);if(!Number.isInteger(days)||days<1)return alert("Duración no válida.");body.days=days}}
 if(action==="revoke_ban"){if(!confirm("¿Levantar esta suspensión?"))return;body.banId=Number(b.dataset.ban);delete body.userId}
 if(action==="grant_role"||action==="revoke_role"){body.role=b.dataset.role;if(!confirm(action==="grant_role"?"¿Asignar este rol?":"¿Retirar este rol?"))return}
 b.disabled=true;say("Procesando…");
 try{const p=await api("/api/admin",{method:"POST",body:JSON.stringify(body)});await load({clearMessage:false});say("Acción completada para @"+(p.username||"la cuenta")+".")}
 catch(e){say(e.message,true);b.disabled=false}
}
async function start(){
 try{const p=await api("/api/auth/session");if(!p.user||!p.access||!["owner","admin","moderator"].includes(p.access.role)){location.replace("/");return}
 actor=p.user;role=p.access.role;$("#characters-link").hidden=!(role==="owner"&&actor.username.toLowerCase()==="youpuro");const identity=$("#admin-identity");identity.innerHTML=avatarImage(actor.avatarUrl,"","identity-avatar")+'<span>@'+esc(actor.username)+' · '+esc(roleName(role))+'</span>';bindAvatarFallbacks(identity);await load()
 }catch{location.replace("/")}
}
$("#admin-refresh").addEventListener("click",load);start();

const DEFAULT_AVATAR="/assets/icons/avatar-default.svg";
function avatarImage(url,alt,className){return '<img class="'+esc(className)+'" src="'+esc(url||DEFAULT_AVATAR)+'" alt="'+esc(alt||"")+'" data-avatar-image loading="lazy" decoding="async">'}
function bindAvatarFallbacks(root){root?.querySelectorAll("[data-avatar-image]").forEach(image=>image.addEventListener("error",()=>{image.src=DEFAULT_AVATAR},{once:true}))}
})();
