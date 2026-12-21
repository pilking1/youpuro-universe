// Comprueba disponibilidad sin modificar la base de datos.
import {
  database, json, validUsername, normalizeUsernameKey, isReservedUsername
} from "../_account.js";

export async function onRequestGet(context) {
  const db = database(context);
  if (!db) return json({ available: false }, 503);
  const username = new URL(context.request.url).searchParams.get("username") || "";
  if (!validUsername(username)) return json({ available: false });
  try {
    const key = normalizeUsernameKey(username);
    const [reserved, taken] = await Promise.all([
      isReservedUsername(db, username),
      db.prepare("SELECT 1 AS taken FROM yu_accounts WHERE username_normalized = ? LIMIT 1").bind(key).first()
    ]);
    return json({ available: !reserved && !taken });
  } catch {
    return json({ available: false }, 500);
  }
}
