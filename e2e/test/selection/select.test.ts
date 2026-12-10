/**
 * FR-003..FR-006 (C3, D7): the pure `select(input)` in e2e/selection/select.ts.
 * Assumed shapes (see the report): flow and lib names are base names without `.yaml`; lib names carry `_lib/`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { firstPassOf } from "../../runner/select.ts";
import { select } from "../../selection/select.ts";

interface Input {
  changed: string[];
  flows: { name: string; tags: string[]; runs: string[] }[];
  libs: { name: string; runs: string[] }[];
  plansHunks: { file: string; keys: string[] }[];
}

const F = (name: string, tags: string[], runs: string[] = []) => ({ name, tags, runs });
const FLOWS = [
  F("us1-01-signin-code", ["auth"], ["_lib/enter-code"]),
  F("us1-05-add-child", ["kids"], ["_lib/outer"]),
  F("us2-03-accept-confirm", ["guardian-invites"]),
  F("admin-us2-02-accept-confirm", ["admin", "admin-mfa"]),
  F("admin-us2-01-invite", ["admin"]),
  F("admin-seasons-us1-01-create-empty", ["seasons"]),
  F("admin-seasons-nav-01-wizard", ["seasons", "navigation"]),
  F("a11y-03-seasons-tour", ["a11y", "seasons"]),
  F("nav-03-child-back-to-kids", ["navigation", "kids"]),
  F("chat-012-us1-send", ["chat"]),
  F("chat-012-a11y", ["a11y", "chat"]),
  F("sched-011-us1-create", ["schedules"]),
  F("ipad-01-smoke", ["a11y"]),
];
const LIBS = [
  { name: "_lib/enter-code", runs: [] as string[] },
  { name: "_lib/outer", runs: ["_lib/inner"] },
  { name: "_lib/inner", runs: ["_lib/leaf"] },
  { name: "_lib/leaf", runs: [] as string[] },
  { name: "_lib/unused", runs: [] as string[] },
];
const CORE = ["us1-01-signin-code", "us2-03-accept-confirm", "admin-us2-02-accept-confirm"];

const run = (changed: string[], plansHunks: Input["plansHunks"] = []) =>
  select({ changed, flows: FLOWS, libs: LIBS, plansHunks } satisfies Input);
const sorted = (a: string[]) => [...a].sort();

test("FR-003 one area: that area's flows plus CORE, mode selected", () => {
  const r = run(["apps/mobile/src/features/children/ChildCard.tsx"]);
  assert.equal(r.mode, "selected");
  assert.deepEqual(
    sorted(r.flows),
    sorted([...CORE, "us1-05-add-child", "nav-03-child-back-to-kids"]),
  );
});

test("FR-004 a seasons-only change selects the seasons-tagged flows, not admin-tagged ones (tag rule)", () => {
  const r = run(["apps/mobile/src/features/seasons/SeasonForm.tsx"]);
  assert.equal(r.mode, "selected");
  for (const f of [
    "admin-seasons-us1-01-create-empty",
    "admin-seasons-nav-01-wizard",
    "a11y-03-seasons-tour",
    ...CORE,
  ])
    assert.ok(r.flows.includes(f), f);
  assert.ok(!r.flows.includes("admin-us2-01-invite"));
  assert.ok(!r.flows.includes("chat-012-us1-send"));
});

test("FR-003 the flow's pass is firstPassOf, and E2E_PASSES is the distinct set of those passes", () => {
  const r = run(["apps/mobile/src/features/seasons/SeasonForm.tsx"]);
  for (const x of r.runs) assert.equal(x.pass, firstPassOf(x.flow), x.flow);
  assert.equal(
    r.runs.find((x: { flow: string }) => x.flow === "a11y-03-seasons-tour")?.pass,
    "dark-iphone15",
  );
  assert.deepEqual(r.passes, ["light-iphone15", "dark-iphone15"]);
});

test("FR-003 E2E_PASSES is only light-iphone15 when no a11y tour is chosen, and ipad when its flow is", () => {
  assert.deepEqual(run(["apps/mobile/src/features/children/ChildCard.tsx"]).passes, [
    "light-iphone15",
  ]);
  const r = run(["e2e/flows/ipad-01-smoke.yaml"]);
  assert.deepEqual(r.passes, ["ipad"]);
  assert.ok(r.flows.includes("ipad-01-smoke"));
});

test("FR-003 a shared file: mode shared, no flow names, light and dark iPhone 15", () => {
  const r = run(["apps/mobile/src/ui/Button.tsx", "docs/x.md"]);
  assert.equal(r.mode, "shared");
  assert.deepEqual(r.flows, []);
  assert.deepEqual(r.passes, ["light-iphone15", "dark-iphone15"]);
  assert.match(r.report, /shared code changed \(apps\/mobile\/src\/ui\/Button\.tsx\)/);
});

test("FR-003 docs and tests only: mode none, nothing to run", () => {
  const r = run(["docs/x.md", "apps/api/test/a.test.ts", "e2e/selection/areas.ts"]);
  assert.equal(r.mode, "none");
  assert.deepEqual(r.flows, []);
  assert.deepEqual(r.passes, []);
  assert.match(r.report, /no phone tests/);
});

test("FR-003 no changed files at all is mode none", () => {
  assert.equal(run([]).mode, "none");
});

test("FR-005 a changed flow file is selected whatever its tags", () => {
  const r = run(["e2e/flows/admin-us2-01-invite.yaml", "docs/x.md"]);
  assert.equal(r.mode, "selected");
  assert.ok(r.flows.includes("admin-us2-01-invite"));
  assert.ok(!r.flows.includes("chat-012-us1-send"));
});

test("FR-005 a changed _lib file selects every flow that runFlows it, directly or through other _lib files", () => {
  assert.ok(run(["e2e/flows/_lib/enter-code.yaml"]).flows.includes("us1-01-signin-code"));
  const r = run(["e2e/flows/_lib/leaf.yaml"]); // us1-05 -> outer -> inner -> leaf
  assert.ok(r.flows.includes("us1-05-add-child"));
  assert.ok(!r.flows.includes("us2-03-accept-confirm"));
  assert.ok(!run(["e2e/flows/_lib/unused.yaml"]).flows.includes("us1-05-add-child"));
});

test("FR-005 a plans hunk with a quoted flow key selects that flow", () => {
  const r = run(
    ["e2e/runner/plans-011.ts"],
    [{ file: "e2e/runner/plans-011.ts", keys: ["sched-011-us1-create"] }],
  );
  assert.equal(r.mode, "selected");
  assert.ok(r.flows.includes("sched-011-us1-create"));
  assert.ok(!r.flows.includes("chat-012-us1-send"));
});

test("FR-005 a plans hunk with no flow key (a helper) falls back to shared", () => {
  const r = run(["e2e/runner/plans-011.ts"], [{ file: "e2e/runner/plans-011.ts", keys: [] }]);
  assert.equal(r.mode, "shared");
  assert.deepEqual(r.flows, []);
});

test("FR-006 the report names each touched area with its files, and the core flows", () => {
  const r = run(["apps/mobile/src/features/children/ChildCard.tsx"]);
  assert.match(r.report, /kids/);
  assert.match(r.report, /features\/children\/ChildCard\.tsx/);
  assert.match(r.report, /core/);
});

test("FR-006 a file-only-in-an-area change keeps the other areas out", () => {
  const r = run(["apps/api/src/routes/chat.ts"]);
  assert.ok(r.flows.includes("chat-012-us1-send"));
  assert.ok(r.flows.includes("chat-012-a11y"));
  assert.ok(!r.flows.includes("sched-011-us1-create"));
});
