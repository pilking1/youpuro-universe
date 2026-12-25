// Utilidades del sistema de cuentas de YouPuro Universe.
// Solo usuario y contraseña. Base de datos: binding PARATI_DB (D1).

export const PBKDF2_ITERATIONS = 100000; // máximo que admite Cloudflare Workers
export const SESSION_SECONDS = 30 * 24 * 60 * 60; // 30 días
export const COOKIE_NAME = 'yu_session';
export const MSG_TAKEN = 'Ese nombre no está disponible, el usuario está ocupado';

// ---------- Respuestas ----------

export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...headers,
    },
  });
}

// "code" es un código corto para saber en qué paso falló, sin revelar detalles internos.
export function fail(status, code, error, headers = {}) {
  return json({ ok: false, code, error }, status, headers);
}

// ---------- Utilidades de bytes ----------

const toHex = (buf) =>
  [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

function fromHex(hex) {
  if (typeof hex !== 'string' || hex.length === 0 || hex.length % 2 !== 0 || !/^[0-9a-f]+$/.test(hex)) {
    return null;
  }
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

export async function sha256Hex(text) {
  const data = new TextEncoder().encode(String(text));
  return toHex(await crypto.subtle.digest('SHA-256', data));
}

// ---------- Nombres de usuario ----------

export function validateUsername(value) {
  const username = typeof value === 'string' ? value.trim() : '';
  if (!/^[A-Za-z0-9._-]{3,24}$/.test(username)) {
    return { ok: false, error: 'El usuario debe tener de 3 a 24 caracteres: letras, números, punto, guion o guion bajo.' };
  }
  return { ok: true, username };
}

export function validatePassword(value) {
  if (typeof value !== 'string' || value.length < 8) {
    return { ok: false, error: 'La contraseña debe tener al menos 8 caracteres.' };
  }
  if (value.length > 128) {
    return { ok: false, error: 'La contraseña es demasiado larga (máximo 128 caracteres).' };
  }
  return { ok: true };
}

// Misma regla que la migración 0005 para los nombres admitidos: minúsculas,
// 0→o, 1→i, 3→e, 4→a, 5→s, 7→t y sin separadores.
// Los nombres de usuario admitidos son ASCII; se usa una sola clave canónica
// para que registro, disponibilidad e índice único apliquen la misma regla.
export function usernameKeys(name) {
  const canonical = String(name)
    .toLowerCase()
    .replace(/0/g, 'o')
    .replace(/1/g, 'i')
    .replace(/3/g, 'e')
    .replace(/4/g, 'a')
    .replace(/5/g, 's')
    .replace(/7/g, 't')
    .replace(/[@$\s._-]+/g, '');
  return { canonical };
}

export async function isReservedUsername(db, username) {
  const { canonical } = usernameKeys(username);
  const row = await db
    .prepare('SELECT 1 AS reservado FROM reserved_names WHERE normalized = ? LIMIT 1')
    .bind(canonical)
    .first();
  return !!row;
}

// ---------- Contraseñas (PBKDF2 con WebCrypto) ----------

async function derive(password, salt, iterations) {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  return crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256);
}

// Formato guardado: pbkdf2$iteraciones$sal$hash
export async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const bits = await derive(password, salt, PBKDF2_ITERATIONS);
  return `pbkdf2$${PBKDF2_ITERATIONS}$${toHex(salt)}$${toHex(bits)}`;
}

export async function verifyPassword(password, stored) {
  const parts = String(stored || '').split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2') return false;
  const iterations = Number(parts[1]);
  if (!Number.isInteger(iterations) || iterations < 1 || iterations > PBKDF2_ITERATIONS) return false;
  const salt = fromHex(parts[2]);
  const expected = fromHex(parts[3]);
  if (!salt || !expected) return false;
  const actual = new Uint8Array(await derive(password, salt, iterations));
  return timingSafeEqual(actual, expected);
}

// Hash de relleno para que el login tarde parecido cuando el usuario no existe.
export const DUMMY_HASH = `pbkdf2$${PBKDF2_ITERATIONS}$${'00'.repeat(16)}$${'00'.repeat(32)}`;

// ---------- Sesiones ----------

export function readCookie(request, name) {
  const header = request.headers.get('Cookie') || '';
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > -1 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}

