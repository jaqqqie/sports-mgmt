/** FR-005 (D5): which flow a plans hunk selects, from the quoted key or the plan entry it sits inside. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { plansHunks } from "../../selection/plans.ts";

const FILE = "e2e/runner/plans-011.ts";
// 1-based lines of the fixture file below
const LINES = [
  'import { x } from "./plans.ts";', // 1
  "", // 2
  "function helper() {", // 3
  "  return 1;", // 4
  "}", // 5
  "", // 6
  "export const PLANS: Record<string, Plan> = {", // 7
  "  // first plan", // 8
  '  "sched-a": {', // 9
  "    seed: async (c) => {", // 10
  "      await go(c);", // 11
  "    },", // 12
  "  },", // 13
  '  "sched-b": {', // 14
  "    seed: async (c) => {", // 15
  "      await other(c);", // 16
  "    },", // 17
  "  },", // 18
  "};", // 19
];
const names = new Set(["sched-a", "sched-b"]);
const src = { newLines: () => LINES, oldLines: () => LINES };
const diff = (...hunks: string[]) =>
  `diff --git a/${FILE} b/${FILE}\n--- a/${FILE}\n+++ b/${FILE}\n${hunks.join("\n")}\n`;

test("FR-005 a hunk with a quoted flow key selects that flow", () => {
  const d = diff('@@ -9,1 +9,1 @@\n-  "sched-b": {\n+  "sched-b": {');
  assert.deepEqual(plansHunks(d, names, src), [{ file: FILE, keys: ["sched-b"] }]);
});

test("FR-005 a hunk deep in a plan body selects that plan's flow", () => {
  assert.deepEqual(plansHunks(diff("@@ -16,1 +16,1 @@\n-x\n+y"), names, src)[0]?.keys, ["sched-b"]);
  assert.deepEqual(plansHunks(diff("@@ -11,1 +11,2 @@\n-x\n+y\n+z"), names, src)[0]?.keys, [
    "sched-a",
  ]);
});

test("FR-005 a hunk in a helper above every entry, in the imports or on the registry close is shared (no keys)", () => {
  for (const at of [1, 4, 7, 19])
    assert.deepEqual(
      plansHunks(diff(`@@ -${at},1 +${at},1 @@\n-x\n+y`), names, src)[0]?.keys,
      [],
      `line ${at}`,
    );
});

test("FR-005 a deletion-only hunk reads the old file and selects the plan it was in", () => {
  const old = { newLines: () => undefined, oldLines: () => LINES };
  assert.deepEqual(
    plansHunks(diff("@@ -16,1 +15,0 @@\n-      await other(c);"), names, old)[0]?.keys,
    ["sched-b"],
  );
});

test("FR-005 a comment block above an entry belongs to that entry", () => {
  assert.deepEqual(plansHunks(diff("@@ -8,1 +8,1 @@\n-// a\n+// b"), names, src)[0]?.keys, [
    "sched-a",
  ]);
});

test("FR-005 an unreadable file leaves the hunk without keys (shared)", () => {
  const none = { newLines: () => undefined, oldLines: () => undefined };
  assert.deepEqual(plansHunks(diff("@@ -16,1 +16,1 @@\n-x\n+y"), names, none)[0]?.keys, []);
});
