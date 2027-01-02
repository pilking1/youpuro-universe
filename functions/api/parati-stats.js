import { getSession, accountActorHash, hashHex, checkOrigin } from "./_account.js";
import { getAccountAccess } from "./_permissions.js";
import { interactionsDb, interactionsFrozen, FROZEN_CODE, FROZEN_MESSAGE } from "../_lib/interactions.js";
import { normalizeView, recordView, getViewCounts } from "../_lib/views.js";

const JSON_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store, max-age=0"
};

function json(data, status=200) {
  return new Response(JSON.stringify(data), {status, headers:JSON_HEADERS});
}

function validVisitor(value) {
  return typeof value==="string" && /^[a-f0-9-]{36}$/i.test(value);
}

function validImageId(value) {
  return typeof value==="string" && value.length>0 && value.length<=180 && /^[a-zA-Z0-9_-]+$/.test(value);
}

async function hashVisitor(value) {
  return hashHex("youpuro-visitor:" + value);
}

async function resolveActor(context, visitorId) {
  const user = await getSession(context);
  if (user) return accountActorHash(user.id);
  if (validVisitor(visitorId)) return hashVisitor(visitorId);
  return null;
}

// Devuelve 403 antes de permitir cualquier operación a una cuenta suspendida.
// No convierte una sesión suspendida en visitante anónimo.
export async function suspendedAccountResponse(context) {
  const user = await getSession(context);
  if (!user) return null;
  const access = await getAccountAccess(context.env.PARATI_DB, user.id);
  if (!access.isBanned) return null;
  return json({
    error: "La cuenta está suspendida.",
    code: "account_suspended",
    suspension: access.activeBan
  }, 403);
}

async function readCounts(db,imageIds,visitorHash) {
  if(!imageIds.length)return {};
  const placeholders=imageIds.map(()=>"?").join(",");
  const statement=db.prepare(
    "SELECT image_id, reaction, COUNT(*) AS total, " +
    "SUM(CASE WHEN visitor_hash = ? THEN 1 ELSE 0 END) AS mine " +
    "FROM parati_reactions WHERE image_id IN ("+placeholders+") GROUP BY image_id, reaction"
  ).bind(visitorHash,...imageIds);
  const result=await statement.all();
  const items={};
  for(const id of imageIds)items[id]={stars:0,saves:0,views:0,starred:false,saved:false};
  for(const row of result.results||[]){
    const item=items[row.image_id];
    if(!item)continue;
    if(row.reaction==="star"){item.stars=Number(row.total)||0;item.starred=Number(row.mine)>0}
    if(row.reaction==="save"){item.saves=Number(row.total)||0;item.saved=Number(row.mine)>0}
  }
  const viewCounts=await getViewCounts(db,imageIds);
  for(const id of imageIds)items[id].views=viewCounts.get(id)||0;
  return items;
}

function openInteractions(env) {
  try { return interactionsDb(env); } catch { return null; }
}

export async function onRequestGet(context) {
  const db=openInteractions(context.env);
  if(!db)return json({error:"La base de datos de interacciones no está configurada."},503);
  try {
    const suspended = await suspendedAccountResponse(context);
    if (suspended) return suspended;
    const params=new URL(context.request.url).searchParams;
    const ids=[...new Set((params.get("ids")||"").split(",").filter(Boolean))];
    const visitor=params.get("visitor");
    if(!ids.length||ids.length>70||ids.some(id=>!validImageId(id))){
      return json({error:"Solicitud de contadores no válida."},400);
    }
    const visitorHash=await resolveActor(context,visitor);
    if(!visitorHash)return json({error:"Identificador de visitante no válido."},400);
    return json({items:await readCounts(db,ids,visitorHash)});
  }catch{
    return json({error:"No se pudieron consultar los contadores."},500);
  }
}

export async function onRequestPost(context) {
  const db=openInteractions(context.env);
  if(!db)return json({error:"La base de datos de interacciones no está configurada."},503);
  if(!checkOrigin(context.request))return json({error:"Solicitud no permitida."},403);
  try {
    const suspended = await suspendedAccountResponse(context);
    if (suspended) return suspended;
  } catch {
    return json({error:"No se pudo verificar el estado de la cuenta."},500);
  }
  if(interactionsFrozen(context.env))return json({error:FROZEN_MESSAGE,code:FROZEN_CODE},503);
  let body;
  try{body=await context.request.json()}catch{return json({error:"El cuerpo JSON no es válido."},400)}
  if(body?.action==="view"){
    try{
      const visitorHash=await resolveActor(context,body.visitorId);
      if(!visitorHash)return json({error:"Identificador de visitante no válido."},400);
      const parsed=normalizeView(body,visitorHash);
      if(!parsed.ok)return json({error:"Evento de visita no válido.",code:parsed.error},400);
      const result=await recordView(db,parsed.value);
      return json({ok:true,counted:result.counted,views:result.views,eventId:parsed.value.eventId});
    }catch{
      return json({error:"No se pudo registrar la visita."},500);
    }
  }
  const {imageId,reaction,active,visitorId}=body||{};
  if(!validImageId(imageId)||!["star","save"].includes(reaction)||typeof active!=="boolean"){
    return json({error:"Reacción no válida."},400);
  }
  try{
    const visitorHash=await resolveActor(context,visitorId);
    if(!visitorHash)return json({error:"Identificador de visitante no válido."},400);
    if(active){
      await db.prepare(
        "INSERT INTO parati_reactions (image_id, reaction, visitor_hash) VALUES (?, ?, ?) " +
        "ON CONFLICT(image_id, reaction, visitor_hash) DO NOTHING"
      ).bind(imageId,reaction,visitorHash).run();
    }else{
      await db.prepare(
        "DELETE FROM parati_reactions WHERE image_id = ? AND reaction = ? AND visitor_hash = ?"
      ).bind(imageId,reaction,visitorHash).run();
    }
    const items=await readCounts(db,[imageId],visitorHash);
    return json({item:items[imageId]});
  }catch{
    return json({error:"No se pudo actualizar la reacción."},500);
  }
}
