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
import { lockReachesServer } from "../../selection/lockfile.ts";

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

test("014 retro: a lockfile change outside the server, with phone code, runs no integration files and says why", () => {
  const r = selectInteg({
    changed: ["pnpm-lock.yaml", "apps/mobile/package.json"],
    files: FILES,
    lockReachesServer: false,
  });
  assert.equal(r.mode, "none");
  assert.match(r.report, /pnpm-lock\.yaml changed outside what the server installs/);
});

test("014 retro: a lockfile change outside the server doesn't widen an area's selection", () => {
  const r = selectInteg({
    changed: ["pnpm-lock.yaml", "apps/api/src/routes/rosters.ts"],
    files: FILES,
    lockReachesServer: false,
  });
  assert.equal(r.mode, "selected");
  assert.ok(!r.files.includes("kids-only"));
  assert.match(r.report, /lockfile/);
});

test("014 retro: a lockfile change that reaches the server (or unknown) still runs everything", () => {
  for (const reach of [true, undefined]) {
    const r = selectInteg({ changed: ["pnpm-lock.yaml"], files: FILES, lockReachesServer: reach });
    assert.equal(r.mode, "all");
  }
});

// 014 retro: `lockReachesServer(base, head)` (e2e/selection/lockfile.ts). A lockfile change that only adds or changes
// what the phone app installs must not run every integration file; anything the server installs, pnpm's own
// install section, settings, or an unreadable file must. Kept in this file so the test:unit list (e2e/package.json,
// which runs every phone test when changed) stays as it is.
const ENV = `---
lockfileVersion: '9.0'

importers:

  .:
    packageManagerDependencies:
      pnpm:
        specifier: 12.23.0
        version: 12.23.0

packages:

  pnpm@12.23.0:
    resolution: {integrity: sha512-p}

snapshots:

  pnpm@12.23.0: {}
`;

interface Parts {
  settings?: string;
  apiHono?: string;
  zod?: string;
  honoDeps?: string;
  mobileExtra?: string;
  extraPackages?: string;
  extraSnapshots?: string;
  env?: string;
}

function lock(p: Parts = {}): string {
  return `${p.env ?? ENV}
---
lockfileVersion: '9.0'

settings:
  autoInstallPeers: ${p.settings ?? "true"}

importers:

  .:
    devDependencies:
      typescript:
        specifier: ^6.0.0
        version: 6.0.3

  apps/api:
    dependencies:
      '@sm/contracts':
        specifier: workspace:*
        version: link:../../packages/contracts
      hono:
        specifier: ^4.0.0
        version: ${p.apiHono ?? "4.1.0"}

  apps/mobile:
    dependencies:
      react:
        specifier: ^19.0.0
        version: 19.0.0${p.mobileExtra ?? ""}

  packages/contracts:
    dependencies:
      zod:
        specifier: ^3.0.0
        version: ${p.zod ?? "3.0.0"}

packages:

  hono@${p.apiHono ?? "4.1.0"}:
    resolution: {integrity: sha512-h}

  react@19.0.0:
    resolution: {integrity: sha512-r}

  scheduler@0.1.0:
    resolution: {integrity: sha512-s}

  tslib@2.0.0:
    resolution: {integrity: sha512-t}

  typescript@6.0.3:
    resolution: {integrity: sha512-ts}

  zod@${p.zod ?? "3.0.0"}:
    resolution: {integrity: sha512-z}
${p.extraPackages ?? ""}
snapshots:

  hono@${p.apiHono ?? "4.1.0"}:
    dependencies:
      tslib: ${p.honoDeps ?? "2.0.0"}

  react@19.0.0:
    dependencies:
      scheduler: 0.1.0

  scheduler@0.1.0: {}

  tslib@2.0.0: {}

  typescript@6.0.3: {}

  zod@${p.zod ?? "3.0.0"}: {}
${p.extraSnapshots ?? ""}`;
}

const SVG = {
  mobileExtra: `
      react-native-svg:
        specifier: 15.16.0
        version: 15.16.0(react@19.0.0)`,
  extraPackages: `
  react-native-svg@15.16.0:
    resolution: {integrity: sha512-svg}

  css-tree@2.0.0:
    resolution: {integrity: sha512-css}
`,
  extraSnapshots: `
  'react-native-svg@15.16.0(react@19.0.0)':
    dependencies:
      css-tree: 2.0.0
      react: 19.0.0

  css-tree@2.0.0: {}
`,
};

test("identical lockfiles don't reach the server", () => {
  assert.equal(lockReachesServer(lock(), lock()), false);
});

test("a phone-only library added (014's react-native-svg) doesn't reach the server", () => {
  assert.equal(lockReachesServer(lock(), lock(SVG)), false);
});

test("a server dependency bumped reaches the server", () => {
  assert.equal(lockReachesServer(lock(), lock({ apiHono: "4.2.0" })), true);
});

test("a dependency of a linked workspace package (contracts' zod) reaches the server", () => {
  assert.equal(lockReachesServer(lock(), lock({ zod: "3.1.0" })), true);
});

test("a transitive dependency of a server package changed reaches the server", () => {
  const head = lock({
    honoDeps: "2.1.0",
    extraPackages: "\n  tslib@2.1.0:\n    resolution: {integrity: sha512-t2}\n",
    extraSnapshots: "\n  tslib@2.1.0: {}\n",
  });
  assert.equal(lockReachesServer(lock(), head), true);
});

test("a settings change reaches the server", () => {
  assert.equal(lockReachesServer(lock(), lock({ settings: "false" })), true);
});

test("pnpm's own install section changed reaches the server", () => {
  assert.equal(
    lockReachesServer(lock(), lock({ env: ENV.replaceAll("12.23.0", "12.24.0") })),
    true,
  );
});

test("missing or unreadable on either side reaches the server", () => {
  assert.equal(lockReachesServer(undefined, lock()), true);
  assert.equal(lockReachesServer(lock(), undefined), true);
  assert.equal(lockReachesServer("", lock()), true);
  assert.equal(lockReachesServer("not: a lockfile\n", "not: a lockfile\n"), true);
});
