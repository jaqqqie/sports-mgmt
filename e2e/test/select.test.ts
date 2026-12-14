/** Tests for the pass flow selection in select.ts (blocker 29): `pnpm --filter @sm/e2e test:unit`. */
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { PENDING, selectFlows } from "../runner/select.ts";

const FILES = readdirSync(fileURLToPath(new URL("../flows", import.meta.url))).sort();
/** The prefixes added to the core set after blocker 29: moved in at blockers 21 and 25-27, and 015's home- and manage- journeys. */
const MOVED = /^(office-|reg-|roster-|sched-|home-|manage-)/;

test("PENDING holds only 013's fees flows (not yet passed on both phones); every other main flow is in the default main pass", () => {
  const pending = FILES.filter((f) => PENDING.test(f));
  assert.ok(pending.length > 0);
  assert.deepEqual(
    pending.filter((f) => !/^fees-013-(?!a11y)/.test(f)),
    [],
  );
});

test("the moved prefixes (blockers 21, 25, 26, 27; 015) run in the core set on the iPhone 15 and with --all on the SE", () => {
  for (const p of [
    "office-007-",
    "reg-009-",
    "roster-010-",
    "sched-011-",
    "home-015-",
    "manage-015-",
  ]) {
    const all = FILES.filter((f) => f.startsWith(p));
    assert.ok(all.length > 0, `no ${p} flows on disk`);
    const main = selectFlows("main", FILES);
    const se = selectFlows("se", FILES, { all: true });
    for (const f of all) {
      assert.ok(main.includes(f), `${f} main`);
      assert.ok(se.includes(f), `${f} se --all`);
    }
  }
});

test("chat-012-a11y stays out of the main passes and in the a11y passes", () => {
  assert.ok(!selectFlows("main", FILES).includes("chat-012-a11y.yaml"));
  assert.ok(!selectFlows("main", FILES, { only: ["chat-012-"] }).includes("chat-012-a11y.yaml"));
  assert.ok(selectFlows("a11y", FILES).includes("chat-012-a11y.yaml"));
});

test("main flows never reach the a11y or iPad passes", () => {
  assert.deepEqual(selectFlows("a11y", FILES, { only: ["sched-011-"] }), []);
  assert.deepEqual(selectFlows("ipad", FILES, { only: ["sched-011-"] }), []);
});

test("the core set: main runs the pre-blocker-29 flows plus the office-, reg-, roster- and sched- flows (blockers 21, 25–27) and 015's home- and manage- journeys", () => {
  const old = /^(us\d|edge|nav|admin-|coach-|chat-012-(?!a11y))/;
  const expected = FILES.filter(
    (f) => f.endsWith(".yaml") && !f.startsWith("_") && (old.test(f) || MOVED.test(f)),
  );
  assert.deepEqual(selectFlows("main", FILES), expected);
  assert.ok(expected.includes("office-007-us2-readonly.yaml"));
  assert.ok(selectFlows("se", FILES, { all: true }).includes("office-007-us2-readonly.yaml"));
  assert.ok(expected.includes("reg-009-us1-open-register.yaml"));
});
