import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { webcrypto } from 'node:crypto';

import { onRequestPost as saveAvatar, onRequestDelete as removeAvatar } from '../functions/api/account/avatar.js';
import { onRequestGet as getAvatarImage } from '../functions/api/account/avatar-image.js';
import { onRequestGet as getSession } from '../functions/api/auth/session.js';
import { onRequestGet as getAdminUsers } from '../functions/api/admin.js';
import { createSession } from '../functions/api/_account.js';

globalThis.crypto ??= webcrypto;

const ORIGIN = 'https://youpuro-avatar-test.example';
const PNG = Uint8Array.from([137,80,78,71,13,10,26,10]);
const BUCKET = 'youpuro-avatars';

let sqlite;
let db;
let env;
let ownerToken;
let aliceToken;
let bobToken;
let storedKey;

class D1Statement {
  constructor(database, sql) {
    this.database = database;
    this.sql = sql;
    this.params = [];
  }
  bind(...params) {
    this.params = params;
    return this;
  }
  first() {
    return this.database.prepare(this.sql).get(...this.params) ?? null;
  }
  all() {
    return { results: this.database.prepare(this.sql).all(...this.params) };
  }
  run() {
    const result = this.database.prepare(this.sql).run(...this.params);
    return { meta: { changes: Number(result.changes) } };
  }
}

class D1SqliteAdapter {
  constructor(database) {
    this.database = database;
  }
  prepare(sql) {
    return new D1Statement(this.database, sql);
  }
}

function request(path, method, token, origin = ORIGIN, body) {
  return new Request(`${ORIGIN}${path}`, {
    method,
    headers: {
      Origin: origin,
      ...(token ? { Cookie: `yu_session=${token}` } : {})
    },
    ...(body ? { body } : {})
  });
}

function uploadRequest(token, file = new Blob([PNG], { type: 'image/png' }), origin = ORIGIN) {
  const form = new FormData();
  if (file) form.append('file', file, 'avatar.png');
  return request('/api/account/avatar', 'POST', token, origin, form);
}

function context(req) {
  return { request: req, env };
}

function resetLimits() {
  sqlite.exec('DELETE FROM yu_auth_limits');
}

before(async () => {
  sqlite = new DatabaseSync(':memory:');

  sqlite.exec(`
    CREATE TABLE yu_accounts (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL COLLATE NOCASE UNIQUE,
      password_hash TEXT NOT NULL,
      recovery_hash TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      security_question_1 TEXT,
      security_answer_hash_1 TEXT,
      security_question_2 TEXT,
      security_answer_hash_2 TEXT,
      username_normalized TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE yu_sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES yu_accounts(id),
      expires_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE yu_account_roles (
      user_id TEXT PRIMARY KEY,
      role TEXT NOT NULL,
      granted_by TEXT,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE yu_account_bans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL,
      actor_id TEXT,
      reason TEXT,
      created_at INTEGER NOT NULL,
      expires_at INTEGER,
      revoked_at INTEGER
    );

    CREATE TABLE yu_auth_limits (
      limit_key TEXT PRIMARY KEY,
      attempts INTEGER NOT NULL,
      window_start INTEGER NOT NULL
    );
  `);

  const now = Math.floor(Date.now() / 1000);
  const add = sqlite.prepare(`
    INSERT INTO yu_accounts
    (id,username,password_hash,recovery_hash,created_at,
     security_question_1,security_answer_hash_1,
     security_question_2,security_answer_hash_2,username_normalized)
    VALUES(?,?,?,?,?,NULL,NULL,NULL,NULL,?)
  `);

  add.run('owner-fixture', 'OwnerFixture', 'owner-hash', 'owner-recovery', now, 'ownerfixture');
  add.run('alice-fixture', 'AliceFixture', 'alice-hash', 'alice-recovery', now, 'alicefixture');
  add.run('bob-fixture', 'BobFixture', 'bob-hash', 'bob-recovery', now, 'bobfixture');

  sqlite.prepare(
    'INSERT INTO yu_account_roles(user_id,role,granted_by,created_at) VALUES(?,?,?,?)'
  ).run('owner-fixture', 'owner', 'owner-fixture', now);

  sqlite.prepare(
    'INSERT INTO yu_sessions(token_hash,user_id,expires_at,created_at) VALUES(?,?,?,?)'
  ).run('preserved-session-hash', 'owner-fixture', now + 86400, now);

  const beforeMigration = {
    accounts: sqlite.prepare('SELECT COUNT(*) n FROM yu_accounts').get().n,
    sessions: sqlite.prepare('SELECT COUNT(*) n FROM yu_sessions').get().n,
    roles: sqlite.prepare('SELECT COUNT(*) n FROM yu_account_roles').get().n
  };

  sqlite.exec(readFileSync(
    new URL('../migrations/0009_account_avatar.sql', import.meta.url),
    'utf8'
  ));

  db = new D1SqliteAdapter(sqlite);

  env = {
    PARATI_DB: db,
    B2_KEY_ID: 'testKey123',
    B2_APPLICATION_KEY: 'test-secret-never-real',
    B2_BUCKET_NAME: BUCKET,
    B2_REGION: 'us-east-005',
    B2_S3_ENDPOINT: 'https://s3.us-east-005.backblazeb2.com'
  };

  assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM yu_accounts').get().n, beforeMigration.accounts);
  assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM yu_sessions').get().n, beforeMigration.sessions);
  assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM yu_account_roles').get().n, beforeMigration.roles);

  ownerToken = await createSession(db, 'owner-fixture');
  aliceToken = await createSession(db, 'alice-fixture');
  bobToken = await createSession(db, 'bob-fixture');
});

