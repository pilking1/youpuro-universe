import { json, fail, getSessionUser, checkOrigin, consumeRateLimit } from './_account.js';
import { getAccountAccess } from './_permissions.js';
import {
  VIDEO_MAX_BYTES, VIDEO_TYPES, videoB2Config, presignVideoUrl, newVideoKey,
  isValidVideoKey, b2VideoRequest
} from './_b2-video.js';

const VERIFIED_CREATORS = new Set(['youpuro', 'weilis', 'pexvell', 'pyrapuro']);

async function creator(request, env) {
  const user = await getSessionUser(request, env.PARATI_DB);
  if (!user) return { response: fail(401, 'auth_required', 'Inicia sesión para publicar vídeos.') };
  const access = await getAccountAccess(env.PARATI_DB, user.id);
  if (access.isBanned) return { response: fail(403, 'account_suspended', 'La cuenta está suspendida.') };
  if (!VERIFIED_CREATORS.has(user.username.toLowerCase()))
    return { response: fail(403, 'verified_only', 'Solo las cuentas verificadas pueden publicar vídeos en Vídeo Visor.') };
  return { user };
}

// Autoriza la subida directa a Backblaze B2 privado mediante URL prefirmada
// de corta duración (10 minutos). El navegador nunca recibe credenciales B2.
// La clave de objeto es aleatoria; la extensión se deriva del tipo declarado
// y se vuelve a comprobar al publicar (HEAD contra B2).
export async function onRequestPost({ request, env }) {
  if (!env?.PARATI_DB || !videoB2Config(env))
    return fail(503, 'video_upload_config', 'Vídeo Visor necesita la configuración de almacenamiento de vídeos.');
  if (!checkOrigin(request)) return fail(403, 'origin_forbidden', 'Solicitud no permitida.');
  try {
    const { response, user } = await creator(request, env);
    if (response) return response;

    let body = {};
    try { body = await request.json(); } catch { body = {}; }
    if (!body || typeof body !== 'object' || Array.isArray(body)) body = {};

    const ext = typeof body.extension === 'string' ? body.extension.toLowerCase().replace(/^\./, '') : '';
    const contentType = VIDEO_TYPES[ext];
    if (!contentType) return fail(400, 'invalid_video_type', 'Elige un MP4, WebM o MOV.');
    const declaredSize = Number(body.sizeBytes);
    if (!Number.isFinite(declaredSize) || declaredSize < 1 || declaredSize > VIDEO_MAX_BYTES)
      return fail(400, 'invalid_video_size', 'El vídeo debe pesar entre 1 byte y 50 MB.');

    if (await consumeRateLimit(env.PARATI_DB, 'video-upload-auth:' + user.id, 10, 3600))
      return fail(429, 'rate_limited', 'Has solicitado demasiadas subidas. Inténtalo más tarde.');

    const { prefix, random } = newVideoKey(user.id);
    const objectKey = `${prefix}${random}.${ext}`;
    const now = Math.floor(Date.now() / 1000);
    // Evita acumular autorizaciones ya caducadas o consumidas hace más de un día.
    await env.PARATI_DB.prepare(
      'DELETE FROM yu_video_visor_uploads WHERE expires_at <= ? OR (used_at IS NOT NULL AND used_at < ?)'
    ).bind(now, now - 86400).run();
    // La autorización queda vinculada en D1 al creador, MIME, tamaño y
    // caducidad. El PUT consume esta fila de forma atómica y solo una vez.
    await env.PARATI_DB.prepare(`INSERT INTO yu_video_visor_uploads
      (object_key, user_id, content_type, expected_size, created_at, expires_at, used_at)
      VALUES (?, ?, ?, ?, ?, ?, NULL)`)
      .bind(objectKey, user.id, contentType, declaredSize, now, now + 600).run();

    // La URL del navegador es la Pages Function proxy, no B2. Así el límite
    // de bytes se aplica mientras se transmite el cuerpo, incluso si el
    // cliente omite Content-Length o intenta falsearlo.
    const uploadUrl = new URL(request.url);
    uploadUrl.search = '';
    uploadUrl.searchParams.set('objectKey', objectKey);

    return json({
      ok: true,
      uploadUrl,
      objectKey,
      contentType,
      expiresInSeconds: 600,
      maxBytes: VIDEO_MAX_BYTES
    });
  } catch {
    return fail(500, 'video_upload_auth_failed', 'No se pudo autorizar la subida.');
  }
}

