import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { webcrypto } from 'node:crypto';
import { onRequestPost } from '../functions/api/auth/bootstrap-owner.js';

globalThis.crypto ??= webcrypto;

function makeDb({ owner = false, account = false, reserved = true, sessionFails = false, batchError = null } = {}) {
  const state = { owner, account, reserved, sessionFails, attempts: 0, accounts: [], roles: [], logs: [], sessions: [], sessionCalls: 0 };
  function statement(sql, values = []) {
    return {
      bind(...args) { return statement(sql, args); },
      async first() {
        if (sql.includes('SELECT attempts FROM yu_auth_limits')) return { attempts: state.attempts };
        if (sql.includes("FROM yu_account_roles WHERE role = 'owner'")) return state.owner ? { found: 1 } : null;
        if (sql.includes('FROM yu_accounts WHERE username_normalized')) return state.account ? { found: 1 } : null;
        if (sql.includes('FROM reserved_names')) return state.reserved ? { found: 1 } : null;
        return null;
      },
      async run() {
        if (sql.includes('INSERT INTO yu_auth_limits')) state.attempts += 1;
        if (sql.includes('INSERT INTO yu_sessions')) {
          state.sessionCalls += 1;
          if (state.sessionFails) throw new Error('simulated session failure');
          state.sessions.push(values);
        }
        return { meta: { changes: 1 } };
      },
      sql, values,
    };
  }
  return {
    state,
    prepare(sql) { return statement(sql); },
    async batch(statements) {
      if (batchError) throw new Error(batchError);
      for (const item of statements) {
        if (item.sql.includes('INSERT INTO yu_accounts')) { state.accounts.push(item.values); state.account = true; }
        else if (item.sql.includes('INSERT INTO yu_account_roles')) {
          if (state.owner) throw new Error('UNIQUE constraint failed: yu_account_roles.role');
          state.roles.push(item.values); state.owner = true;
        } else if (item.sql.includes('INSERT INTO yu_moderation_log')) state.logs.push(item.values);
      }
      return [];
    },
  };
}

function makeContext(db, { secret = 'x'.repeat(48), password = 'A-secure-password-123', bootstrapSecret = secret } = {}) {
  return {
    request: new Request('https://preview.example/api/auth/bootstrap-owner', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://preview.example', 'CF-Connecting-IP': '203.0.113.10' },
      body: JSON.stringify({ bootstrapSecret, password }),
    }),
    env: { PARATI_DB: db, OWNER_BOOTSTRAP_SECRET: secret },
  };
}

test('creates the fixed YouPuro owner, audit record and session once', async () => {
  const db = makeDb();
  const response = await onRequestPost(makeContext(db));
  const body = await response.json();
  assert.equal(response.status, 201, JSON.stringify(body));
  assert.equal(body.user.username, 'YouPuro');
  assert.equal(body.user.role, 'owner');
  assert.equal(db.state.accounts.length, 1);
  assert.equal(db.state.roles.length, 1);
  assert.equal(db.state.logs.length, 1);
  assert.equal(db.state.sessionCalls, 1, 'createSession reached the D1 insert');
  assert.equal(db.state.sessions.length, 1);
  assert.match(response.headers.get('Set-Cookie'), /^yu_session=/);
});

test('maps owner_protected from a D1 trigger to HTTP 403, including wrapped D1 messages', async () => {
  const db = makeDb({ batchError: 'D1_ERROR: constraint failed in trigger: owner_protected (code 1811)' });
  const response = await onRequestPost(makeContext(db));
  assert.equal(response.status, 403);
  assert.equal((await response.json()).code, 'owner_protected');
});

test('does not turn unrelated D1 errors into HTTP 403', async () => {
  const db = makeDb({ batchError: 'D1_ERROR: temporary database failure' });
  const response = await onRequestPost(makeContext(db));
  assert.equal(response.status, 500);
  assert.equal((await response.json()).code, 'err_owner_bootstrap');
});

test('refuses to create a second owner', async () => {
  const response = await onRequestPost(makeContext(makeDb({ owner: true })));
  assert.equal(response.status, 409);
  assert.equal((await response.json()).code, 'owner_exists');
});

test('refuses to claim YouPuro if the normalized username is already in use', async () => {
  const db = makeDb({ account: true });
  const response = await onRequestPost(makeContext(db));
  assert.equal(response.status, 409);
  assert.equal((await response.json()).code, 'username_exists');
  assert.equal(db.state.roles.length, 0);
});

test('rejects an incorrect bootstrap secret without creating an account', async () => {
  const db = makeDb();
  const response = await onRequestPost(makeContext(db, { bootstrapSecret: 'wrong-secret' }));
  assert.equal(response.status, 403);
  assert.equal(db.state.accounts.length, 0);
});

test('requires the official YouPuro reservation to exist', async () => {
  const db = makeDb({ reserved: false });
  const response = await onRequestPost(makeContext(db));
  assert.equal(response.status, 409);
  assert.equal((await response.json()).code, 'reservation_missing');
  assert.equal(db.state.accounts.length, 0);
});

test('reports that the owner exists if session creation fails after the batch', async () => {
  const db = makeDb({ sessionFails: true });
  const response = await onRequestPost(makeContext(db));
  const body = await response.json();
  assert.equal(response.status, 500);
  assert.equal(body.code, 'owner_created_session_failed');
  assert.equal(db.state.owner, true);
  assert.equal(db.state.sessionCalls, 1);
  assert.equal(db.state.accounts.length, 1);
  assert.match(body.error, /Inicia sesión manualmente/);
});

test('rate-limits repeated bootstrap attempts', async () => {
  const db = makeDb();
  let response;
  for (let i = 0; i < 6; i++) response = await onRequestPost(makeContext(db, { bootstrapSecret: 'incorrect' }));
  assert.equal(response.status, 429);
  assert.equal((await response.json()).code, 'err_limite');
});

test('migration 0007 has a unique partial index for the owner role', async () => {
  const sql = await readFile(new URL('../migrations/0007_unique_owner.sql', import.meta.url), 'utf8');
  assert.match(sql, /CREATE UNIQUE INDEX IF NOT EXISTS idx_yu_account_roles_single_owner/i);
  assert.match(sql, /ON yu_account_roles\s*\(role\)/i);
  assert.match(sql, /WHERE role\s*=\s*'owner'/i);
});

test('migration 0008 avoids NULL normalized-name false positives on insert and update', async () => {
  const sql = await readFile(new URL('../migrations/0008_protect_owner.sql', import.meta.url), 'utf8');
  const guard = /a\.username_normalized IS NOT NULL AND a\.username_normalized = NEW\.username_normalized/gi;
  assert.equal([...sql.matchAll(guard)].length, 2, 'both account replacement triggers must guard NULL');
});

test('migration 0008 prevents changing either owner username field', async () => {
  const sql = await readFile(new URL('../migrations/0008_protect_owner.sql', import.meta.url), 'utf8');
  assert.match(sql, /CREATE TRIGGER yu_owner_account_no_username_update\\s+BEFORE UPDATE ON yu_accounts/i);
  assert.match(sql, /OLD\\.username IS NOT NEW\\.username OR OLD\\.username_normalized IS NOT NEW\\.username_normalized/i);
  assert.match(sql, /WHERE user_id = OLD\\.id AND role = 'owner'/i);
  assert.match(sql, /RAISE\\(ABORT, 'owner_protected'\\)/i);
});
