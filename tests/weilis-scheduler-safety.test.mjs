import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import scheduler from "../workers/weilis-scheduler/index.js";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
const NOW = Math.floor(Date.now() / 1000);

// Adaptador mínimo de D1 sobre SQLite real; batch() es una transacción, como en D1.
function d1(sqlite) {
  const make = (sql, args = []) => {
    const run = () => ({ meta: { changes: Number(sqlite.prepare(sql).run(...args).changes) } });
    return {
      bind: (...values) => make(sql, values),
      first: async () => sqlite.prepare(sql).get(...args) ?? null,
      all: async () => ({ results: sqlite.prepare(sql).all(...args) }),
      run: async () => run(),
      runSync: run
    };
  };
  return {
    prepare: sql => make(sql),
    batch: async list => {
      sqlite.exec("BEGIN");
      try { const out = list.map(s => s.runSync()); sqlite.exec("COMMIT"); return out; }
      catch (error) { sqlite.exec("ROLLBACK"); throw error; }
    }
  };
}

function setup({ during = () => {}, content = "Hola desde Guenepó City", finish = "stop" } = {}) {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(read("./fixtures/staging-schema.sql") + read("../migrations/0016_weilis_ai.sql"));
  sqlite.exec(`
    INSERT INTO yu_accounts VALUES ('owner','YouPuro','x','x',1,'youpuro',NULL);
    INSERT INTO yu_accounts VALUES ('weilis','Weilis','x','x',1,'weilis','owner');
    INSERT INTO reserved_names VALUES ('Weilis','weilis','personaje',1);
    INSERT INTO yu_account_roles VALUES ('owner','owner',NULL,1);
    INSERT INTO yu_character_ai_settings VALUES ('weilis',1,1,10,1,'owner');
  `);
  const calls = [];
  const env = { PARATI_DB: d1(sqlite), AI: { run: async (model, input) => {
    calls.push(input);
    await during(sqlite, env);
    return { choices: [{ message: { content }, finish_reason: finish }] };
  } } };
  return { sqlite, env, calls };
}

async function run(env, at = Date.now()) {
  let pending;
  await scheduler.scheduled({ scheduledTime: at }, env, { waitUntil: p => { pending = p; } });
  await pending;
}

const count = (db, table = "yu_profile_posts") => db.prepare(`SELECT COUNT(*) n FROM ${table}`).get().n;
const ban = (db, user, expires = null, revoked = null) => db.prepare(
  "INSERT INTO yu_account_bans (user_id,actor_id,reason,created_at,expires_at,revoked_at) VALUES (?,'owner','x',1,?,?)"
).run(user, expires, revoked);
const addPosts = (db, n, at) => {
  const insert = db.prepare("INSERT INTO yu_profile_posts VALUES (?,'weilis',?,?)");
  for (let i = 0; i < n; i++) insert.run(`old${at}-${i}`, `antigua ${i}`, at);
};

test("caso normal: publica una vez y registra el borrador", async () => {
  const { sqlite, env, calls } = setup();
  await run(env);
  assert.equal(count(sqlite), 1);
  assert.equal(count(sqlite, "yu_character_ai_drafts"), 1);
  assert.equal(calls[0].chat_template_kwargs.enable_thinking, false);
});

const invalid = {
  "Weilis suspendida": db => ban(db, "weilis"),
  "Weilis con suspensión temporal vigente": db => ban(db, "weilis", NOW + 3600),
  "YouPuro suspendida": db => ban(db, "owner"),
  "YouPuro sin rol owner": db => db.exec("DELETE FROM yu_account_roles"),
  "Weilis sin administradora": db => db.exec("UPDATE yu_accounts SET managed_by = NULL WHERE id = 'weilis'")
};
for (const [name, change] of Object.entries(invalid)) {
  test(`${name}: no genera ni publica`, async () => {
    const { sqlite, env, calls } = setup();
    change(sqlite);
    await run(env);
    assert.equal(calls.length, 0);
    assert.equal(count(sqlite), 0);
  });
  test(`${name} durante la generación: no publica`, async () => {
    const { sqlite, env, calls } = setup({ during: change });
    await run(env);
    assert.equal(calls.length, 1);
    assert.equal(count(sqlite), 0);
    assert.equal(count(sqlite, "yu_character_ai_drafts"), 0);
  });
}

