import { interactionsDb } from "../_lib/interactions.js";

async function fingerprint(value) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("").slice(0, 12);
}

// Sonda temporal de diagnóstico SOLO Preview (rama integration).
// Devuelve únicamente código de error y metadatos no sensibles.
// NUNCA devuelve el token ni la URL completa.
export async function onRequestGet(context) {
  const env = context.env || {};
  const token = String(env.TURSO_AUTH_TOKEN || "");
  const url = String(env.TURSO_DATABASE_URL || "");
  const meta = {
    provider: String(env.DB_PROVIDER || ""),
    hasToken: token.length > 0,
    tokenLength: token.length,
    tokenHasWhitespace: /\s/.test(token),
    tokenTrimmedLength: token.trim().length,
    tokenFingerprint: token ? await fingerprint(token) : null,
    urlHost: url.replace(/^libsql:\/\//i, "").replace(/^https:\/\//i, "").split("/")[0],
  };
  try {
    const db = interactionsDb(env);
    if (!db) return Response.json({ ok: false, stage: "no-db", ...meta });
    const tables = ["parati_reactions", "parati_views", "yu_text_visor_stars", "yu_video_visor_reactions", "yu_profile_stars"];
    const results = {};
    for (const t of tables) {
      try {
        const r = await db.prepare(`SELECT COUNT(*) AS c FROM ${t}`).first();
        results[t] = { ok: true, count: Number(r?.c || 0) };
      } catch (e) {
        results[t] = { ok: false, code: e?.code || e?.name || "unknown", message: String(e?.message || "").slice(0, 200) };
      }
    }
    return Response.json({ ok: true, stage: "queried", ...meta, results });
  } catch (e) {
    return Response.json({
      ok: false, stage: "open-failed", ...meta,
      code: e?.code || e?.name || "unknown",
      message: String(e?.message || "").slice(0, 200),
    });
  }
}
