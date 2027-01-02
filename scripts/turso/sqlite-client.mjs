// Cliente local para pruebas SIN red: imita execute/batch de libSQL con node:sqlite.
// No demuestra nada sobre Turso.
import { DatabaseSync } from 'node:sqlite';

export function sqliteClient({ foreignKeys = true } = {}) {
  const db = new DatabaseSync(':memory:', { enableForeignKeyConstraints: foreignKeys });
  const run = statement => {
    const { sql, args = [] } = typeof statement === 'string' ? { sql: statement } : statement;
    const prepared = db.prepare(sql);
    if (prepared.columns().length) return { rows: prepared.all(...args).map(row => ({ ...row })), rowsAffected: 0 };
    const info = prepared.run(...args);
    return { rows: [], rowsAffected: Number(info.changes), lastInsertRowid: BigInt(info.lastInsertRowid) };
  };
  return {
    async execute(statement) { return run(statement); },
    async batch(statements) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const results = statements.map(run);
        db.exec('COMMIT');
        return results;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
    close() { db.close(); }
  };
}