test("suspensiones vencidas o revocadas no bloquean", async () => {
  const { sqlite, env } = setup();
  ban(sqlite, "weilis", NOW - 10);
  ban(sqlite, "owner", null, NOW - 10);
  await run(env);
  assert.equal(count(sqlite), 1);
});

for (const column of ["autonomous_enabled", "ai_enabled"]) {
  test(`pausa (${column}) durante la generación: no publica`, async () => {
    const { sqlite, env } = setup({ during: db => db.exec(`UPDATE yu_character_ai_settings SET ${column} = 0`) });
    await run(env);
    assert.equal(count(sqlite), 0);
    assert.equal(count(sqlite, "yu_character_ai_drafts"), 0);
  });
}

// La pausa llega después de la última lectura previa, justo antes de escribir.
test("pausa justo antes de la transacción: no publica", async () => {
  const { sqlite, env } = setup();
  const batch = env.PARATI_DB.batch;
  env.PARATI_DB.batch = list => {
    sqlite.exec("UPDATE yu_character_ai_settings SET autonomous_enabled = 0");
    return batch(list);
  };
  await run(env);
  assert.equal(count(sqlite), 0);
});

test("publicación manual durante la generación: respeta las 24 h", async () => {
  const { sqlite, env } = setup({ during: db => addPosts(db, 1, Math.floor(Date.now() / 1000)) });
  await run(env);
  assert.equal(count(sqlite), 1);
  assert.equal(count(sqlite, "yu_character_ai_drafts"), 0);
});

test("dos ejecuciones solapadas, incluso con el lease vencido: una sola publicación", async () => {
  let nested = false;
  const { sqlite, env, calls } = setup({ during: async (db, env) => {
    if (nested) return;
    nested = true;
    db.exec("UPDATE yu_character_ai_scheduler_lock SET lease_until = 0");
    await run(env);
  } });
  await run(env);
  assert.equal(calls.length, 2);
  assert.equal(count(sqlite), 1);
  assert.equal(count(sqlite, "yu_character_ai_drafts"), 1);
});

test("límite exacto de 24 h", async () => {
  const at = (NOW + 10) * 1000;
  const early = setup();
  addPosts(early.sqlite, 1, NOW + 10 - 86399);
  await run(early.env, at);
  assert.equal(count(early.sqlite), 1);
  const due = setup();
  addPosts(due.sqlite, 1, NOW + 10 - 86400);
  await run(due.env, at);
  assert.equal(count(due.sqlite), 2);
});

test("con 499 publicaciones llega a 500; con 500 no genera", async () => {
  const under = setup();
  addPosts(under.sqlite, 499, NOW - 200000);
  await run(under.env);
  assert.equal(count(under.sqlite), 500);
  const full = setup();
  addPosts(full.sqlite, 500, NOW - 200000);
  await run(full.env);
  assert.equal(full.calls.length, 0);
  assert.equal(count(full.sqlite), 500);
});

test("se alcanza 500 durante la generación: no publica la 501", async () => {
  const { sqlite, env } = setup({ during: db => addPosts(db, 1, NOW - 100000) });
  addPosts(sqlite, 499, NOW - 200000);
  await run(env);
  assert.equal(count(sqlite), 500);
});

test("autonomía desactivada por defecto", async () => {
  const { sqlite, env, calls } = setup();
  sqlite.exec("DELETE FROM yu_character_ai_settings; INSERT INTO yu_character_ai_settings (character_user_id, updated_at) VALUES ('weilis', 1)");
  await run(env);
  assert.equal(calls.length, 0);
});

test("respuesta cortada o vacía: no publica", async () => {
  for (const options of [{ finish: "length" }, { content: null }]) {
    const { sqlite, env } = setup(options);
    await run(env);
    assert.equal(count(sqlite), 0);
  }
});
