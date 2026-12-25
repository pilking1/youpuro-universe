// Verificador de visibilidad para bots e IAs.
//
// Uso: node scripts/verificar-bots.mjs <url> [url2 ...]
// Pide cada URL con User-Agent de Googlebot, ChatGPT-User, GPTBot,
// Claude-User, ClaudeBot, Facebook, WhatsApp, X y Telegram, más un curl
// directo, y comprueba que el HTML inicial trae título, Open Graph,
// contenido real y una política de indexación coherente.

const USER_AGENTS = [
  ['curl directo', null],
  ['Googlebot', 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)'],
  ['ChatGPT-User', 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ChatGPT-User/1.0; +https://openai.com/bot)'],
  ['GPTBot', 'GPTBot/1.0 (+https://openai.com/gptbot)'],
  ['Claude-User', 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Claude-User/1.0; +https://www.anthropic.com/bot)'],
  ['ClaudeBot', 'ClaudeBot/1.0'],
  ['facebookexternalhit', 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)'],
  ['WhatsApp', 'WhatsApp/2.26'],
  ['Twitterbot', 'Twitterbot/1.0'],
  ['TelegramBot', 'TelegramBot (like TwitterBot)']
];

const urls = process.argv.slice(2);
if (!urls.length) {
  console.error('Uso: node scripts/verificar-bots.mjs <url> [url2 ...]');
  process.exit(2);
}

function check(name, body, headers) {
  const issues = [];
  if (!/<title>[^<]*YouPuro Universe<\/title>/i.test(body)) issues.push('sin <title> de YouPuro Universe');
  if (!/property="og:title"/.test(body)) issues.push('sin og:title');
  if (!/property="og:description"/.test(body)) issues.push('sin og:description');
  if (!/property="og:url"/.test(body)) issues.push('sin og:url');
  if (!/rel="canonical"/.test(body)) issues.push('sin canonical');
  if (/content="noindex/i.test(body)) issues.push('meta noindex en una URL que debería leerse');
  const robots = headers.get('x-robots-tag') || '';
  if (/noindex/i.test(robots)) issues.push('cabecera X-Robots-Tag noindex');
  // Señal de cáscara vacía: texto de carga sin contenido real visible.
  const visible = body.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, '');
  if (/Cargando perfil…/.test(visible) && !/data-username>(?!<)/.test(visible)) issues.push('parece la cáscara de carga');
  return issues;
}

let failures = 0;
for (const url of urls) {
  console.log(`\n=== ${url} ===`);
  for (const [name, ua] of USER_AGENTS) {
    try {
      const res = await fetch(url, { headers: ua ? { 'User-Agent': ua } : {}, redirect: 'follow' });
      const body = await res.text();
      const issues = check(name, body, res.headers);
      const status = res.status;
      if (issues.length || status >= 400) failures++;
      console.log(`  ${name.padEnd(22)} HTTP ${status}  ${issues.length ? 'FALLA: ' + issues.join('; ') : 'OK'}`);
    } catch (error) {
      failures++;
      console.log(`  ${name.padEnd(22)} ERROR ${String(error).slice(0, 120)}`);
    }
  }
}

console.log(failures ? `\nRESULTADO: ${failures} comprobación(es) fallaron.` : '\nRESULTADO: todo visible para bots e IAs.');
process.exit(failures ? 1 : 0);