after(() => sqlite?.close());

test('la migración 0009 conserva cuentas, sesiones y rol owner', () => {
  assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM yu_accounts').get().n, 3);
  assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM yu_sessions').get().n, 4);
  assert.equal(
    sqlite.prepare('SELECT role FROM yu_account_roles WHERE user_id=?').get('owner-fixture').role,
    'owner'
  );
  assert.equal(
    sqlite.prepare('SELECT avatar_url FROM yu_accounts WHERE id=?').get('alice-fixture').avatar_url,
    null
  );
});

test('rechaza subida sin sesión y con origen ajeno', async () => {
  assert.equal((await saveAvatar(context(uploadRequest(null)))).status, 401);
  assert.equal(
    (await saveAvatar(context(uploadRequest(aliceToken, undefined, 'https://attacker.example')))).status,
    403
  );
});

test('rechaza MIME, tamaño y contenido de imagen inválidos', async () => {
  const cases = [
    new Blob(['x'], { type: 'image/svg+xml' }),
    new Blob([], { type: 'image/png' }),
    new Blob([new Uint8Array(5 * 1024 * 1024 + 1)], { type: 'image/png' }),
    new Blob(['not a real png'], { type: 'image/png' })
  ];

  for (const file of cases) {
    assert.equal(
      (await saveAvatar(context(uploadRequest(aliceToken, file)))).status,
      400
    );
  }
});

test('rechaza cuentas suspendidas', async () => {
  const now = Math.floor(Date.now() / 1000);
  sqlite.prepare(`
    INSERT INTO yu_account_bans(user_id,actor_id,reason,created_at,expires_at)
    VALUES(?,?,?,?,?)
  `).run('bob-fixture', 'owner-fixture', 'suspensión de prueba', now, now + 3600);

  assert.equal(
    (await saveAvatar(context(uploadRequest(bobToken)))).status,
    403
  );

  sqlite.prepare('DELETE FROM yu_account_bans WHERE user_id=?').run('bob-fixture');
});

test('sube a B2 y guarda únicamente la referencia interna en la cuenta correcta', async t => {
  resetLimits();

  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(init.method, 'PUT');
    assert.match(String(url), /youpuro-avatars\/avatars\/[a-f0-9]{24}\/[a-f0-9-]+\.png$/);
    assert.match(init.headers.Authorization, /^AWS4-HMAC-SHA256 /);
    assert.equal(init.headers['content-type'], 'image/png');
    assert.deepEqual(new Uint8Array(init.body), PNG);
    return new Response(null, { status: 200 });
  });

  const response = await saveAvatar(context(uploadRequest(aliceToken)));
  assert.equal(response.status, 200);

  const result = await response.json();
  assert.equal(result.ok, true);
  assert.match(result.avatarUrl, /^\/api\/account\/avatar-image\?id=alice-fixture&v=/);

  const stored = sqlite.prepare(
    'SELECT avatar_url FROM yu_accounts WHERE id=?'
  ).get('alice-fixture').avatar_url;

  assert.match(stored, /^b2:avatars\/[a-f0-9]{24}\/[a-f0-9-]+\.png$/);
  assert.equal(
    sqlite.prepare('SELECT avatar_url FROM yu_accounts WHERE id=?').get('bob-fixture').avatar_url,
    null
  );

  storedKey = stored.slice(3);

  const session = await getSession({
    request: request('/api/auth/session', 'GET', aliceToken),
    env
  });

  assert.equal(session.status, 200);
  assert.equal((await session.json()).user.avatarUrl, result.avatarUrl);
});

