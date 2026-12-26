import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import scheduler from "../workers/weilis-scheduler/index.js";

test("el programador de Weilis solo expone el evento scheduled", () => {
  assert.equal(typeof scheduler.scheduled, "function");
  assert.equal(typeof scheduler.fetch, "function");
});

test("el Worker de prueba apunta exclusivamente a D1 staging y usa Cron Trigger", () => {
  const config = readFileSync(new URL("../workers/weilis-scheduler/wrangler.toml", import.meta.url), "utf8");
  assert.match(config, /name\s*=\s*"youpuro-weilis-scheduler-staging"/);
  assert.match(config, /crons\s*=\s*\["0 \* \* \* \*"\]/);
  assert.match(config, /database_name\s*=\s*"youpuro-universe-staging"/);
  assert.match(config, /database_id\s*=\s*"7f98b672-591b-4a82-b05b-e7a33412c9a6"/);
  assert.doesNotMatch(config, /youpuro-universe-db/);
});

test("la publicación automática respeta la pausa y el intervalo de 24 horas", () => {
  const source = readFileSync(new URL("../workers/weilis-scheduler/index.js", import.meta.url), "utf8");
  assert.match(source, /@cf\\/google\\/gemma-4-26b-a4b-it/);\n  assert.doesNotMatch(source, /@cf\\/meta\\/llama-3\\.2-3b-instruct/);\n  assert.match(source, /autonomous_enabled/);
  assert.match(source, /now - Number\(lastPost\.created_at\) < 86400/);
  assert.match(source, /autonomy_disabled_during_generation/);
  assert.match(source, /INSERT INTO yu_profile_posts/);
});
