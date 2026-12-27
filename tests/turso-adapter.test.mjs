import test from 'node:test';
import assert from 'node:assert/strict';
import { createTursoD1Adapter, attachTursoDatabase } from '../functions/_lib/turso.js';

function fakeClient() {
  const calls = { execute: [], batch: [] };
  return {
    calls,
    async execute(statement) {
      calls.execute.push(statement);
      if (statement.sql.startsWith('SELECT')) {
        return { rows: [{ id: 'u-1' }], rowsAffected: 0, lastInsertRowid: undefined };
      }
      return { rows: [], rowsAffected: 1, lastInsertRowid: 42n };
    },
    async batch(statements, mode) {
      calls.batch.push({ statements, mode });
      return statements.map((_, index) => ({ rows: [], rowsAffected: index + 1, lastInsertRowid: BigInt(index + 1) }));
    }
  };
}

test('adapts prepare/bind/first/all/run and D1 metadata', async () => {
  const client = fakeClient();
  const db = createTursoD1Adapter({ url: 'https://staging.turso.io', authToken: 'test-token', client });

  assert.deepEqual(await db.prepare('SELECT id FROM users WHERE id = ?').bind('u-1').first(), { id: 'u-1' });
  assert.deepEqual(await db.prepare('SELECT id FROM users').all(), { results: [{ id: 'u-1' }] });
  const result = await db.prepare('UPDATE users SET name = ? WHERE id = ?').bind(undefined, 'u-1').run();

  assert.equal(result.meta.changes, 1);
  assert.equal(result.meta.last_row_id, 42n);
  assert.deepEqual(client.calls.execute.at(-1), {
    sql: 'UPDATE users SET name = ? WHERE id = ?',
    args: [null, 'u-1']
  });
});

test('maps D1 batch statements to a write transaction and preserves results order', async () => {
  const client = fakeClient();
  const db = createTursoD1Adapter({ url: 'https://staging.turso.io', authToken: 'test-token', client });
  const results = await db.batch([
    db.prepare('INSERT INTO one VALUES (?)').bind('a'),
    db.prepare('INSERT INTO two VALUES (?)').bind('b')
  ]);

  assert.equal(client.calls.batch[0].mode, 'write');
  assert.deepEqual(client.calls.batch[0].statements, [
    { sql: 'INSERT INTO one VALUES (?)', args: ['a'] },
    { sql: 'INSERT INTO two VALUES (?)', args: ['b'] }
  ]);
  assert.deepEqual(results.map(item => item.meta.changes), [1, 2]);
});

test('never replaces an existing D1 binding and only activates with both Turso variables', () => {
  const d1 = { prepare() {} };
  const withD1 = { PARATI_DB: d1, TURSO_DATABASE_URL: 'https://staging.turso.io', TURSO_AUTH_TOKEN: 'secret' };
  assert.equal(attachTursoDatabase(withD1), d1);
  assert.equal(withD1.PARATI_DB, d1);

  const incomplete = { TURSO_DATABASE_URL: 'https://staging.turso.io' };
  assert.equal(attachTursoDatabase(incomplete), undefined);
  assert.equal(incomplete.PARATI_DB, undefined);
});
