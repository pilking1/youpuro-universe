import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const LEDGER = '_yu_turso_migrations';
const root = new URL('../../', import.meta.url);

// Errores propios: su mensaje no contiene secretos y puede mostrarse.
export function own(message) {
  return Object.assign(new Error(message), { safe: true });
}

export const DATABASE = 'youpuro-staging-v2';

/**
 * El hostname debe coincidir ENTERO con TURSO_STAGING_HOST, registrado aparte de la URL.
 * Para escribir se exige además la marca guardada dentro de la base (requireMarker).
 */
export function stagingConfig(env = process.env) {
  const { TURSO_DATABASE_URL: url, TURSO_AUTH_TOKEN: authToken, TURSO_STAGING_HOST: expected } = env;
  if (!url || !authToken) throw own('Faltan TURSO_DATABASE_URL o TURSO_AUTH_TOKEN.');
  if (!expected) throw own('Falta TURSO_STAGING_HOST (hostname completo de youpuro-staging-v2).');
  let parsed;
  try { parsed = new URL(url); } catch { throw own('TURSO_DATABASE_URL no es una URL válida.'); }
  const host = expected.trim().toLowerCase();
  if (!['libsql:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password || parsed.port || parsed.search || !['', '/'].includes(parsed.pathname)) {
    throw own('TURSO_DATABASE_URL debe ser solo libsql://hostname.');
  }
  if (parsed.hostname.toLowerCase() !== host || !host.startsWith(`${DATABASE}-`) || !host.endsWith('.turso.io')) {
    throw own('El destino no coincide exactamente con youpuro-staging-v2. Operación cancelada.');
  }
  return { url, authToken };
}

export async function markerMatches(client, env = process.env) {
  const marker = String(env.TURSO_STAGING_MARKER || '').trim();
  if (marker.length < 16) return false;
  const found = await client.execute("SELECT name FROM sqlite_master WHERE type = 'table' AND name = '_yu_environment'");
  if (!found.rows.length) return false;
  const { rows } = await client.execute('SELECT name, marker FROM _yu_environment');
  return rows.length === 1 && rows[0].name === DATABASE && rows[0].marker === marker;
}

export async function requireMarker(client, env = process.env) {
  if (!await markerMatches(client, env)) throw own('La marca de destino falta o no coincide. No se escribe nada.');
}

export async function stagingClient() {
  const config = stagingConfig();
  const { createClient } = await import('@libsql/client/web');
  return createClient(config);
}

export function planDigest(items) {
  return createHash('sha256').update(items.map(item => `${item.name}:${item.sha256}`).join('\n')).digest('hex').slice(0, 16);
}

export function describeStatement(sql) {
  const found = sql.match(/^(CREATE (UNIQUE )?(TABLE|INDEX|TRIGGER)( IF NOT EXISTS)? \w+|ALTER TABLE \w+ ADD COLUMN \w+|INSERT INTO \w+|UPDATE \w+)/i);
  return found ? found[0].replace(/ IF NOT EXISTS/i, '') : sql.split('\n')[0];
}

/** Separa sentencias SQL respetando cadenas, comentarios y cuerpos de triggers. */
export function splitStatements(sql) {
  const tokens = sql.match(/--[^\n]*|\/\*[\s\S]*?\*\/|'(?:[^']|'')*'|"(?:[^"]|"")*"|\w+|\s+|./g) || [];
  const statements = [];
  let text = '';
  let depth = 0;
  for (const token of tokens) {
    if (token.startsWith('--') || token.startsWith('/*')) continue;
    if (/^\s*CREATE\s+(TEMP\s+|TEMPORARY\s+)?TRIGGER\b/i.test(text)) {
      if (/^(BEGIN|CASE)$/i.test(token)) depth += 1;
      else if (/^END$/i.test(token)) depth -= 1;
    }
    if (token === ';' && depth === 0) {
      if (text.trim()) statements.push(text.trim());
      text = '';
    } else text += token;
  }
  if (text.trim()) statements.push(text.trim());
  return statements;
}

export function loadMigrations() {
  // Esquema completo para la base de referencia local de integración.
  // El migrador Turso usa loadAllowedMigrations() en migrate.mjs.
  return ['migrations/'].flatMap(dir =>
    readdirSync(new URL(dir, root)).filter(name => name.endsWith('.sql')).sort().map(name => {
      const sql = readFileSync(new URL(dir + name, root), 'utf8').replace(/\r\n/g, '\n');
      return { name, sql, sha256: createHash('sha256').update(sql).digest('hex') };
    }));
}

export function isMain(meta) {
  return !!process.argv[1] && pathToFileURL(process.argv[1]).href === meta.url;
}

export function safeError(error) {
  return error?.step || (error?.safe && error.message) || error?.code || error?.name || 'Error';
}
