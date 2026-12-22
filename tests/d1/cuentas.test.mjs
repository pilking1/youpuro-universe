import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { getPlatformProxy } from 'wrangler';
import { onRequestPost as register } from '../../functions/api/auth/register.js';
import { onRequestPost as login } from '../../functions/api/auth/login.js';
import { onRequestGet as session } from '../../functions/api/auth/session.js';
import { onRequestPost as logout } from '../../functions/api/auth/logout.js';
import { onRequestPost as adminPost } from '../../functions/api/admin.js';
import { hashPassword, createSession } from '../../functions/api/_account.js';
import { getAccountAccess } from '../../functions/api/_permissions.js';

globalThis.crypto ??= webcrypto;
const ORIGIN = 'https://youpuro-d1-test.example';
let proxy;
let env;
let ownerId;
let ownerToken;
let userId;
let userToken;
let secondUserId;

function request(path, method = 'GET', body, token) {
  return new Request(ORIGIN + path, {
    method,
    headers: {
      Origin: ORIGIN,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Cookie: 'yu_session=' + token } : {}),
      'CF-Connecting-IP': '192.0.2.10'
    },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
}
async function createAccount(username, role = null) {
  const id = crypto.randomUUID();
  const now = Math.floor(Date.now() / 1000);
  const passwordHash = await hashPassword('Test-Password-2026!');
  await env.PARATI_DB.prepare(
    `INSERT INTO yu_accounts
      (id, username, username_normalized, password_hash, recovery_hash, created_at,
       security_question_1, security_answer_hash_1, security_question_2, security_answer_hash_2)
     VALUES (?, ?, ?, ?, '', ?, NULL, NULL, NULL, NULL)`
  ).bind(id, username, username.toLowerCase(), passwordHash, now).run();
  if (role) {
    await env.PARATI_DB.prepare(
      'INSERT INTO yu_account_roles(user_id, role, granted_by, created_at) VALUES (?, ?, ?, ?)'
    ).bind(id, role, id, now).run();
  }
  return { id, token: await createSession(env.PARATI_DB, id) };
}
async function adminAction(body, token = ownerToken) {
  return adminPost({ request: request('/api/admin', 'POST', body, token), env });
}

before(async () => {
  const configPath = process.env.D1_CONFIG;
  assert.ok(configPath, 'D1_CONFIG debe apuntar a la configuración temporal');
  proxy = await getPlatformProxy({ configPath, remoteBindings: true });
  env = proxy.env;
  assert.ok(env.PARATI_DB, 'No se recibió el binding PARATI_DB remoto');

  const owner = await createAccount('OwnerTest', 'owner');
  ownerId = owner.id;
  ownerToken = owner.token;
  const user = await createAccount('UsuarioTest');
  userId = user.id;
  userToken = user.token;
  const second = await createAccount('UsuarioDos');
  secondUserId = second.id;
});

after(async () => {
  await proxy?.dispose?.();
});

test('registro, login, sesión y logout funcionan contra D1 remota', async () => {
  const created = await register({ request: request('/api/auth/register', 'POST', {
    username: 'CuentaRealD1', password: 'Test-Password-2026!'
  }), env });
  assert.equal(created.status, 201);
  const loginResponse = await login({ request: request('/api/auth/login', 'POST', {
    username: 'CuentaRealD1', password: 'Test-Password-2026!'
  }), env });
  assert.equal(loginResponse.status, 200);
  const cookie = loginResponse.headers.get('Set-Cookie');
  assert.match(cookie || '', /yu_session=/);
  const token = cookie.match(/yu_session=([^;]+)/)[1];
  const sessionResponse = await session({ request: request('/api/auth/session', 'GET', null, token), env });
  assert.equal(sessionResponse.status, 200);
  assert.equal((await sessionResponse.json()).user.username, 'CuentaRealD1');
  const logoutResponse = await logout({ request: request('/api/auth/logout', 'POST', {}, token), env });
  assert.equal(logoutResponse.status, 200);
  const afterLogout = await session({ request: request('/api/auth/session', 'GET', null, token), env });
  assert.equal((await afterLogout.json()).user, null);
});

test('la D1 aplica la protección del owner y rechaza degradación, borrado y suspensión', async () => {
  await assert.rejects(
    env.PARATI_DB.prepare("UPDATE yu_account_roles SET role='admin' WHERE user_id=?").bind(ownerId).run(),
    /owner_protected/
  );
  await assert.rejects(
    env.PARATI_DB.prepare('DELETE FROM yu_account_roles WHERE user_id=?').bind(ownerId).run(),
    /owner_protected/
  );
  await assert.rejects(
    env.PARATI_DB.prepare("INSERT INTO yu_account_bans(user_id,actor_id,reason,created_at,expires_at) VALUES (?,?,'test',?,NULL)")
      .bind(ownerId, ownerId, Math.floor(Date.now()/1000)).run(),
    /owner_protected/
  );
  const count = await env.PARATI_DB.prepare("SELECT COUNT(*) AS n FROM yu_account_roles WHERE role='owner'").first();
  assert.equal(count.n, 1);
});