export function sessionCookie(token, maxAge = SESSION_SECONDS) {
  return `${COOKIE_NAME}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}

export async function createSession(db, userId) {
  const token = toHex(crypto.getRandomValues(new Uint8Array(32)));
  const tokenHash = await sha256Hex(token); // en la base solo se guarda el hash
  const now = Math.floor(Date.now() / 1000);
  await db
    .prepare('INSERT INTO yu_sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
    .bind(tokenHash, String(userId), now + SESSION_SECONDS, now)
    .run();
  return token;
}

export function isMissingAvatarColumn(error) {
  return /no such column: (a\.)?avatar_url/i.test(String(error?.message || error));
}

export function avatarImageUrl(id, stored) {
  if (
    typeof stored !== 'string' ||
    !stored.startsWith('b2:avatars/')
  ) return null;

  const version = stored.split('/').pop();

  if (!/^[a-f0-9-]{20,80}\.(jpg|png|webp)$/.test(version)) {
    return null;
  }

  return `/api/account/avatar-image?id=${encodeURIComponent(id)}&v=${encodeURIComponent(version)}`;
}

// Cuenta administrada (personaje): nunca inicia sesión ni recibe roles.
export async function isManagedAccount(db, id) {
  try {
    const row = await db.prepare('SELECT managed_by FROM yu_accounts WHERE id = ? LIMIT 1').bind(String(id)).first();
    return !!row?.managed_by;
  } catch (error) {
    // Bases sin la migración 0012: todavía no existen cuentas administradas.
    if (/no such column: managed_by/i.test(String(error?.message || error))) return false;
    throw error;
  }
}

export async function getSessionUser(request, db) {
  const token = readCookie(request, COOKIE_NAME);
  if (!token || !/^[0-9a-f]{64}$/.test(token)) return null;
  const tokenHash = await sha256Hex(token);
  const now = Math.floor(Date.now() / 1000);
  const find = (avatarColumn, managedFilter) => db
    .prepare(
      `SELECT a.id AS id, a.username AS username, ${avatarColumn} AS avatar_url
         FROM yu_sessions s JOIN yu_accounts a ON a.id = s.user_id
        WHERE s.token_hash = ? AND s.expires_at > ?${managedFilter} LIMIT 1`
    )
    .bind(tokenHash, now)
    .first();
  let avatarColumn = 'a.avatar_url';
  let managedFilter = ' AND a.managed_by IS NULL';
  let row;
  for (;;) {
    try {
      row = await find(avatarColumn, managedFilter);
      break;
    } catch (error) {
      // Si el código llega antes que las migraciones 0009 o 0012, las sesiones deben seguir funcionando.
      if (avatarColumn !== 'NULL' && isMissingAvatarColumn(error)) avatarColumn = 'NULL';
      else if (managedFilter && /no such column: (a\.)?managed_by/i.test(String(error?.message || error))) managedFilter = '';
      else throw error;
    }
  }
  return row ? { id: row.id, username: row.username, avatarUrl: avatarImageUrl(row.id, row.avatar_url) } : null;
}

export async function deleteSession(request, db) {
  const token = readCookie(request, COOKIE_NAME);
  if (!token) return;
  const tokenHash = await sha256Hex(token);
  await db.prepare('DELETE FROM yu_sessions WHERE token_hash = ?').bind(tokenHash).run();
}

// ---------- Límite de intentos (tabla yu_auth_limits) ----------

export function clientIp(request) {
  return request.headers.get('CF-Connecting-IP') || 'desconocida';
}

// Devuelve true si se superó el máximo de intentos dentro de la ventana.
export async function consumeRateLimit(db, scope, max, windowSeconds) {
  const key = await sha256Hex(scope);
  const now = Math.floor(Date.now() / 1000);
  const cutoff = now - windowSeconds;
  await db
    .prepare(
      `INSERT INTO yu_auth_limits (limit_key, attempts, window_start) VALUES (?, 1, ?)
       ON CONFLICT(limit_key) DO UPDATE SET
         attempts = CASE WHEN window_start <= ? THEN 1 ELSE attempts + 1 END,
         window_start = CASE WHEN window_start <= ? THEN ? ELSE window_start END`
    )
    .bind(key, now, cutoff, cutoff, now)
    .run();
  const row = await db.prepare('SELECT attempts FROM yu_auth_limits WHERE limit_key = ?').bind(key).first();
  return !!row && row.attempts > max;
}

export async function clearRateLimit(db, scope) {
  const key = await sha256Hex(scope);
  await db.prepare('DELETE FROM yu_auth_limits WHERE limit_key = ?').bind(key).run();
}

// ---------- Compatibilidad con endpoints existentes ----------
// Mantiene funcionando Para ti mientras el nuevo sistema de cuentas se integra.
export const hashHex = sha256Hex;

export async function getSession(context) {
  if (!context?.request || !context?.env?.PARATI_DB) return null;
  return getSessionUser(context.request, context.env.PARATI_DB);
}

export async function accountActorHash(userId) {
  return sha256Hex(`youpuro-account:${userId}`);
}

export function checkOrigin(request) {
  const origin = request.headers.get('Origin');
  return !!origin && origin === new URL(request.url).origin;
}

export async function readJson(request) {
  const length = Number(request.headers.get('Content-Length') || 0);
  if (length > 20000) return null;
  try {
    const value = await request.json();
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

export function validImageId(value) {
  return typeof value === 'string' && value.length > 0 &&
    value.length <= 180 && /^[a-zA-Z0-9_-]+$/.test(value);
}

export function expiredSessionCookie() {
  return `${COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}
