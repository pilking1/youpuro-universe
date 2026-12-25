import { json, fail, readJson, getSessionUser, checkOrigin, isMissingAvatarColumn, avatarImageUrl, isManagedAccount } from "./_account.js";
import { getAccountAccess } from "./_permissions.js";
const now = () => Math.floor(Date.now()/1000);
const activeBan = "(b.revoked_at IS NULL AND (b.expires_at IS NULL OR b.expires_at > ?))";

async function staff(context) {
  const db=context.env?.PARATI_DB;
  if(!db)return {error:fail(500,"err_config","Servicio de cuentas no configurado.")};
  const user=await getSessionUser(context.request,db);
  if(!user)return {error:fail(401,"auth_required","Inicia sesión para continuar.")};
  const access=await getAccountAccess(db,user.id);
  if(access.isBanned)return {error:fail(403,"account_suspended","La cuenta está suspendida.")};
  if(!["owner","admin","moderator"].includes(access.role))return {error:fail(403,"admin_forbidden","No tienes permisos.")};
  return {db,user,access};
}
async function target(db,id){
  if(typeof id!=="string"||!id.trim()||id.length>128)return null;
  return db.prepare("SELECT id, username FROM yu_accounts WHERE id=? LIMIT 1").bind(id).first();
}
export function manageable(actor,role){return role!=="owner"&&role!=="user"&&(actor==="owner"||actor==="admin"&&role==="moderator");}
export function canBanRole(actor,target){
  if(target==="owner")return false;
  if(actor==="owner")return ["user","moderator","admin"].includes(target);
  if(actor==="admin")return ["user","moderator"].includes(target);
  if(actor==="moderator")return target==="user";
  return false;
}
export function maxBanDays(actor){return actor==="moderator"?7:actor==="owner"||actor==="admin"?365:0;}
export function canBanPermanently(actor){return actor==="owner"||actor==="admin";}
function reasonOk(v){return typeof v==="string"&&v.trim().length>=3&&v.trim().length<=500;}

// Las comprobaciones de actor/objetivo se repiten dentro del DML.
// El log solo se inserta cuando la sentencia inmediatamente anterior cambió una fila.
function actorGuard(actorId,role,tsPlaceholder=true){
  return `EXISTS (SELECT 1 FROM yu_accounts aa
    WHERE aa.id=? AND COALESCE((SELECT ar.role FROM yu_account_roles ar WHERE ar.user_id=aa.id),'user')=?
      AND NOT EXISTS (SELECT 1 FROM yu_account_bans ab
        WHERE ab.user_id=aa.id AND ab.revoked_at IS NULL
          AND (ab.expires_at IS NULL OR ab.expires_at> ${tsPlaceholder?"?":"unixepoch()"})))`;
}
function targetGuard(targetId,role,tsPlaceholder=true){
  return `EXISTS (SELECT 1 FROM yu_accounts ta
    WHERE ta.id=? AND COALESCE((SELECT tr.role FROM yu_account_roles tr WHERE tr.user_id=ta.id),'user')=?
      AND NOT EXISTS (SELECT 1 FROM yu_account_bans tb
        WHERE tb.user_id=ta.id AND tb.revoked_at IS NULL
          AND (tb.expires_at IS NULL OR tb.expires_at> ${tsPlaceholder?"?":"unixepoch()"})))`;
}
function didChange(result){return Number(result?.meta?.changes||0)===1;}

export async function onRequestGet(context){
  try{
    const s=await staff(context);if(s.error)return s.error;
    const list=avatarColumn=>s.db.prepare(`SELECT a.id,a.username,a.created_at,COALESCE(r.role,'user') role,
      ${avatarColumn} AS avatar_url,b.id ban_id,b.reason ban_reason,b.created_at ban_created,b.expires_at ban_expires
      FROM yu_accounts a LEFT JOIN yu_account_roles r ON r.user_id=a.id
      LEFT JOIN yu_account_bans b ON b.id=(SELECT x.id FROM yu_account_bans x
       WHERE x.user_id=a.id AND x.revoked_at IS NULL AND (x.expires_at IS NULL OR x.expires_at>?)
       ORDER BY x.created_at DESC,x.id DESC LIMIT 1)
      ORDER BY a.created_at DESC LIMIT 200`).bind(now()).all();
    let rows;
    try{rows=await list("a.avatar_url");}
    catch(error){if(!isMissingAvatarColumn(error))throw error;rows=await list("NULL");}
    let managed=new Set();
    try{const m=await s.db.prepare("SELECT id FROM yu_accounts WHERE managed_by IS NOT NULL").bind().all();managed=new Set((m.results||[]).map(x=>x.id));}
    catch(error){if(!/no such column: managed_by/i.test(String(error?.message||error)))throw error;}
    const users=(rows.results||[]).filter(x=>s.access.role==="owner"||
      s.access.role==="admin"?(s.access.role==="owner"||!["owner","admin"].includes(x.role)):x.role==="user")
      .map(x=>({id:x.id,username:x.username,avatarUrl:avatarImageUrl(x.id,x.avatar_url),createdAt:x.created_at,role:x.role,managed:managed.has(x.id),
        suspension:x.ban_id?{id:x.ban_id,reason:x.ban_reason,createdAt:x.ban_created,expiresAt:x.ban_expires}:null}));
    return json({ok:true,users,limit:200});
  }catch{return fail(500,"admin_lookup_failed","No se pudo cargar la lista de cuentas.");}
}

