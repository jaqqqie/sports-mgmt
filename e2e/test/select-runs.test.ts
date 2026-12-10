/** FR-005/FR-006 (C4): `selectRuns`, `firstPassOf` and `ALL_PASSES` from runner/select.ts (never import run.ts). */
import assert from "node:assert/strict";
import { test } from "node:test";
import { ALL_PASSES, firstPassOf, selectRuns } from "../runner/select.ts";

const FILES = [
  "us1-01-signin-code.yaml",
  "us1-01-signin-code-extra.yaml",
  "us1-05-add-child.yaml",
  "admin-seasons-us1-01-create-empty.yaml",
  "a11y-03-seasons-tour.yaml",
  "ipad-01-smoke.yaml",
  "zzz-99-new.yaml",
  "_lib/enter-code.yaml",
];
const ids = (r: { pass: string }[]) => r.map((x) => x.pass);
const at = (r: { pass: string; flows: string[] }[], pass: string) =>
  r.find((x) => x.pass === pass)?.flows;

test("FR-005 ALL_PASSES lists the five passes in order with their kinds", () => {
  assert.deepEqual(
    ALL_PASSES.map((p) => [p.id, p.kind]),
    [
      ["light-iphone15", "main"],
      ["light-se", "se"],
      ["dark-iphone15", "a11y"],
      ["xxxl-se", "a11y"],
      ["ipad", "ipad"],
    ],
  );
});

test("FR-005 E2E_FLOWS names are exact base names: a longer name with the same start does not run", () => {
  const r = selectRuns(FILES, ALL_PASSES, { flows: ["us1-01-signin-code"] });
  assert.deepEqual(at(r, "light-iphone15"), ["us1-01-signin-code.yaml"]);
  assert.deepEqual(at(r, "light-se"), ["us1-01-signin-code.yaml"]); // SE smoke flow
});

test("FR-005 passes with no matching flow are skipped, not returned empty", () => {
  const r = selectRuns(FILES, ALL_PASSES, { flows: ["admin-seasons-us1-01-create-empty"] });
  assert.deepEqual(ids(r), ["light-iphone15"]);
  assert.ok(r.every((x) => x.flows.length > 0));
});

test("FR-005 an a11y tour runs on both a11y passes and not on the main ones", () => {
  const r = selectRuns(FILES, ALL_PASSES, { flows: ["a11y-03-seasons-tour"] });
  assert.deepEqual(ids(r), ["dark-iphone15", "xxxl-se"]);
});

test("FR-005 the passes filter keeps only the named passes", () => {
  const r = selectRuns(FILES, ALL_PASSES, {
    flows: ["us1-01-signin-code", "a11y-03-seasons-tour"],
    passes: ["dark-iphone15"],
  });
  assert.deepEqual(r, [{ pass: "dark-iphone15", flows: ["a11y-03-seasons-tour.yaml"] }]);
});

test("FR-005 zero runs overall is an empty list (the runner exits 1 on it)", () => {
  assert.deepEqual(selectRuns(FILES, ALL_PASSES, { flows: ["no-such-flow"] }), []);
  assert.deepEqual(
    selectRuns(FILES, ALL_PASSES, { flows: ["us1-01-signin-code"], passes: ["ipad"] }),
    [],
  );
});

test("FR-005 a flow named in E2E_FLOWS runs even when it matches PENDING; unnamed, it does not", () => {
  const pending = /^zzz-/; // optional 4th parameter, default PENDING
  const named = selectRuns(FILES, ALL_PASSES, { flows: ["zzz-99-new"] }, pending);
  assert.deepEqual(at(named, "light-iphone15"), ["zzz-99-new.yaml"]);
  const other = selectRuns(FILES, ALL_PASSES, { flows: ["us1-05-add-child"] }, pending);
  assert.ok(!at(other, "light-iphone15")?.includes("zzz-99-new.yaml"));
});

test("FR-005 without E2E_FLOWS the --only words and --all behave as selectFlows does", () => {
  // admin-seasons-us1-01 is not in SE_SMOKE (us1-05-add-child is, so it runs on the SE by default).
  const only = selectRuns(FILES, ALL_PASSES, { only: ["admin-seasons-us1-01"] });
  assert.deepEqual(at(only, "light-iphone15"), ["admin-seasons-us1-01-create-empty.yaml"]);
  assert.equal(at(only, "light-se"), undefined);
  const all = selectRuns(FILES, ALL_PASSES, { only: ["admin-seasons-us1-01"], all: true });
  assert.deepEqual(at(all, "light-se"), ["admin-seasons-us1-01-create-empty.yaml"]);
});

test("FR-005 firstPassOf: main flow -> light-iphone15, a11y tours -> dark-iphone15, ipad -> ipad", () => {
  assert.equal(firstPassOf("us1-01-signin-code"), "light-iphone15");
  assert.equal(firstPassOf("admin-seasons-us1-01-create-empty"), "light-iphone15");
  assert.equal(firstPassOf("a11y-03-seasons-tour"), "dark-iphone15");
  assert.equal(firstPassOf("chat-012-a11y"), "dark-iphone15");
  assert.equal(firstPassOf("ipad-01-smoke"), "ipad");
  assert.equal(firstPassOf("ipad-01-smoke.yaml"), "ipad");
});
