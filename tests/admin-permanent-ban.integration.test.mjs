import test from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { onRequestPost } from '../functions/api/admin.js';
import { getAccountAccess } from '../functions/api/_permissions.js';
import { sha256Hex, hashPassword } from '../functions/api/_account.js';
import { onRequestPost as loginPost } from '../functions/api/auth/login.js';
import { onRequestGet as sessionGet } from '../functions/api/auth/session.js';
import { onRequestGet as accountDataGet } from '../functions/api/account/data.js';
import { onRequestGet as statsGet } from '../functions/api/parati-stats.js';

globalThis.crypto ??= webcrypto;

function makeD1({ actorRole='owner', actorId='staff-1', targetRole='user', targetId='target-1', firstChanges=1 }={}) {
  const state={
    actor:{id:actorId,username:actorId},
    target:{id:targetId,username:targetId},
    roles:new Map([[actorId,actorRole],...(targetRole==='user'?[]:[[targetId,targetRole]])]),
    bans:[],logs:[],statements:[],batchItems:[],nextBanId:1,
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
      if(sql.includes('SELECT id, username, password_hash FROM yu_accounts')){return {...state.target,password_hash:state.passwordHash};}
      if(sql.includes('SELECT attempts FROM yu_auth_limits'))return {attempts:0};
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
    prepare(sql){state.statements.push(sql);return statement(sql)},
    async batch(items){
      state.batchItems.push(...items.map(item=>({sql:item.sql,values:item.values})));
      for(const item of items){
        if(firstChanges && item.sql.includes('INSERT INTO yu_account_bans')){
          const [user_id,actor_id,reason,created_at,expires_at]=item.values;
          state.bans.push({id:state.nextBanId++,user_id,actor_id,reason,created_at,expires_at,revoked_at:null,revoked_by:null});
        }else if(firstChanges && item.sql.includes('INSERT INTO yu_moderation_log')){
          state.logs.push(item.values);
        }else if(firstChanges && item.sql.includes('UPDATE yu_account_bans SET revoked_at')){
          const [at,by,id]=item.values;const ban=state.bans.find(x=>x.id===id&&x.revoked_at===null);
          if(ban){ban.revoked_at=at;ban.revoked_by=by}
        }
      }
      return [{meta:{changes:firstChanges}},{meta:{changes:firstChanges?1:0}}];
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

async function userContext(db,userId,method='GET',path='/api/auth/session',body){
  const token='b'.repeat(64),hash=await sha256Hex(token);
  db.state.sessions.set(hash,{id:userId,username:userId});
  return {env:{PARATI_DB:db},request:new Request('https://preview.example'+path,{
    method,headers:{Cookie:'yu_session='+token,Origin:'https://preview.example',...(body?{'Content-Type':'application/json'}:{})},
    ...(body?{body:JSON.stringify(body)}:{})
  })};
}

test('a permanent suspension blocks login even with the correct password',async()=>{
  const db=makeD1({actorRole:'owner'});
  db.state.passwordHash=await hashPassword('Correct-test-password-123');
  db.state.bans.push({id:1,user_id:'target-1',actor_id:'staff-1',reason:'Prueba de bloqueo permanente',created_at:100,expires_at:null,revoked_at:null});
  const request=new Request('https://preview.example/api/auth/login',{
    method:'POST',headers:{'Content-Type':'application/json','CF-Connecting-IP':'203.0.113.10'},
    body:JSON.stringify({username:'target-1',password:'Correct-test-password-123'})
  });
  const response=await loginPost({request,env:{PARATI_DB:db}});
  assert.equal(response.status,403);
  assert.equal((await response.json()).code,'account_suspended');
  assert.equal(db.state.sessions.size,0);
});

test('an already signed-in suspended account sees suspension details and cannot use protected endpoints',async()=>{
  const db=makeD1({actorRole:'owner'});
  db.state.bans.push({id:1,user_id:'target-1',actor_id:'staff-1',reason:'Prueba de sesión suspendida',created_at:100,expires_at:null,revoked_at:null});
  const session=await sessionGet(await userContext(db,'target-1'));
  const sessionBody=await session.json();
  assert.equal(session.status,200);
  assert.equal(sessionBody.access.isBanned,true);
  assert.equal(sessionBody.access.activeBan.expires_at,null);

  const accountResponse=await accountDataGet(await userContext(db,'target-1', 'GET','/api/account/data'));
  assert.equal(accountResponse.status,403);
  assert.equal((await accountResponse.json()).code,'account_suspended');

  const statsResponse=await statsGet(await userContext(db,'target-1','GET','/api/parati-stats?ids=wallpaper-1&visitor='));
  assert.equal(statsResponse.status,403);
  assert.equal((await statsResponse.json()).code,'account_suspended');
});


test('admin mutation SQL checks actor and target state and only audits a real change',async()=>{
  const db=makeD1({actorRole:'owner'});
  const response=await onRequestPost(await context(db,{action:'ban',userId:'target-1',reason:'Prueba de condiciones atómicas',days:2}));
  assert.equal(response.status,200);
  const mutation=db.state.statements.find(sql=>sql.includes('INSERT INTO yu_account_bans'));
  const audit=db.state.statements.find(sql=>sql.includes('INSERT INTO yu_moderation_log'));
  assert.match(mutation,/EXISTS \(SELECT 1 FROM yu_accounts aa/);
  assert.match(mutation,/EXISTS \(SELECT 1 FROM yu_accounts ta/);
  assert.match(mutation,/NOT EXISTS \(SELECT 1 FROM yu_account_bans b/);
  assert.match(audit,/WHERE changes\(\)=1/);
});

test('a concurrent state change returns 409 and does not create an audit entry',async()=>{
  const db=makeD1({actorRole:'owner',firstChanges:0});
  const response=await onRequestPost(await context(db,{action:'ban',userId:'target-1',reason:'Conflicto concurrente',days:1}));
  assert.equal(response.status,409);
  assert.equal((await response.json()).code,'state_changed');
  assert.equal(db.state.bans.length,0);
  assert.equal(db.state.logs.length,0);
});

test('suspended accounts cannot receive or lose roles',async()=>{
  const db=makeD1({actorRole:'owner',targetRole:'moderator'});
  db.state.bans.push({id:1,user_id:'target-1',actor_id:'staff-1',reason:'Suspensión activa',created_at:100,expires_at:null,revoked_at:null});
  let response=await onRequestPost(await context(db,{action:'grant_role',userId:'target-1',role:'admin'}));
  assert.equal(response.status,409);
  assert.equal((await response.json()).code,'target_suspended');
  response=await onRequestPost(await context(db,{action:'revoke_role',userId:'target-1',role:'moderator'}));
  assert.equal(response.status,409);
  assert.equal((await response.json()).code,'target_suspended');
  assert.equal(db.state.roles.get('target-1'),'moderator');
});


test('role grant and revoke bind every SQL guard parameter',async()=>{
  const granted=makeD1({actorRole:'owner',targetRole:'user'});
  let response=await onRequestPost(await context(granted,{action:'grant_role',userId:'target-1',role:'moderator'}));
  assert.equal(response.status,200);
  const grant=granted.state.batchItems.find(item=>item.sql.includes('INSERT INTO yu_account_roles'));
  assert.ok(grant);
  assert.equal((grant.sql.match(/\?/g)||[]).length,grant.values.length);
  assert.match(grant.sql,/NOT EXISTS \(SELECT 1 FROM yu_account_bans tb/);
  assert.match(grant.sql,/COALESCE\(\(SELECT ar\.role/);

  const revoked=makeD1({actorRole:'owner',targetRole:'moderator'});
  response=await onRequestPost(await context(revoked,{action:'revoke_role',userId:'target-1',role:'moderator'}));
  assert.equal(response.status,200);
  const revoke=revoked.state.batchItems.find(item=>item.sql.startsWith('DELETE FROM yu_account_roles'));
  assert.ok(revoke);
  assert.equal((revoke.sql.match(/\?/g)||[]).length,revoke.values.length);
  const revokeAudit=revoked.state.batchItems.find(item=>item.sql.includes("'role_revoked'"));
  assert.ok(revokeAudit);
  assert.match(revokeAudit.sql,/WHERE changes\(\)=1/);
});
