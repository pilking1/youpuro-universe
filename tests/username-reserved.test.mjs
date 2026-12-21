import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizeUsernameKey,
  normalizeUsernameKeyCandidates,
  isReservedUsername
} from "../functions/api/_account.js";

test("canonical username key continues to map 1 to i", () => {
  assert.equal(normalizeUsernameKey("Wei1is"), "weiiis");
  assert.equal(normalizeUsernameKey("F1exp3jo"), "fiexpejo");
  assert.equal(normalizeUsernameKey("PolloF1ex"), "pollofiex");
});

test("reserved-name lookup checks both i and l interpretations", () => {
  assert.deepEqual(normalizeUsernameKeyCandidates("Wei1is"), ["weiiis", "weilis"]);
  assert.deepEqual(normalizeUsernameKeyCandidates("F1exp3jo"), ["fiexpejo", "flexpejo"]);
  assert.deepEqual(normalizeUsernameKeyCandidates("PolloF1ex"), ["pollofiex", "polloflex"]);
});

test("reserved-name lookup queries both normalized candidates", async () => {
  const calls = [];
  const db = {
    prepare(sql) {
      calls.push({ sql });
      return {
        bind(...values) {
          calls.at(-1).values = values;
          return {
            async first() {
              return values.includes("weilis") ? { reserved: 1 } : null;
            }
          };
        }
      };
    }
  };

  assert.equal(await isReservedUsername(db, "Wei1is"), true);
  assert.match(calls[0].sql, /normalized IN \(\?, \?\)/);
  assert.deepEqual(calls[0].values, ["weiiis", "weilis"]);
  assert.equal(await isReservedUsername(db, "W3ilis"), false);
});
