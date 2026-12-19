import { database, json, getSession, publicUser } from "../_account.js";

export async function onRequestGet(context) {
  if (!database(context)) return json({ error: "La base de datos aún no está configurada." }, 503);
  const user = await getSession(context);
  return json({ user: user ? publicUser(user) : null });
}
