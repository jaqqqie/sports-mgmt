/**
 * FR-001..FR-003, FR-005, FR-009 (spec 003b, plan D2/D3): the pure `selectInteg(input)` in e2e/selection/integ.ts.
 * Shapes: `files` are base names without `.test.ts` in input order; mode "all" has files [] (the caller runs everything).
 * Paths below were checked with `classify()` (areas.ts): rosters query/route -> rosters, schedules route -> schedules,
 * chat route/migration 72 -> chat, apps/api/src/app.ts and db/client.ts -> shared, pnpm-lock/turbo.json/packages/domain -> shared,
 * apps/mobile/src/lib/x.ts -> unmapped, packages/theme -> shared, e2e/package.json -> shared, integration helpers -> none.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { INTEG_CORE } from "../../selection/areas.ts";
import { selectInteg } from "../../selection/integ.ts";

const CORE = [
  "org-isolation",
  "league-isolation",
  "coach-isolation",
  "access-after-removal",
  "sc005-admin-gate",
  "role-as-data",
];
const F = (name: string, ...areas: string[]) => ({ name, areas });
// Input order is deliberately not alphabetical: output must keep it.
const FILES = [
  F("rosters-org", "rosters"),
  F("chat-posts", "chat"),
  F("org-isolation", "auth", "admin", "teams"),
  F("schedules-create", "schedules"),
  F("rosters-bulk", "rosters", "registration"),
  F("league-isolation", "league"),
  F("coach-isolation", "coach"),
  F("access-after-removal", "staff"),
  F("sc005-admin-gate", "admin"),
  F("role-as-data", "staff"),
  F("staff-invite", "staff"),
  F("rosters-isolation", "rosters"),
  F("kids-only", "kids"),
];
const names = (xs: string[]) => [...xs].sort();
const inOrder = (xs: string[]) => FILES.map((f) => f.name).filter((n) => xs.includes(n));

test("FR-009 INTEG_CORE is exactly the owner's six files", () => {
  assert.deepEqual(INTEG_CORE, CORE);
});

test("US1-AS1 FR-002 one area's server file: that area's files plus the core set, no others, in input order; report names file and area", () => {
  const r = selectInteg({ changed: ["apps/api/src/routes/rosters.ts"], files: FILES });
  assert.equal(r.mode, "selected");
  // rosters: rosters-org, rosters-bulk, rosters-isolation; core: the six. kids-only/chat/schedules/staff-invite excluded.
  assert.deepEqual(r.files, inOrder(["rosters-org", "rosters-bulk", "rosters-isolation", ...CORE]));
  assert.ok(!r.files.includes("staff-invite") && !r.files.includes("chat-posts"));
  assert.match(r.report, /apps\/api\/src\/routes\/rosters\.ts/);
  assert.match(r.report, /rosters/);
});

test("US1-AS1 a migration of an area selects that area (chat migration 72)", () => {
  const r = selectInteg({
    changed: ["supabase/migrations/20261207000072_72_chat_commands.sql"],
    files: FILES,
  });
  assert.equal(r.mode, "selected");
  assert.deepEqual(r.files, inOrder(["chat-posts", ...CORE]));
});

test("FR-009 a core file that also matches the changed area is listed once", () => {
  // org-isolation is tagged teams (and is core): a teams change lists it once.
  const r = selectInteg({ changed: ["apps/api/src/routes/teams.ts"], files: FILES });
  assert.equal(r.mode, "selected");
  assert.deepEqual(r.files, inOrder(CORE));
  assert.equal(r.files.filter((f) => f === "org-isolation").length, 1);
});

test("US1-AS1 edge: several areas select the union, each file once (rosters-bulk is tagged rosters and registration)", () => {
  const r = selectInteg({
    changed: ["apps/api/src/routes/rosters.ts", "apps/api/src/routes/chat.ts"],
    files: FILES,
  });
  assert.equal(r.mode, "selected");
  assert.deepEqual(
    r.files,
    inOrder(["rosters-org", "chat-posts", "rosters-bulk", "rosters-isolation", ...CORE]),
  );
  assert.equal(new Set(r.files).size, r.files.length);
});

test("US1-AS1 edge: a multi-area file runs when any one of its areas changes", () => {
  // rosters-bulk is tagged rosters+registration; org-isolation is tagged auth+admin+teams.
  const r = selectInteg({ changed: ["apps/api/src/routes/health.ts"], files: FILES }); // area auth
  assert.ok(r.files.includes("org-isolation"));
  const reg = selectInteg({
    changed: ["apps/api/src/routes/rosters.ts"],
    files: [F("only-reg", "registration"), F("both", "registration", "rosters")],
  });
  assert.deepEqual(reg.files, ["both"]);
});

test("US1-AS1 FR-009 an area with no integration files still runs the core set and says so", () => {
  // kids has a file, 'schedules' does not in this list.
  const r = selectInteg({
    changed: ["apps/api/src/routes/schedules.ts"],
    files: FILES.filter((f) => f.name !== "schedules-create"),
  });
  assert.equal(r.mode, "selected");
  assert.deepEqual(names(r.files), names(CORE));
  assert.match(r.report, /none for these areas/);
});

test("FR-009 core names absent from `files` are not invented", () => {
  const r = selectInteg({
    changed: ["apps/api/src/routes/rosters.ts"],
    files: [F("rosters-org", "rosters"), F("org-isolation", "teams")],
  });
  assert.deepEqual(r.files, ["rosters-org", "org-isolation"]);
});

test("US1-AS3 FR-002 phone code, phone tooling, shared theme and flows choose no integration files, even when they choose phone tests", () => {
  for (const p of [
    "apps/mobile/src/features/rosters/x.tsx", // rosters area on the phone
    "apps/mobile/src/lib/x.ts", // unmapped on the phone: not an integration problem
    "packages/theme/src/x.ts", // shared for phones
    "e2e/package.json", // shared for phones
    "e2e/flows/us1-01-signin-code.yaml",
  ]) {
    const r = selectInteg({ changed: [p], files: FILES });
    assert.equal(r.mode, "none", p);
    assert.deepEqual(r.files, [], p);
  }
});

test("US1-AS3 docs and specs choose none; the core set does not run in none mode (FR-009)", () => {
  for (const p of [
    "docs/adr/0012-tiered-verification.md",
    "specs/003b-integration-selection/spec.md",
    "README.md",
    "CLAUDE.md",
  ]) {
    const r = selectInteg({ changed: [p], files: FILES });
    assert.equal(r.mode, "none", p);
    assert.deepEqual(r.files, []);
  }
});

test("US1-AS3 an empty change list chooses none", () => {
  const r = selectInteg({ changed: [], files: FILES });
  assert.equal(r.mode, "none");
  assert.deepEqual(r.files, []);
});

test("US1-AS3 FR-002 the API's unit tests, pgTAP files and API-less tooling reach no integration file", () => {
  for (const p of ["apps/api/test/unit/x.test.ts", "supabase/tests/database/x.sql"]) {
    assert.equal(selectInteg({ changed: [p], files: FILES }).mode, "none", p);
  }
});

test("US1-AS2 FR-003 shared server code, shared packages and root build files choose every file, and say why", () => {
  for (const p of [
    "apps/api/src/app.ts",
    "apps/api/src/db/client.ts",
    "apps/api/build.mjs",
    "apps/api/package.json",
    "packages/domain/src/index.ts",
    "pnpm-lock.yaml",
    "turbo.json",
    "scripts/verify",
    ".nvmrc",
  ]) {
    const r = selectInteg({ changed: [p], files: FILES });
    assert.equal(r.mode, "all", p);
    assert.deepEqual(r.files, [], `${p}: mode all leaves files empty`);
    assert.ok(r.report.includes(p), `${p} named in: ${r.report}`);
  }
});

test("D2 the test authenticator, the workspace file and the selection code itself choose every file, and say why", () => {
  for (const p of [
    "packages/test-authenticator/src/index.ts",
    "packages/test-authenticator/package.json",
    "pnpm-workspace.yaml",
    "e2e/selection/integ.ts",
    "e2e/selection/areas.ts",
    "e2e/selection/cli.ts",
  ]) {
    const r = selectInteg({ changed: [p], files: FILES });
    assert.equal(r.mode, "all", p);
    assert.deepEqual(r.files, [], `${p}: mode all leaves files empty`);
    assert.ok(r.report.includes(p), `${p} named in: ${r.report}`);
  }
});

test("US1-AS2 FR-002 an unmapped server file is the safe side: all", () => {
  const r = selectInteg({ changed: ["supabase/migrations/29990101000000_x.sql"], files: FILES });
  assert.equal(r.mode, "all");
});

test("US1-AS2 FR-002 integration helpers and the API's vitest config choose every file", () => {
  for (const p of [
    "apps/api/test/integration/_util.ts",
    "apps/api/test/integration/setup.ts",
    "apps/api/test/integration/global-lock.ts",
    "apps/api/test/integration/_roster-util.ts",
    "apps/api/vitest.config.ts",
  ]) {
    const r = selectInteg({ changed: [p], files: FILES });
    assert.equal(r.mode, "all", p);
    assert.ok(r.report.includes(p), r.report);
  }
});

test("US1-AS4 FR-002 a changed integration test file runs by name, whatever its areas, plus the core set; its area siblings do not", () => {
  const r = selectInteg({
    changed: ["apps/api/test/integration/rosters-org.test.ts"],
    files: FILES,
  });
  assert.equal(r.mode, "selected");
  assert.deepEqual(r.files, inOrder(["rosters-org", ...CORE]));
  assert.ok(!r.files.includes("rosters-bulk"));
  // a file that names no area is still chosen when it changed
  const bare = selectInteg({
    changed: ["apps/api/test/integration/bare.test.ts"],
    files: [...FILES, F("bare")],
  });
  assert.ok(bare.files.includes("bare"));
});

test("US1-AS4 a changed test file plus a phone file: the test file still runs; plus shared: all wins", () => {
  const a = selectInteg({
    changed: [
      "apps/mobile/src/features/rosters/x.tsx",
      "apps/api/test/integration/chat-posts.test.ts",
    ],
    files: FILES,
  });
  assert.equal(a.mode, "selected");
  assert.deepEqual(a.files, inOrder(["chat-posts", ...CORE]));
  const b = selectInteg({
    changed: ["apps/api/test/integration/chat-posts.test.ts", "pnpm-lock.yaml"],
    files: FILES,
  });
  assert.equal(b.mode, "all");
});

test("US1-AS1 a phone file next to a server file selects for the server file only", () => {
  const r = selectInteg({
    changed: ["apps/mobile/src/features/chat/x.tsx", "apps/api/src/routes/rosters.ts"],
    files: FILES,
  });
  assert.ok(!r.files.includes("chat-posts"));
  assert.ok(r.files.includes("rosters-org"));
});

test("FR-002 import expansion: a rosters query imported by the schedules route adds schedules", () => {
  const changed = ["apps/api/src/db/queries/rosters.ts"];
  const without = selectInteg({ changed, files: FILES });
  assert.ok(!without.files.includes("schedules-create"));
  const r = selectInteg({
    changed,
    files: FILES,
    importers: { "apps/api/src/db/queries/rosters.ts": ["apps/api/src/routes/schedules.ts"] },
  });
  assert.equal(r.mode, "selected");
  assert.deepEqual(
    r.files,
    inOrder(["rosters-org", "schedules-create", "rosters-bulk", "rosters-isolation", ...CORE]),
  );
  assert.match(r.report, /schedules/);
  assert.match(r.report, /apps\/api\/src\/routes\/schedules\.ts/);
});

test("FR-002 import expansion is transitive and stops at a shared importer (app.ts importing a query does not make it all)", () => {
  const r = selectInteg({
    changed: ["apps/api/src/db/queries/rosters.ts"],
    files: FILES,
    importers: {
      "apps/api/src/db/queries/rosters.ts": [
        "apps/api/src/app.ts",
        "apps/api/src/routes/schedules.ts",
      ],
      "apps/api/src/routes/schedules.ts": ["apps/api/src/routes/chat.ts"],
    },
  });
  assert.equal(r.mode, "selected");
  assert.ok(r.files.includes("schedules-create"));
  assert.ok(r.files.includes("chat-posts"), "transitive importer");
});

test("FR-002 importing test files (none) add nothing", () => {
  const r = selectInteg({
    changed: ["apps/api/src/db/queries/rosters.ts"],
    files: FILES,
    importers: {
      "apps/api/src/db/queries/rosters.ts": ["apps/api/test/integration/chat-posts.test.ts"],
    },
  });
  assert.ok(!r.files.includes("chat-posts"));
});

test("FR-005 the report for selected names every chosen file or its count, and the core set", () => {
  const r = selectInteg({ changed: ["apps/api/src/routes/rosters.ts"], files: FILES });
  assert.match(r.report, /core/i);
  assert.ok(r.report.length > 0);
});
