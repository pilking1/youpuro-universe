// Revoca la sesión actual y expira la cookie del navegador.
import {
  database, json, checkOrigin, deleteCurrentSession, expiredSessionCookie
} from "../_account.js";

export async function onRequestPost(context) {
  if (!database(context)) {
    return json({ error: "Servicio no disponible", code: "err_db" }, 500, { "Set-Cookie": expiredSessionCookie() });
  }
  if (!checkOrigin(context.request)) return json({ error: "Solicitud no permitida" }, 403);
  try {
    await deleteCurrentSession(context);
    return json({ ok: true }, 200, { "Set-Cookie": expiredSessionCookie() });
  } catch {
    return json({ error: "No se pudo cerrar la sesión.", code: "err_logout" }, 500);
  }
}
