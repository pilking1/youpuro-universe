import { json, fail, consumeRateLimit, clientIp, avatarImageUrl } from '../_account.js';

export async function onRequestGet({ request, env }) {
  const db = env?.PARATI_DB;
  if (!db) return fail(503, 'err_config', 'Servicio de búsqueda no configurado.');

  const url = new URL(request.url);
  const query = String(url.searchParams.get('q') || '').trim().replace(/^@/, '');
  if (query.length < 2) return json({ ok: true, accounts: [] });
  if (query.length > 48 || !/^[A-Za-z0-9._\\-\\s]+$/.test(query)) {
    return fail(400, 'invalid_query', 'Búsqueda no válida.');
  }
  const terms = query.split(/\\s+/).filter(Boolean).slice(0, 4);
  if (terms.some(term => term.length > 24)) return fail(400, 'invalid_query', 'Búsqueda no válida.');

  try {
    if (await consumeRateLimit(db, 'account-search:' + clientIp(request), 90, 60)) {
      return fail(429, 'rate_limited', 'Demasiadas búsquedas. Inténtalo en un momento.');
    }
    const pattern = '%' + query.replace(/[\\%_]/g, '\\$&') + '%';
    const now = Math.floor(Date.now() / 1000);
    const result = await db.prepare(
      `SELECT a.id, a.username, a.avatar_url
         FROM yu_accounts a
        WHERE a.username LIKE ? ESCAPE '\\'
          AND NOT EXISTS (
            SELECT 1 FROM yu_account_bans b
             WHERE b.user_id = a.id
               AND b.revoked_at IS NULL
               AND (b.expires_at IS NULL OR b.expires_at > ?)
          )
        ORDER BY CASE WHEN a.username = ? COLLATE NOCASE THEN 0
                      WHEN a.username LIKE ? ESCAPE '\\' THEN 1 ELSE 2 END,
                 a.username COLLATE NOCASE
        LIMIT 12`
    ).bind(pattern, now, query, query + '%').all();

    return json({
      ok: true,
      accounts: (result.results || []).map(account => ({
        username: account.username,
        avatarUrl: avatarImageUrl(account.id, account.avatar_url)
      }))
    });
  } catch {
    return fail(500, 'account_search_failed', 'No se pudieron buscar las cuentas.');
  }
}