export async function onRequestPost(context){
  if(!checkOrigin(context.request))return fail(403,"origin_forbidden","Origen no permitido.");
  const s=await staff(context);if(s.error)return s.error;
  const {db,user,access}=s, body=await readJson(context.request);
  if(!body||typeof body.action!=="string")return fail(400,"invalid_request","Solicitud no válida.");
  try{
    if(body.action==="ban"){
      const t=await target(db,body.userId);if(!t)return fail(404,"account_not_found","Cuenta no encontrada.");
      const ta=await getAccountAccess(db,t.id);
      if(t.id===user.id)return fail(400,"self_ban_forbidden","No puedes suspender tu propia cuenta.");
      if(!canBanRole(access.role,ta.role))return fail(403,ta.role==="owner"?"owner_protected":"role_forbidden",ta.role==="owner"?"La cuenta owner está protegida.":"No tienes permisos para suspender ese rol.");
      if(access.role!=="owner"&&await isManagedAccount(db,t.id))return fail(403,"managed_account","Solo YouPuro puede gestionar personajes.");
      if(!reasonOk(body.reason))return fail(400,"invalid_reason","Motivo obligatorio (3–500 caracteres).");
      const permanent=body.permanent===true;
      if(permanent&&!canBanPermanently(access.role))return fail(403,"permanent_ban_forbidden","Solo owner y admin pueden imponer suspensiones permanentes.");
      const days=Number(body.days),max=maxBanDays(access.role);
      if(!permanent&&(!Number.isInteger(days)||days<1||days>max))return fail(400,"invalid_duration",`Duración permitida: 1–${max} días.`);
      if(ta.isBanned)return fail(409,"already_suspended","La cuenta ya está suspendida.");
      const ts=now(),expires=permanent?null:ts+days*86400;
      const actorSql=actorGuard(user.id,access.role),targetSql=targetGuard(t.id,ta.role);
      const results=await db.batch([
        db.prepare(`INSERT INTO yu_account_bans(user_id,actor_id,reason,created_at,expires_at)
          SELECT ?,?,?,?,? WHERE ${actorSql} AND ${targetSql}
          AND ?<>? AND NOT EXISTS (SELECT 1 FROM yu_account_bans b WHERE b.user_id=?
            AND b.revoked_at IS NULL AND (b.expires_at IS NULL OR b.expires_at>?))`)
          .bind(t.id,user.id,body.reason.trim(),ts,expires,user.id,access.role,ts,t.id,ta.role,ts,t.id,user.id,t.id,ts),
        db.prepare(`INSERT INTO yu_moderation_log(actor_id,target_user_id,action,details_json,created_at)
          SELECT ?,?,'ban_created',?,? WHERE changes()=1`)
          .bind(user.id,t.id,JSON.stringify({reason:body.reason.trim(),permanent,days:permanent?null:days}),ts)
      ]);
      if(!didChange(results[0]))return fail(409,"state_changed","Los permisos o el estado de la cuenta cambiaron. Actualiza e inténtalo de nuevo.");
      return json({ok:true,action:"ban_created",username:t.username,permanent,expiresAt:expires});
    }
    if(body.action==="revoke_ban"){
      if(!["owner","admin"].includes(access.role))return fail(403,"role_forbidden","Solo owner y admin pueden levantar suspensiones.");
      const id=Number(body.banId);if(!Number.isSafeInteger(id)||id<1)return fail(400,"invalid_ban","Suspensión no válida.");
      const ban=await db.prepare("SELECT id,user_id FROM yu_account_bans WHERE id=? AND revoked_at IS NULL").bind(id).first();
      if(!ban)return fail(404,"ban_not_found","Suspensión activa no encontrada.");
      const t=await target(db,ban.user_id);if(!t)return fail(404,"account_not_found","Cuenta no encontrada.");
      const ta=await getAccountAccess(db,t.id);if(ta.role==="owner")return fail(403,"owner_protected","La cuenta owner está protegida.");
      if(access.role!=="owner"){
        if(ta.role==="admin")return fail(403,"role_forbidden","Solo owner puede actuar sobre admins.");
        if(await isManagedAccount(db,t.id))return fail(403,"managed_account","Solo YouPuro puede gestionar personajes.");
      }
      const ts=now();
      const results=await db.batch([
        db.prepare(`UPDATE yu_account_bans SET revoked_at=?,revoked_by=? WHERE id=? AND revoked_at IS NULL
          AND EXISTS (SELECT 1 FROM yu_accounts aa WHERE aa.id=?
            AND COALESCE((SELECT ar.role FROM yu_account_roles ar WHERE ar.user_id=aa.id),'user') IN ('owner','admin')
            AND NOT EXISTS (SELECT 1 FROM yu_account_bans ab WHERE ab.user_id=aa.id
              AND ab.revoked_at IS NULL AND (ab.expires_at IS NULL OR ab.expires_at>?)))
          AND EXISTS (SELECT 1 FROM yu_accounts ta WHERE ta.id=?
            AND COALESCE((SELECT tr.role FROM yu_account_roles tr WHERE tr.user_id=ta.id),'user')<>'owner'
            AND (COALESCE((SELECT tr.role FROM yu_account_roles tr WHERE tr.user_id=ta.id),'user')<>'admin'
              OR (SELECT ar.role FROM yu_account_roles ar WHERE ar.user_id=?)='owner'))`)
          .bind(ts,user.id,id,user.id,ts,t.id,user.id),
        db.prepare(`INSERT INTO yu_moderation_log(actor_id,target_user_id,action,details_json,created_at)
          SELECT ?,?,'ban_revoked',?,? WHERE changes()=1`).bind(user.id,t.id,JSON.stringify({banId:id}),ts)
      ]);
      if(!didChange(results[0]))return fail(409,"state_changed","La suspensión o tus permisos cambiaron. Actualiza e inténtalo de nuevo.");
      return json({ok:true,action:"ban_revoked",username:t.username});
    }
    if(body.action==="grant_role"||body.action==="revoke_role"){
      const t=await target(db,body.userId);if(!t)return fail(404,"account_not_found","Cuenta no encontrada.");
      if(t.id===user.id)return fail(400,"self_role_change","No puedes cambiar tu propio rol.");
      const role=body.role;if(!["admin","moderator"].includes(role)||!manageable(access.role,role))return fail(403,"role_forbidden","No puedes gestionar ese rol.");
      const ta=await getAccountAccess(db,t.id);if(ta.role==="owner")return fail(403,"owner_protected","La cuenta owner está protegida.");
      if(body.action==="grant_role"&&await isManagedAccount(db,t.id))return fail(403,"managed_account","Las cuentas administradas no pueden tener roles.");
      if(ta.isBanned)return fail(409,"target_suspended","No se pueden cambiar roles mientras la cuenta esté suspendida.");
      if(body.action==="grant_role"){
        if(ta.role===role)return fail(409,"role_unchanged","La cuenta ya tiene ese rol.");
        if(ta.role==="admin"&&access.role!=="owner")return fail(403,"role_forbidden","Solo owner puede modificar admins.");
        const ts=now();
        const actorSql=actorGuard(user.id,access.role),targetSql=targetGuard(t.id,ta.role);
        const results=await db.batch([
          db.prepare(`INSERT INTO yu_account_roles(user_id,role,granted_by,created_at)
            SELECT ?,?,?,? WHERE ${actorSql} AND ${targetSql} AND ?<>?
            AND (?='owner' OR (?='admin' AND ?='moderator'))
            ON CONFLICT(user_id) DO UPDATE SET role=excluded.role,granted_by=excluded.granted_by,created_at=excluded.created_at`)
            .bind(t.id,role,user.id,ts,user.id,access.role,ts,t.id,ta.role,ts,user.id,t.id,access.role,access.role,role),
          db.prepare(`INSERT INTO yu_moderation_log(actor_id,target_user_id,action,details_json,created_at)
            SELECT ?,?,'role_granted',?,? WHERE changes()=1`).bind(user.id,t.id,JSON.stringify({role}),ts)
        ]);
        if(!didChange(results[0]))return fail(409,"state_changed","La cuenta está suspendida o los permisos cambiaron. Actualiza e inténtalo de nuevo.");
        return json({ok:true,action:"role_granted",username:t.username,role});
      }
      if(ta.role!==role)return fail(409,"role_unchanged","La cuenta no tiene ese rol.");
      if(ta.role==="admin"&&access.role!=="owner")return fail(403,"role_forbidden","Solo owner puede retirar admins.");
      const ts=now(),actorSql=actorGuard(user.id,access.role),targetSql=targetGuard(t.id,ta.role);
      const results=await db.batch([
        db.prepare(`DELETE FROM yu_account_roles WHERE user_id=? AND role=?
          AND ${actorSql} AND ${targetSql} AND ?<>?
          AND (?='owner' OR (?='admin' AND ?='moderator'))`)
          .bind(t.id,role,user.id,access.role,ts,t.id,ta.role,ts,user.id,t.id,access.role,access.role,role),
        db.prepare(`INSERT INTO yu_moderation_log(actor_id,target_user_id,action,details_json,created_at)
          SELECT ?,?,'role_revoked',?,? WHERE changes()=1`).bind(user.id,t.id,JSON.stringify({role}),ts)
      ]);
      if(!didChange(results[0]))return fail(409,"state_changed","La cuenta está suspendida o los permisos cambiaron. Actualiza e inténtalo de nuevo.");
      return json({ok:true,action:"role_revoked",username:t.username,role:"user"});
    }
    return fail(400,"unknown_action","Acción desconocida.");
  }catch{return fail(500,"admin_action_failed","No se pudo completar la acción administrativa.");}
}
