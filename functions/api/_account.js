const encoder = new TextEncoder();
const SESSION_COOKIE = "yu_session";
const SESSION_SECONDS = 60 * 60 * 24 * 30;

export function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store, max-age=0",
      "X-Content-Type-Options": "nosniff",
      ...extraHeaders
    }
  });
}

export function database(context) {
  return context.env.PARATI_DB || null;
}

export function validUsername(value) {
  return typeof value === "string" && /^[a-zA-Z0-9_]{3,20}$/.test(value);
}

export function validPassword(value) {
  return typeof value === "string" && value.length >= 10 && value.length <= 128;
}

export function validImageId(value) {
  return typeof value === "string" && value.length > 0 &&
    value.length <= 180 && /^[a-zA-Z0-9_-]+$/.test(value);
}

export function normalizeUsername(value) {
  return value.trim().toLowerCase();
}

// Canonical key shared with migrations/0005_reserved_names.sql.
// Ambiguous "1" maps deterministically to "i".
export function normalizeUsernameKey(value) {
  return String(value || "").normalize("NFKD").replace(/[\\u0300-\\u036f]/g, "")
    .toLowerCase().replace(/0/g, "o").replace(/3/g, "e").replace(/4/g, "a")
    .replace(/5/g, "s").replace(/7/g, "t").replace(/@/g, "a")
    .replace(/\\$/g, "s").replace(/1/g, "i").replace(/[\\s._-]/g, "");
}

// Keep the indexed account key canonical (1 -> i), but check both
// interpretations of the ambiguous digit against reserved names (1 -> i/l).
export function normalizeUsernameKeyCandidates(value) {
  const input = String(value || "");
  return [...new Set([
    normalizeUsernameKey(input),
    normalizeUsernameKey(input.replace(/1/g, "l"))
  ])];
}

export async function isReservedUsername(db, username) {
  const keys = normalizeUsernameKeyCandidates(username);
  const placeholders = keys.map(() => "?").join(", ");
  const row = await db.prepare(
    "SELECT 1 AS reserved FROM reserved_names WHERE normalized IN (" + placeholders + ") LIMIT 1"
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
    const body = await request.json();
    return body && typeof body === "object" && !Array.isArray(body) ? body : null;
  } catch {
    return null;
  }
}

export function cookieValue(request, name = SESSION_COOKIE) {
  const cookie = request.headers.get("Cookie") || "";
  for (const part of cookie.split(";")) {
    const index = part.indexOf("=");
    if (index < 0) continue;
    if (part.slice(0, index).trim() === name) {
      return part.slice(index + 1).trim();
    }
  }
  return "";
}

export function sessionCookie(token) {
  return SESSION_COOKIE + "=" + token +
    "; Path=/; Max-Age=" + SESSION_SECONDS +
    "; HttpOnly; Secure; SameSite=Lax";
}

export function expiredCookie() {
  return SESSION_COOKIE + "=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax";
}

export function randomHex(bytes = 32) {
  const value = crypto.getRandomValues(new Uint8Array(bytes));
  return toHex(value);
}

export function toHex(bytes) {
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}

export async function hashHex(value) {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return toHex(new Uint8Array(digest));
}

export async function hashPassword(password) {
  const iterations = 600000;
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey(
    "raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]
  );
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
    const salt = new Uint8Array(parts[2].match(/.{2}/g).map(x => parseInt(x, 16)));
    const expected = parts[3];
    const key = await crypto.subtle.importKey(
      "raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]
    );
    const bits = await crypto.subtle.deriveBits(
      { name: "PBKDF2", salt, iterations, hash: "SHA-256" }, key, 256
    );
    return constantTimeEqual(toHex(new Uint8Array(bits)), expected);
  } catch {
    return false;
  }
}

export function constantTimeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i++) mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return mismatch === 0;
}

