import test from 'node:test';
import assert from 'node:assert/strict';
import { onRequest as middleware } from '../functions/_middleware.js';
import { createTursoD1Adapter, getReactionsDb, useReactionsClient, TURSO_TABLES, TursoConfigurationError } from '../functions/_lib/turso.js';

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

test('D1 is the default, even when Turso credentials coexist with the binding', () => {
  const d1 = { prepare() {} };
  const env = { PARATI_DB: d1, TURSO_DATABASE_URL: 'https://staging.turso.io', TURSO_AUTH_TOKEN: 'secret' };
  assert.equal(getReactionsDb(env), d1);
});

test('turso mode never replaces PARATI_DB and reuses the adapter', () => {
  const d1 = { prepare() {} };
  const env = { DB_PROVIDER: 'turso', PARATI_DB: d1 };
  useReactionsClient(env, fakeClient());
  const first = getReactionsDb(env);
  assert.notEqual(first, d1);
  assert.equal(getReactionsDb(env), first);
  assert.equal(env.PARATI_DB, d1);
});

test('the Turso handle refuses every table outside the allow list', async () => {
  const client = fakeClient();
  const env = { DB_PROVIDER: 'turso' };
  useReactionsClient(env, client);
  const db = getReactionsDb(env);
  for (const table of TURSO_TABLES) db.prepare(`SELECT 1 FROM ${table}`);
  for (const sql of [
    'SELECT * FROM yu_accounts', 'SELECT * FROM yu_sessions', 'DELETE FROM yu_account_roles',
    'INSERT OR IGNORE INTO yu_history VALUES (1)', 'UPDATE yu_preferences SET user_id = 1',
    'SELECT 1 FROM parati_views v JOIN yu_accounts a ON 1', 'SELECT 1'
  ]) assert.throws(() => db.prepare(sql), { code: 'turso_table_forbidden' }, sql);
  await assert.rejects(db.batch([{ sql: 'DELETE FROM yu_sessions', values: [] }]), { code: 'turso_table_forbidden' });
  assert.equal(client.calls.execute.length + client.calls.batch.length, 0);
});

test('missing Turso credentials fail without falling back to D1', () => {
  const env = { DB_PROVIDER: 'turso', PARATI_DB: { prepare() {} }, TURSO_DATABASE_URL: 'https://staging.turso.io' };
  assert.throws(() => getReactionsDb(env), error => error instanceof TursoConfigurationError);
});

test('incomplete Turso config does not take down account routes', async () => {
  let called = false;
  const response = await middleware({
    request: new Request('https://staging.example/api/auth/session'),
    env: { DB_PROVIDER: 'turso' },
    next: async () => { called = true; return new Response('ok'); }
  });
  assert.equal(response.status, 200);
  assert.equal(called, true);
});

test('rejects an unknown provider instead of silently using D1', () => {
  const d1 = { prepare() {} };
  assert.throws(() => getReactionsDb({ DB_PROVIDER: 'tursso', PARATI_DB: d1 }), { code: 'db_provider_invalid' });
  assert.equal(getReactionsDb({ DB_PROVIDER: ' D1 ', PARATI_DB: d1 }), d1);
});

test('connection failures are logged without secrets, rethrown, and never reach D1', async t => {
  const logs = [];
  t.mock.method(console, 'error', line => logs.push(line));
  const failure = Object.assign(new Error('fetch failed https://secret-host token-123'), { code: 'SERVER_ERROR' });
  const client = { execute: async () => { throw failure; }, batch: async () => { throw failure; } };
  const db = createTursoD1Adapter({ client });
  await assert.rejects(db.prepare('SELECT 1').first(), failure);
  await assert.rejects(db.batch([db.prepare('SELECT 1')]), failure);
  assert.deepEqual(logs, ['[turso] execute falló: SERVER_ERROR', '[turso] batch falló: SERVER_ERROR']);
});

test('batch keeps result rows, as D1 does', async () => {
  const client = { execute: async () => ({}), batch: async () => [{ rows: [{ n: 1 }], rowsAffected: 0 }] };
  const [result] = await createTursoD1Adapter({ client }).batch([{ sql: 'SELECT 1', values: [] }]);
  assert.deepEqual(result.results, [{ n: 1 }]);
});
