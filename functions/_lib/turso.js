import { createClient } from '@libsql/client/web';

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
export function createTursoD1Adapter({ url, authToken, client = createClient({ url, authToken }) }) {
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
