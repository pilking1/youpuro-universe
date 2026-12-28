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

/**
 * Conserva PARATI_DB como contrato interno. Turso reemplaza el valor recibido
 * solo cuando DB_PROVIDER=turso. Sin valor o con d1 se conserva D1; cualquier
 * otro valor es un error.
 */
export function attachTursoDatabase(env) {
  if (!env) return undefined;
  const provider = String(env.DB_PROVIDER || '').trim().toLowerCase() || 'd1';
  if (provider === 'd1') return env.PARATI_DB;
  // Un valor mal escrito no puede acabar usando D1 sin que nadie lo note.
  if (provider !== 'turso') throw new DatabaseProviderError();
  if (!env.TURSO_DATABASE_URL || !env.TURSO_AUTH_TOKEN) throw new TursoConfigurationError();
  let adapter = clientsByEnv.get(env);
  if (!adapter) {
    adapter = createTursoD1Adapter({
      url: env.TURSO_DATABASE_URL,
      authToken: env.TURSO_AUTH_TOKEN
    });
    clientsByEnv.set(env, adapter);
  }
  env.PARATI_DB = adapter;
  return adapter;
}
