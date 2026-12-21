/**
 * FR-004..FR-006, US1-AS4 (spec 003b, T004): the integration choice through `cli.ts select` (temp git repos via
 * SM_SELECTION_ROOT) and `scripts/verify --e2e-plan` (dry). Kept in its own file until the implementation lands; then merge
 * into verify-wiring.test.ts or keep (add to test:unit).
 */
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const CLI = join(ROOT, "e2e/selection/cli.ts");

function sh(cmd: string, args: string[], env: Record<string, string> = {}) {
  return spawnSync(cmd, args, {
    cwd: ROOT,
    encoding: "utf8",
    env: { ...process.env, ...env },
    timeout: 120_000,
  });
}

// ---- spec 003b FR-004..FR-006: the integration choice in `cli.ts select` and in `scripts/verify --e2e-plan` ----

/** A repo with one commit on main, then the given files added on top (untracked files count as changed). */
function integRepo(base: Record<string, string>, changed: Record<string, string>): string {
  const d = mkdtempSync(join(tmpdir(), "sel-wire-integ-"));
  const put = (files: Record<string, string>) => {
    for (const [f, t] of Object.entries(files)) {
      mkdirSync(dirname(join(d, f)), { recursive: true });
      writeFileSync(join(d, f), t);
    }
  };
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: d });
  put(base);
  execFileSync("git", ["add", "-A"], { cwd: d });
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "base"], {
    cwd: d,
  });
  execFileSync("git", ["checkout", "-q", "-b", "feat"], { cwd: d });
  put(changed);
  return d;
}

const INTEG = "apps/api/test/integration";
const BASE_TREE = {
  "apps/api/src/routes/health.ts": "export {};\n", // area auth
  "apps/api/src/app.ts": "export {};\n", // shared
  [`${INTEG}/health-a.test.ts`]: "// areas: auth\n",
  [`${INTEG}/health-b.test.ts`]: "// areas: auth, kids\n",
  [`${INTEG}/kids-only.test.ts`]: "// areas: kids\n",
  [`${INTEG}/_util.ts`]: "export {};\n",
};

