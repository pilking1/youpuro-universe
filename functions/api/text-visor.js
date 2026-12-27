import { json, fail, getSessionUser, accountActorHash, hashHex, checkOrigin, consumeRateLimit, readJson, avatarImageUrl } from './_account.js';
import { interactionsDb, interactionsFrozen, FROZEN_CODE, FROZEN_MESSAGE } from '../_lib/interactions.js';
import { getAccountAccess } from './_permissions.js';

const MAX_POSTS = 12;
const validVisitor = value => typeof value === 'string' && /^[a-f0-9-]{36}$/i.test(value);
const validPostId = value => typeof value === 'string' && value.length > 0 && value.length <= 64 && /^[a-zA-Z0-9_-]+$/.test(value);
const missing = error => /no such table: (main\.)?yu_(profile_posts|account_bans|text_visor_stars)\b/i.test(String(error?.message || error));

async function actorFor(request, db, visitorId) {
  const user = await getSessionUser(request, db);
  if (user) return { user, actor: await accountActorHash(user.id) };
  if (validVisitor(visitorId)) return { user: null, actor: await hashHex('youpuro-visitor:' + visitorId) };
  return { user: null, actor: null };
}

async function assertActive(user, db) {
  if (!user) return null;
  const access = await getAccountAccess(db, user.id);
  return access.isBanned ? fail(403, 'account_suspended', 'La cuenta está suspendida.') : null;
}

async function statsFor(db, ids, actor) {
  if (!ids.length) return { items: {}, totalStars: 0 };
  const placeholders = ids.map(() => '?').join(',');
  const { results } = await db.prepare(
    `SELECT post_id, COUNT(*) AS stars, SUM(CASE WHEN visitor_hash = ? THEN 1 ELSE 0 END) AS starred
       FROM yu_text_visor_stars WHERE post_id IN (${placeholders}) GROUP BY post_id`
  ).bind(actor || '', ...ids).all();
  const items = Object.fromEntries(ids.map(id => [id, { stars: 0, starred: false }]));
  for (const row of results || []) {
    if (items[row.post_id]) items[row.post_id] = { stars: Number(row.stars) || 0, starred: Number(row.starred) > 0 };
  }
  const total = await db.prepare('SELECT COUNT(*) AS total FROM yu_text_visor_stars').first();
  return { items, totalStars: Number(total?.total) || 0 };
}

async function visiblePost(db, id) {
  return db.prepare(
    `SELECT p.id FROM yu_profile_posts p
     WHERE p.id = ? AND NOT EXISTS (
       SELECT 1 FROM yu_account_bans b
       WHERE b.user_id = p.user_id AND b.revoked_at IS NULL
         AND (b.expires_at IS NULL OR b.expires_at > ?)
     ) LIMIT 1`
  ).bind(id, Math.floor(Date.now() / 1000)).first();
}

