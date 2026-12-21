// POST /api/auth/bootstrap-owner
// Creacion unica de la cuenta propietaria YouPuro. Requiere OWNER_BOOTSTRAP_SECRET
// configurado como secret en el entorno beta de Cloudflare Pages.
import {
  fail, json, validatePassword, usernameKeys, hashPassword, createSession,
  sessionCookie, consumeRateLimit, clientIp, checkOrigin,
} from '../_account.js';

function safeEqual(a, b) {
  const left = new TextEncoder().encode(String(a));
  const right = new TextEncoder().encode(String(b));
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i++) diff |= left[i] ^ right[i];
  return diff === 0;
}

export async function onRequestPost({ request, env }) {
  const db = env.PARATI_DB;
  if (!db) return fail(500, 'err_config', 'El servicio de cuentas no está configurado.');
  if (!checkOrigin(request)) return fail(403, 'err_origin', 'Solicitud no permitida.');

  const configuredSecret = env.OWNER_BOOTSTRAP_SECRET;
  if (typeof configuredSecret !== 'string' || configuredSecret.length < 40) {
    return fail(503, 'err_bootstrap_disabled', 'La creación de la cuenta propietaria no está habilitada.');
  }

  try {
    if (await consumeRateLimit(db, 'owner-bootstrap:' + clientIp(request), 5, 3600)) {
      return fail(429, 'err_limite', 'Demasiados intentos. Prueba más tarde.');
    }
  } catch {
    return fail(500, 'err_rate_limit_db', 'No se pudo validar el límite de intentos.');
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return fail(400, 'err_datos', 'Datos no válidos.');
  }

  if (!body || !safeEqual(body.bootstrapSecret, configuredSecret)) {
    return fail(403, 'err_bootstrap_auth', 'No se pudo autorizar la creación de la cuenta.');
  }

  const password = validatePassword(body.password);
  if (!password.ok) return fail(400, 'err_password', password.error);

  try {
    // La operación solo puede ejecutarse una vez: no debe existir otro owner
    // ni una cuenta que ya ocupe el nombre oficial.
    const owner = await db.prepare(
      "SELECT 1 AS found FROM yu_account_roles WHERE role = 'owner' LIMIT 1"
    ).first();
    if (owner) return fail(409, 'owner_exists', 'La cuenta propietaria ya fue creada.');

    const existing = await db.prepare(
      'SELECT 1 AS found FROM yu_accounts WHERE username_normalized = ? LIMIT 1'
    ).bind('youpuro').first();
    if (existing) return fail(409, 'username_exists', 'El nombre YouPuro ya está asociado a una cuenta.');

    const reserved = await db.prepare(
      'SELECT 1 AS found FROM reserved_names WHERE normalized = ? LIMIT 1'
    ).bind('youpuro').first();
    if (!reserved) return fail(409, 'reservation_missing', 'La reserva oficial de YouPuro no está configurada.');

    const id = crypto.randomUUID();
    const now = Math.floor(Date.now() / 1000);
    const passwordHash = await hashPassword(body.password);

    // D1 batch es transaccional: cuenta, rol owner y auditoría se crean juntos.
    await db.batch([
      db.prepare(
        `INSERT INTO yu_accounts
          (id, username, username_normalized, password_hash, recovery_hash, created_at,
           security_question_1, security_answer_hash_1, security_question_2, security_answer_hash_2)
         VALUES (?, 'YouPuro', ?, ?, '', ?, NULL, NULL, NULL, NULL)`
      ).bind(id, usernameKeys('YouPuro').canonical, passwordHash, now),
      db.prepare(
        "INSERT INTO yu_account_roles (user_id, role, granted_by, created_at) VALUES (?, 'owner', ?, ?)"
      ).bind(id, id, now),
      db.prepare(
        "INSERT INTO yu_moderation_log (actor_id, target_user_id, action, details_json, created_at) VALUES (?, ?, 'role_granted', ?, ?)"
      ).bind(id, id, JSON.stringify({ role: 'owner', source: 'one_time_bootstrap' }), now),
    ]);

    const token = await createSession(db, id);
    return json(
      { ok: true, user: { id, username: 'YouPuro', role: 'owner' } },
      201,
      { 'Set-Cookie': sessionCookie(token) }
    );
  } catch (error) {
    const message = String((error && error.message) || error);
    if (message.includes('UNIQUE')) {
      return fail(409, 'username_exists', 'El nombre YouPuro ya está asociado a una cuenta.');
    }
    return fail(500, 'err_owner_bootstrap', 'No se pudo crear la cuenta propietaria. Comprueba el estado de la base de datos.');
  }
}
