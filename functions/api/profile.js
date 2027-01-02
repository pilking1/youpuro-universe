import { socialFor } from './account/profile-social.js';
import {
  json, fail, getSessionUser, validateUsername, checkOrigin, consumeRateLimit,
  avatarImageUrl, readJson
} from './_account.js';
import { interactionsDb, interactionsFrozen, FROZEN_CODE, FROZEN_MESSAGE } from '../_lib/interactions.js';
import { getAccountAccess } from './_permissions.js';

const MAX_BIO = 240;
const MAX_POST = 1200;
const MAX_POSTS = 30;
const PROFILE_COLORS = new Set(['violet', 'green', 'cyan', 'gold', 'pink', 'blue', 'red', 'orange', 'teal', 'lime', 'magenta', 'ice']);

// El código puede publicarse antes que la migración 0010 (esta función nunca la aplica).
const isMissingProfileTable = error =>
  /no such table: (main\.)?yu_(account_profiles|profile_posts)\b/i.test(String(error?.message || error));
const pendingStorage = () =>
  fail(503, 'profile_storage_pending', 'La descripción y las publicaciones aún no están disponibles.');

async function activeSession(request, db) {
  const user = await getSessionUser(request, db);
  if (!user) return { response: fail(401, 'auth_required', 'Inicia sesión para continuar.') };
  const access = await getAccountAccess(db, user.id);
  if (access.isBanned) return { response: fail(403, 'account_suspended', 'La cuenta está suspendida.') };
  return { user, access };
}

async function findProfileAccount(db, sql, username) {
  const withoutCharacterLookup = sql.replace(
    /EXISTS \(SELECT 1 FROM reserved_names rn WHERE rn\.normalized = yu_accounts\.username_normalized AND rn\.kind = 'personaje'\) AS is_character/,
    "0 AS is_character"
  );
  const candidates = [
    sql,
    withoutCharacterLookup,
    sql.replace("managed_by,", "NULL AS managed_by,"),
    withoutCharacterLookup.replace("managed_by,", "NULL AS managed_by,")
  ];
  let lastError;
  for (const query of candidates) {
    try { return await db.prepare(query).bind(username).first(); }
    catch (error) {
      lastError = error;
      if (!/no such column: managed_by|no such table: (main\.)?reserved_names/i.test(String(error?.message || error))) throw error;
    }
  }
  throw lastError;
}

async function profileTarget(db, session, body) {
  const requested = typeof body?.targetUsername === "string" ? body.targetUsername.trim() : "";
  if (!requested) return session.user.id;
  if (session.access?.role !== "owner" || session.user.username.toLowerCase() !== "youpuro")
    throw new Error("character_management_forbidden");
  const target = await db.prepare("SELECT id FROM yu_accounts WHERE username = ? COLLATE NOCASE AND managed_by = ? LIMIT 1")
    .bind(requested, session.user.id).first();
  if (!target) throw new Error("character_not_managed");
  return target.id;
}

function cleanText(value, max) {
  if (typeof value !== 'string') return null;
  const text = value.replace(/\r\n?/g, '\n').trim();
  if (!text || [...text].length > max) return null;
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(text)) return null;
  return text;
}

