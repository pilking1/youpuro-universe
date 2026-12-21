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

test("reserved-name candidates include both interpretations of digit one", () => {
  assert.deepEqual(normalizeUsernameKeyCandidates("Wei1is"), ["weiiis", "weilis"]);
  assert.deepEqual(normalizeUsernameKeyCandidates("F1exp3jo"), ["fiexpejo", "flexpejo"]);
  assert.deepEqual(normalizeUsernameKeyCandidates("PolloF1ex"), ["pollofiex", "polloflex"]);
});

test("all three reported bypasses are rejected by the shared server lookup", async () => {
  const reserved = new Set(["weilis", "flexpejo", "polloflex"]);
  const db = {
    prepare(sql) {
      return {
        bind(...values) {
          return {
            async first() {
              return values.some(value => reserved.has(value)) ? { reserved: 1 } : null;
            }
          };
        }
      };
    }
  };

  for (const username of ["Wei1is", "F1exp3jo", "PolloF1ex"]) {
    assert.equal(await isReservedUsername(db, username), true, username);
  }
});

test("lookup uses a single placeholder when both normalizations are identical", async () => {
  let sql = "";
  const db = {
    prepare(value) {
      sql = value;
      return { bind: () => ({ first: async () => ({ reserved: 1 }) }) };
    }
  };
  assert.equal(await isReservedUsername(db, "Weilis"), true);
  assert.match(sql, /normalized IN \(\?\)/);
});