export async function onRequestGet({ request, env }) {
  const db = env?.PARATI_DB;
  if (!db) return json({ ok: true, posts: [], totalStars: 0 });
  try {
    const url = new URL(request.url);
    const { user, actor } = await actorFor(request, db, url.searchParams.get('visitor'));
    const suspended = await assertActive(user, db);
    if (suspended) return suspended;
    // Modo estado: devuelve solo el estado de estrella (total y marcado
    // por el visitante) de unos textos concretos ya mostrados en pantalla.
    // Lo usa la hidratación de /texto-visor/ para corregir las tarjetas
    // renderizadas en servidor, que salen siempre sin marcar, sin
    // sustituirlas por otras publicaciones.
    const requestedIds = String(url.searchParams.get('ids') || '')
      .split(',')
      .map(id => id.trim())
      .filter(id => validPostId(id))
      .slice(0, MAX_POSTS);
    if (requestedIds.length) {
      let stats;
      try { stats = await statsFor(interactionsDb(env), requestedIds, actor); }
      catch (error) {
        if (!missing(error)) throw error;
        stats = { items: Object.fromEntries(requestedIds.map(id => [id, { stars: 0, starred: false }])), totalStars: 0 };
      }
      return json({
        ok: true,
        totalStars: stats.totalStars,
        items: requestedIds.map(id => ({
          id,
          stars: stats.items[id]?.stars || 0,
          starred: !!stats.items[id]?.starred
        }))
      });
    }
    const now = Math.floor(Date.now() / 1000);
    const result = await db.prepare(`
      SELECT p.id, p.body, p.created_at, a.id AS user_id, a.username, a.avatar_url
      FROM yu_profile_posts p
      JOIN yu_accounts a ON a.id = p.user_id
      WHERE NOT EXISTS (
        SELECT 1 FROM yu_account_bans b
        WHERE b.user_id = a.id AND b.revoked_at IS NULL
          AND (b.expires_at IS NULL OR b.expires_at > ?)
      )
      ORDER BY RANDOM()
      LIMIT ?
    `).bind(now, MAX_POSTS).all();
    const rows = result.results || [];
    let stats;
    try { stats = await statsFor(interactionsDb(env), rows.map(post => post.id), actor); }
    catch (error) {
      if (!missing(error)) throw error;
      stats = { items: Object.fromEntries(rows.map(post => [post.id, { stars: 0, starred: false }])), totalStars: 0 };
    }
    return json({
      ok: true,
      totalStars: stats.totalStars,
      posts: rows.map(post => ({
        id: post.id,
        body: post.body,
        createdAt: post.created_at,
        username: post.username,
        avatarUrl: avatarImageUrl(post.user_id, post.avatar_url),
        stars: stats.items[post.id]?.stars || 0,
        starred: !!stats.items[post.id]?.starred
      }))
    });
  } catch (error) {
    if (missing(error)) return json({ ok: true, posts: [], totalStars: 0 });
    return json({ ok: false, error: 'No se pudieron cargar los textos.' }, 500);
  }
}

export async function onRequestPost({ request, env }) {
  const db = env?.PARATI_DB;
  if (!db) return fail(503, 'err_config', 'Servicio de Texto Visor no configurado.');
  if (!checkOrigin(request)) return fail(403, 'origin_forbidden', 'Origen no permitido.');
  try {
    if (interactionsFrozen(env)) return fail(503, FROZEN_CODE, FROZEN_MESSAGE);
    const body = await readJson(request);
    if (!body || !validPostId(body.post) || typeof body.active !== 'boolean')
      return fail(400, 'invalid_reaction', 'Reacción no válida.');
    const { user, actor } = await actorFor(request, db, body.visitorId);
    const suspended = await assertActive(user, db);
    if (suspended) return suspended;
    if (!actor) return fail(400, 'invalid_visitor', 'Identificador de visitante no válido.');
    const post = await visiblePost(db, body.post);
    if (!post) return fail(404, 'post_not_found', 'No se encontró esa publicación.');
    if (await consumeRateLimit(db, 'text-visor-star:' + actor, 120, 3600))
      return fail(429, 'rate_limited', 'Demasiadas estrellas. Inténtalo más tarde.');
    const reactions = interactionsDb(env);
    if (body.active) {
      await reactions.prepare(
        'INSERT INTO yu_text_visor_stars (post_id, visitor_hash) VALUES (?, ?) ON CONFLICT(post_id, visitor_hash) DO NOTHING'
      ).bind(post.id, actor).run();
    } else {
      await reactions.prepare('DELETE FROM yu_text_visor_stars WHERE post_id = ? AND visitor_hash = ?').bind(post.id, actor).run();
    }
    const stats = await statsFor(reactions, [post.id], actor);
    return json({ ok: true, item: stats.items[post.id], totalStars: stats.totalStars });
  } catch (error) {
    if (missing(error)) return fail(503, 'text_visor_storage_pending', 'Las estrellas de Texto Visor aún no están disponibles.');
    return fail(500, 'reaction_failed', 'No se pudo actualizar la estrella.');
  }
}
