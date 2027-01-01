import { json, fail, getSessionUser, checkOrigin, consumeRateLimit, readJson, avatarImageUrl } from '../_account.js';
import { getAccountAccess } from '../_permissions.js';

const missing = e => /no such table: (main\.)?yu_profile_(comments|stars)\b/i.test(String(e?.message || e));
const failure = e => missing(e)
  ? fail(503, 'social_pending', 'Comentarios y estrellas aún no están disponibles.')
  : fail(500, 'social_failed', 'No se pudo completar la operación.');

// Contadores por publicación; null si falta la migración 0011.
export async function socialFor(db, ids, viewerId = '') {
  if (!ids.length) return {};
  try {
    const { results } = await db.prepare(
      `SELECT p.id,
        (SELECT COUNT(*) FROM yu_profile_comments c WHERE c.post_id = p.id) AS comments,
        (SELECT COUNT(*) FROM yu_profile_stars s WHERE s.post_id = p.id) AS stars,
        (SELECT COUNT(*) FROM yu_profile_stars s WHERE s.post_id = p.id AND s.user_id = ?) AS starred
       FROM yu_profile_posts p WHERE p.id IN (${ids.map(() => '?').join(',')})`
    ).bind(viewerId, ...ids).all();
    return Object.fromEntries(results.map(({ id, ...counts }) => [id, { ...counts, likes: Number(counts.stars) || 0 }]));
  } catch (error) { if (missing(error)) return null; throw error; }
}

async function visiblePost(db, id) {
  const post = await db.prepare('SELECT id, user_id FROM yu_profile_posts WHERE id = ?').bind(String(id || '')).first();
  return post && !(await getAccountAccess(db, post.user_id)).isBanned ? post : null;
}

export async function onRequestGet({ request, env }) {
  const db = env.PARATI_DB;
  try {
    const post = await visiblePost(db, new URL(request.url).searchParams.get('post'));
    if (!post) return fail(404, 'post_not_found', 'No se encontró esa publicación.');
    const viewer = await getSessionUser(request, db);
    const sql = (withCharacters) => `SELECT c.id, c.body, c.user_id, a.username, a.avatar_url,
        COALESCE(r.role, 'user') AS role,
        ${withCharacters ? "EXISTS (SELECT 1 FROM reserved_names rn WHERE rn.normalized = a.username_normalized AND rn.kind = 'personaje')" : "0"} AS is_character
       FROM yu_profile_comments c
        JOIN yu_accounts a ON a.id = c.user_id
        LEFT JOIN yu_account_roles r ON r.user_id = a.id
       WHERE c.post_id = ? AND NOT EXISTS (SELECT 1 FROM yu_account_bans b WHERE b.user_id = c.user_id
         AND b.revoked_at IS NULL AND (b.expires_at IS NULL OR b.expires_at > ?))
       ORDER BY c.created_at DESC, c.id DESC LIMIT 100`;
    let results;
    try { ({ results } = await db.prepare(sql(true)).bind(post.id, Math.floor(Date.now() / 1000)).all()); }
    catch (error) {
      if (!/no such table: (main\\.)?reserved_names/i.test(String(error?.message || error))) throw error;
      ({ results } = await db.prepare(sql(false)).bind(post.id, Math.floor(Date.now() / 1000)).all());
    }
    return json({ ok: true, comments: results.reverse().map(c => ({
      id: c.id, body: c.body, username: c.username, avatarUrl: avatarImageUrl(c.user_id, c.avatar_url),
      role: c.role, character: !!c.is_character, verified: c.role === "owner" || !!c.is_character,
      canDelete: !!viewer && (viewer.id === c.user_id || viewer.id === post.user_id)
    })) });
  } catch (error) { return failure(error); }
}

async function write(request, env, task) {
  const db = env.PARATI_DB;
  if (!checkOrigin(request)) return fail(403, 'origin_forbidden', 'Origen no permitido.');
  try {
    const user = await getSessionUser(request, db);
    if (!user) return fail(401, 'auth_required', 'Inicia sesión para continuar.');
    if ((await getAccountAccess(db, user.id)).isBanned) return fail(403, 'account_suspended', 'La cuenta está suspendida.');
    return await task(db, user);
  } catch (error) { return failure(error); }
}

export const onRequestPost = ({ request, env }) => write(request, env, async (db, user) => {
  const body = await readJson(request);
  const post = body && await visiblePost(db, body.post);
  if (!post) return fail(404, 'post_not_found', 'No se encontró esa publicación.');
  if (body.action === 'star' || body.action === 'unstar' || body.action === 'like' || body.action === 'unlike') {
    if (await consumeRateLimit(db, 'profile-star:' + user.id, 120, 3600)) return fail(429, 'rate_limited', 'Demasiadas estrellas. Inténtalo más tarde.');
    const liking = body.action === 'star' || body.action === 'like';
    await db.prepare(liking
      ? 'INSERT OR IGNORE INTO yu_profile_stars (post_id, user_id) VALUES (?, ?)'
      : 'DELETE FROM yu_profile_stars WHERE post_id = ? AND user_id = ?').bind(post.id, user.id).run();
    return json({ ok: true, ...(await socialFor(db, [post.id], user.id))[post.id] });
  }
  const text = typeof body.text === 'string' ? body.text.trim() : '';
  if (body.action !== 'comment' || !text || [...text].length > 500 || /[\u0000-\u0008\u000B-\u001F\u007F]/.test(text))
    return fail(400, 'invalid_comment', 'Escribe un comentario de hasta 500 caracteres.');
  if (await consumeRateLimit(db, 'profile-comment:' + user.id, 30, 3600)) return fail(429, 'rate_limited', 'Has comentado demasiado. Inténtalo más tarde.');
  await db.prepare('INSERT INTO yu_profile_comments (id, post_id, user_id, body, created_at) VALUES (?, ?, ?, ?, ?)')
    .bind(crypto.randomUUID(), post.id, user.id, text, Math.floor(Date.now() / 1000)).run();
  return json({ ok: true }, 201);
});

export const onRequestDelete = ({ request, env }) => write(request, env, async (db, user) => {
  const { meta } = await db.prepare(
    'DELETE FROM yu_profile_comments WHERE id = ? AND (user_id = ? OR post_id IN (SELECT id FROM yu_profile_posts WHERE user_id = ?))'
  ).bind(new URL(request.url).searchParams.get('comment') || '', user.id, user.id).run();
  return meta.changes ? json({ ok: true }) : fail(404, 'comment_not_found', 'No se encontró ese comentario.');
});