function limitedBody(body, expectedSize) {
  if (!body) throw new Error('video_size_limit');
  const reader = body.getReader();
  let total = 0;
  return new ReadableStream({
    async pull(controller) {
      try {
        const { done, value } = await reader.read();
        if (done) {
          if (total !== expectedSize) {
            controller.error(new Error('video_size_limit'));
            return;
          }
          controller.close();
          return;
        }
        const chunk = value instanceof Uint8Array ? value : new Uint8Array(value);
        total += chunk.byteLength;
        if (total > expectedSize || total > VIDEO_MAX_BYTES) {
          await reader.cancel('video_size_limit');
          controller.error(new Error('video_size_limit'));
          return;
        }
        controller.enqueue(chunk);
      } catch (error) {
        controller.error(error);
      }
    },
    async cancel(reason) { await reader.cancel(reason); }
  });
}

// Recibe el cuerpo en Pages Functions y lo reenvía a B2 solo hasta 50 MB.
// El objeto se elimina si el stream excede el límite o B2 rechaza la carga.
export async function onRequestPut({ request, env }) {
  if (!env?.PARATI_DB || !videoB2Config(env))
    return fail(503, 'video_upload_config', 'Vídeo Visor necesita la configuración de almacenamiento de vídeos.');
  if (!checkOrigin(request)) return fail(403, 'origin_forbidden', 'Solicitud no permitida.');
  let objectKey;
  let uploadStarted = false;
  try {
    const { response: authResponse, user } = await creator(request, env);
    if (authResponse) return authResponse;
    objectKey = new URL(request.url).searchParams.get('objectKey');
    if (!isValidVideoKey(objectKey) || !objectKey.startsWith(`videos/${user.id}/`))
      return fail(400, 'invalid_video', 'La clave del vídeo no es válida.');
    const ext = objectKey.slice(objectKey.lastIndexOf('.') + 1);
    const expectedType = VIDEO_TYPES[ext];
    const contentType = (request.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!expectedType || contentType !== expectedType)
      return fail(400, 'invalid_video_type', 'El tipo de vídeo no coincide con la extensión.');
    const declaredLength = request.headers.get('content-length');
    if (declaredLength !== null) {
      const size = Number(declaredLength);
      if (!Number.isSafeInteger(size) || size < 1 || size > VIDEO_MAX_BYTES)
        return fail(413, 'invalid_video_size', 'El vídeo debe pesar entre 1 byte y 50 MB.');
    }

    // Límite independiente para transferencias y consumo atómico de una
    // autorización vigente. Una clave inventada, caducada o ya usada no llega a B2.
    if (await consumeRateLimit(env.PARATI_DB, 'video-upload-transfer:' + user.id, 10, 3600))
      return fail(429, 'rate_limited', 'Has realizado demasiadas transferencias. Inténtalo más tarde.');
    const now = Math.floor(Date.now() / 1000);
    const claimed = await env.PARATI_DB.prepare(`UPDATE yu_video_visor_uploads
      SET used_at = ?
      WHERE object_key = ? AND user_id = ? AND content_type = ?
        AND used_at IS NULL AND expires_at > ?`)
      .bind(now, objectKey, user.id, expectedType, now).run();
    if (!claimed.meta?.changes)
      return fail(403, 'upload_not_authorized', 'La autorización de subida no existe, caducó o ya fue utilizada.');

    const authorization = await env.PARATI_DB.prepare(
      'SELECT expected_size FROM yu_video_visor_uploads WHERE object_key = ? AND user_id = ?'
    ).bind(objectKey, user.id).first();
    if (!authorization) return fail(403, 'upload_not_authorized', 'La autorización de subida no es válida.');

    const b2Url = await presignVideoUrl(env, 'PUT', objectKey, { expiresSeconds: 600, contentType });
    uploadStarted = true;
    const response = await fetch(b2Url, {
      method: 'PUT',
      headers: { 'Content-Type': expectedType },
      body: limitedBody(request.body, authorization.expected_size)
    });
    if (!response.ok) throw new Error('b2_upload_http_' + response.status);
    return new Response(null, { status: 204 });
  } catch (error) {
    if (uploadStarted && objectKey && isValidVideoKey(objectKey)) {
      try { await b2VideoRequest(env, 'DELETE', objectKey); } catch { /* limpieza best effort */ }
    }
    if (String(error?.message || error).includes('video_size_limit'))
      return fail(413, 'invalid_video_size', 'El vídeo supera el límite de 50 MB.');
    return fail(502, 'video_upload_failed', 'No se pudo completar la subida del vídeo.');
  }
}