test('el endpoint de lectura obtiene la imagen privada desde B2', async t => {
  assert.ok(storedKey, 'primero debe completarse la subida');

  const version = storedKey.split('/').pop();

  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(init.method, 'GET');
    assert.match(String(url), /youpuro-avatars\/avatars\//);
    assert.match(init.headers.Authorization, /^AWS4-HMAC-SHA256 /);
    return new Response(PNG, {
      status: 200,
      headers: { 'Content-Type': 'image/png' }
    });
  });

  const response = await getAvatarImage({
    request: request(
      `/api/account/avatar-image?id=alice-fixture&v=${encodeURIComponent(version)}`,
      'GET'
    ),
    env
  });

  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Content-Type'), 'image/png');
  assert.equal(response.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()), PNG);
});

test('el endpoint de lectura rechaza IDs y versiones que no coinciden', async () => {
  const response = await getAvatarImage({
    request: request(
      '/api/account/avatar-image?id=alice-fixture&v=00000000-0000-0000-0000-000000000000.png',
      'GET'
    ),
    env
  });

  assert.equal(response.status, 404);
});

test('un fallo de almacenamiento no modifica el avatar anterior', async t => {
  const previous = sqlite.prepare(
    'SELECT avatar_url FROM yu_accounts WHERE id=?'
  ).get('alice-fixture').avatar_url;

  resetLimits();

  t.mock.method(globalThis, 'fetch', async () => {
    return new Response('storage error', { status: 500 });
  });

  const response = await saveAvatar(context(uploadRequest(aliceToken)));
  assert.equal(response.status, 502);

  assert.equal(
    sqlite.prepare('SELECT avatar_url FROM yu_accounts WHERE id=?').get('alice-fixture').avatar_url,
    previous
  );
});


test('reemplazar un avatar B2 elimina el objeto anterior', async t => {
  resetLimits();

  const previous = sqlite.prepare(
    'SELECT avatar_url FROM yu_accounts WHERE id=?'
  ).get('alice-fixture').avatar_url;

  assert.match(previous, /^b2:avatars\//);

  const calls = [];

  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push({ url: String(url), method: init.method });

    if (init.method === 'PUT') {
      return new Response(null, { status: 200 });
    }

    if (init.method === 'DELETE') {
      return new Response(null, { status: 204 });
    }

    assert.fail(`Método inesperado: ${init.method}`);
  });

  const response = await saveAvatar(context(uploadRequest(aliceToken)));

  assert.equal(response.status, 200);
  assert.deepEqual(calls.map(call => call.method), ['PUT', 'DELETE']);
  assert.ok(calls[1].url.includes(previous.slice(3)));

  const current = sqlite.prepare(
    'SELECT avatar_url FROM yu_accounts WHERE id=?'
  ).get('alice-fixture').avatar_url;

  assert.match(current, /^b2:avatars\//);
  assert.notEqual(current, previous);
});

test('reemplazar un avatar ImageKit nunca intenta eliminarlo de B2', async t => {
  resetLimits();

  sqlite.prepare(
    'UPDATE yu_accounts SET avatar_url=? WHERE id=?'
  ).run('https://ik.imagekit.io/4xirynotr/avatar-anterior.png', 'alice-fixture');

  const calls = [];

  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push(init.method);
    assert.equal(init.method, 'PUT');
    return new Response(null, { status: 200 });
  });

  const response = await saveAvatar(context(uploadRequest(aliceToken)));

  assert.equal(response.status, 200);
  assert.deepEqual(calls, ['PUT']);

  const current = sqlite.prepare(
    'SELECT avatar_url FROM yu_accounts WHERE id=?'
  ).get('alice-fixture').avatar_url;

  assert.match(current, /^b2:avatars\//);
});

test('un fallo al eliminar el avatar anterior no invalida la nueva subida', async t => {
  resetLimits();

  const previous = sqlite.prepare(
    'SELECT avatar_url FROM yu_accounts WHERE id=?'
  ).get('alice-fixture').avatar_url;

  assert.match(previous, /^b2:avatars\//);

  const calls = [];

  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push(init.method);

    if (init.method === 'PUT') {
      return new Response(null, { status: 200 });
    }

    if (init.method === 'DELETE') {
      return new Response('simulated delete failure', { status: 500 });
    }

    assert.fail(`Método inesperado: ${init.method}`);
  });

  const response = await saveAvatar(context(uploadRequest(aliceToken)));

  assert.equal(response.status, 200);
  assert.deepEqual(calls, ['PUT', 'DELETE']);

  const current = sqlite.prepare(
    'SELECT avatar_url FROM yu_accounts WHERE id=?'
  ).get('alice-fixture').avatar_url;

  assert.match(current, /^b2:avatars\//);
  assert.notEqual(current, previous);
});