export async function onRequestGet({ request, env }) {
  const db = env?.PARATI_DB;
  if (!db) return fail(503, 'err_config', 'Servicio de perfiles no configurado.');
  const url = new URL(request.url);
  const requested = url.searchParams.get('u');
  let account;
  try {
    if (requested) {
      const valid = validateUsername(requested);
      if (!valid.ok) return fail(400, 'invalid_username', 'Nombre de usuario no válido.');
      account = await findProfileAccount(db,
        'SELECT id, username, avatar_url, managed_by, EXISTS (SELECT 1 FROM reserved_names rn WHERE rn.normalized = yu_accounts.username_normalized AND rn.kind = \'personaje\') AS is_character FROM yu_accounts WHERE username = ? COLLATE NOCASE LIMIT 1'
      , valid.username);
    } else {
      const viewer = await getSessionUser(request, db);
      if (!viewer) return fail(401, 'auth_required', 'Inicia sesión para ver tu perfil.');
      account = await findProfileAccount(db,
        'SELECT id, username, avatar_url, managed_by, EXISTS (SELECT 1 FROM reserved_names rn WHERE rn.normalized = yu_accounts.username_normalized AND rn.kind = \'personaje\') AS is_character FROM yu_accounts WHERE id = ? LIMIT 1'
      , viewer.id);
    }
    if (!account) return fail(404, 'profile_not_found', 'Este perfil no existe.');
    const access = await getAccountAccess(db, account.id);
    if (access.isBanned) {
      const reason = String(access.activeBan?.reason || '').trim();
      const message = reason
        ? 'Este perfil no está disponible. Motivo de la suspensión: ' + reason
        : 'Este perfil no está disponible porque la cuenta está suspendida.';
      return fail(404, 'profile_unavailable', message);
    }
    const cursor = /^(\d{1,12})_([\w-]{1,64})$/.exec(url.searchParams.get('before') || '');
    const [at, lastId] = cursor ? [Number(cursor[1]), cursor[2]] : [Number.MAX_SAFE_INTEGER, ''];
    const only = url.searchParams.get('post') || '';
    let profileColor = 'violet';
    try {
      const preferences = await db.prepare('SELECT preferences_json FROM yu_preferences WHERE user_id = ? LIMIT 1').bind(account.id).first();
      const parsed = JSON.parse(preferences?.preferences_json || '{}');
      if (PROFILE_COLORS.has(parsed?.profileColor)) profileColor = parsed.profileColor;
    } catch {}
    let storageReady = true;
    const [profile, posts, count] = await Promise.all([
      db.prepare('SELECT bio, updated_at FROM yu_account_profiles WHERE user_id = ? LIMIT 1')
        .bind(account.id).first(),
      db.prepare('SELECT id, body, created_at FROM yu_profile_posts WHERE user_id = ? AND (created_at < ? OR (created_at = ? AND id < ?)) AND (length(?) = 0 OR id = ?) ORDER BY created_at DESC, id DESC LIMIT ?')
        .bind(account.id, at, at, lastId, only, only, MAX_POSTS + 1).all(),
      db.prepare('SELECT COUNT(*) AS total FROM yu_profile_posts WHERE user_id = ?').bind(account.id).first()
    ]).catch(error => {
      if (!isMissingProfileTable(error)) throw error;
      storageReady = false;
      return [null, { results: [] }, null];
    });
    const rows = posts.results || [];
    const viewer = await getSessionUser(request, db);
    let social = null;
    if (storageReady) {
      // Si la base de interacciones falla, el perfil se muestra sin contadores.
      try { social = await socialFor(db, rows.slice(0, MAX_POSTS).map(r => r.id), viewer?.id, interactionsDb(env)); }
      catch (error) { console.error('profile_social_unavailable', error?.message); }
    }
    return json({
      ok: true,
      social: !!social,
      signedIn: !!viewer,
      storageReady,
      profile: {
        username: account.username,
        verified: access.role === 'owner' || !!account.is_character,
        character: !!account.is_character,
        role: access.role,
        avatarUrl: avatarImageUrl(account.id, account.avatar_url),
        profileColor,
        bio: profile?.bio || '',
        updatedAt: profile?.updated_at || null
      },
      posts: rows.slice(0, MAX_POSTS).map(r => ({ ...r, ...social?.[r.id] })),
      hasMore: rows.length > MAX_POSTS,
      nextCursor: rows.length > MAX_POSTS ? `${rows[MAX_POSTS - 1].created_at}_${rows[MAX_POSTS - 1].id}` : null,
      total: count?.total || 0,
      viewerIsOwner: !!viewer && (viewer.id === account.id || (account.managed_by === viewer.id && (await getAccountAccess(db, viewer.id)).role === 'owner'))
    });
  } catch {
    return fail(500, 'profile_load_failed', 'No se pudo cargar el perfil.');
  }
}

