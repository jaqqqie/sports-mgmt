/** Review: the reverse import graph (imports.ts) on a temp tree, and its use by select(). */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { buildImporters } from "../../selection/imports.ts";
import { select } from "../../selection/select.ts";

const TREE: Record<string, string> = {
  "packages/pk/package.json": '{"name":"@sm/pk","main":"./src/index.ts"}',
  "packages/pk/src/index.ts": 'export * from "./thing.js";\n',
  "packages/pk/src/thing.ts": "export const t = 1;\n",
  "apps/mobile/src/features/a/Foo.tsx":
    'import { x } from "../b/index";\nimport t from "@/features/b/Bar";\n',
  "apps/mobile/src/features/b/index.ts": "export {};\n",
  "apps/mobile/src/features/b/Bar.tsx": 'const m = import("@sm/pk");\n',
  "apps/api/src/routes/r.ts":
    'import {\n  a,\n  b,\n} from "../db/queries/q.ts";\nconst z = require("../db/queries/q");\nimport "@sm/pk/thing";\n',
  "apps/api/src/db/queries/q.ts": "export const a = 1;\n",
};

function tree(): string {
  const d = mkdtempSync(join(tmpdir(), "sel-imp-"));
  for (const [f, body] of Object.entries(TREE)) {
    mkdirSync(dirname(join(d, f)), { recursive: true });
    writeFileSync(join(d, f), body);
  }
  return d;
}

test("imports: relative (index and .ts/.js), @/, @sm/ (main and subpath), import(), require() and multi-line imports resolve", () => {
  const d = tree();
  try {
    const imp = buildImporters(d, Object.keys(TREE));
    assert.deepEqual(imp["apps/mobile/src/features/b/index.ts"], [
      "apps/mobile/src/features/a/Foo.tsx",
    ]);
    assert.deepEqual(imp["apps/mobile/src/features/b/Bar.tsx"], [
      "apps/mobile/src/features/a/Foo.tsx",
    ]);
    assert.deepEqual(imp["apps/api/src/db/queries/q.ts"], ["apps/api/src/routes/r.ts"]);
    assert.deepEqual(imp["packages/pk/src/index.ts"], ["apps/mobile/src/features/b/Bar.tsx"]);
    assert.deepEqual(imp["packages/pk/src/thing.ts"], [
      "packages/pk/src/index.ts",
      "apps/api/src/routes/r.ts",
    ]);
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

const FLOWS = [
  { name: "us1-01-signin-code", tags: ["auth"], runs: [] },
  { name: "us2-03-accept-confirm", tags: ["guardian-invites"], runs: [] },
  { name: "admin-us2-02-accept-confirm", tags: ["admin"], runs: [] },
  { name: "sched-1", tags: ["schedules"], runs: [] },
  { name: "season-1", tags: ["seasons"], runs: [] },
  { name: "chat-1", tags: ["chat"], runs: [] },
];
const SEASONS = "apps/api/src/db/queries/seasons.ts";
const SCHED = "apps/api/src/routes/schedules.ts";
const CHAT = "apps/api/src/routes/chat.ts";
const run = (importers: Record<string, string[]>, changed = [SEASONS]) =>
  select({ changed, flows: FLOWS, libs: [], plansHunks: [], importers });

test("imports: a module's importers add their areas, transitively, and the report says why", () => {
  const r = run({ [SEASONS]: [SCHED], [SCHED]: [CHAT] });
  assert.ok(
    r.flows.includes("sched-1") && r.flows.includes("chat-1") && r.flows.includes("season-1"),
  );
  assert.match(r.report, /seasons\s+<- apps\/api\/src\/db\/queries\/seasons\.ts/);
  assert.match(r.report, /schedules\s+<- \(imported by\) apps\/api\/src\/routes\/schedules\.ts/);
});

test("imports: without importers nothing expands", () => {
  assert.ok(
    !select({ changed: [SEASONS], flows: FLOWS, libs: [], plansHunks: [] }).flows.includes(
      "sched-1",
    ),
  );
});

test("imports: a shared importer stops the walk and doesn't make the change shared", () => {
  const r = run({ [SEASONS]: ["apps/api/src/app.ts"], "apps/api/src/app.ts": [SCHED] });
  assert.equal(r.mode, "selected");
  assert.ok(!r.flows.includes("sched-1"));
});

test("imports: test and unmapped importers are ignored", () => {
  const r = run({ [SEASONS]: ["apps/api/test/unit/x.test.ts", "apps/api/src/zzz.ts"] });
  assert.equal(r.mode, "selected");
  assert.deepEqual(
    r.flows.filter((f) => f === "sched-1"),
    [],
  );
});