for (const [name, initial] of [
  ['con avatar anterior', 'b2'],
  ['sin avatar anterior', null]
]) {
  test(`dos subidas simultáneas ${name} no dejan objetos huérfanos`, async t => {
    resetLimits();

    const read = () => sqlite.prepare(
      'SELECT avatar_url FROM yu_accounts WHERE id=?'
    ).get('alice-fixture').avatar_url;

    if (initial === null) {
      sqlite.prepare('UPDATE yu_accounts SET avatar_url=NULL WHERE id=?').run('alice-fixture');
    }

    const bucket = new Set(initial ? [read().slice(3)] : []);
    let puts = 0;
    let release;
    const bothUploaded = new Promise(resolve => { release = resolve; });

    t.mock.method(globalThis, 'fetch', async (url, init) => {
      const key = new URL(url).pathname.slice(`/${BUCKET}/`.length);

      if (init.method === 'PUT') {
        bucket.add(key);
        // Ambas peticiones leen D1 antes de que cualquiera escriba.
        if (++puts === 2) release();
        await bothUploaded;
        return new Response(null, { status: 200 });
      }

      assert.equal(init.method, 'DELETE');
      bucket.delete(key);
      return new Response(null, { status: 204 });
    });

    const responses = await Promise.all([
      saveAvatar(context(uploadRequest(aliceToken))),
      saveAvatar(context(uploadRequest(aliceToken)))
    ]);

    assert.deepEqual(responses.map(r => r.status).sort(), [200, 409]);
    assert.deepEqual([...bucket], [read().slice(3)]);
  });
}

const readAvatar = () => sqlite.prepare(
  'SELECT avatar_url FROM yu_accounts WHERE id=?'
).get('alice-fixture').avatar_url;

async function ownStoredAvatar(t) {
  resetLimits();
  t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 200 }));
  assert.equal((await saveAvatar(context(uploadRequest(aliceToken)))).status, 200);
  t.mock.restoreAll();
  return readAvatar();
}

const removeRequest = (token, origin = ORIGIN) =>
  context(request('/api/account/avatar', 'DELETE', token, origin));

function mockB2(t, reply = () => new Response(null, { status: 204 })) {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push({ method: init.method, url: String(url) });
    return reply();
  });
  return calls;
}

// D1 que falla al escribir avatar_url; con commit=true escribe y luego falla.
function brokenUpdate(commit) {
  return {
    ...env,
    PARATI_DB: {
      prepare(sql) {
        const statement = db.prepare(sql);
        if (sql.startsWith('UPDATE yu_accounts SET avatar_url')) {
          const run = statement.run.bind(statement);
          statement.run = () => {
            if (commit) run();
            throw new Error('D1_ERROR simulated');
          };
        }
        return statement;
      }
    }
  };
}

test('quitar el avatar borra la referencia y el objeto, sin cerrar la sesión', async t => {
  const previous = await ownStoredAvatar(t);
  const sessions = sqlite.prepare('SELECT COUNT(*) n FROM yu_sessions').get().n;
  const calls = mockB2(t);

  const response = await removeAvatar(removeRequest(aliceToken));

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, avatarUrl: null });
  assert.equal(readAvatar(), null);
  assert.deepEqual(calls.map(c => c.method), ['DELETE']);
  assert.ok(calls[0].url.endsWith(previous.slice(3)));
  assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM yu_sessions').get().n, sessions);

  const session = await (await getSession(context(request('/api/auth/session', 'GET', aliceToken)))).json();
  assert.equal(session.user.username, 'AliceFixture');
  assert.equal(session.user.avatarUrl, null);

  // Repetir no vuelve a llamar a B2.
  assert.equal((await removeAvatar(removeRequest(aliceToken))).status, 200);
  assert.equal(calls.length, 1);
});

test('quitar un avatar ImageKit no llama a B2', async t => {
  resetLimits();
  sqlite.prepare('UPDATE yu_accounts SET avatar_url=? WHERE id=?')
    .run('https://ik.imagekit.io/4xirynotr/avatar.png', 'alice-fixture');
  const calls = mockB2(t);

  assert.equal((await removeAvatar(removeRequest(aliceToken))).status, 200);
  assert.equal(readAvatar(), null);
  assert.equal(calls.length, 0);
});

