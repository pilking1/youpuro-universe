import {
  database, json, validUsername, normalizeUsernameKey, isReservedUsername
} from "../_account.js";

export async function onRequestGet(context) {
  const db = database(context);
  if (!db) return json({ available: false }, 503);
  const username = new URL(context.request.url).searchParams.get("username") || "";
  if (!validUsername(username)) return json({ available: false });
  try {
    const normalized = normalizeUsernameKey(username);
    const reserved = await isReservedUsername(db, username);
    const taken = await db.prepare(
      "SELECT 1 AS taken FROM yu_accounts WHERE username_normalized = ? LIMIT 1"
    ).bind(normalized).first();
    return json({ available: !reserved && !taken });
  } catch {
    return json({ available: false }, 503);
  }
}
