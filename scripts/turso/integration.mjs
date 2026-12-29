// Pruebas de integración: handlers reales -> adaptador -> base youpuro-staging.
// Crea cuentas ficticias con identificadores aleatorios, borra SOLO esas filas y
// comprueba que todos los demás registros siguen idénticos.
// No crea ninguna cuenta owner (sería imborrable por sus triggers).
import { createTursoD1Adapter } from '../../functions/_lib/turso.js';
import { accountActorHash, hashHex, sha256Hex, usernameKeys } from '../../functions/api/_account.js';
import * as register from '../../functions/api/auth/register.js';
import * as login from '../../functions/api/auth/login.js';
import * as logout from '../../functions/api/auth/logout.js';
import * as accountData from '../../functions/api/account/data.js';
import * as social from '../../functions/api/account/profile-social.js';
import * as profile from '../../functions/api/profile.js';
import * as parati from '../../functions/api/parati-stats.js';
import * as textVisor from '../../functions/api/text-visor.js';
import * as videoVisor from '../../functions/api/video-visor.js';
import * as admin from '../../functions/api/admin.js';
import {
  isMain, loadMigrations, own, requireMarker, safeError, splitStatements, stagingClient, LEDGER
} from './common.mjs';
import { migrate } from './migrate.mjs';
import { sqliteClient } from './sqlite-client.mjs';

const ORIGIN = 'https://staging.invalid';

function check(condition, step, log) {
  if (!condition) throw Object.assign(new Error(step), { step });
  log(`OK: ${step}`);
}

async function schemaNames(client) {
  const { rows } = await client.execute("SELECT type, name FROM sqlite_master WHERE type IN ('table','index','trigger') AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'libsql_%'");
  return new Set(rows.filter(row => row.name !== LEDGER).map(row => `${row.type}:${row.name}`));
}

// sqlite_sequence es una tabla interna: se captura por separado para restaurar
// exactamente los contadores AUTOINCREMENT modificados por esta ejecución.
async function sequenceSnapshot(client) {
  const found = await client.execute("SELECT name, seq FROM sqlite_sequence ORDER BY name");
  return found.rows.map(row => ({ name: row.name, seq: Number(row.seq) }));
}

async function restoreSequence(client, rows) {
  const statements = [{ sql: 'DELETE FROM sqlite_sequence' }];
  for (const row of rows) {
    statements.push({ sql: 'INSERT INTO sqlite_sequence (name, seq) VALUES (?, ?)', args: [row.name, row.seq] });
  }
  await client.batch(statements, 'write');
}

// Contenido completo de cada tabla. Staging es pequeña; nada de esto se imprime.
async function snapshot(client) {
  const tables = (await client.execute("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'libsql_%' ORDER BY name")).rows;
  const parts = [];
  for (const { name } of tables) {
    const { rows } = await client.execute(`SELECT * FROM "${name}"`);
    parts.push(name, ...rows.map(row => JSON.stringify(row)).sort());
  }
  return parts.join('\n');
}

async function rejects(client, statements, pattern) {
  try { await client.batch(statements, 'write'); }
  catch (error) { return pattern.test(String(error.message)); }
  return false;
}

