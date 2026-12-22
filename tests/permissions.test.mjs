import test from 'node:test';
import assert from 'node:assert/strict';
import { getAccountAccess, isAccountRole } from '../functions/api/_permissions.js';

function makeDb({ role = null, ban = null } = {}) {
  return {
    prepare(sql) {
      return {
        bind(...values) {
          return {
            async first() {
              if (sql.includes('yu_account_roles')) return role ? { role } : null;
              if (sql.includes('yu_account_bans')) {
                assert.equal(values[1], 1000);
                return ban;
              }
              throw new Error('unexpected query');
            },
          };
        },
      };
    },
  };
}

test('recognizes the four account roles', () => {
  for (const role of ['owner', 'admin', 'moderator', 'user']) assert.equal(isAccountRole(role), true);
  assert.equal(isAccountRole('superadmin'), false);
});

test('defaults accounts without an elevated role to user', async () => {
  const access = await getAccountAccess(makeDb(), 'account-1', 1000);
  assert.equal(access.role, 'user');
  assert.equal(access.isBanned, false);
  assert.equal(access.activeBan, null);
});

test('returns the assigned elevated role', async () => {
  const access = await getAccountAccess(makeDb({ role: 'owner' }), 'account-1', 1000);
  assert.equal(access.role, 'owner');
});

test('reports an active suspension without exposing unrelated account data', async () => {
  const ban = { id: 4, reason: 'spam', created_at: 900, expires_at: 1200 };
  const access = await getAccountAccess(makeDb({ ban }), 'account-1', 1000);
  assert.equal(access.isBanned, true);
  assert.deepEqual(access.activeBan, ban);
});

test('does not report an expired or revoked suspension as active', async () => {
  const access = await getAccountAccess(makeDb(), 'account-1', 1000);
  assert.equal(access.isBanned, false);
});

test('rejects unknown role values instead of silently granting access', async () => {
  await assert.rejects(() => getAccountAccess(makeDb({ role: 'superadmin' }), 'account-1', 1000), /invalid_account_role/);
});
