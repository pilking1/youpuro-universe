import { json, fail, getSessionUser, checkOrigin, readJson, accountActorHash, hashHex, consumeRateLimit, avatarImageUrl } from './_account.js';
import { getAccountAccess } from './_permissions.js';

const VERIFIED_CREATORS = new Set(['youpuro', 'weilis', 'pexvell', 'pyrapuro']);
const validVisitor = value => typeof value === 'string' && /^[a-f0-9-]{36}$/i.test(value);
const validId = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(value);
const MAX_TITLE = 90;
const missingVideoStorage = error => /no such table: (main\\.)?yu_video_visor_(posts|reactions)\\b/i.test(String(error?.message || error));

async function session(request, db) {
  const user = await getSessionUser(request, db);
  if (!user) return { response: fail(401, 'auth_required', 'Inicia sesión para continuar.') };
  const access = await getAccountAccess(db, user.id);
  if (access.isBanned) return { response: fail(403, 'account_suspended', 'La cuenta está suspendida.') };
  return { user, access };
}

async function actor(request, db, visitorId) {
  const user = await getSessionUser(request, db);
  return user
    ? accountActorHash(user.id)
    : validVisitor(visitorId) ? hashHex('youpuro-video-visitor:' + visitorId) : null;
}

async function imageKitFile(env, fileId) {
  const response = await fetch('https://api.imagekit.io/v1/files/' + encodeURIComponent(fileId), {
    headers: { Authorization: 'Basic ' + btoa(env.IMAGEKIT_PRIVATE_KEY + ':') }
  });
  if (!response.ok) return null;
  const file = await response.json();
  if (file.type !== 'file' || file.fileType !== 'video' || !Number.isFinite(Number(file.size)) || Number(file.size) < 1 || Number(file.size) > 50 * 1024 * 1024) return null;
  if (typeof file.url !== 'string' || !/^https:\/\/ik\.imagekit\.io\//i.test(file.url)) return null;
  if (typeof file.filePath !== 'string' || !file.filePath.startsWith('/YouPuro Universe/Videos/')) return null;
  return file;
}

export async function onRequestGet({ request, env }) {
  const db = env?.PARATI_DB;
  if (!db) return fail(503, 'video_storage_pending', 'Vídeo Visor aún no está configurado.');
  try {
    const url = new URL(request.url);
    const who = await getSessionUser(request, db);
    if (who && (await getAccountAccess(db, who.id)).isBanned)
      return fail(403, 'account_suspended', 'La cuenta está suspendida.');
    const visitor = url.searchParams.get('visitor');
    const actorHash = await actor(request, db, visitor);
    const savedOnly = url.searchParams.get('saved') === '1' ? 1 : 0;
    const rows = await db.prepare(`
      SELECT p.id, p.video_url AS videoUrl, p.title, p.created_at AS createdAt,
             a.username, a.id AS userId, a.avatar_url AS avatarUrl
      FROM yu_video_visor_posts p JOIN yu_accounts a ON a.id = p.user_id
      WHERE p.status = 'published'
        AND (? = 0 OR EXISTS (SELECT 1 FROM yu_video_visor_reactions r WHERE r.post_id = p.id AND r.visitor_hash = ? AND r.reaction = 'save'))
        AND NOT EXISTS (
          SELECT 1 FROM yu_account_bans b
          WHERE b.user_id = a.id AND b.revoked_at IS NULL
            AND (b.expires_at IS NULL OR b.expires_at > ?)
        )
      ORDER BY p.created_at DESC LIMIT 80
    `).bind(savedOnly, actorHash || '', Math.floor(Date.now() / 1000)).all();
    const posts = [];
    for (const post of rows.results || []) {
      const [stars, saved] = await Promise.all([
        db.prepare("SELECT COUNT(*) AS n FROM yu_video_visor_reactions WHERE post_id = ? AND reaction = 'star'").bind(post.id).first(),
        actorHash ? db.prepare("SELECT 1 AS yes FROM yu_video_visor_reactions WHERE post_id = ? AND visitor_hash = ? AND reaction = 'save'").bind(post.id, actorHash).first() : null
      ]);
      const starred = actorHash ? await db.prepare("SELECT 1 AS yes FROM yu_video_visor_reactions WHERE post_id = ? AND visitor_hash = ? AND reaction = 'star'").bind(post.id, actorHash).first() : null;
      posts.push({ id: post.id, videoUrl: post.videoUrl, title: post.title, createdAt: post.createdAt,
        username: post.username, avatarUrl: avatarImageUrl(post.userId, post.avatarUrl),
        stars: Number(stars?.n) || 0, starred: !!starred, saved: !!saved });
    }
    const total = await db.prepare("SELECT COUNT(*) AS n FROM yu_video_visor_reactions WHERE reaction = 'star'").first();
    return json({ ok: true, posts, totalStars: Number(total?.n) || 0, canPublish: !!who && VERIFIED_CREATORS.has(who.username.toLowerCase()) });
  } catch (error) {
    if (missingVideoStorage(error)) return json({ ok: true, posts: [], totalStars: 0, canPublish: false, storageReady: false });
    return fail(500, 'video_feed_failed', 'No se pudieron cargar los vídeos.');
  }
}

export async function onRequestPost({ request, env }) {
  const db = env?.PARATI_DB;
  if (!db || !env.IMAGEKIT_PRIVATE_KEY) return fail(503, 'video_storage_pending', 'Vídeo Visor aún no está configurado.');
  if (!checkOrigin(request)) return fail(403, 'origin_forbidden', 'Solicitud no permitida.');
  try {
    const body = await readJson(request);
    if (!body) return fail(400, 'invalid_json', 'Datos no válidos.');
    if (body.action === 'publish') {
      const current = await session(request, db);
      if (current.response) return current.response;
      if (!VERIFIED_CREATORS.has(current.user.username.toLowerCase()))
        return fail(403, 'verified_only', 'Solo las cuentas verificadas pueden publicar vídeos.');
      if (typeof body.fileId !== 'string' || body.fileId.length > 128)
        return fail(400, 'invalid_video', 'Vídeo no válido.');
      const title = typeof body.title === 'string' ? body.title.trim() : '';
      if (title.length > MAX_TITLE || /[\u0000-\u001f\u007f]/.test(title))
        return fail(400, 'invalid_title', 'El título admite hasta 90 caracteres.');
      if (await consumeRateLimit(db, 'video-publish:' + current.user.id, 5, 3600))
        return fail(429, 'rate_limited', 'Has publicado demasiados vídeos. Inténtalo más tarde.');
      const file = await imageKitFile(env, body.fileId);
      if (!file) return fail(400, 'invalid_video', 'El archivo no es un vídeo válido de la carpeta de Vídeo Visor.');
      const id = crypto.randomUUID();
      const now = Math.floor(Date.now() / 1000);
      await db.prepare("INSERT INTO yu_video_visor_posts (id, user_id, imagekit_file_id, video_url, title, created_at) VALUES (?, ?, ?, ?, ?, ?)")
        .bind(id, current.user.id, file.fileId, file.url, title, now).run();
      return json({ ok: true, post: { id, videoUrl: file.url, title, createdAt: now, username: current.user.username, stars: 0, starred: false, saved: false } }, 201);
    }
    if (body.action === 'react') {
      const id = body.post;
      const reaction = body.reaction;
      const active = body.active;
      if (!validId(id) || !['star', 'save'].includes(reaction) || typeof active !== 'boolean')
        return fail(400, 'invalid_reaction', 'Reacción no válida.');
      const current = await getSessionUser(request, db);
      if (current && (await getAccountAccess(db, current.id)).isBanned)
        return fail(403, 'account_suspended', 'La cuenta está suspendida.');
      const visitorHash = await actor(request, db, body.visitorId);
      if (!visitorHash) return fail(400, 'invalid_visitor', 'Identificador de visitante no válido.');
      const exists = await db.prepare("SELECT id FROM yu_video_visor_posts WHERE id = ? AND status = 'published'").bind(id).first();
      if (!exists) return fail(404, 'video_not_found', 'El vídeo ya no está disponible.');
      if (await consumeRateLimit(db, 'video-reaction:' + visitorHash, 120, 3600))
        return fail(429, 'rate_limited', 'Demasiadas reacciones. Inténtalo más tarde.');
      if (active) await db.prepare("INSERT INTO yu_video_visor_reactions (post_id, visitor_hash, reaction) VALUES (?, ?, ?) ON CONFLICT(post_id, visitor_hash, reaction) DO NOTHING").bind(id, visitorHash, reaction).run();
      else await db.prepare("DELETE FROM yu_video_visor_reactions WHERE post_id = ? AND visitor_hash = ? AND reaction = ?").bind(id, visitorHash, reaction).run();
      const stars = await db.prepare("SELECT COUNT(*) AS n FROM yu_video_visor_reactions WHERE post_id = ? AND reaction = 'star'").bind(id).first();
      const starred = await db.prepare("SELECT 1 AS yes FROM yu_video_visor_reactions WHERE post_id = ? AND visitor_hash = ? AND reaction = 'star'").bind(id, visitorHash).first();
      const saved = await db.prepare("SELECT 1 AS yes FROM yu_video_visor_reactions WHERE post_id = ? AND visitor_hash = ? AND reaction = 'save'").bind(id, visitorHash).first();
      const total = await db.prepare("SELECT COUNT(*) AS n FROM yu_video_visor_reactions WHERE reaction = 'star'").first();
      return json({ ok: true, item: { stars: Number(stars?.n) || 0, starred: !!starred, saved: !!saved }, totalStars: Number(total?.n) || 0 });
    }
    return fail(400, 'invalid_action', 'Acción no válida.');
  } catch (error) {
    if (missingVideoStorage(error)) return fail(503, 'video_storage_pending', 'La base de datos de Vídeo Visor aún no está activada.');
    return fail(500, 'video_action_failed', 'No se pudo completar la operación.');
  }
}

export async function onRequestDelete({ request, env }) {
  const db = env?.PARATI_DB;
  if (!db) return fail(503, 'video_storage_pending', 'Vídeo Visor aún no está configurado.');
  if (!checkOrigin(request)) return fail(403, 'origin_forbidden', 'Solicitud no permitida.');
  try {
    const current = await session(request, db);
    if (current.response) return current.response;
    if (!['owner', 'admin'].includes(current.access.role))
      return fail(403, 'moderation_forbidden', 'No tienes permiso para retirar vídeos.');
    const id = new URL(request.url).searchParams.get('id');
    if (!validId(id)) return fail(400, 'invalid_video', 'Vídeo no válido.');
    const result = await db.prepare("UPDATE yu_video_visor_posts SET status = 'hidden' WHERE id = ?").bind(id).run();
    if (!result.meta?.changes) return fail(404, 'video_not_found', 'No se encontró el vídeo.');
    return json({ ok: true });
  } catch (error) {
    if (missingVideoStorage(error)) return fail(503, 'video_storage_pending', 'La base de datos de Vídeo Visor aún no está activada.');
    return fail(500, 'video_remove_failed', 'No se pudo retirar el vídeo.');
  }
}