export async function onRequestPost({ request, env }) {
  const db = env?.PARATI_DB;
  if (!db) return fail(503, 'err_config', 'Servicio de perfiles no configurado.');
  if (!checkOrigin(request)) return fail(403, 'origin_forbidden', 'Origen no permitido.');
  let session;
  try { session = await activeSession(request, db); }
  catch { return fail(500, 'auth_check_failed', 'No se pudo verificar la cuenta.'); }
  if (session.response) return session.response;

  let body;
  body = await readJson(request);
  if (!body) return fail(400, 'invalid_json', 'Datos no válidos.');
  const action = body?.action;
  const now = Math.floor(Date.now() / 1000);
  let targetId;
  try { targetId = await profileTarget(db, session, body); }
  catch { return fail(403, 'character_management_forbidden', 'No tienes permisos para administrar ese personaje.'); }

  if (action === 'bio') {
    const bio = typeof body.bio === 'string' ? body.bio.replace(/\r\n?/g, '\n').trim() : null;
    if (bio === null || [...bio].length > MAX_BIO || /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(bio)) {
      return fail(400, 'invalid_bio', 'La descripción admite hasta 240 caracteres.');
    }
    try {
      if (await consumeRateLimit(db, 'profile-bio:' + targetId, 12, 3600))
        return fail(429, 'rate_limited', 'Has realizado demasiados cambios. Inténtalo más tarde.');
      await db.prepare(
        'INSERT INTO yu_account_profiles (user_id, bio, updated_at) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET bio = excluded.bio, updated_at = excluded.updated_at'
      ).bind(targetId, bio, now).run();
      return json({ ok: true, bio });
    } catch (error) { if (isMissingProfileTable(error)) return pendingStorage(); return fail(500, 'bio_save_failed', 'No se pudo guardar la descripción.'); }
  }

  if (action === 'edit-post') {
    const postId = typeof body.post === 'string' ? body.post : '';
    const text = cleanText(body.text, MAX_POST);
    if (!postId || postId.length > 64 || !text)
      return fail(400, 'invalid_post', 'La publicación debe contener hasta 1200 caracteres.');
    try {
      if (await consumeRateLimit(db, 'profile-edit-post:' + targetId, 30, 3600))
        return fail(429, 'rate_limited', 'Has realizado demasiadas ediciones. Inténtalo más tarde.');
      const result = await db.prepare('UPDATE yu_profile_posts SET body = ? WHERE id = ? AND user_id = ?')
        .bind(text, postId, targetId).run();
      if (!result.meta?.changes) return fail(404, 'post_not_found', 'No se encontró esa publicación.');
      return json({ ok: true, post: { id: postId, body: text } });
    } catch (error) { if (isMissingProfileTable(error)) return pendingStorage(); return fail(500, 'post_edit_failed', 'No se pudo editar la publicación.'); }
  }

  if (action === 'post') {
    const text = cleanText(body.text, MAX_POST);
    if (!text) return fail(400, 'invalid_post', 'Escribe un mensaje de hasta 1200 caracteres.');
    try {
      if (await consumeRateLimit(db, 'profile-post:' + targetId, 12, 3600))
        return fail(429, 'rate_limited', 'Has publicado demasiado. Inténtalo más tarde.');
      const count = await db.prepare('SELECT COUNT(*) AS total FROM yu_profile_posts WHERE user_id = ?')
        .bind(targetId).first();
      if ((count?.total || 0) >= 500) return fail(409, 'post_limit', 'Has alcanzado el límite de 500 publicaciones.');
      const id = crypto.randomUUID();
      await db.prepare('INSERT INTO yu_profile_posts (id, user_id, body, created_at) VALUES (?, ?, ?, ?)')
        .bind(id, targetId, text, now).run();
      return json({ ok: true, post: { id, body: text, created_at: now } }, 201);
    } catch (error) { if (isMissingProfileTable(error)) return pendingStorage(); return fail(500, 'post_save_failed', 'No se pudo publicar el mensaje.'); }
  }

  return fail(400, 'invalid_action', 'Acción no válida.');
}

// Con D1 los borra ON DELETE CASCADE; en Turso hay que hacerlo aquí.
async function deletePostReactions(env, db, postId) {
  try {
    const reactions = interactionsDb(env);
    if (reactions === db) return;
    await reactions.batch([
      reactions.prepare('DELETE FROM yu_profile_stars WHERE post_id = ?').bind(postId),
      reactions.prepare('DELETE FROM yu_text_visor_stars WHERE post_id = ?').bind(postId)
    ]);
  } catch (error) {
    // La publicación ya se borró. Queda detectable con el informe de huérfanos.
    console.error('orphan_reactions', postId, error?.message);
  }
}

export async function onRequestDelete({ request, env }) {
  const db = env?.PARATI_DB;
  if (!db) return fail(503, 'err_config', 'Servicio de perfiles no configurado.');
  if (!checkOrigin(request)) return fail(403, 'origin_forbidden', 'Origen no permitido.');
  let session;
  try { session = await activeSession(request, db); }
  catch { return fail(500, 'auth_check_failed', 'No se pudo verificar la cuenta.'); }
  if (session.response) return session.response;
  const url = new URL(request.url);
  const id = url.searchParams.get('id');
  const targetUsername = url.searchParams.get('u');
  let targetId = session.user.id;
  if (targetUsername) {
    if (session.user.username.toLowerCase() !== 'youpuro' || session.access?.role !== 'owner') return fail(403, 'character_management_forbidden', 'No tienes permisos.');
    try {
      const target = await db.prepare('SELECT id FROM yu_accounts WHERE username = ? COLLATE NOCASE AND managed_by = ? LIMIT 1').bind(targetUsername, session.user.id).first();
      if (!target) return fail(404, 'character_not_found', 'Personaje no encontrado.');
      targetId = target.id;
    } catch { return fail(500, 'character_lookup_failed', 'No se pudo comprobar el personaje.'); }
  }
  if (!id || id.length > 64) return fail(400, 'invalid_post', 'Publicación no válida.');
  // Borrar durante la copia dejaría estrellas sueltas en Turso.
  if (interactionsFrozen(env)) return fail(503, FROZEN_CODE, FROZEN_MESSAGE);
  try {
    const result = await db.prepare('DELETE FROM yu_profile_posts WHERE id = ? AND user_id = ?')
      .bind(id, targetId).run();
    if (!result.meta?.changes) return fail(404, 'post_not_found', 'No se encontró esa publicación.');
    await deletePostReactions(env, db, id);
    return json({ ok: true });
  } catch (error) { if (isMissingProfileTable(error)) return pendingStorage(); return fail(500, 'post_delete_failed', 'No se pudo eliminar la publicación.'); }
}
