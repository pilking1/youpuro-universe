import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { onRequestPost } from "../functions/api/admin/characters/ai.js";
import { sha256Hex } from "../functions/api/_account.js";

const TOKEN = "a".repeat(64);
const NOW = Math.floor(Date.now() / 1000);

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
    batch: async statements => {
      sqlite.exec("BEGIN");
      try {
        const results = statements.map(statement => statement.runSync());
        sqlite.exec("COMMIT");
        return results;
      } catch (error) {
        sqlite.exec("ROLLBACK");
        throw error;
      }
    }
  };
}

async function setup(aiResult = null) {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE yu_accounts (
      id TEXT PRIMARY KEY, username TEXT NOT NULL COLLATE NOCASE,
      username_normalized TEXT NOT NULL, managed_by TEXT, avatar_url TEXT
    );
    CREATE TABLE yu_sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE yu_account_roles (user_id TEXT PRIMARY KEY, role TEXT NOT NULL);
    CREATE TABLE yu_account_bans (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, reason TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER, revoked_at INTEGER);
    CREATE TABLE reserved_names (name TEXT NOT NULL, normalized TEXT NOT NULL, kind TEXT NOT NULL);
    CREATE TABLE yu_character_ai_settings (
      character_user_id TEXT PRIMARY KEY, ai_enabled INTEGER NOT NULL, autonomous_enabled INTEGER NOT NULL,
      daily_generation_limit INTEGER NOT NULL, updated_at INTEGER NOT NULL, updated_by TEXT
    );
    CREATE TABLE yu_character_ai_daily_usage (
      character_user_id TEXT NOT NULL, usage_day TEXT NOT NULL, generation_count INTEGER NOT NULL, updated_at INTEGER NOT NULL,
      PRIMARY KEY (character_user_id, usage_day)
    );
    CREATE TABLE yu_character_ai_examples (id TEXT PRIMARY KEY, character_user_id TEXT NOT NULL, category TEXT NOT NULL, body TEXT NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE yu_profile_posts (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, body TEXT NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE yu_character_ai_drafts (
      id TEXT PRIMARY KEY, character_user_id TEXT NOT NULL, body TEXT NOT NULL, status TEXT NOT NULL,
      created_at INTEGER NOT NULL, reviewed_at INTEGER, reviewed_by TEXT, published_post_id TEXT
    );
  `);
  sqlite.exec(`
    INSERT INTO yu_accounts (id, username, username_normalized, managed_by) VALUES ('owner', 'YouPuro', 'youpuro', NULL);
    INSERT INTO yu_accounts (id, username, username_normalized, managed_by) VALUES ('weilis', 'Weilis', 'weilis', 'owner');
    INSERT INTO yu_account_roles (user_id, role) VALUES ('owner', 'owner');
    INSERT INTO reserved_names (name, normalized, kind) VALUES ('Weilis', 'weilis', 'personaje');
    INSERT INTO yu_character_ai_settings VALUES ('weilis', 1, 0, 10, ?, 'owner');
  `.replace("?", String(NOW)));
  sqlite.prepare("INSERT INTO yu_sessions VALUES (?, 'owner', ?, ?)").run(await sha256Hex(TOKEN), NOW + 3600, NOW);

  const calls = [];
  const env = {
    PARATI_DB: d1(sqlite),
    AI: {
      run: async (model, input) => {
        calls.push({ model, input });
        return aiResult;
      }
    }
  };
  return { sqlite, env, calls };
}

async function invoke(env, body = { action: "generate_draft" }) {
  const request = new Request("https://example.test/api/admin/characters/ai", {
    method: "POST",
    headers: {
      Origin: "https://example.test",
      Cookie: `yu_session=${TOKEN}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(body)
  });
  return onRequestPost({ request, env });
}

async function payload(response) {
  return response.json();
}

function addDraft(sqlite, id = "draft-1", status = "pending") {
  sqlite.prepare("INSERT INTO yu_character_ai_drafts (id, character_user_id, body, status, created_at) VALUES (?, 'weilis', ?, ?, ?)")
    .run(id, "Borrador manual de Weilis", status, NOW);
}

function addPosts(sqlite, count) {
  const insert = sqlite.prepare("INSERT INTO yu_profile_posts (id, user_id, body, created_at) VALUES (?, 'weilis', ?, ?)");
  for (let index = 0; index < count; index++) insert.run(`post-${index}`, `Publicación anterior ${index}`, NOW - 100000 - index);
}

function ban(sqlite, userId) {
  sqlite.prepare("INSERT INTO yu_account_bans (user_id, reason, created_at, expires_at, revoked_at) VALUES (?, 'test', ?, NULL, NULL)")
    .run(userId, NOW);
}

