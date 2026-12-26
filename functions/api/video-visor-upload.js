import { json, fail, getSessionUser, checkOrigin, consumeRateLimit } from './_account.js';
import { getAccountAccess } from './_permissions.js';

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

function toHex(bytes) {
  return [...new Uint8Array(bytes)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function onRequestPost({ request, env }) {
  if (!env?.PARATI_DB || !env.IMAGEKIT_PRIVATE_KEY || !env.IMAGEKIT_PUBLIC_KEY)
    return fail(503, 'video_upload_config', 'Vídeo Visor necesita la configuración de ImageKit.');
  if (!checkOrigin(request)) return fail(403, 'origin_forbidden', 'Solicitud no permitida.');
  try {
    const { response, user } = await creator(request, env);
    if (response) return response;
    if (await consumeRateLimit(env.PARATI_DB, 'video-upload-auth:' + user.id, 10, 3600))
      return fail(429, 'rate_limited', 'Has solicitado demasiadas subidas. Inténtalo más tarde.');
    const tokenBytes = crypto.getRandomValues(new Uint8Array(16));
    const token = toHex(tokenBytes);
    const expire = Math.floor(Date.now() / 1000) + 30 * 60;
    const key = await crypto.subtle.importKey(
      'raw', new TextEncoder().encode(env.IMAGEKIT_PRIVATE_KEY),
      { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']
    );
    const signature = toHex(await crypto.subtle.sign(
      'HMAC', key, new TextEncoder().encode(token + expire)
    ));
    return json({
      ok: true, token, expire, signature,
      publicKey: env.IMAGEKIT_PUBLIC_KEY,
      folder: '/YouPuro Universe/Videos'
    });
  } catch {
    return fail(500, 'video_upload_auth_failed', 'No se pudo autorizar la subida.');
  }
}
