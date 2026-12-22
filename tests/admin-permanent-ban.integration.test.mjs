import test from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { onRequestPost } from '../functions/api/admin.js';
import { getAccountAccess } from '../functions/api/_permissions.js';
import { sha256Hex } from '../functions/api/_account.js';

globalThis.crypto ??= webcrypto;

function makeD1({ actorRole='owner', actorId='staff-1', targetRole='user', targetId='target-1' }={}) {
  const state={
    actor:{id:actorId,username:actorId},
    target:{id:targetId,username:targetId},
    roles:new Map([[actorId,actorRole],...(targetRole==='user'?[]:[[targetId,targetRole]])]),
    bans:[],logs:[],nextBanId:1,
    sessions:new Map()
  };
  const token='a'.repeat(64);
  const statement=(sql,values=[])=>({
    sql,values,
    bind(...args){return statement(sql,args)},
    async first(){
      if(sql.includes('FROM yu_sessions s JOIN yu_accounts a')){
        const [hash]=values;
        const row=state.sessions.get(hash);
        return row?{id:row.id,username:row.username}:null;
      }
      if(sql.includes('SELECT role FROM yu_account_roles')){
        const role=state.roles.get(values[0]);return role?{role}:null;
      }
      if(sql.includes('SELECT id, reason, created_at, expires_at')&&sql.includes('yu_account_bans')){
        const [userId,now]=values;
        return state.bans.filter(b=>b.user_id===userId&&b.revoked_at===null&&(b.expires_at===null||b.expires_at>now)).sort((a,b)=>b.created_at-a.created_at)[0]||null;
      }
      if(sql.includes('SELECT id, username FROM yu_accounts')){
        const id=values[0];return [state.actor,state.target].find(x=>x.id===id)||null;
      }
      if(sql.includes('SELECT id,user_id FROM yu_account_bans')){
        const id=values[0];return state.bans.find(b=>b.id===id&&b.revoked_at===null)||null;
      }
      return null;
    },
    async all(){return {results:[]}},
    async run(){
      if(sql.includes('UPDATE yu_account_bans SET revoked_at')){
        const [at,by,id]=values;const ban=state.bans.find(x=>x.id===id&&x.revoked_at===null);
        if(ban){ban.revoked_at=at;ban.revoked_by=by}
      }
      return {meta:{changes:1}};
    }
  });
  const db={
    state,token,
    prepare(sql){return statement(sql)},
    async batch(items){
      for(const item of items){
        if(item.sql.includes('INSERT INTO yu_account_bans')){
          const [user_id,actor_id,reason,created_at,expires_at]=item.values;
          state.bans.push({id:state.nextBanId++,user_id,actor_id,reason,created_at,expires_at,revoked_at:null,revoked_by:null});
        }else if(item.sql.includes('INSERT INTO yu_moderation_log')){
          state.logs.push(item.values);
        }else if(item.sql.includes('UPDATE yu_account_bans SET revoked_at')){
          const [at,by,id]=item.values;const ban=state.bans.find(x=>x.id===id&&x.revoked_at===null);
          if(ban){ban.revoked_at=at;ban.revoked_by=by}
        }
      }
      return [];
    }
  };
  return db;
}

async function context(db,body){
  const hash=await sha256Hex(db.token);
  db.state.sessions.set(hash,db.state.actor);
  return {
    env:{PARATI_DB:db},
    request:new Request('https://preview.example/api/admin',{
      method:'POST',
      headers:{'Content-Type':'application/json',Origin:'https://preview.example',Cookie:'yu_session='+db.token},
      body:JSON.stringify(body)
    })
  };
}

test('owner can impose a permanent suspension and it has no expiry',async()=>{
  const db=makeD1({actorRole:'owner'});
  const response=await onRequestPost(await context(db,{action:'ban',userId:'target-1',reason:'Violación grave de las normas',permanent:true}));
  assert.equal(response.status,200);
  assert.equal((await response.json()).permanent,true);
  assert.equal(db.state.bans.length,1);
  assert.equal(db.state.bans[0].expires_at,null);
  assert.equal(db.state.logs.length,1);
  const access=await getAccountAccess(db,'target-1');
  assert.equal(access.isBanned,true);
  assert.equal(access.activeBan.expires_at,null);
});

test('admin can permanently suspend a moderator but cannot suspend another admin',async()=>{
  const db=makeD1({actorRole:'admin',targetRole:'moderator'});
  let response=await onRequestPost(await context(db,{action:'ban',userId:'target-1',reason:'Abuso de permisos',permanent:true}));
  assert.equal(response.status,200);
  const blocked=makeD1({actorRole:'admin',targetRole:'admin'});
  response=await onRequestPost(await context(blocked,{action:'ban',userId:'target-1',reason:'Abuso de permisos',permanent:true}));
  assert.equal(response.status,403);
  assert.equal(blocked.state.bans.length,0);
});

test('moderator cannot impose a permanent suspension even when calling the API directly',async()=>{
  const db=makeD1({actorRole:'moderator'});
  const response=await onRequestPost(await context(db,{action:'ban',userId:'target-1',reason:'Spam repetido',permanent:true}));
  assert.equal(response.status,403);
  assert.equal((await response.json()).code,'permanent_ban_forbidden');
  assert.equal(db.state.bans.length,0);
});

test('owner account cannot be permanently suspended',async()=>{
  const db=makeD1({actorRole:'admin',targetRole:'owner'});
  const response=await onRequestPost(await context(db,{action:'ban',userId:'target-1',reason:'Intento de bloqueo',permanent:true}));
  assert.equal(response.status,403);
  assert.equal((await response.json()).code,'owner_protected');
  assert.equal(db.state.bans.length,0);
});

test('owner or admin can revoke a permanent suspension and restore account access',async()=>{
  const db=makeD1({actorRole:'owner'});
  const created=await onRequestPost(await context(db,{action:'ban',userId:'target-1',reason:'Suspensión permanente de prueba',permanent:true}));
  assert.equal(created.status,200);
  const banId=db.state.bans[0].id;
  let access=await getAccountAccess(db,'target-1');
  assert.equal(access.isBanned,true);
  const revoked=await onRequestPost(await context(db,{action:'revoke_ban',banId}));
  assert.equal(revoked.status,200);
  access=await getAccountAccess(db,'target-1');
  assert.equal(access.isBanned,false);
  assert.equal(db.state.logs.length,2);
});
