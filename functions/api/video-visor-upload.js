import { json, fail, getSessionUser, checkOrigin, consumeRateLimit } from './_account.js';
import { getAccountAccess } from './_permissions.js';
import {
  VIDEO_MAX_BYTES, VIDEO_TYPES, videoB2Config, presignVideoUrl, newVideoKey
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
    const uploadUrl = await presignVideoUrl(env, 'PUT', objectKey, { expiresSeconds: 600, contentType });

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
