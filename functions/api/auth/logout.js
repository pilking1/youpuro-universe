// POST /api/auth/logout
import { json, fail, deleteSession, sessionCookie } from '../_account.js';

export async function onRequestPost({ request, env }) {
  const db = env.PARATI_DB;
  if (!db) return fail(500, 'err_config', 'El servicio de cuentas no está configurado.');
  try {
    await deleteSession(request, db);
  } catch {
    // Aunque falle el borrado, se limpia la cookie del navegador.
  }
  return json({ ok: true }, 200, { 'Set-Cookie': sessionCookie('', 0) });
}
