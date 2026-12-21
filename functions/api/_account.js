// Utilidades compartidas del sistema de cuentas YouPuro.
// No usa columnas de recuperación ni preguntas de seguridad.

const encoder = new TextEncoder();
const COOKIE = "yu_session";
const SESSION_SECONDS = 30 * 24 * 60 * 60;

export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store, max-age=0",
      "X-Content-Type-Options": "nosniff",
      ...headers
    }
  });
}

export function database(context) {
  return context.env?.PARATI_DB || null;
}

export function validUsername(value) {
  return typeof value === "string" && /^[a-zA-Z0-9._-]{3,24}$/.test(value);
}

export function validPassword(value) {
  return typeof value === "string" && value.length >= 8 && value.length <= 128;
}

export function normalizeUsername(value) {
  return String(value).trim().toLowerCase();
}

// La clave coincide con la normalización de migrations/0005_reserved_names.sql.
export function normalizeUsernameKey(value) {
  return String(value || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/0/g, "o").replace(/3/g, "e").replace(/4/g, "a")
    .replace(/5/g, "s").replace(/7/g, "t").replace(/@/g, "a")
    .replace(/\$/g, "s").replace(/1/g, "i").replace(/[\s._-]/g, "");
}

// El dígito 1 puede confundirse tanto con i como con l.
export function normalizeUsernameKeyCandidates(value) {
  const source = String(value || "");
  return [...new Set([
    normalizeUsernameKey(source),
    normalizeUsernameKey(source.replace(/1/g, "l"))
  ])];
}

export async function isReservedUsername(db, username) {
  const keys = normalizeUsernameKeyCandidates(username);
  const marks = keys.map(() => "?").join(", ");
  const row = await db.prepare(
    "SELECT 1 AS reserved FROM reserved_names WHERE normalized IN (" + marks + ") LIMIT 1"
  ).bind(...keys).first();
  return !!row;
}

export function checkOrigin(request) {
  const origin = request.headers.get("Origin");
  return !!origin && origin === new URL(request.url).origin;
}

export async function readJson(request) {
  const length = Number(request.headers.get("Content-Length") || 0);
  if (length > 20000) return null;
  try {
    const value = await request.json();
    return value && typeof value === "object" && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

export function toHex(bytes) {
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}

export function randomHex(byteCount = 32) {
  return toHex(crypto.getRandomValues(new Uint8Array(byteCount)));
}

export async function hashHex(value) {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return toHex(new Uint8Array(digest));
}

// Cada cuenta recibe una sal independiente. Se conserva el formato existente.
export async function hashPassword(password) {
  const iterations = 600000;
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations, hash: "SHA-256" }, key, 256
  );
  return "pbkdf2$" + iterations + "$" + toHex(salt) + "$" + toHex(new Uint8Array(bits));
}

export async function verifyPassword(password, stored) {
  if (typeof stored !== "string") return false;
  const parts = stored.split("$");
  if (parts.length !== 4 || parts[0] !== "pbkdf2") return false;
  const iterations = Number(parts[1]);
  if (!Number.isInteger(iterations) || iterations < 100000 || iterations > 1000000) return false;
  try {
    if (!/^[a-f0-9]{32}$/i.test(parts[2]) || !/^[a-f0-9]{64}$/i.test(parts[3])) return false;
    const salt = new Uint8Array(parts[2].match(/.{2}/g).map(pair => parseInt(pair, 16)));
    const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
    const bits = await crypto.subtle.deriveBits(
      { name: "PBKDF2", salt, iterations, hash: "SHA-256" }, key, 256
    );
    return constantTimeEqual(toHex(new Uint8Array(bits)), parts[3].toLowerCase());
  } catch {
    return false;
  }
}

function constantTimeEqual(a, b) {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let index = 0; index < a.length; index++) difference |= a.charCodeAt(index) ^ b.charCodeAt(index);
  return difference === 0;
}

