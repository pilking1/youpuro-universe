// Sin dependencias npm: Pages construye sin build_command y no instala paquetes.

// Cliente HTTP mínimo (pipeline v2) para no depender de npm install en Pages:
// el build sin build_command no instala @libsql/client. Misma interfaz
// execute/batch que consume el adaptador D1 de abajo.
function httpClient({ url, authToken, fetchImpl = fetch }) {
  const base = String(url || '').replace(/^libsql:\/\//i, 'https://').replace(/\/+$/, '');
  function decodeValue(v) {
    if (v == null || typeof v !== 'object') return v ?? null;
    // Formato real pipeline v2: {type:'integer'|'float'|'text'|'blob'|'null', value}
    if (v.type === 'null') return null;
    if (v.type === 'integer') return Number(v.value);
    if (v.type === 'float') return Number(v.value);
    if (v.type === 'blob') return v.value;
    return v.value ?? null;
  }
  function encodeValue(v) {
    if (v == null) return { type: 'null', value: null };
    if (typeof v === 'number' && Number.isInteger(v)) return { type: 'integer', value: String(v) };
    if (typeof v === 'number') return { type: 'float', value: v };
    if (typeof v === 'bigint') return { type: 'integer', value: v.toString() };
    return { type: 'text', value: String(v) };
  }
  async function pipeline(requests) {
    const res = await fetchImpl(`${base}/v2/pipeline`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${authToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ requests })
    });
    if (!res.ok) throw Object.assign(new Error(`Turso HTTP ${res.status}`), { code: `HTTP_${res.status}` });
    const data = await res.json();
    return data?.results || [];
  }
  function toResult(entry) {
    const r = entry?.response?.result;
    if (!r) {
      const msg = entry?.response?.error?.message || 'Error de Turso';
      throw Object.assign(new Error(msg), { code: entry?.response?.error?.code || 'turso_error' });
    }
    const cols = (r.cols || []).map(c => c.name);
    const rows = (r.rows || []).map(row => Object.fromEntries(row.map((cell, i) => [cols[i], decodeValue(cell)])));
    return { rows, rowsAffected: Number(r.affected_row_count || 0), lastInsertRowid: r.last_insert_rowid != null ? BigInt(r.last_insert_rowid) : undefined };
  }
  const stmt = s => ({ sql: s.sql, args: (s.args || []).map(encodeValue) });
  return {
    async execute(statement) {
      const [entry] = await pipeline([{ type: 'execute', stmt: stmt(statement) }, { type: 'close' }]);
      return toResult(entry);
    },
    async batch(statements, mode) {
      const reqs = statements.map(s => ({ type: 'execute', stmt: stmt(s) }));
      reqs.push({ type: 'close' });
      const results = await pipeline(reqs);
      return statements.map((_, i) => toResult(results[i]));
    }
  };
}

const clientsByEnv = new WeakMap();

export class TursoConfigurationError extends Error {
  constructor(message = 'Turso requiere TURSO_DATABASE_URL y TURSO_AUTH_TOKEN.') {
    super(message);
    this.name = 'TursoConfigurationError';
    this.code = 'turso_config_missing';
  }
}

export class DatabaseProviderError extends Error {
  constructor() {
    super('DB_PROVIDER no es válido. Valores admitidos: d1 o turso.');
    this.name = 'DatabaseProviderError';
    this.code = 'db_provider_invalid';
  }
}

// Registra solo la operación y el código: nunca SQL, parámetros, URL ni token.
// El error original se relanza para que los handlers sigan leyendo su mensaje.
async function logged(operation, task) {
  try {
    return await task();
  } catch (error) {
    console.error(`[turso] ${operation} falló: ${error?.code || error?.name || 'Error'}`);
    throw error;
  }
}

function normalizeArgs(values) {
  return values.map(value => value === undefined ? null : value);
}

function resultMeta(result) {
  const lastInsertRowid = result?.lastInsertRowid;
  return {
    changes: Number(result?.rowsAffected || 0),
    last_row_id: lastInsertRowid,
    lastInsertRowid,
    rowsAffected: Number(result?.rowsAffected || 0)
  };
}

function makeStatement(client, sql, values = []) {
  const execute = () => logged('execute', () => client.execute({ sql, args: normalizeArgs(values) }));
  const statement = {
    sql,
    values,
    bind(...nextValues) {
      return makeStatement(client, sql, nextValues);
    },
    async first() {
      const result = await execute();
      return result.rows[0] ?? null;
    },
    async all() {
      const result = await execute();
      return { results: result.rows };
    },
    async run() {
      const result = await execute();
      return { success: true, meta: resultMeta(result) };
    }
  };
  return statement;
}

