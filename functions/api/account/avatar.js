import {
  checkOrigin,
  consumeRateLimit,
  fail,
  getSessionUser,
  json
} from '../_account.js';
import { getAccountAccess } from '../_permissions.js';
import { b2Request } from './_b2.js';

const MAX_BYTES = 5 * 1024 * 1024;

const MIME_EXT = Object.freeze({
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp'
});

const encoder = new TextEncoder();

function hex(bytes) {
  return [...new Uint8Array(bytes)]
    .map(x => x.toString(16).padStart(2, '0'))
    .join('');
}

async function ownerTag(userId) {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    encoder.encode(`youpuro-avatar:${userId}`)
  );
  return hex(digest).slice(0, 24);
}

function validImage(bytes, mime) {
  if (mime === 'image/jpeg') {
    return bytes.length >= 3 &&
      bytes[0] === 0xff &&
      bytes[1] === 0xd8 &&
      bytes[2] === 0xff;
  }

  if (mime === 'image/png') {
    return bytes.length >= 8 &&
      [137, 80, 78, 71, 13, 10, 26, 10]
        .every((value, index) => bytes[index] === value);
  }

  if (mime === 'image/webp') {
    return bytes.length >= 12 &&
      String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' &&
      String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP';
  }

  return false;
}


function ownedAvatarKey(stored, tag) {
  if (typeof stored !== 'string' || !stored.startsWith('b2:')) {
    return null;
  }

  const key = stored.slice(3);
  const pattern = new RegExp(
    '^avatars/' + tag + '/[a-f0-9-]{20,80}\\.(jpg|png|webp)$'
  );

  return pattern.test(key) ? key : null;
}

async function deleteAvatarObject(env, key, label) {
  try {
    const response = await b2Request(env, 'DELETE', key);

    if (!response.ok) {
      console.error(`Avatar cleanup failed: ${label} status=${response.status} key=${key}`);
    }
  } catch {
    console.error(`Avatar cleanup uncertain: ${label} key=${key}`);
  }
}

export async function onRequestPost({ request, env }) {
  if (!checkOrigin(request)) {
    return fail(403, 'origin_forbidden', 'Origen no permitido.');
  }

  const db = env?.PARATI_DB;
  if (!db) {
    return fail(503, 'err_config', 'Servicio de cuentas no configurado.');
  }

  try {
    const user = await getSessionUser(request, db);

    if (!user) {
      return fail(401, 'auth_required', 'Inicia sesión para continuar.');
    }

    const access = await getAccountAccess(db, user.id);

    if (access.isBanned) {
      return fail(403, 'account_suspended', 'La cuenta está suspendida.');
    }

    const length = Number(request.headers.get('Content-Length') || 0);

    if (length > MAX_BYTES + 65536) {
      return fail(
        413,
        'avatar_too_large',
        'La fotografía supera el límite de 5 MB.'
      );
    }

    const form = await request.formData();
    const file = form.get('file');
    const requestedTarget = form.get('targetUsername');
    let targetId = user.id;

    if (typeof requestedTarget === 'string' && requestedTarget.trim()) {
      if (access.role !== 'owner' || user.username.toLowerCase() !== 'youpuro') {
        return fail(403, 'character_management_forbidden', 'No tienes permisos para administrar ese personaje.');
      }
      const target = await db.prepare(
        'SELECT id FROM yu_accounts WHERE username = ? COLLATE NOCASE AND managed_by = ? LIMIT 1'
      ).bind(requestedTarget.trim(), user.id).first();
      if (!target) {
        return fail(403, 'character_management_forbidden', 'No tienes permisos para administrar ese personaje.');
      }
      targetId = target.id;
    }

    if (await consumeRateLimit(db, `avatar-save:${targetId}`, 20, 3600)) {
      return fail(
        429,
        'avatar_rate_limited',
        'Demasiados intentos. Espera un rato.'
      );
    }

    if (
      !file ||
      typeof file.arrayBuffer !== 'function' ||
      !MIME_EXT[file.type] ||
      file.size < 1 ||
      file.size > MAX_BYTES
    ) {
      return fail(
        400,
        'invalid_avatar_file',
        'Elige un JPEG, PNG o WebP de hasta 5 MB.'
      );
    }

    const bytes = new Uint8Array(await file.arrayBuffer());

    if (!validImage(bytes, file.type)) {
      return fail(
        400,
        'invalid_avatar_file',
        'El contenido del archivo no es una imagen válida.'
      );
    }

    const tag = await ownerTag(targetId);

    const account = await db.prepare(
      'SELECT avatar_url FROM yu_accounts WHERE id = ? LIMIT 1'
    ).bind(targetId).first();

    if (!account) {
      return fail(404, 'account_not_found', 'No se encontró la cuenta.');
    }

    const previousKey = ownedAvatarKey(account.avatar_url, tag);
    const key = `avatars/${tag}/${crypto.randomUUID()}.${MIME_EXT[file.type]}`;

    let uploaded;

    try {
      uploaded = await b2Request(env, 'PUT', key, bytes, file.type);
    } catch (error) {
      // B2 puede haber guardado el objeto aunque no llegara la respuesta.
      console.error(`Avatar upload uncertain: key=${key}`);
      throw error;
    }

    if (!uploaded.ok) {
      console.error(`Avatar upload failed: status=${uploaded.status} key=${key}`);
      return fail(
        502,
        'avatar_storage_failed',
        'Backblaze no pudo guardar la fotografía.'
      );
    }

    const internalKey = `b2:${key}`;
    let result;

    try {
      result = await db.prepare(
        'UPDATE yu_accounts SET avatar_url = ? WHERE id = ? AND avatar_url IS ?'
      ).bind(internalKey, targetId, account.avatar_url ?? null).run();
    } catch (error) {
      console.error(`Avatar database update uncertain; keeping uploaded object: key=${key}`);
      throw error;
    }

    // Solo gana la subida que todavía ve la referencia que leyó.
    // La otra retira su propio objeto para no dejarlo huérfano.
    if (Number(result?.meta?.changes || 0) !== 1) {
      await deleteAvatarObject(env, key, 'unused new object');

      const stillExists = await db.prepare(
        'SELECT id FROM yu_accounts WHERE id = ? LIMIT 1'
      ).bind(targetId).first();

      if (stillExists) {
        return fail(
          409,
          'avatar_conflict',
          'Tu fotografía cambió mientras se guardaba. Inténtalo de nuevo.'
        );
      }

      return fail(
        404,
        'account_not_found',
        'No se encontró la cuenta.'
      );
    }

    if (previousKey && previousKey !== key) {
      await deleteAvatarObject(env, previousKey, 'previous avatar');
    }

    const version = key.split('/').pop();

    const avatarUrl =
      `/api/account/avatar-image?id=${encodeURIComponent(targetId)}&v=${encodeURIComponent(version)}`;

    return json({ ok: true, avatarUrl });

  } catch (error) {
    if (error?.message?.startsWith('b2_')) {
      return fail(
        503,
        'avatar_storage_config',
        'La conexión con el almacenamiento no está configurada correctamente.'
      );
    }

    return fail(
      500,
      'avatar_save_failed',
      'No se pudo guardar la fotografía de perfil.'
    );
  }
}