test("FR-005 cli.ts select prints INTEG_MODE and INTEG_FILES after the four E2E_ lines, and a `verify: integration tests:` report on stderr (selected)", () => {
  const d = integRepo(BASE_TREE, { "apps/api/src/routes/health.ts": "export const a = 1;\n" });
  try {
    const r = sh("node", [CLI, "select"], { SM_SELECTION_ROOT: d });
    assert.equal(r.status, 0, r.stderr);
    const keys = r.stdout
      .split("\n")
      .filter(Boolean)
      .map((l) => l.split("=")[0]);
    assert.deepEqual(keys, [
      "E2E_MODE",
      "E2E_FLOWS",
      "E2E_PASSES",
      "E2E_COLD",
      "INTEG_MODE",
      "INTEG_FILES",
    ]);
    assert.match(r.stdout, /^INTEG_MODE=selected$/m);
    assert.match(r.stdout, /^INTEG_FILES=health-a,health-b$/m); // auth files only; kids-only and _util excluded
    assert.match(r.stderr, /verify: integration tests:/);
    assert.match(r.stderr, /apps\/api\/src\/routes\/health\.ts/);
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

test("FR-005 INTEG_MODE=all with an empty INTEG_FILES for a shared server file; the report says why", () => {
  const d = integRepo(BASE_TREE, { "apps/api/src/app.ts": "export const a = 1;\n" });
  try {
    const r = sh("node", [CLI, "select"], { SM_SELECTION_ROOT: d });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /^INTEG_MODE=all$/m);
    assert.match(r.stdout, /^INTEG_FILES=$/m);
    assert.match(r.stderr, /verify: integration tests:[\s\S]*apps\/api\/src\/app\.ts/);
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

test("FR-002 FR-005 a docs-only or phone-only change prints INTEG_MODE=none", () => {
  const d = integRepo(BASE_TREE, {
    "docs/x.md": "x\n",
    "apps/mobile/src/features/kids/x.tsx": "export {};\n",
  });
  try {
    const r = sh("node", [CLI, "select"], { SM_SELECTION_ROOT: d });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /^INTEG_MODE=none$/m);
    assert.match(r.stdout, /^INTEG_FILES=$/m);
    assert.match(r.stderr, /verify: integration tests:/);
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

test("US1-AS4 a changed integration test file is chosen by name through the CLI", () => {
  const d = integRepo(BASE_TREE, { [`${INTEG}/kids-only.test.ts`]: "// areas: kids\n// edited\n" });
  try {
    const r = sh("node", [CLI, "select"], { SM_SELECTION_ROOT: d });
    assert.match(r.stdout, /^INTEG_MODE=selected$/m);
    assert.match(r.stdout, /^INTEG_FILES=kids-only$/m);
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

test("FR-004 --all: E2E_ALL=1 plan prints the full integration command before the e2e line", () => {
  const r = sh("scripts/verify", ["--e2e-plan"], {
    VERIFY_DRY_E2E: "1",
    E2E_ALL: "1",
    E2E_FLOWS: "should-be-ignored",
  });
  assert.equal(r.status, 0, r.stderr);
  const lines = r.stdout.split("\n");
  const integ = lines.indexOf("would run: turbo test:integration --concurrency=1");
  const e2e = lines.indexOf("would run: E2E_ALL=1 turbo e2e:ios");
  assert.ok(integ >= 0, `integration line missing in:\n${r.stdout}`);
  assert.ok(e2e >= 0, r.stdout);
  assert.ok(integ < e2e, "integration line comes before the e2e line");
  assert.doesNotMatch(r.stdout, /vitest run/, "--all runs everything: no file list");
});

test("FR-006 plain --e2e-plan prints the integration choice (stderr) and either the exact-path command or `no integration tests`", () => {
  const r = sh("scripts/verify", ["--e2e-plan"], { VERIFY_DRY_E2E: "1", E2E_ALL: "" });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /verify: integration tests:/);
  assert.match(r.stderr, /verify: phone tests: base /, "phone choice still printed");
  const all = `${r.stdout}\n${r.stderr}`;
  assert.match(
    all,
    /would run: pnpm --filter @sm\/api exec vitest run |would run: turbo test:integration --concurrency=1|no integration tests/,
    all,
  );
  assert.doesNotMatch(r.stdout, /E2E_ALL=1/);
});

// ---- the integration step through the `--integ-step` seam (choose + integ_run only), with stub pnpm and turbo ----

/** A temp dir holding stub `pnpm` and `turbo` that log each call to `calls.log` and print $STUB_OUT. */
function stubs(): {
  dir: string;
  log: string;
  run: (env: Record<string, string>) => ReturnType<typeof sh>;
} {
  const dir = mkdtempSync(join(tmpdir(), "sel-wire-stub-"));
  const log = join(dir, "calls.log");
  for (const n of ["pnpm", "turbo"]) {
    writeFileSync(
      join(dir, n),
      `#!/bin/sh\necho "${n} $*" >> "${log}"\nprintf '%b' "$STUB_OUT"\n`,
      {
        mode: 0o755,
      },
    );
  }
  return {
    dir,
    log,
    run: (env) =>
      sh("scripts/verify", ["--integ-step"], {
        PATH: `${dir}:${process.env.PATH ?? ""}`,
        STUB_OUT: "",
        ...env,
      }),
  };
}
const called = (log: string) => existsSync(log) && readFileSync(log, "utf8").trim() !== "";

test("integ step: a real (non-dry) `none` runs nothing and says so", () => {
  const s = stubs();
  try {
    const r = s.run({ INTEG_MODE: "none", INTEG_FILES: "" });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stderr, /^verify: no integration tests \(no server change\)$/m);
    assert.equal(called(s.log), false, "neither pnpm nor turbo was called");
  } finally {
    rmSync(s.dir, { recursive: true, force: true });
  }
});

test("integ step: the count guard fails when vitest ran fewer files than were chosen, and passes on a match", () => {
  const ansi = (n: number) =>
    ` \\033[2m Test Files \\033[22m \\033[1m\\033[32m${n} passed\\033[39m\\033[22m\\033[90m (${n})\\033[39m\\n`;
  const cases: { out: string; ok: boolean; name: string }[] = [
    { out: " Test Files  2 passed (2)\\n", ok: false, name: "plain, 2 of 3" },
    { out: ansi(2), ok: false, name: "ANSI, 2 of 3" },
    { out: " Tests  9 passed (9)\\n", ok: false, name: "no Test Files line" },
    { out: " Test Files  3 passed (3)\\n", ok: true, name: "plain, 3 of 3" },
    { out: ansi(3), ok: true, name: "ANSI, 3 of 3" },
  ];
  for (const c of cases) {
    const s = stubs();
    try {
      const r = s.run({ INTEG_MODE: "selected", INTEG_FILES: "aa,bb-1,cc", STUB_OUT: c.out });
      if (c.ok) assert.equal(r.status, 0, `${c.name}: ${r.stderr}`);
      else {
        assert.notEqual(r.status, 0, c.name);
        assert.match(
          r.stderr,
          /integration count guard: vitest ran '\d*|no' test files, the choice was 3/,
          c.name,
        );
      }
      assert.match(
        readFileSync(s.log, "utf8"),
        /exec vitest run test\/integration\/aa\.test\.ts test\/integration\/bb-1\.test\.ts test\/integration\/cc\.test\.ts/,
      );
    } finally {
      rmSync(s.dir, { recursive: true, force: true });
    }
  }
});

test("integ step: VERIFY_DRY_E2E=1 exported into a real run does not make the integration step dry", () => {
  const s = stubs();
  try {
    const r = s.run({
      INTEG_MODE: "selected",
      INTEG_FILES: "aa",
      VERIFY_DRY_E2E: "1",
      STUB_OUT: " Test Files  1 passed (1)\\n",
    });
    assert.equal(r.status, 0, r.stderr);
    assert.ok(called(s.log), "pnpm was really called");
    assert.doesNotMatch(r.stdout, /would run/);
  } finally {
    rmSync(s.dir, { recursive: true, force: true });
  }
});

test("integ step: a preset with a file name outside a-z 0-9 - is refused before anything runs", () => {
  for (const bad of ["a b", "a;b", "A", "../x", "*"]) {
    const s = stubs();
    try {
      const r = s.run({ INTEG_MODE: "selected", INTEG_FILES: bad });
      assert.notEqual(r.status, 0, bad);
      assert.equal(called(s.log), false, bad);
    } finally {
      rmSync(s.dir, { recursive: true, force: true });
    }
  }
});

test("choose() unsets SM_SELECTION_ROOT: an exported one cannot steer a run (--e2e-plan still works)", () => {
  const r = sh("scripts/verify", ["--e2e-plan"], {
    SM_SELECTION_ROOT: "/nonexistent-selection-root",
    VERIFY_DRY_E2E: "",
  });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /verify: phone tests: base /);
});

test("report placement: --e2e-plan prints the integration report and its line before the phone report and its line", () => {
  const r = sh("scripts/verify", ["--e2e-plan"], { VERIFY_DRY_E2E: "1", E2E_ALL: "" });
  assert.equal(r.status, 0, r.stderr);
  const integAt = r.stderr.indexOf("verify: integration tests:");
  const phoneAt = r.stderr.indexOf("verify: phone tests: base ");
  assert.ok(integAt >= 0 && phoneAt > integAt, r.stderr);
  const integLine = r.stdout.search(/would run: (pnpm|turbo) .*test|no integration tests/);
  const e2eLine = r.stdout.search(/would run: .*turbo e2e:ios/);
  // This runs on the real branch: one that chooses no phone tests prints no e2e line, only the stderr notice.
  if (e2eLine < 0) assert.match(r.stderr, /verify: no phone tests/, r.stdout);
  else assert.ok(integLine >= 0 && e2eLine > integLine, r.stdout);
});

test("no base: cli.ts select in a repo without main or origin/main fails with a reason and prints no INTEG_MODE", () => {
  // scripts/verify cannot be pointed at a temp repo (choose() unsets SM_SELECTION_ROOT), so only the CLI is covered here.
  const d = mkdtempSync(join(tmpdir(), "sel-wire-nobase-"));
  try {
    execFileSync("git", ["init", "-q", "-b", "trunk"], { cwd: d });
    writeFileSync(join(d, "a.txt"), "x\n");
    execFileSync("git", ["add", "-A"], { cwd: d });
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "b"], {
      cwd: d,
    });
    const r = sh("node", [CLI, "select"], { SM_SELECTION_ROOT: d });
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /neither origin\/main nor main exists/);
    assert.doesNotMatch(r.stdout, /INTEG_MODE=/);
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});
