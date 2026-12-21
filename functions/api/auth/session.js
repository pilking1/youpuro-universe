// Devuelve la cuenta asociada a la cookie actual, o null.
import { database, json, getSession, publicUser } from "../_account.js";

export async function onRequestGet(context) {
  if (!database(context)) return json({ user: null }, 200);
  const user = await getSession(context);
  return json({ user: user ? publicUser(user) : null });
}
