import { getSession, accountActorHash, hashHex, checkOrigin } from "./_account.js";
import { handleViewAction } from "../_lib/parati-views-handler.js";
import { getViewCounts } from "../_lib/views.js";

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

  // Fase 1: el contador agregado es la fuente principal. Si la migración aún no existe,
  // se conserva temporalmente la lectura antigua para que el endpoint siga siendo compatible.
  try {
    const views=await getViewCounts(db,"image",imageIds);
    for(const id of imageIds)items[id].views=Number(views.get(id))||0;
  } catch {
    const viewRows=await db.prepare(
      "SELECT image_id, COUNT(*) AS total FROM parati_views WHERE image_id IN ("+placeholders+") GROUP BY image_id"
    ).bind(...imageIds).all();
    for(const row of viewRows.results||[]){
      if(items[row.image_id])items[row.image_id].views=Number(row.total)||0;
    }
  }
  return items;
}

export async function onRequestGet(context) {
  const db=context.env.PARATI_DB;
  if(!db)return json({error:"Falta configurar la base de datos PARATI_DB en Cloudflare."},503);
  const params=new URL(context.request.url).searchParams;
  const ids=[...new Set((params.get("ids")||"").split(",").filter(Boolean))];
  const visitor=params.get("visitor");
  if(!ids.length||ids.length>70||ids.some(id=>!validImageId(id))){
    return json({error:"Solicitud de contadores no válida."},400);
  }
  try{
    const visitorHash=await resolveActor(context,visitor);
    if(!visitorHash)return json({error:"Identificador de visitante no válido."},400);
    const items=await readCounts(db,ids,visitorHash);
    let globalStars;
    if(params.get("global")==="1"){
      const total=await db.prepare("SELECT COUNT(*) AS total FROM parati_reactions WHERE reaction = ?").bind("star").first();
      globalStars=Number(total?.total)||0;
    }
    return json(globalStars===undefined?{items}:{items,globalStars});
  }catch{
    return json({error:"No se pudieron consultar los contadores."},500);
  }
}

export async function onRequestPost(context) {
  const db=context.env.PARATI_DB;
  if(!db)return json({error:"Falta configurar la base de datos PARATI_DB en Cloudflare."},503);
  if(!checkOrigin(context.request))return json({error:"Solicitud no permitida."},403);
  let body;
  try{body=await context.request.json()}catch{return json({error:"El cuerpo JSON no es válido."},400)}
  const {imageId,reaction,active,visitorId,action}=body||{};

  if(action==="view"){
    try{
      const user=await getSession(context);
      const actorHash=user?await accountActorHash(user.id):null;
      const result=await handleViewAction({db,body,actorHash,allowLegacyEventId:true});
      if(result.status!==200){
        const messages={
          invalid_visitor:"Identificador de visitante no válido.",
          invalid_content_id:"Publicación no válida.",
          invalid_content_type:"Tipo de contenido no válido.",
          invalid_event_id:"Identificador de visita no válido."
        };
        return json({error:messages[result.body.error]||"No se pudo registrar la visualización."},result.status);
      }
      return json({views:Number(result.body.views)||0,counted:!!result.body.counted,eventId:result.body.eventId});
    }catch{
      return json({error:"No se pudo registrar la visualización."},503);
    }
  }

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