export async function onRequestDelete({ request, env }) {
  if (!checkOrigin(request)) {
    return fail(403, 'origin_forbidden', 'Origen no permitido.');
  }

  const db = env?.PARATI_DB;
  if (!db) {
    return fail(503, 'err_config', 'Servicio de cuentas no configurado.');
  }

  try {
    const user = await getSessionUser(request, db);

    if (!user) {
      return fail(401, 'auth_required', 'Inicia sesión para continuar.');
    }

    const access = await getAccountAccess(db, user.id);

    if (access.isBanned) {
      return fail(403, 'account_suspended', 'La cuenta está suspendida.');
    }

    const url = new URL(request.url);
    const requestedTarget = url.searchParams.get('targetUsername');
    let targetId = user.id;

    if (requestedTarget?.trim()) {
      if (access.role !== 'owner' || user.username.toLowerCase() !== 'youpuro') {
        return fail(403, 'character_management_forbidden', 'No tienes permisos para administrar ese personaje.');
      }
      const target = await db.prepare(
        'SELECT id FROM yu_accounts WHERE username = ? COLLATE NOCASE AND managed_by = ? LIMIT 1'
      ).bind(requestedTarget.trim(), user.id).first();
      if (!target) {
        return fail(403, 'character_management_forbidden', 'No tienes permisos para administrar ese personaje.');
      }
      targetId = target.id;
    }

    if (await consumeRateLimit(db, `avatar-delete:${targetId}`, 20, 3600)) {
      return fail(429, 'avatar_rate_limited', 'Demasiados intentos. Espera un rato.');
    }

    const account = await db.prepare(
      'SELECT avatar_url FROM yu_accounts WHERE id = ? LIMIT 1'
    ).bind(targetId).first();

    if (!account) {
      return fail(404, 'account_not_found', 'No se encontró la cuenta.');
    }

    if (!account.avatar_url) {
      return json({ ok: true, avatarUrl: null });
    }

    const previousKey = ownedAvatarKey(account.avatar_url, await ownerTag(targetId));
    let result;

    try {
      result = await db.prepare(
        'UPDATE yu_accounts SET avatar_url = NULL WHERE id = ? AND avatar_url IS ?'
      ).bind(targetId, account.avatar_url).run();
    } catch (error) {
      // No se sabe si la referencia cambió: el objeto se conserva.
      console.error(`Avatar removal uncertain; keeping object: key=${previousKey}`);
      throw error;
    }

    if (Number(result?.meta?.changes || 0) !== 1) {
      return fail(
        409,
        'avatar_conflict',
        'Tu fotografía cambió mientras se quitaba. Inténtalo de nuevo.'
      );
    }

    if (previousKey) {
      await deleteAvatarObject(env, previousKey, 'removed avatar');
    }

    return json({ ok: true, avatarUrl: null });
  } catch {
    return fail(500, 'avatar_delete_failed', 'No se pudo quitar la fotografía de perfil.');
  }
}
