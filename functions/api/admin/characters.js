import { json, fail, getSessionUser, checkOrigin, hashPassword, usernameKeys, avatarImageUrl } from "../_account.js";
import { getAccountAccess } from "../_permissions.js";

async function owner(context) {
  const db = context.env?.PARATI_DB;
  if (!db) return { error: fail(503, "err_config", "Servicio de cuentas no configurado.") };
  const user = await getSessionUser(context.request, db);
  if (!user) return { error: fail(401, "auth_required", "Inicia sesión para continuar.") };
  const access = await getAccountAccess(db, user.id);
  if (access.isBanned || access.role !== "owner" || user.username.toLowerCase() !== "youpuro")
    return { error: fail(403, "owner_required", "Solo la cuenta oficial YouPuro puede administrar personajes.") };
  return { db, user };
}

export async function onRequestGet(context) {
  const auth = await owner(context);
  if (auth.error) return auth.error;
  try {
    const rows = await auth.db.prepare(`
      SELECT rn.name, rn.normalized, a.id, a.username, a.avatar_url, a.created_at
      FROM reserved_names rn
      LEFT JOIN yu_accounts a ON a.username_normalized = rn.normalized
      WHERE rn.kind = 'personaje'
      ORDER BY rn.name COLLATE NOCASE
    `).all();
    return json({
      ok: true,
      characters: (rows.results || []).map(row => ({
        name: row.name,
        username: row.username || null,
        exists: !!row.id,
        profileUrl: row.username ? "/perfil/?u=" + encodeURIComponent(row.username) : null,
        avatarUrl: row.id ? avatarImageUrl(row.id, row.avatar_url) : null
      }))
    });
  } catch {
    return fail(500, "characters_lookup_failed", "No se pudo cargar el catálogo de personajes.");
  }
}

export async function onRequestPost(context) {
  if (!checkOrigin(context.request)) return fail(403, "origin_forbidden", "Origen no permitido.");
  const auth = await owner(context);
  if (auth.error) return auth.error;
  let body;
  try { body = await context.request.json(); } catch { return fail(400, "invalid_json", "Solicitud no válida."); }
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  if (!name || name.length > 80) return fail(400, "invalid_character", "Selecciona un personaje válido.");
  try {
    const key = usernameKeys(name).canonical;
    const reserved = await auth.db.prepare(
      "SELECT name, normalized FROM reserved_names WHERE normalized = ? AND kind = 'personaje' LIMIT 1"
    ).bind(key).first();
    if (!reserved) return fail(400, "not_reserved_character", "Ese nombre no está registrado como personaje oficial.");
    const existing = await auth.db.prepare("SELECT id, username FROM yu_accounts WHERE username_normalized = ? LIMIT 1")
      .bind(reserved.normalized).first();
    if (existing) return fail(409, "character_exists", "Ese personaje ya tiene una cuenta.");
    const username = reserved.name.normalize("NFD").replace(/[\\u0300-\\u036f]/g, "").replace(/[^A-Za-z0-9._-]/g, "");
    if (!/^[A-Za-z0-9._-]{3,24}$/.test(username)) return fail(400, "username_format", "El nombre reservado no es compatible con el formato de cuenta.");
    const id = crypto.randomUUID();
    const now = Math.floor(Date.now() / 1000);
    const randomSecret = [...crypto.getRandomValues(new Uint8Array(48))].map(v => v.toString(16).padStart(2, "0")).join("");
    const passwordHash = await hashPassword(randomSecret);
    await auth.db.prepare(`
      INSERT INTO yu_accounts
        (id, username, username_normalized, password_hash, recovery_hash, created_at,
         security_question_1, security_answer_hash_1, security_question_2, security_answer_hash_2, managed_by)
      VALUES (?, ?, ?, ?, '', ?, NULL, NULL, NULL, NULL, ?)
    `).bind(id, username, reserved.normalized, passwordHash, now, auth.user.id).run();
    return json({ ok: true, username, profileUrl: "/perfil/?u=" + encodeURIComponent(username) }, 201);
  } catch (error) {
    if (/no such column: managed_by/i.test(String(error?.message || error)))
      return fail(503, "character_storage_pending", "Falta aplicar la migración de cuentas administradas en la base de beta.");
    if (/UNIQUE/i.test(String(error?.message || error)))
      return fail(409, "character_exists", "Ese personaje ya tiene una cuenta.");
    return fail(500, "character_create_failed", "No se pudo crear la cuenta del personaje.");
  }
}