export async function consumeRateLimit(db, request, scope, username, max = 8) {
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const key = await hashHex(scope + "|" + ip + "|" + normalizeUsername(username || ""));
  const now = Math.floor(Date.now() / 1000);
  const windowStart = now - 900;
  await db.prepare("DELETE FROM yu_auth_limits WHERE window_start < ?").bind(now - 86400).run();
  await db.prepare(
    "INSERT INTO yu_auth_limits (limit_key, attempts, window_start) VALUES (?, 1, ?) " +
    "ON CONFLICT(limit_key) DO UPDATE SET " +
    "attempts = CASE WHEN window_start < ? THEN 1 ELSE attempts + 1 END, " +
    "window_start = CASE WHEN window_start < ? THEN ? ELSE window_start END"
  ).bind(key, now, windowStart, windowStart, now).run();
  const row = await db.prepare(
    "SELECT attempts FROM yu_auth_limits WHERE limit_key = ?"
  ).bind(key).first();
  return Number(row?.attempts || 0) <= max;
}

export async function createSession(db, userId) {
  const token = randomHex(32);
  const tokenHash = await hashHex(token);
  const expires = Math.floor(Date.now() / 1000) + SESSION_SECONDS;
  await db.prepare(
    "INSERT INTO yu_sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)"
  ).bind(tokenHash, userId, expires, Math.floor(Date.now() / 1000)).run();
  return sessionCookie(token);
}

export async function getSession(context) {
  const db = database(context);
  if (!db) return null;
  const token = cookieValue(context.request);
  if (!/^[a-f0-9]{64}$/i.test(token)) return null;
  const tokenHash = await hashHex(token);
  const now = Math.floor(Date.now() / 1000);
  const row = await db.prepare(
    "SELECT u.id, u.username FROM yu_sessions s " +
    "JOIN yu_accounts u ON u.id = s.user_id " +
    "WHERE s.token_hash = ? AND s.expires_at > ? LIMIT 1"
  ).bind(tokenHash, now).first();
  return row ? { id: row.id, username: row.username } : null;
}

export async function deleteCurrentSession(context) {
  const db = database(context);
  const token = cookieValue(context.request);
  if (db && /^[a-f0-9]{64}$/i.test(token)) {
    const tokenHash = await hashHex(token);
    await db.prepare("DELETE FROM yu_sessions WHERE token_hash = ?").bind(tokenHash).run();
  }
}

export async function accountActorHash(userId) {
  return hashHex("youpuro-account:" + userId);
}

export function makeRecoveryCode() {
  const raw = randomHex(16).toUpperCase();
  return raw.match(/.{1,8}/g).join("-");
}

export async function hashRecoveryCode(code) {
  return hashHex(String(code || "").replace(/[^a-f0-9]/gi, "").toLowerCase());
}

export function publicUser(user) {
  return { id: user.id, username: user.username };
}


export function normalizeSecurityAnswer(value) {
  return String(value || "").normalize("NFKC").trim().replace(/\\s+/gu, " ").toLocaleLowerCase("und");
}

export async function hashSecurityAnswer(answer) {
  const normalized = normalizeSecurityAnswer(answer);
  const iterations = 600000;
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey("raw", encoder.encode(normalized), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations, hash: "SHA-256" }, key, 256
  );
  return "pbkdf2$" + iterations + "$" + toHex(salt) + "$" + toHex(new Uint8Array(bits));
}

export async function verifySecurityAnswer(answer, stored) {
  if (typeof stored !== "string") return false;
  const parts = stored.split("$");
  if (parts.length !== 4 || parts[0] !== "pbkdf2") return false;
  const iterations = Number(parts[1]);
  if (!Number.isInteger(iterations) || iterations < 100000 || iterations > 1000000) return false;
  try {
    const salt = new Uint8Array(parts[2].match(/.{2}/g).map(x => parseInt(x, 16)));
    const key = await crypto.subtle.importKey("raw", encoder.encode(normalizeSecurityAnswer(answer)), "PBKDF2", false, ["deriveBits"]);
    const bits = await crypto.subtle.deriveBits(
      { name: "PBKDF2", salt, iterations, hash: "SHA-256" }, key, 256
    );
    return constantTimeEqual(toHex(new Uint8Array(bits)), parts[3]);
  } catch {
    return false;
  }
}