export async function runIntegration(client, { log = console.log } = {}) {
  const run = crypto.randomUUID().replace(/-/g, '').slice(0, 16);
  const ip = `test-${run}`;
  const db = createTursoD1Adapter({ client });
  const env = { PARATI_DB: db, IMAGEKIT_PRIVATE_KEY: 'sin-uso-en-reacciones' };
  const one = async (sql, ...args) => (await client.execute({ sql, args })).rows[0];
  const count = async (sql, ...args) => Number((await one(sql, ...args)).n);
  const ok = (condition, step) => check(condition, step, log);

  // 1. Esquema
  const reference = sqliteClient();
  for (const item of loadMigrations()) for (const sql of splitStatements(item.sql)) await reference.execute(sql);
  const present = await schemaNames(client);
  const missing = [...await schemaNames(reference)].filter(name => !present.has(name));
  reference.close();
  ok(!missing.length, `tablas, índices y triggers presentes${missing.length ? ` (faltan: ${missing.join(', ')})` : ''}`);

  log(`Ejecución: ${run}`);
  const before = await snapshot(client);
  const beforeSequence = await sequenceSnapshot(client);

  // 2. Restricciones y transacciones. Cada batch termina en un duplicado que SIEMPRE
  // falla: aunque faltara la regla que se prueba, no quedaría ninguna fila.
  const probe = `probe-${run}`;
  const account = (id, managedBy = null) => ({
    sql: "INSERT INTO yu_accounts (id, username, username_normalized, password_hash, recovery_hash, created_at, managed_by) VALUES (?, ?, ?, 'x', '', 0, ?)",
    args: [id, id, id, managedBy]
  });
  const session = userId => ({ sql: 'INSERT INTO yu_sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, 0, 0)', args: [`t-${userId}`, userId] });
  const role = (userId, name) => ({ sql: 'INSERT INTO yu_account_roles (user_id, role, created_at) VALUES (?, ?, 0)', args: [userId, name] });

  ok(await rejects(client, [account(probe), account(probe)], /UNIQUE/i), 'clave única rechazada');
  ok(await count('SELECT COUNT(*) AS n FROM yu_accounts WHERE id = ?', probe) === 0, 'batch revertido por completo');
  // Si las claves foráneas estuvieran apagadas, fallaría el duplicado y no la FK.
  ok(await rejects(client, [session(`nadie-${run}`), account(probe), account(probe)], /FOREIGN KEY/i), 'claves foráneas activas');
  const rollback = [account(probe), account(probe)];
  ok(await rejects(client, [account(probe), role(probe, 'intruso'), ...rollback], /CHECK/i), 'restricción CHECK');
  ok(await rejects(client, [account(probe), role(probe, 'owner'), { sql: 'DELETE FROM yu_account_roles WHERE user_id = ?', args: [probe] }, ...rollback], /owner_protected/), 'trigger de protección del owner');
  ok(await rejects(client, [account(probe), account(`${probe}-m`, probe), session(`${probe}-m`), ...rollback], /managed_account/), 'trigger de cuentas administradas');

  // 3. Flujos reales
  const ids = [];
  const scopes = [`register:${ip}`];
  const visitor = crypto.randomUUID();
  const actors = [await hashHex(`youpuro-visitor:${visitor}`), await hashHex(`youpuro-video-visitor:${visitor}`)];
  const video = `vid-${run}`;

  const call = async (handler, { path = '/api', method = 'POST', body, cookie } = {}) => {
    const headers = { Origin: ORIGIN, 'CF-Connecting-IP': ip, 'Content-Type': 'application/json', ...(cookie && { Cookie: cookie }) };
    const request = new Request(ORIGIN + path, { method, headers, ...(body && { body: JSON.stringify(body) }) });
    const response = await handler({ request, env });
    return { status: response.status, body: await response.json(), cookie: response.headers.get('Set-Cookie')?.split(';')[0] };
  };

  async function newUser(letter) {
    const username = `tst${letter}${run}`;
    const password = crypto.randomUUID();
    const result = await call(register.onRequestPost, { body: { username, password } });
    check(result.status === 201, `registro ${letter} (HTTP ${result.status} ${result.body.code || ''})`, log);
    const user = { id: result.body.user.id, username, password, cookie: result.cookie };
    ids.push(user.id);
    actors.push(await accountActorHash(user.id));
    scopes.push(`login:${ip}:${usernameKeys(username).canonical}`, `profile-bio:${user.id}`, `profile-post:${user.id}`, `profile-star:${user.id}`, `profile-comment:${user.id}`);
    return user;
  }

  try {
    const boss = await newUser('a');
    const user = await newUser('b');
    scopes.push(...actors.map(actor => `text-visor-star:${actor}`), ...actors.map(actor => `video-reaction:${actor}`));
    const signIn = () => call(login.onRequestPost, { body: { username: user.username, password: user.password } });
    ok((await signIn()).status === 200, 'inicio de sesión');

    const sync = { favorites: ['img1'], stars: ['img2'], history: ['img1', 'img2'], preferences: { profileColor: 'gold' } };
    ok((await call(accountData.onRequestPost, { body: sync, cookie: user.cookie })).status === 200, 'sincronización por batch');
    const saved = await call(accountData.onRequestGet, { method: 'GET', cookie: user.cookie });
    ok(saved.body.data?.favorites[0] === 'img1' && saved.body.data.history.length === 2 && saved.body.data.preferences.profileColor === 'gold', 'lectura de la sincronización');

    const view = { action: 'view', eventId: crypto.randomUUID(), imageId: `img-${run}`, visitorId: visitor };
    ok((await call(parati.onRequestPost, { body: view })).body.counted === true, 'visita registrada');
    ok((await call(parati.onRequestPost, { body: view })).body.counted === false, 'visita repetida no contada');
    const star = await call(parati.onRequestPost, { body: { imageId: `img-${run}`, reaction: 'star', active: true, visitorId: visitor } });
    ok(star.body.item?.stars === 1 && star.body.item.views === 1, 'reacción de Para ti');
    ok((await call(parati.onRequestPost, { body: { imageId: `img-${run}`, reaction: 'star', active: false, visitorId: visitor } })).body.item?.stars === 0, 'reacción retirada');

    ok((await call(profile.onRequestPost, { body: { action: 'bio', bio: 'prueba' }, cookie: user.cookie })).status === 200, 'descripción de perfil');
    const post = await call(profile.onRequestPost, { body: { action: 'post', text: 'publicación de prueba' }, cookie: user.cookie });
    ok(post.status === 201, 'publicación de texto');
    const postId = post.body.post.id;
    ok((await call(social.onRequestPost, { body: { post: postId, action: 'comment', text: 'hola' }, cookie: boss.cookie })).status === 201, 'comentario');
    ok((await call(social.onRequestPost, { body: { post: postId, action: 'star' }, cookie: boss.cookie })).body.stars === 1, 'estrella de perfil');
    ok((await call(textVisor.onRequestPost, { body: { post: postId, active: true, visitorId: visitor } })).body.item?.stars === 1, 'estrella de Texto Visor');
    const seen = await call(profile.onRequestGet, { path: `/api?u=${user.username}`, method: 'GET' });
    ok(seen.body.posts?.[0]?.id === postId && seen.body.posts[0].comments === 1, 'perfil público');
    ok((await call(profile.onRequestDelete, { path: `/api?id=${postId}`, method: 'DELETE', cookie: user.cookie })).status === 200, 'publicación eliminada');
    const orphans = await count('SELECT (SELECT COUNT(*) FROM yu_profile_comments WHERE post_id = ?) + (SELECT COUNT(*) FROM yu_profile_stars WHERE post_id = ?) + (SELECT COUNT(*) FROM yu_text_visor_stars WHERE post_id = ?) AS n', postId, postId, postId);
    ok(orphans === 0, 'borrado en cascada');

    await client.execute({ sql: "INSERT INTO yu_video_visor_posts (id, user_id, imagekit_file_id, video_url, created_at) VALUES (?, ?, ?, 'https://staging.invalid/v', 0)", args: [video, user.id, video] });
    const react = await call(videoVisor.onRequestPost, { body: { action: 'react', post: video, reaction: 'save', active: true, visitorId: visitor } });
    ok(react.body.item?.saved === true, 'reacción de Vídeo Visor (solo base de datos)');

    // Rol ficticio insertado directamente para probar la moderación (no es owner).
    await client.batch([role(boss.id, 'admin')], 'write');
    const act = body => call(admin.onRequestPost, { body: { userId: user.id, ...body }, cookie: boss.cookie });
    ok((await act({ action: 'grant_role', role: 'moderator' })).status === 200, 'asignar rol');
    ok((await act({ action: 'revoke_role', role: 'moderator' })).status === 200, 'retirar rol');
    ok((await act({ action: 'ban', days: 1, reason: 'prueba de staging' })).status === 200, 'suspensión');
    ok((await signIn()).status === 403, 'cuenta suspendida sin acceso');
    const ban = await one('SELECT id FROM yu_account_bans WHERE user_id = ?', user.id);
    ok((await act({ action: 'revoke_ban', banId: ban.id })).status === 200, 'levantar suspensión');
    ok(await count('SELECT COUNT(*) AS n FROM yu_moderation_log WHERE target_user_id = ?', user.id) === 4, 'auditoría de moderación (changes() dentro del batch)');
    ok((await call(logout.onRequestPost, { cookie: user.cookie })).status === 200, 'cierre de sesión');
  } finally {
    // 4. Limpieza: únicamente lo creado por esta ejecución.
    {
      const list = values => values.map(() => '?').join(',');
      const inIds = list(ids);
      const keys = await Promise.all(scopes.map(sha256Hex));
      await client.batch([
        { sql: `DELETE FROM yu_moderation_log WHERE actor_id IN (${inIds}) OR target_user_id IN (${inIds})`, args: [...ids, ...ids] },
        { sql: `DELETE FROM yu_account_bans WHERE user_id IN (${inIds})`, args: ids },
        { sql: `DELETE FROM yu_account_roles WHERE user_id IN (${inIds})`, args: ids },
        { sql: 'DELETE FROM yu_video_visor_reactions WHERE post_id = ?', args: [video] },
        { sql: `DELETE FROM parati_reactions WHERE visitor_hash IN (${list(actors)})`, args: actors },
        { sql: `DELETE FROM parati_views WHERE visitor_hash IN (${list(actors)})`, args: actors },
        { sql: `DELETE FROM yu_auth_limits WHERE limit_key IN (${list(keys)})`, args: keys },
        { sql: `DELETE FROM yu_accounts WHERE id IN (${inIds})`, args: ids },
        { sql: 'DELETE FROM sqlite_sequence' },
        ...beforeSequence.map(row => ({
          sql: 'INSERT INTO sqlite_sequence (name, seq) VALUES (?, ?)',
          args: [row.name, row.seq]
        }))
      ], 'write');
      ok(await snapshot(client) === before, 'sin restos y con los demás registros idénticos');
      ok(JSON.stringify(await sequenceSnapshot(client)) === JSON.stringify(beforeSequence), 'contadores AUTOINCREMENT restaurados');
    }
  }
}

if (isMain(import.meta)) {
  try {
    if (!process.argv.includes('--write')) throw own('Esta prueba escribe: necesita autorización y --write.');
    const client = await stagingClient();
    await requireMarker(client);
    const { pending } = await migrate(client, { log: () => {} });
    if (pending.length) throw own('Hay migraciones pendientes. No se ejecutan las pruebas.');
    await runIntegration(client);
    console.log('INTEGRACIÓN SUPERADA');
  } catch (error) {
    console.error(`FALLO: ${safeError(error)}`);
    process.exitCode = 1;
  }
}
