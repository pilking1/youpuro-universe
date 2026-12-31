import { json, fail, getSessionUser, checkOrigin, readJson, accountActorHash, hashHex, consumeRateLimit, avatarImageUrl } from './_account.js';
import { interactionsDb, interactionsFrozen, FROZEN_CODE, FROZEN_MESSAGE } from '../_lib/interactions.js';
import { getAccountAccess } from './_permissions.js';
import {
  VIDEO_MAX_BYTES, VIDEO_MAX_SECONDS, VIDEO_TYPES, isValidVideoKey, videoExtension,
  videoB2Config, presignVideoUrl, b2VideoRequest, readVerifiedVideoDuration
} from './_b2-video.js';

const VERIFIED_CREATORS = new Set(['youpuro', 'weilis', 'pexvell', 'pyrapuro']);
const validVisitor = value => typeof value === 'string' && /^[a-f0-9-]{36}$/i.test(value);
const validId = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(value);
const MAX_TITLE = 90;
const missingVideoStorage = error => /no such table: (main\.)?yu_video_visor_(posts|reactions)\b/i.test(String(error?.message || error));
const missingB2Columns = error => /no such column: (p\.)?(storage|b2_object_key)\b/i.test(String(error?.message || error));
const missingDeleteRegistry = error => /no such (table|column): (main\.)?yu_video_visor_deletions\b/i.test(String(error?.message || error)) || /no such column: \w*\.?\w*(status|attempts|next_retry_at|object_key|post_id)\b/i.test(String(error?.message || error)) && /deletions/i.test(String(error?.message || error));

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

