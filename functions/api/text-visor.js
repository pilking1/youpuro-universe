import { json, avatarImageUrl } from './_account.js';

const MAX_POSTS = 12;

export async function onRequestGet({ env }) {
  const db = env?.PARATI_DB;
  if (!db) return json({ ok: true, posts: [] });
  const now = Math.floor(Date.now() / 1000);
  try {
    const result = await db.prepare(`
      SELECT p.id, p.body, p.created_at, a.id AS user_id, a.username, a.avatar_url
      FROM yu_profile_posts p
      JOIN yu_accounts a ON a.id = p.user_id
      WHERE NOT EXISTS (
        SELECT 1 FROM yu_account_bans b
        WHERE b.user_id = a.id AND b.revoked_at IS NULL
          AND (b.expires_at IS NULL OR b.expires_at > ?)
      )
      ORDER BY RANDOM()
      LIMIT ?
    `).bind(now, MAX_POSTS).all();
    return json({
      ok: true,
      posts: (result.results || []).map(post => ({
        id: post.id,
        body: post.body,
        createdAt: post.created_at,
        username: post.username,
        avatarUrl: avatarImageUrl(post.user_id, post.avatar_url)
      }))
    });
  } catch (error) {
    if (/no such table: (main\.)?yu_(profile_posts|account_bans)/i.test(String(error?.message || error))) {
      return json({ ok: true, posts: [] });
    }
    return json({ ok: false, error: 'No se pudieron cargar los textos.' }, 500);
  }
}
