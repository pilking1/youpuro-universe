import test from 'node:test';
import assert from 'node:assert/strict';
import { onRequest as middleware } from '../functions/_middleware.js';
import { createTursoD1Adapter, attachTursoDatabase, TursoConfigurationError } from '../functions/_lib/turso.js';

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

test('uses D1 by default, even when Turso credentials coexist with the binding', () => {
  const d1 = { prepare() {} };
  const withD1 = { PARATI_DB: d1, TURSO_DATABASE_URL: 'https://staging.turso.io', TURSO_AUTH_TOKEN: 'secret' };
  assert.equal(attachTursoDatabase(withD1), d1);
  assert.equal(withD1.PARATI_DB, d1);
});

test('replaces D1 only when Turso is explicitly selected and reuses the adapter', () => {
  const d1 = { prepare() {} };
  const staging = {
    DB_PROVIDER: 'turso',
    PARATI_DB: d1,
    TURSO_DATABASE_URL: 'https://staging.turso.io',
    TURSO_AUTH_TOKEN: 'secret'
  };
  const first = attachTursoDatabase(staging);
  const second = attachTursoDatabase(staging);
  assert.notEqual(first, d1);
  assert.equal(second, first);
  assert.equal(staging.PARATI_DB, first);
  assert.equal(typeof first.prepare, 'function');
});

test('fails clearly and does not fall back to D1 when selected Turso credentials are incomplete', () => {
  const d1 = { prepare() {} };
  const staging = { DB_PROVIDER: 'turso', PARATI_DB: d1, TURSO_DATABASE_URL: 'https://staging.turso.io' };
  assert.throws(() => attachTursoDatabase(staging), error => {
    assert.ok(error instanceof TursoConfigurationError);
    assert.equal(error.code, 'turso_config_missing');
    return true;
  });
  assert.equal(staging.PARATI_DB, d1);
});

test('middleware returns a safe 503 and does not call a route on incomplete Turso config', async () => {
  let called = false;
  const response = await middleware({
    request: new Request('https://staging.example/api/account/data'),
    env: { DB_PROVIDER: 'turso', TURSO_DATABASE_URL: 'https://staging.turso.io' },
    next: async () => { called = true; return new Response('unexpected'); }
  });

  assert.equal(response.status, 503);
  assert.equal((await response.json()).error, 'turso_config_missing');
  assert.equal(called, false);
});
