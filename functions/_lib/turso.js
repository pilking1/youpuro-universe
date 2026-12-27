import { createClient } from '@libsql/client/web';

const clientsByEnv = new WeakMap();

export class TursoConfigurationError extends Error {
  constructor(message = 'Turso requiere TURSO_DATABASE_URL y TURSO_AUTH_TOKEN.') {
    super(message);
    this.name = 'TursoConfigurationError';
    this.code = 'turso_config_missing';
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
  const statement = {
    sql,
    values,
    bind(...nextValues) {
      return makeStatement(client, sql, nextValues);
    },
    async first() {
      const result = await client.execute({ sql, args: normalizeArgs(values) });
      return result.rows[0] ?? null;
    },
    async all() {
      const result = await client.execute({ sql, args: normalizeArgs(values) });
      return { results: result.rows };
    },
    async run() {
      const result = await client.execute({ sql, args: normalizeArgs(values) });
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
      const results = await client.batch(
        statements.map(statement => ({
          sql: statement.sql,
          args: normalizeArgs(statement.values || [])
        })),
        'write'
      );
      return results.map(result => ({ success: true, meta: resultMeta(result) }));
    }
  };
}

/**
 * Conserva PARATI_DB como contrato interno. Turso reemplaza el valor recibido
 * solo cuando DB_PROVIDER=turso; con cualquier otro valor se conserva D1.
 */
export function attachTursoDatabase(env) {
  if (!env || String(env.DB_PROVIDER || 'd1').trim().toLowerCase() !== 'turso') return env?.PARATI_DB;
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
