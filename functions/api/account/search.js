import { json, fail, consumeRateLimit, clientIp, avatarImageUrl } from '../_account.js';

export async function onRequestGet({ request, env }) {
  const db = env?.PARATI_DB;
  if (!db) return fail(503, 'err_config', 'Servicio de búsqueda no configurado.');

  const url = new URL(request.url);
  const query = String(url.searchParams.get('q') || '').trim().replace(/^@/, '');
  const listMode = url.searchParams.get('list') === '1';
  if (!listMode && query.length < 2) return json({ ok: true, accounts: [] });
  if (query.length > 48 || (!listMode && !/^[A-Za-z0-9._\s-]+$/.test(query))) {
    return fail(400, 'invalid_query', 'Búsqueda no válida.');
  }

  const terms = listMode ? [] : query.split(/\s+/).filter(Boolean).slice(0, 4);
  if (terms.some(term => term.length > 24)) return fail(400, 'invalid_query', 'Búsqueda no válida.');

  try {
    if (await consumeRateLimit(db, 'account-search:' + clientIp(request), 90, 60)) {
      return fail(429, 'rate_limited', 'Demasiadas búsquedas. Inténtalo en un momento.');
    }
    const now = Math.floor(Date.now() / 1000);
    const selectColumns = "a.id, a.username, a.avatar_url, COALESCE(r.role, 'user') AS role, EXISTS (SELECT 1 FROM reserved_names rn WHERE rn.normalized = a.username_normalized AND rn.kind = 'personaje') AS is_character";
    const notBanned = 'NOT EXISTS (SELECT 1 FROM yu_account_bans b WHERE b.user_id = a.id AND b.revoked_at IS NULL AND (b.expires_at IS NULL OR b.expires_at > ?))';
    let sql;
    let bindings;
    if (listMode) {
      // Listado público para /perfil/: perfiles visibles sin búsqueda previa.
      // Mismo filtro de cuentas suspendidas que la búsqueda; límite acotado.
      sql = 'SELECT ' + selectColumns + ' FROM yu_accounts a LEFT JOIN yu_account_roles r ON r.user_id = a.id WHERE ' + notBanned +
        " ORDER BY CASE WHEN a.username_normalized = 'youpuro' THEN 0 ELSE 1 END, a.username COLLATE NOCASE LIMIT 24";
      bindings = [now];
    } else {
      const patterns = terms.map(term => '%' + term + '%');
      const where = patterns.map(() => 'a.username LIKE ?').join(' AND ');
      sql = 'SELECT ' + selectColumns + ' FROM yu_accounts a LEFT JOIN yu_account_roles r ON r.user_id = a.id WHERE ' + where +
        ' AND ' + notBanned +
        ' ORDER BY a.username COLLATE NOCASE LIMIT 12';
      bindings = [...patterns, now];
    }
    const result = await db.prepare(sql).bind(...bindings).all();

    return json({
      ok: true,
      accounts: (result.results || []).map(account => ({
        username: account.username,
        role: account.role,
        isCharacter: !!account.is_character,
        avatarUrl: avatarImageUrl(account.id, account.avatar_url)
      }))
    });
  } catch {
    return fail(500, 'account_search_failed', 'No se pudieron buscar las cuentas.');
  }
}