// Verifica en B2 que el objeto existe, tiene un tamaño entre 1 byte y 50 MB
// y un Content-Type de vídeo admitido coherente con su extensión.
async function b2VideoFile(env, objectKey) {
  if (!isValidVideoKey(objectKey)) return null;
  // B2 puede tardar unos segundos en ser consistente tras el PUT: reintento breve.
  let head = null;
  for (let attempt = 0; attempt < 3 && !head; attempt++) {
    const response = await b2VideoRequest(env, 'HEAD', objectKey);
    if (response.ok) head = response;
    else if (attempt < 2) await new Promise(resolve => setTimeout(resolve, 600 * (attempt + 1)));
  }
  if (!head) return null;
  const size = Number(head.headers.get('content-length'));
  if (!Number.isFinite(size) || size < 1 || size > VIDEO_MAX_BYTES) return null;
  const ext = videoExtension(objectKey);
  const contentType = (head.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (!ext || VIDEO_TYPES[ext] !== contentType) return null;
  return { size, contentType };
}

// --- Borrado físico en B2 con registro persistente y reintento ---
// Cada retirada de un vídeo B2 deja una fila en yu_video_visor_deletions
// (migración 0017). Si el DELETE físico falla, la fila queda 'pending' con
// next_retry_at y se reintenta de forma oportunista en el feed y al retirar
// otros vídeos. Sin este registro, un fallo de red dejaría el objeto huérfano
// en el bucket sin rastro recuperable.
function deletionBackoffSeconds(attempts) {
  return Math.min(3600, 60 * Math.pow(2, Math.max(0, attempts - 1)));
}

async function recordDeletion(db, postId, objectKey, status, attempts, lastError) {
  const now = Math.floor(Date.now() / 1000);
  const id = crypto.randomUUID();
  await db.prepare(`INSERT INTO yu_video_visor_deletions
    (id, post_id, object_key, status, attempts, last_error, created_at, updated_at, next_retry_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(id, postId, objectKey, status, attempts, String(lastError || '').slice(0, 300), now, now,
      status === 'pending' ? now + deletionBackoffSeconds(attempts) : now).run();
  return id;
}

// Reserva atómica anti-concurrencia: marca la fila como 'processing' con una
// fecha de expiración SOLO si otra solicitud no la tiene ya reservada. Devuelve
// true cuando esta solicitud es la dueña del intento. Así, dos peticiones del
// feed (o un feed y una retirada) nunca ejecutan el DELETE físico a la vez
// sobre el mismo registro. Si el proceso muere a mitad, la reserva caduca a
// los 120 s y la fila vuelve a ser procesable como 'pending'.
// Exportado solo para pruebas de concurrencia; el uso interno es claimDeletion.
export async function claimDeletionForTest(db, rowId) { return claimDeletion(db, rowId); }

async function claimDeletion(db, rowId) {
  const now = Math.floor(Date.now() / 1000);
  const result = await db.prepare(`UPDATE yu_video_visor_deletions
    SET status = 'processing', updated_at = ?, next_retry_at = ?
    WHERE id = ? AND (status = 'pending' OR (status = 'processing' AND next_retry_at <= ?))`)
    .bind(now, now + 120, rowId, now).run();
  return !!result.meta?.changes;
}

async function attemptPhysicalDelete(env, db, row) {
  // row: { id, post_id, object_key, attempts }
  const now = Math.floor(Date.now() / 1000);
  try {
    const response = await b2VideoRequest(env, 'DELETE', row.object_key);
    // 404 = el objeto ya no existe: el borrado físico está cumplido igualmente.
    if (response.ok || response.status === 404) {
      await db.prepare("UPDATE yu_video_visor_deletions SET status = 'completed', attempts = attempts + 1, last_error = '', updated_at = ? WHERE id = ?")
        .bind(now, row.id).run();
      return 'completed';
    }
    throw new Error('b2_delete_http_' + response.status);
  } catch (error) {
    const attempts = Number(row.attempts || 0) + 1;
    await db.prepare("UPDATE yu_video_visor_deletions SET status = 'pending', attempts = ?, last_error = ?, updated_at = ?, next_retry_at = ? WHERE id = ?")
      .bind(attempts, String(error?.message || error).slice(0, 300), now, now + deletionBackoffSeconds(attempts), row.id).run();
    return 'pending';
  }
}

async function deletionForPost(db, postId) {
  return db.prepare("SELECT status FROM yu_video_visor_deletions WHERE post_id = ? ORDER BY created_at DESC LIMIT 1")
    .bind(postId).first();
}

function deletionState(row) {
  return row?.status === 'completed' ? 'completed' : 'queued';
}

export async function processPendingVideoDeletions(env, db, limit = 5) {
  if (!db || !videoB2Config(env)) return 0;
  let rows;
  try {
    rows = await db.prepare("SELECT id, post_id, object_key, attempts FROM yu_video_visor_deletions WHERE (status = 'pending' OR status = 'processing') AND next_retry_at <= ? ORDER BY next_retry_at ASC LIMIT ?")
      .bind(Math.floor(Date.now() / 1000), limit).all();
  } catch (error) {
    if (missingDeleteRegistry(error) || missingVideoStorage(error)) return 0;
    throw error;
  }
  let processed = 0;
  for (const row of rows.results || []) {
    // Solo quien reserva la fila ejecuta el borrado; el resto la salta.
    if (!(await claimDeletion(db, row.id))) continue;
    await attemptPhysicalDelete(env, db, row);
    processed++;
  }
  return processed;
}

export async function onRequestGet({ request, env }) {
  const db = env?.PARATI_DB;
  if (!db) return fail(503, 'video_storage_pending', 'Vídeo Visor aún no está configurado.');
  try {
    const url = new URL(request.url);
    const who = await getSessionUser(request, db);
    const whoAccess = who ? await getAccountAccess(db, who.id) : null;
    if (whoAccess?.isBanned)
      return fail(403, 'account_suspended', 'La cuenta está suspendida.');
    const canModerate = !!whoAccess && ['owner', 'admin'].includes(whoAccess.role);
    // Renovación de URL de reproducción: el cliente pide una URL fresca de un
    // post concreto cuando la prefirmada caduca (1 h) o falla la carga.
    const renewId = url.searchParams.get('post');
    if (renewId && validId(renewId)) {
      let found = null;
      try {
        found = await db.prepare("SELECT video_url AS videoUrl, storage AS storage, b2_object_key AS b2ObjectKey FROM yu_video_visor_posts WHERE id = ? AND status = 'published'")
          .bind(renewId).first();
      } catch (error) {
        if (!missingB2Columns(error)) throw error;
        found = await db.prepare("SELECT video_url AS videoUrl FROM yu_video_visor_posts WHERE id = ? AND status = 'published'")
          .bind(renewId).first();
      }
      if (!found) return fail(404, 'video_not_found', 'El vídeo ya no está disponible.');
      if (found.storage === 'b2' && found.b2ObjectKey && isValidVideoKey(found.b2ObjectKey)) {
        try {
          const fresh = await presignVideoUrl(env, 'GET', found.b2ObjectKey, { expiresSeconds: 3600 });
          return json({ ok: true, postId: renewId, videoUrl: fresh, expiresInSeconds: 3600 });
        } catch { return fail(503, 'video_url_failed', 'No se pudo renovar la dirección del vídeo.'); }
      }
      return json({ ok: true, postId: renewId, videoUrl: found.videoUrl, expiresInSeconds: null });
    }
    // Reintento oportunista de borrados físicos pendientes (sin cron).
    try { await processPendingVideoDeletions(env, db, 5); } catch { /* el feed nunca se rompe por esto */ }
    const visitor = url.searchParams.get('visitor');
    const actorHash = await actor(request, db, visitor);
    const savedOnly = url.searchParams.get('saved') === '1' ? 1 : 0;
    const reactions = interactionsDb(env);
    // Guardados: se leen primero en la base de interacciones y filtran en D1.
    let savedIds = [];
    if (savedOnly && actorHash) {
      const saved = await reactions.prepare("SELECT post_id FROM yu_video_visor_reactions WHERE visitor_hash = ? AND reaction = 'save'")
        .bind(actorHash).all();
      savedIds = (saved.results || []).map(row => row.post_id);
    }
    const selectFeed = withB2 => db.prepare(`
      SELECT p.id, p.video_url AS videoUrl, p.title, p.created_at AS createdAt,
             a.username, a.id AS userId, a.avatar_url AS avatarUrl${withB2 ? ", p.storage AS storage, p.b2_object_key AS b2ObjectKey" : ""}
      FROM yu_video_visor_posts p JOIN yu_accounts a ON a.id = p.user_id
      WHERE p.status = 'published'
        AND (? = 0 OR p.id IN (SELECT value FROM json_each(?)))
        AND NOT EXISTS (
          SELECT 1 FROM yu_account_bans b
          WHERE b.user_id = a.id AND b.revoked_at IS NULL
            AND (b.expires_at IS NULL OR b.expires_at > ?)
        )
      ORDER BY p.created_at DESC LIMIT 80
    `).bind(savedOnly, JSON.stringify(savedIds), Math.floor(Date.now() / 1000)).all();
    let rows;
    try {
      rows = await selectFeed(true);
    } catch (error) {
      // Base aún sin la migración 0016: se sirven solo los vídeos de ImageKit.
      if (!missingB2Columns(error)) throw error;
      rows = await selectFeed(false);
    }
    // Una sola consulta para estrellas y guardados de todo el listado.
    const ids = (rows.results || []).map(post => post.id);
    const counts = await reactions.prepare(`
      SELECT post_id,
             SUM(CASE WHEN reaction = 'star' THEN 1 ELSE 0 END) AS stars,
             SUM(CASE WHEN reaction = 'star' AND visitor_hash = ? THEN 1 ELSE 0 END) AS starred,
             SUM(CASE WHEN reaction = 'save' AND visitor_hash = ? THEN 1 ELSE 0 END) AS saved
      FROM yu_video_visor_reactions
      WHERE post_id IN (SELECT value FROM json_each(?))
      GROUP BY post_id
    `).bind(actorHash || '', actorHash || '', JSON.stringify(ids)).all();
    const byPost = new Map((counts.results || []).map(row => [row.post_id, row]));
    const posts = [];
    for (const post of rows.results || []) {
      const mine = byPost.get(post.id);
      // Vídeo B2 privado: URL prefirmada de lectura (1 hora) con Range.
      // Vídeo antiguo de ImageKit: se conserva su URL existente.
      let videoUrl = post.videoUrl;
      if (post.storage === 'b2' && post.b2ObjectKey && isValidVideoKey(post.b2ObjectKey)) {
        try {
          videoUrl = await presignVideoUrl(env, 'GET', post.b2ObjectKey, { expiresSeconds: 3600 });
        } catch {
          continue;
        }
      }
      posts.push({ id: post.id, videoUrl, title: post.title, createdAt: post.createdAt,
        username: post.username, avatarUrl: avatarImageUrl(post.userId, post.avatarUrl),
        stars: Number(mine?.stars) || 0, starred: Number(mine?.starred) > 0, saved: Number(mine?.saved) > 0 });
    }
    const total = await reactions.prepare("SELECT COUNT(*) AS n FROM yu_video_visor_reactions WHERE reaction = 'star'").first();
    return json({ ok: true, posts, totalStars: Number(total?.n) || 0, canPublish: !!who && VERIFIED_CREATORS.has(who.username.toLowerCase()), canModerate });
  } catch (error) {
    if (missingVideoStorage(error)) return json({ ok: true, posts: [], totalStars: 0, canPublish: false, canModerate: false, storageReady: false });
    return fail(500, 'video_feed_failed', 'No se pudieron cargar los vídeos.');
  }
}

export async function onRequestPost({ request, env }) {
  const db = env?.PARATI_DB;
  if (!db) return fail(503, 'video_storage_pending', 'Vídeo Visor aún no está configurado.');
  if (!checkOrigin(request)) return fail(403, 'origin_forbidden', 'Solicitud no permitida.');
  try {
    const body = await readJson(request);
    if (!body) return fail(400, 'invalid_json', 'Datos no válidos.');
    if (body.action === 'publish') {
      const current = await session(request, db);
      if (current.response) return current.response;
      if (!VERIFIED_CREATORS.has(current.user.username.toLowerCase()))
        return fail(403, 'verified_only', 'Solo las cuentas verificadas pueden publicar vídeos.');
      const title = typeof body.title === 'string' ? body.title.trim() : '';
      if (title.length > MAX_TITLE || /[\u0000-\u001f\u007f]/.test(title))
        return fail(400, 'invalid_title', 'El título admite hasta 90 caracteres.');
      if (await consumeRateLimit(db, 'video-publish:' + current.user.id, 5, 3600))
        return fail(429, 'rate_limited', 'Has publicado demasiados vídeos. Inténtalo más tarde.');
      const id = crypto.randomUUID();
      const now = Math.floor(Date.now() / 1000);
      // Publicación nueva en B2 privado: el cliente indica la clave del objeto
      // ya subido y el servidor la verifica con HEAD antes de registrarla.
      // La clave debe pertenecer al propio usuario (videos/<userId>/...).
      if (typeof body.objectKey === 'string' && body.objectKey) {
        if (!videoB2Config(env)) return fail(503, 'video_storage_pending', 'El almacenamiento de vídeos B2 aún no está configurado.');
        if (!isValidVideoKey(body.objectKey) || !body.objectKey.startsWith(`videos/${current.user.id}/`))
          return fail(400, 'invalid_video', 'El archivo no es un vídeo válido de la carpeta de Vídeo Visor.');
        const file = await b2VideoFile(env, body.objectKey);
        if (!file) return fail(400, 'invalid_video', 'El archivo no es un vídeo válido de la carpeta de Vídeo Visor.');
        // Duración comprobada leyendo los metadatos del objeto en B2.
        // No se acepta ninguna duración declarada por el cliente: si el
        // servidor no puede determinarla con certeza, no se publica.
        const duration = await readVerifiedVideoDuration(env, body.objectKey);
        if (duration === null || !Number.isFinite(duration))
          return fail(400, 'invalid_video_duration', 'No se pudo comprobar la duración del vídeo.');
        if (duration <= 0 || duration > VIDEO_MAX_SECONDS)
          return fail(400, 'video_too_long', 'El vídeo no puede superar los 90 segundos.');
        try {
          await db.prepare("INSERT INTO yu_video_visor_posts (id, user_id, imagekit_file_id, video_url, title, created_at, storage, b2_object_key) VALUES (?, ?, ?, ?, ?, ?, 'b2', ?)")
            .bind(id, current.user.id, 'b2:' + body.objectKey, '', title, now, body.objectKey).run();
        } catch (error) {
          if (!missingB2Columns(error)) throw error;
          return fail(503, 'video_storage_pending', 'La base de datos de Vídeo Visor aún no está actualizada para B2.');
        }
        let videoUrl = '';
        try { videoUrl = await presignVideoUrl(env, 'GET', body.objectKey, { expiresSeconds: 3600 }); } catch { videoUrl = ''; }
        return json({ ok: true, post: { id, videoUrl, title, createdAt: now, username: current.user.username, stars: 0, starred: false, saved: false } }, 201);
      }
      // Compatibilidad: publicación de un vídeo antiguo de ImageKit.
      if (!env.IMAGEKIT_PRIVATE_KEY) return fail(503, 'video_storage_pending', 'Vídeo Visor aún no está configurado.');
      if (typeof body.fileId !== 'string' || body.fileId.length > 128)
        return fail(400, 'invalid_video', 'Vídeo no válido.');
      const file = await imageKitFile(env, body.fileId);
      if (!file) return fail(400, 'invalid_video', 'El archivo no es un vídeo válido de la carpeta de Vídeo Visor.');
      await db.prepare("INSERT INTO yu_video_visor_posts (id, user_id, imagekit_file_id, video_url, title, created_at) VALUES (?, ?, ?, ?, ?, ?)")
        .bind(id, current.user.id, file.fileId, file.url, title, now).run();
      return json({ ok: true, post: { id, videoUrl: file.url, title, createdAt: now, username: current.user.username, stars: 0, starred: false, saved: false } }, 201);
    }
    if (body.action === 'react') {
      if (interactionsFrozen(env)) return fail(503, FROZEN_CODE, FROZEN_MESSAGE);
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
      const reactions = interactionsDb(env);
      if (active) await reactions.prepare("INSERT INTO yu_video_visor_reactions (post_id, visitor_hash, reaction) VALUES (?, ?, ?) ON CONFLICT(post_id, visitor_hash, reaction) DO NOTHING").bind(id, visitorHash, reaction).run();
      else await reactions.prepare("DELETE FROM yu_video_visor_reactions WHERE post_id = ? AND visitor_hash = ? AND reaction = ?").bind(id, visitorHash, reaction).run();
      const stars = await reactions.prepare("SELECT COUNT(*) AS n FROM yu_video_visor_reactions WHERE post_id = ? AND reaction = 'star'").bind(id).first();
      const starred = await reactions.prepare("SELECT 1 AS yes FROM yu_video_visor_reactions WHERE post_id = ? AND visitor_hash = ? AND reaction = 'star'").bind(id, visitorHash).first();
      const saved = await reactions.prepare("SELECT 1 AS yes FROM yu_video_visor_reactions WHERE post_id = ? AND visitor_hash = ? AND reaction = 'save'").bind(id, visitorHash).first();
      const total = await reactions.prepare("SELECT COUNT(*) AS n FROM yu_video_visor_reactions WHERE reaction = 'star'").first();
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
    let post = null;
    try {
      post = await db.prepare("SELECT storage, b2_object_key AS b2ObjectKey, status FROM yu_video_visor_posts WHERE id = ?").bind(id).first();
    } catch (error) {
      if (!missingB2Columns(error)) throw error;
      post = await db.prepare("SELECT status FROM yu_video_visor_posts WHERE id = ?").bind(id).first();
    }
    if (!post) return fail(404, 'video_not_found', 'No se encontró el vídeo.');
    let deletion = 'not_applicable';
    if (post.storage === 'b2' && post.b2ObjectKey && isValidVideoKey(post.b2ObjectKey)) {
      // No se puede ocultar un B2 si el registro persistente no está
      // disponible: dejaría una publicación retirada sin rastro reintentable.
      try {
        await db.prepare("SELECT id FROM yu_video_visor_deletions LIMIT 1").all();
      } catch (error) {
        if (missingDeleteRegistry(error))
          return fail(503, 'video_delete_registry_pending', 'El registro de borrados de vídeo aún no está activado.');
        throw error;
      }
      // Una retirada repetida devuelve el estado ya registrado y nunca crea
      // otra fila ni ejecuta un segundo DELETE físico.
      if (post.status !== 'published')
        return json({ ok: true, deletion: deletionState(await deletionForPost(db, id)) });

      const result = await db.prepare("UPDATE yu_video_visor_posts SET status = 'hidden' WHERE id = ? AND status = 'published'").bind(id).run();
      if (!result.meta?.changes)
        return json({ ok: true, deletion: deletionState(await deletionForPost(db, id)) });

      try {
        const deletionId = await recordDeletion(db, id, post.b2ObjectKey, 'pending', 0, '');
        // Reserva antes del primer intento: si otra solicitud ya está
        // procesando esta misma fila, no se duplica el DELETE físico.
        if (await claimDeletion(db, deletionId)) {
          const outcome = await attemptPhysicalDelete(env, db,
            { id: deletionId, post_id: id, object_key: post.b2ObjectKey, attempts: 0 });
          deletion = outcome === 'completed' ? 'completed' : 'queued';
        } else deletion = 'queued';
      } catch (error) {
        // No dejar una publicación B2 oculta sin una fila persistente.
        await db.prepare("UPDATE yu_video_visor_posts SET status = 'published' WHERE id = ? AND status = 'hidden'").bind(id).run().catch(() => {});
        throw error;
      }
    } else {
      // Las publicaciones antiguas de ImageKit solo se ocultan; ImageKit
      // queda intacto y no se crea ningún registro B2.
      if (post.status !== 'published') return json({ ok: true, deletion });
      const result = await db.prepare("UPDATE yu_video_visor_posts SET status = 'hidden' WHERE id = ? AND status = 'published'").bind(id).run();
      if (!result.meta?.changes) return json({ ok: true, deletion });
    }
    return json({ ok: true, deletion });
  } catch (error) {
    if (missingVideoStorage(error)) return fail(503, 'video_storage_pending', 'La base de datos de Vídeo Visor aún no está activada.');
    return fail(500, 'video_remove_failed', 'No se pudo retirar el vídeo.');
  }
}
