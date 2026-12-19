import {
  database, json, checkOrigin, getSession, deleteCurrentSession, expiredCookie
} from "../_account.js";

export async function onRequestPost(context) {
  if (!database(context)) return json({ error: "La base de datos aún no está configurada." }, 503);
  if (!checkOrigin(context.request)) return json({ error: "Solicitud no permitida." }, 403);
  await deleteCurrentSession(context);
  return json({ ok: true }, 200, { "Set-Cookie": expiredCookie() });
}
