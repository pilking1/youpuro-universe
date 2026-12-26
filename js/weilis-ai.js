(()=>{"use strict";
const $=s=>document.querySelector(s),message=$("#ai-message");
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
let state=null;
function say(text,error=false){message.textContent=text;message.classList.toggle("error",error)}
async function api(url,options){const r=await fetch(url,{credentials:"same-origin",cache:"no-store",...options,headers:{"Content-Type":"application/json",...(options?.headers||{})}});const p=await r.json().catch(()=>({}));if(!r.ok)throw new Error(p.error||"No se pudo completar la operación.");return p}
async function send(action,data={}){return api("/api/admin/characters/ai",{method:"POST",body:JSON.stringify({action,...data})})}
function render(){
 if(!state)return;
 const enabled=!!Number(state.settings?.ai_enabled);
 const autonomous=!!Number(state.settings?.autonomous_enabled);
 $("#ai-status").textContent=enabled?"ACTIVADA":"DESACTIVADA";
 $("#ai-status").classList.toggle("enabled",enabled);
 $("#ai-toggle").textContent=enabled?"Desactivar IA":"Activar IA";
 $("#ai-toggle").disabled=!state.aiAvailable;
 $("#ai-generate").disabled=!enabled||!state.aiAvailable;
 $("#autonomy-status").textContent=autonomous?"ACTIVADA":"DESACTIVADA";
 $("#autonomy-status").classList.toggle("enabled",autonomous);
 $("#ai-autonomy-toggle").textContent=autonomous?"Desactivar publicaciones automáticas":"Permitir publicaciones automáticas";
 $("#ai-autonomy-toggle").disabled=!enabled||!state.aiAvailable;
 $("#ai-binding-note").textContent=state.aiAvailable?"Workers AI está conectado. La IA podrá generar borradores y, si activas la autonomía, publicar como máximo una vez cada 24 horas.":"Falta configurar el binding AI de Workers AI en Cloudflare Pages. La IA seguirá desactivada hasta conectarlo.";
 $("#ai-usage").textContent=state.usage.used+" de "+state.usage.limit+" generaciones · "+state.usage.day+" UTC";
 $("#ai-examples").innerHTML=state.examples.length?state.examples.map(x=>'<article class="ai-item"><div class="ai-meta">'+esc(x.category)+' · '+new Date(x.created_at*1000).toLocaleString()+'</div><p>'+esc(x.body)+'</p><div class="ai-actions"><button class="danger" data-delete-example="'+esc(x.id)+'" type="button">Eliminar ejemplo</button></div></article>').join(""):'<div class="ai-empty">Todavía no hay ejemplos. Agrega publicaciones para comenzar a enseñar a Weilis.</div>';
 $("#ai-drafts").innerHTML=state.drafts.length?state.drafts.map(x=>'<article class="ai-item"><div class="ai-meta">'+esc(x.status)+' · '+new Date(x.created_at*1000).toLocaleString()+'</div><p>'+esc(x.body)+'</p>'+(x.status==="pending"?'<div class="ai-actions"><button data-publish="'+esc(x.id)+'" type="button">Publicar en Weilis</button><button class="danger" data-reject="'+esc(x.id)+'" type="button">Rechazar</button></div>':'')+'</article>').join(""):'<div class="ai-empty">Todavía no hay borradores.</div>';
}
async function load(){say("");try{state=await api("/api/admin/characters/ai");$("#weilis-ai-identity").textContent="@"+state.character.username+" · OWNER";render()}catch(e){say(e.message,true);}}
async function start(){try{const s=await api("/api/auth/session");if(!s.user||s.user.username.toLowerCase()!=="youpuro"||s.access?.role!=="owner"){location.replace("/");return}await load()}catch{location.replace("/")}}
$("#ai-example-form").addEventListener("submit",async e=>{e.preventDefault();const text=$("#ai-example").value.trim();if(!text)return;const button=e.submitter;button.disabled=true;say("Guardando ejemplo…");try{await send("add_example",{text,category:$("#ai-category").value});$("#ai-example").value="";await load();say("Ejemplo agregado a la biblioteca de Weilis.")}catch(err){say(err.message,true)}finally{button.disabled=false}});
$("#ai-toggle").addEventListener("click",async()=>{const enabled=!Number(state?.settings?.ai_enabled);try{await send("set_enabled",{enabled});await load();say(enabled?"IA activada.":"IA desactivada; también se detuvo la autonomía.")}catch(e){say(e.message,true)}});
$("#ai-autonomy-toggle").addEventListener("click",async()=>{const enabled=!Number(state?.settings?.autonomous_enabled);try{await send("set_autonomous",{enabled});await load();say(enabled?"Publicación autónoma activada. Weilis publicará como máximo una vez cada 24 horas.":"Publicación autónoma desactivada.")}catch(e){say(e.message,true)}});
$("#ai-generate").addEventListener("click",async e=>{const button=e.currentTarget;button.disabled=true;say("Generando borrador…");try{await send("generate_draft");await load();say("Borrador creado. Revísalo antes de publicarlo.")}catch(err){say(err.message,true)}finally{render()}});
document.addEventListener("click",async e=>{const del=e.target.closest("[data-delete-example]"),pub=e.target.closest("[data-publish]"),rej=e.target.closest("[data-reject]");try{if(del){await send("delete_example",{id:del.dataset.deleteExample});await load();say("Ejemplo eliminado.")}else if(pub){pub.disabled=true;await send("review_draft",{id:pub.dataset.publish,decision:"publish"});await load();say("Publicación publicada en el perfil de Weilis.")}else if(rej){rej.disabled=true;await send("review_draft",{id:rej.dataset.reject,decision:"reject"});await load();say("Borrador rechazado.")}}catch(err){say(err.message,true)}});
start();
})();