/**
 * Adapta el subconjunto de D1Database usado por YouPuro Universe.
 * libSQL batch(..., 'write') conserva la semántica transaccional necesaria
 * para las operaciones de moderación y bootstrap que ya usan D1 batch().
 */
export function createTursoD1Adapter({ url, authToken, client = httpClient({ url, authToken }) }) {
  if (!client || typeof client.execute !== 'function' || typeof client.batch !== 'function') {
    throw new TypeError('El cliente Turso no implementa execute() y batch().');
  }

  return {
    prepare(sql) {
      if (typeof sql !== 'string' || !sql.trim()) throw new TypeError('SQL vacío.');
      return makeStatement(client, sql);
    },
    async batch(statements) {
      if (!Array.isArray(statements)) throw new TypeError('batch() necesita una lista de statements.');
      const results = await logged('batch', () => client.batch(
        statements.map(statement => ({
          sql: statement.sql,
          args: normalizeArgs(statement.values || [])
        })),
        'write'
      ));
      return results.map(result => ({ success: true, results: result.rows, meta: resultMeta(result) }));
    }
  };
}

// Las únicas tablas que pueden vivir en Turso. Todo lo demás es D1.
export const TURSO_TABLES = Object.freeze([
  'parati_views',
  'parati_reactions',
  'yu_text_visor_stars',
  'yu_video_visor_reactions',
  'yu_profile_stars'
]);

// Red de seguridad: una consulta que mencione otra tabla no sale hacia Turso.
function assertTursoSql(sql) {
  const tables = [...String(sql).matchAll(/\b(?:FROM|JOIN|INTO|UPDATE|TABLE)\s+["'`\[]?([A-Za-z_][\w.]*)/gi)]
    .map(match => match[1].toLowerCase()).filter(table => table !== 'json_each');
  if (!tables.length || tables.some(table => !TURSO_TABLES.includes(table))) {
    throw Object.assign(new Error('Consulta no permitida en Turso.'), { code: 'turso_table_forbidden' });
  }
}

function restrictToTursoTables(adapter) {
  return {
    prepare(sql) {
      assertTursoSql(sql);
      return adapter.prepare(sql);
    },
    async batch(statements) {
      statements.forEach(statement => assertTursoSql(statement.sql));
      return adapter.batch(statements);
    }
  };
}

/** Permite inyectar un cliente (pruebas sin red). */
export function useReactionsClient(env, client) {
  clientsByEnv.set(env, restrictToTursoTables(createTursoD1Adapter({ client })));
}

/**
 * Base de datos de vistas, reacciones y estrellas. PARATI_DB no se sustituye
 * nunca: cuentas, sesiones, roles y el resto de tablas siguen en D1.
 * Sin DB_PROVIDER (o con d1) devuelve D1. Con turso y sin credenciales falla:
 * no hay respaldo silencioso en D1, que repartiría los datos en dos bases.
 */
export function getReactionsDb(env) {
  const db = providerDb(env);
  return String(env?.REACTIONS_READONLY || '').trim() === '1' ? readOnly(db) : db;
}

// Ventana de copia D1 → Turso: se puede leer, pero toda escritura falla
// (no se acepta nada que luego pueda perderse).
function readOnly(db) {
  const refuse = () => { throw Object.assign(new Error('Reacciones en solo lectura.'), { code: 'reactions_readonly' }); };
  const blocked = { bind: () => blocked, first: async () => refuse(), all: async () => refuse(), run: async () => refuse() };
  return {
    prepare: sql => /^\s*SELECT\b/i.test(sql) ? db.prepare(sql) : blocked,
    async batch() { refuse(); }
  };
}

function providerDb(env) {
  const provider = String(env?.DB_PROVIDER || '').trim().toLowerCase() || 'd1';
  if (provider === 'd1') return env.PARATI_DB;
  if (provider !== 'turso') throw new DatabaseProviderError();
  let adapter = clientsByEnv.get(env);
  if (!adapter) {
    if (!env.TURSO_DATABASE_URL || !env.TURSO_AUTH_TOKEN) throw new TursoConfigurationError();
    adapter = restrictToTursoTables(createTursoD1Adapter({
      url: env.TURSO_DATABASE_URL,
      authToken: env.TURSO_AUTH_TOKEN
    }));
    clientsByEnv.set(env, adapter);
  }
  return adapter;
}