test('quitar exige sesión y origen válidos', async t => {
  const previous = await ownStoredAvatar(t);
  const calls = mockB2(t);

  assert.equal((await removeAvatar(removeRequest(undefined))).status, 401);
  assert.equal((await removeAvatar(removeRequest(aliceToken, 'https://otro.example'))).status, 403);
  assert.equal(readAvatar(), previous);
  assert.equal(calls.length, 0);
});

test('una cuenta suspendida no puede quitar su avatar', async t => {
  const previous = await ownStoredAvatar(t);
  sqlite.prepare('INSERT INTO yu_account_bans(user_id,created_at) VALUES(?,?)').run('alice-fixture', 1);
  t.after(() => sqlite.exec('DELETE FROM yu_account_bans'));
  const calls = mockB2(t);

  assert.equal((await removeAvatar(removeRequest(aliceToken))).status, 403);
  assert.equal(readAvatar(), previous);
  assert.equal(calls.length, 0);
});

for (const [name, reply] of [
  ['B2 responde 500', () => new Response('error', { status: 500 })],
  ['la conexión con B2 se corta', () => { throw new TypeError('network'); }]
]) {
  test(`al quitar, si ${name} el avatar queda retirado y se registra la clave`, async t => {
    const previous = await ownStoredAvatar(t);
    const log = t.mock.method(console, 'error', () => {});
    mockB2(t, reply);

    assert.equal((await removeAvatar(removeRequest(aliceToken))).status, 200);
    assert.equal(readAvatar(), null);
    assert.ok(log.mock.calls[0].arguments[0].includes(previous.slice(3)));
  });
}

for (const commit of [false, true]) {
  test(`al quitar, un error de D1 ${commit ? 'tras escribir' : 'sin escribir'} conserva el objeto en B2`, async t => {
    const previous = await ownStoredAvatar(t);
    t.mock.method(console, 'error', () => {});
    const calls = mockB2(t);

    const response = await removeAvatar({ ...removeRequest(aliceToken), env: brokenUpdate(commit) });

    assert.equal(response.status, 500);
    assert.equal(readAvatar(), commit ? null : previous);
    assert.equal(calls.length, 0);
  });
}

test('quitar no borra nada si el avatar cambió entre la lectura y la escritura', async t => {
  await ownStoredAvatar(t);
  const newer = 'b2:avatars/000000000000000000000000/11111111-1111-1111-1111-111111111111.png';
  const calls = mockB2(t);
  const racing = {
    prepare(sql) {
      if (sql.startsWith('UPDATE yu_accounts SET avatar_url = NULL')) {
        sqlite.prepare('UPDATE yu_accounts SET avatar_url=? WHERE id=?').run(newer, 'alice-fixture');
      }
      return db.prepare(sql);
    }
  };

  const response = await removeAvatar({ ...removeRequest(aliceToken), env: { ...env, PARATI_DB: racing } });

  assert.equal(response.status, 409);
  assert.equal(readAvatar(), newer);
  assert.equal(calls.length, 0);
});

test('la lista administrativa muestra la URL proxy del avatar', async () => {
  const response = await getAdminUsers({
    request: request('/api/admin', 'GET', ownerToken),
    env
  });

  assert.equal(response.status, 200);

  const result = await response.json();
  const alice = result.users.find(user => user.id === 'alice-fixture');

  assert.match(alice.avatarUrl, /^\/api\/account\/avatar-image\?/);
});

test('el límite de frecuencia impide subidas repetidas', async t => {
  resetLimits();

  t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 200 }));

  let last;
  for (let i = 0; i < 22; i++) {
    last = await saveAvatar(context(uploadRequest(aliceToken)));
  }

  assert.equal(last.status, 429);
});

test('sin la columna avatar_url siguen funcionando sesión y administración', async () => {
  sqlite.exec('ALTER TABLE yu_accounts DROP COLUMN avatar_url');

  try {
    const session = await getSession({
      request: request('/api/auth/session', 'GET', aliceToken),
      env
    });

    assert.equal(session.status, 200);
    assert.equal((await session.json()).user.avatarUrl, null);

    const admin = await getAdminUsers({
      request: request('/api/admin', 'GET', ownerToken),
      env
    });

    assert.equal(admin.status, 200);
  } finally {
    sqlite.exec('ALTER TABLE yu_accounts ADD COLUMN avatar_url TEXT');
  }
});
