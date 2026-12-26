// Sitemap dinámico de YouPuro Universe.
//
// Sirve las páginas públicas fijas más todos los perfiles públicos
// (/perfil/<usuario>), excluyendo cuentas suspendidas. Se genera en cada
// petición desde D1, así que cada perfil nuevo aparece solo sin tocar
// ningún archivo. Las páginas privadas (admin, cuenta suspendida, 404)
// no se incluyen nunca.

const STATIC_PATHS = [
  '/',
  '/personajes/',
  '/personajes/weilis/',
  '/personajes/pyrapuro/',
  '/personajes/pexvell/',
  '/personajes/embajador/',
  '/personajes/interguene/',
  '/personajes/zeltraunia/',
  '/galeria/',
  '/favoritos/',
  '/texto-visor/',
  '/video-visor/',
  '/visor/',
  '/parati/',
  '/perfil/'
];

function escXml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

async function publicUsernames(db) {
  const now = Math.floor(Date.now() / 1000);
  const select = "SELECT a.username AS username FROM yu_accounts a WHERE NOT EXISTS (SELECT 1 FROM yu_account_bans b WHERE b.user_id = a.id AND b.revoked_at IS NULL AND (b.expires_at IS NULL OR b.expires_at > ?)) ORDER BY CASE WHEN a.username_normalized = 'youpuro' THEN 0 ELSE 1 END, a.username COLLATE NOCASE LIMIT 5000";
  try {
    const result = await db.prepare(select).bind(now).all();
    return (result.results || []).map(row => row.username).filter(Boolean);
  } catch {
    return [];
  }
}

export async function onRequestGet({ env, request }) {
  const origin = new URL(request.url).origin;
  const lastmod = new Date().toISOString().slice(0, 10);
  const urls = STATIC_PATHS.map(path => `${origin}${path}`);
  const db = env?.PARATI_DB;
  if (db) {
    for (const username of await publicUsernames(db)) {
      urls.push(`${origin}/perfil/${encodeURIComponent(username)}`);
    }
  }
  const body = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(url => `  <url><loc>${escXml(url)}</loc><lastmod>${lastmod}</lastmod></url>`).join('\n')}
</urlset>
`;
  return new Response(body, {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, max-age=3600, s-maxage=3600'
    }
  });
}
