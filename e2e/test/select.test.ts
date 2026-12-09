/** Tests for the pass flow selection in select.ts (blocker 29): `pnpm --filter @sm/e2e test:unit`. */
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { selectFlows } from "../runner/select.ts";

const FILES = readdirSync(fileURLToPath(new URL("../flows", import.meta.url))).sort();
const PREFIXES = ["roster-010-", "sched-011-"];

for (const p of PREFIXES) {
  test(`--only ${p} selects every ${p} flow on the iPhone 15 and the SE`, () => {
    const all = FILES.filter((f) => f.startsWith(p));
    assert.ok(all.length > 0, `no ${p} flows on disk`);
    assert.deepEqual(selectFlows("main", FILES, { only: [p] }), all);
    assert.deepEqual(selectFlows("se", FILES, { only: [p] }), all);
  });
}

test("the default core set does not run the pending prefixes", () => {
  for (const kind of ["main", "se"] as const) {
    for (const all of [false, true]) {
      const sel = selectFlows(kind, FILES, { all });
      assert.ok(sel.length > 0);
      assert.ok(!sel.some((f) => /^(roster-|sched-)/.test(f)), `${kind} all=${all}`);
    }
  }
});

test("chat-012-a11y stays out of the main passes and in the a11y passes", () => {
  assert.ok(!selectFlows("main", FILES).includes("chat-012-a11y.yaml"));
  assert.ok(!selectFlows("main", FILES, { only: ["chat-012-"] }).includes("chat-012-a11y.yaml"));
  assert.ok(selectFlows("a11y", FILES).includes("chat-012-a11y.yaml"));
});

test("pending flows never reach the a11y or iPad passes", () => {
  assert.deepEqual(selectFlows("a11y", FILES, { only: ["roster-010-"] }), []);
  assert.deepEqual(selectFlows("ipad", FILES, { only: ["sched-011-"] }), []);
});

test("the core set: main runs the pre-blocker-29 flows plus the office- and reg- flows (blockers 21, 25; 2026-12-08)", () => {
  const old = /^(us\d|edge|nav|admin-|coach-|chat-012-(?!a11y))/;
  const expected = FILES.filter(
    (f) =>
      f.endsWith(".yaml") &&
      !f.startsWith("_") &&
      (old.test(f) || f.startsWith("office-") || f.startsWith("reg-")),
  );
  assert.deepEqual(selectFlows("main", FILES), expected);
  assert.ok(expected.includes("office-007-us2-readonly.yaml"));
  assert.ok(selectFlows("se", FILES, { all: true }).includes("office-007-us2-readonly.yaml"));
  assert.ok(expected.includes("reg-009-us1-open-register.yaml"));
});