test('owner concede y retira moderador y queda registro de auditoría', async () => {
  const grant = await adminAction({ action: 'grant_role', userId: secondUserId, role: 'moderator' });
  assert.equal(grant.status, 200);
  assert.equal((await getAccountAccess(env.PARATI_DB, secondUserId)).role, 'moderator');
  const revoke = await adminAction({ action: 'revoke_role', userId: secondUserId, role: 'moderator' });
  assert.equal(revoke.status, 200);
  assert.equal((await getAccountAccess(env.PARATI_DB, secondUserId)).role, 'user');
  const logs = await env.PARATI_DB.prepare(
    "SELECT COUNT(*) AS n FROM yu_moderation_log WHERE target_user_id=? AND action IN ('role_granted','role_revoked')"
  ).bind(secondUserId).first();
  assert.equal(logs.n, 2);
});

test('suspensión permanente bloquea login y se puede revocar', async () => {
  const banned = await adminAction({
    action: 'ban', userId, reason: 'Prueba D1 real de suspensión permanente', permanent: true
  });
  assert.equal(banned.status, 200);
  assert.equal((await getAccountAccess(env.PARATI_DB, userId)).activeBan.expires_at, null);
  const blockedLogin = await login({ request: request('/api/auth/login', 'POST', {
    username: 'UsuarioTest', password: 'Test-Password-2026!'
  }), env });
  assert.equal(blockedLogin.status, 403);
  assert.equal((await blockedLogin.json()).code, 'account_suspended');
  const ban = await env.PARATI_DB.prepare(
    'SELECT id FROM yu_account_bans WHERE user_id=? AND revoked_at IS NULL'
  ).bind(userId).first();
  const revoked = await adminAction({ action: 'revoke_ban', banId: ban.id });
  assert.equal(revoked.status, 200);
  assert.equal((await getAccountAccess(env.PARATI_DB, userId)).isBanned, false);
});

test('cuenta suspendida no puede recibir ni perder roles', async () => {
  const banned = await adminAction({
    action: 'ban', userId: secondUserId, reason: 'Bloqueo durante prueba de roles', days: 1
  });
  assert.equal(banned.status, 200);
  const grant = await adminAction({ action: 'grant_role', userId: secondUserId, role: 'moderator' });
  assert.equal(grant.status, 409);
  assert.equal((await grant.json()).code, 'target_suspended');
  const revoke = await adminAction({ action: 'revoke_role', userId: secondUserId, role: 'moderator' });
  assert.equal(revoke.status, 409);
  const ban = await env.PARATI_DB.prepare(
    'SELECT id FROM yu_account_bans WHERE user_id=? AND revoked_at IS NULL'
  ).bind(secondUserId).first();
  assert.equal((await adminAction({ action: 'revoke_ban', banId: ban.id })).status, 200);
});

test('moderador no puede suspender por más de siete días ni levantar suspensiones', async () => {
  const moderator = await createAccount('ModeradorTest', 'moderator');
  const tooLong = await adminAction({
    action: 'ban', userId: userId, reason: 'Duración fuera del límite', days: 8
  }, moderator.token);
  assert.equal(tooLong.status, 400);
  const permanent = await adminAction({
    action: 'ban', userId: userId, reason: 'Permanente prohibida', permanent: true
  }, moderator.token);
  assert.equal(permanent.status, 403);
  const allowed = await adminAction({
    action: 'ban', userId: userId, reason: 'Suspensión válida de siete días', days: 7
  }, moderator.token);
  assert.equal(allowed.status, 200);
  const ban = await env.PARATI_DB.prepare(
    'SELECT id FROM yu_account_bans WHERE user_id=? AND revoked_at IS NULL'
  ).bind(userId).first();
  const cannotRevoke = await adminAction({ action: 'revoke_ban', banId: ban.id }, moderator.token);
  assert.equal(cannotRevoke.status, 403);
  assert.equal((await adminAction({ action: 'revoke_ban', banId: ban.id })).status, 200);
});

test('no se permite crear un segundo owner', async () => {
  await assert.rejects(
    env.PARATI_DB.prepare(
      "INSERT INTO yu_account_roles(user_id,role,granted_by,created_at) VALUES (?, 'owner', ?, ?)"
    ).bind(userId, ownerId, Math.floor(Date.now()/1000)).run(),
    /UNIQUE|owner_protected/
  );
});
