// Cambio opcional de nombre; aplica la misma normalización y reserva que el registro.
import {
  database, json, readJson, checkOrigin, getSession, validUsername,
  normalizeUsername, normalizeUsernameKey, isReservedUsername
} from "../_account.js";

const RESERVED_MESSAGE = "Ese nombre no está disponible, el usuario está ocupado";

export async function onRequestPost(context) {
  const db = database(context);
  if (!db) return json({ error: "Servicio no disponible", code: "err_db" }, 500);
  if (!checkOrigin(context.request)) return json({ error: "Solicitud no permitida" }, 403);
  const user = await getSession(context);
  if (!user) return json({ error: "Inicia sesión para cambiar tu nombre." }, 401);
  const body = await readJson(context.request);
  if (!body || !validUsername(body.username)) {
    return json({ error: "El nombre debe tener entre 3 y 24 caracteres: letras, números, punto, guion o guion bajo.", code: "err_input" }, 400);
  }
  const username = normalizeUsername(body.username);
  const key = normalizeUsernameKey(username);
  try {
    if (await isReservedUsername(db, username)) return json({ error: RESERVED_MESSAGE, code: "err_username_taken" }, 409);
    await db.prepare(
      "UPDATE yu_accounts SET username = ?, username_normalized = ? WHERE id = ?"
    ).bind(username, key, user.id).run();
    return json({ user: { id: user.id, username } });
  } catch (error) {
    if (/UNIQUE constraint failed: yu_accounts\.(username|username_normalized)/i.test(String(error?.message || ""))) {
      return json({ error: RESERVED_MESSAGE, code: "err_username_taken" }, 409);
    }
    return json({ error: "No se pudo cambiar el nombre.", code: "err_username_update" }, 500);
  }
}
