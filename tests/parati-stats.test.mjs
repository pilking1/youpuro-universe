import test from 'node:test';
import assert from 'node:assert/strict';
import { onRequestGet, onRequestPost } from '../functions/api/parati-stats.js';
import { sha256Hex } from '../functions/api/_account.js';

const TOKEN = 'a'.repeat(64);

function suspendedDb() {
  return {
    prepare(sql) {
      return {
        bind(...values) {
          return {
            async first() {
              if (sql.includes('FROM yu_sessions')) {
                assert.equal(values[0], await sha256Hex(TOKEN));
                return { id: 'account-1', username: 'SuspendedUser' };
              }
              if (sql.includes('yu_account_roles')) return { role: 'user' };
              if (sql.includes('yu_account_bans')) {
                return { id: 7, reason: 'spam', created_at: 900, expires_at: 2000 };
              }
              throw new Error('Unexpected query: ' + sql);
            }
          };
        }
      };
    }
  };
}

function context(method, body) {
  const headers = new Headers({ Cookie: 'yu_session=' + TOKEN });
  if (method === 'POST') {
    headers.set('Origin', 'https://example.test');
    headers.set('Content-Type', 'application/json');
  }
  return {
    request: new Request('https://example.test/api/parati-stats', {
      method, headers,
      body: method === 'POST' ? JSON.stringify(body) : undefined
    }),
    env: { PARATI_DB: suspendedDb() }
  };
}

async function assertSuspended(response) {
  assert.equal(response.status, 403);
  const payload = await response.json();
  assert.equal(payload.code, 'account_suspended');
  assert.equal(payload.suspension.id, 7);
}

test('suspended sessions cannot query Para ti counters', async () => {
  await assertSuspended(await onRequestGet(context('GET')));
});

test('suspended sessions cannot register image views', async () => {
  await assertSuspended(await onRequestPost(context('POST', {
    action: 'view', visitorId: '00000000-0000-4000-8000-000000000000',
    imageId: 'wallpaper-1'
  })));
});

test('suspended sessions cannot add or remove reactions', async () => {
  for (const active of [true, false]) {
    await assertSuspended(await onRequestPost(context('POST', {
      imageId: 'wallpaper-1', reaction: 'star', active,
      visitorId: '00000000-0000-4000-8000-000000000000'
    })));
  }
});
