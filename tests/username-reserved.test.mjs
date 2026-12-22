import test from "node:test";
import assert from "node:assert/strict";
import { usernameKeys, isReservedUsername } from "../functions/api/_account.js";

test("canonical username key maps digit one to i", () => {
  assert.equal(usernameKeys("Wei1is").canonical, "weiiis");
  assert.equal(usernameKeys("F1exp3jo").canonical, "fiexpejo");
  assert.equal(usernameKeys("PolloF1ex").canonical, "pollofiex");
});

test("alternate username key maps digit one to l", () => {
  assert.equal(usernameKeys("Wei1is").alternate, "weilis");
  assert.equal(usernameKeys("F1exp3jo").alternate, "flexpejo");
  assert.equal(usernameKeys("PolloF1ex").alternate, "polloflex");
});

test("reserved-name lookup rejects both interpretations of digit one", async () => {
  const reserved = new Set(["weilis", "flexpejo", "polloflex"]);
  const db = {
    prepare(sql) {
      return {
        bind(...values) {
          assert.match(sql, /normalized IN \(\?, \?\)/);
          return {
            async first() {
              return values.some(value => reserved.has(value)) ? { reservado: 1 } : null;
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