test("generate_draft lee choices[0].message.content y configura Gemma sin razonamiento", async () => {
  const { sqlite, env, calls } = await setup({
    choices: [{ message: { content: "Publicación de prueba desde Guenepó City" }, finish_reason: "stop" }]
  });
  const response = await invoke(env);
  const body = await payload(response);

  assert.equal(response.status, 201);
  assert.equal(body.draft.body, "Publicación de prueba desde Guenepó City");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].model, "@cf/google/gemma-4-26b-a4b-it");
  assert.equal(calls[0].input.max_completion_tokens, 220);
  assert.equal(calls[0].input.max_tokens, undefined);
  assert.deepEqual(calls[0].input.chat_template_kwargs, { enable_thinking: false });
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM yu_character_ai_drafts").get().n, 1);
});

for (const [name, aiResult] of [
  ["contenido nulo", { choices: [{ message: { content: null }, finish_reason: "stop" }] }],
  ["choices ausente", {}]
]) {
  test(`generate_draft rechaza respuesta vacía (${name})`, async () => {
    const { sqlite, env } = await setup(aiResult);
    const response = await invoke(env);
    const body = await payload(response);
    assert.equal(response.status, 502);
    assert.equal(body.code, "ai_empty_response");
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM yu_character_ai_drafts").get().n, 0);
  });
}

test("generate_draft rechaza una respuesta truncada por el límite", async () => {
  const { sqlite, env } = await setup({
    choices: [{ message: { content: "Texto incompleto" }, finish_reason: "length" }]
  });
  const response = await invoke(env);
  const body = await payload(response);
  assert.equal(response.status, 502);
  assert.equal(body.code, "ai_empty_response");
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM yu_character_ai_drafts").get().n, 0);
});

test("review_draft publica un borrador válido", async () => {
  const { sqlite, env } = await setup();
  addDraft(sqlite);
  const response = await invoke(env, { action: "review_draft", id: "draft-1", decision: "publish" });
  const body = await payload(response);
  assert.equal(response.status, 201);
  assert.equal(body.status, "published");
  assert.equal(sqlite.prepare("SELECT status FROM yu_character_ai_drafts WHERE id = 'draft-1'").get().status, "published");
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM yu_profile_posts").get().n, 1);
});

for (const [name, userId, expectedStatus] of [
  ["Weilis suspendida", "weilis", 409],
  ["Weilis baneada", "weilis", 409],
  ["YouPuro suspendido", "owner", 403],
  ["YouPuro baneado", "owner", 403]
]) {
  test(`review_draft rechaza publicación si ${name}`, async () => {
    const { sqlite, env } = await setup();
    addDraft(sqlite);
    ban(sqlite, userId);
    const response = await invoke(env, { action: "review_draft", id: "draft-1", decision: "publish" });
    assert.equal(response.status, expectedStatus);
    assert.equal(sqlite.prepare("SELECT status FROM yu_character_ai_drafts WHERE id = 'draft-1'").get().status, "pending");
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM yu_profile_posts").get().n, 0);
  });
}

test("review_draft rechaza un perfil con 500 publicaciones", async () => {
  const { sqlite, env } = await setup();
  addDraft(sqlite);
  addPosts(sqlite, 500);
  const response = await invoke(env, { action: "review_draft", id: "draft-1", decision: "publish" });
  assert.equal(response.status, 409);
  assert.equal(sqlite.prepare("SELECT status FROM yu_character_ai_drafts WHERE id = 'draft-1'").get().status, "pending");
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM yu_profile_posts").get().n, 500);
});

test("review_draft acepta un perfil con 499 publicaciones y llega a 500", async () => {
  const { sqlite, env } = await setup();
  addDraft(sqlite);
  addPosts(sqlite, 499);
  const response = await invoke(env, { action: "review_draft", id: "draft-1", decision: "publish" });
  assert.equal(response.status, 201);
  assert.equal(sqlite.prepare("SELECT status FROM yu_character_ai_drafts WHERE id = 'draft-1'").get().status, "published");
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM yu_profile_posts").get().n, 500);
});

test("review_draft concurrente no supera las 500 publicaciones", async () => {
  const { sqlite, env } = await setup();
  addDraft(sqlite);
  addPosts(sqlite, 499);
  const responses = await Promise.all([
    invoke(env, { action: "review_draft", id: "draft-1", decision: "publish" }),
    invoke(env, { action: "review_draft", id: "draft-1", decision: "publish" })
  ]);
  const statuses = responses.map(response => response.status).sort((a, b) => a - b);
  assert.equal(statuses[0], 201);
  assert.ok([404, 409].includes(statuses[1]));
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM yu_profile_posts").get().n, 500);
});

test("review_draft con decisión reject nunca marca el borrador como publicado", async () => {
  const { sqlite, env } = await setup();
  addDraft(sqlite);
  const response = await invoke(env, { action: "review_draft", id: "draft-1", decision: "reject" });
  assert.equal(response.status, 200);
  assert.equal((await payload(response)).status, "rejected");
  const draft = sqlite.prepare("SELECT status, published_post_id FROM yu_character_ai_drafts WHERE id = 'draft-1'").get();
  assert.equal(draft.status, "rejected");
  assert.equal(draft.published_post_id, null);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM yu_profile_posts").get().n, 0);
});