// El límite se aplica en ventanas de 15 minutos. Los endpoints siempre lo llaman
// dentro de su propio try/catch para distinguir un bloqueo de un fallo de D1.
export async function consumeRateLimit(db, request, scope, username, maximum) {
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const key = await hashHex(scope + "|" + ip + "|" + normalizeUsername(username));
  const now = Math.floor(Date.now() / 1000);
  const windowStart = now - 900;
  await db.prepare("DELETE FROM yu_auth_limits WHERE window_start < ?").bind(now - 86400).run();
  await db.prepare(
    "INSERT INTO yu_auth_limits (limit_key, attempts, window_start) VALUES (?, 1, ?) " +
    "ON CONFLICT(limit_key) DO UPDATE SET " +
    "attempts = CASE WHEN window_start < ? THEN 1 ELSE attempts + 1 END, " +
    "window_start = CASE WHEN window_start < ? THEN ? ELSE window_start END"
  ).bind(key, now, windowStart, windowStart, now).run();
  const row = await db.prepare("SELECT attempts FROM yu_auth_limits WHERE limit_key = ?").bind(key).first();
  return Number(row?.attempts || 0) <= maximum;
}

function sessionCookie(token) {
  const expires = new Date(Date.now() + SESSION_SECONDS * 1000).toUTCString();
  return COOKIE + "=" + token + "; Path=/; Max-Age=" + SESSION_SECONDS +
    "; Expires=" + expires + "; HttpOnly; Secure; SameSite=Lax";
}

export function expiredSessionCookie() {
  return COOKIE + "=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; Secure; SameSite=Lax";
}

function readSessionToken(request) {
  const cookie = request.headers.get("Cookie") || "";
  for (const part of cookie.split(";")) {
    const split = part.indexOf("=");
    if (split >= 0 && part.slice(0, split).trim() === COOKIE) return part.slice(split + 1).trim();
  }
  return "";
}

// Crea el token fuera de D1, almacena únicamente SHA-256 y devuelve la cookie.
// Los cuatro parámetros del INSERT se validan antes de llamar a bind().
export async function createSession(db, userId) {
  if (!db || typeof userId !== "string" || !userId) throw new Error("SESSION_INPUT");
  const token = randomHex(32);
  const tokenHash = await hashHex(token);
  const now = Math.floor(Date.now() / 1000);
  const expiresAt = now + SESSION_SECONDS;
  if (!tokenHash || !Number.isFinite(expiresAt) || !Number.isFinite(now)) throw new Error("SESSION_VALUES");
  await db.prepare(
    "INSERT INTO yu_sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)"
  ).bind(tokenHash, userId, expiresAt, now).run();
  return sessionCookie(token);
}

export async function getSession(context) {
  const db = database(context);
  if (!db) return null;
  const token = readSessionToken(context.request);
  if (!/^[a-f0-9]{64}$/i.test(token)) return null;
  try {
    const tokenHash = await hashHex(token);
    const now = Math.floor(Date.now() / 1000);
    const row = await db.prepare(
      "SELECT u.id, u.username FROM yu_sessions s " +
      "JOIN yu_accounts u ON u.id = s.user_id " +
      "WHERE s.token_hash = ? AND s.expires_at > ? LIMIT 1"
    ).bind(tokenHash, now).first();
    return row ? { id: row.id, username: row.username } : null;
  } catch {
    return null;
  }
}

export async function deleteCurrentSession(context) {
  const db = database(context);
  const token = readSessionToken(context.request);
  if (!db || !/^[a-f0-9]{64}$/i.test(token)) return;
  const tokenHash = await hashHex(token);
  await db.prepare("DELETE FROM yu_sessions WHERE token_hash = ?").bind(tokenHash).run();
}

export async function accountActorHash(userId) {
  return hashHex("youpuro-account:" + userId);
}

export function validImageId(value) {
  return typeof value === "string" && value.length > 0 &&
    value.length <= 180 && /^[a-zA-Z0-9_-]+$/.test(value);
}

export function publicUser(user) {
  return { id: user.id, username: user.username };
}
