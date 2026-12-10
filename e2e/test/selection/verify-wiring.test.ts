/**
 * Story 2 scenarios 2-4 and 2-6, FR-004, FR-005, FR-006 through the real entry points: `cli.ts check-files`
 * (what `scripts/verify --fast` calls) and the e2e dispatch of `scripts/verify` (dry run). The CLI runs against a
 * temp git repo (SM_SELECTION_ROOT), so nothing is written into the real repo.
 */
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { checkFiles } from "../../selection/check.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const CLI = join(ROOT, "e2e/selection/cli.ts");
const UNMAPPED = "apps/api/src/zzz-unmapped.ts"; // no rule claims this name (apps/api/src/* is claimed per file)

function sh(cmd: string, args: string[], env: Record<string, string> = {}) {
  return spawnSync(cmd, args, {
    cwd: ROOT,
    encoding: "utf8",
    env: { ...process.env, ...env },
    timeout: 120_000,
  });
}

function tempRepo(): string {
  const d = mkdtempSync(join(tmpdir(), "sel-wire-"));
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: d });
  for (const f of [UNMAPPED, "apps/api/src/app.ts"]) {
    mkdirSync(dirname(join(d, f)), { recursive: true });
    writeFileSync(join(d, f), "export {};\n");
  }
  return d;
}

test("US2-AS4 FR-004 checkFiles names an unmapped file and passes a mapped one; a deleted path is ignored; absolute paths work", () => {
  const d = tempRepo();
  try {
    assert.deepEqual(checkFiles(d, [UNMAPPED]), [`unmapped: ${UNMAPPED}`]);
    assert.deepEqual(checkFiles(d, [join(d, UNMAPPED)]), [`unmapped: ${UNMAPPED}`]);
    assert.deepEqual(checkFiles(d, ["apps/api/src/app.ts", join(d, "apps/api/src/app.ts")]), []);
    rmSync(join(d, UNMAPPED));
    assert.deepEqual(checkFiles(d, [UNMAPPED]), [], "deleted/missing file is not reported");
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

test("US2-AS4 FR-004 cli.ts check-files exits 1 and prints `unmapped: <path>`; a mapped file exits 0", () => {
  const d = tempRepo();
  try {
    const env = { SM_SELECTION_ROOT: d };
    const bad = sh("node", [CLI, "check-files", UNMAPPED], env);
    assert.equal(bad.status, 1);
    assert.match(bad.stdout, new RegExp(`^unmapped: ${UNMAPPED}$`, "m"));
    const ok = sh("node", [CLI, "check-files", "apps/api/src/app.ts"], env);
    assert.equal(ok.status, 0);
    assert.equal(ok.stdout, "");
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

test("US2-AS6 FR-006 --all: E2E_ALL=1 dispatches every flow in every pass, with no selection", () => {
  const r = sh("scripts/verify", ["--e2e-plan"], {
    VERIFY_DRY_E2E: "1",
    E2E_ALL: "1",
    E2E_FLOWS: "should-be-ignored",
    E2E_PASSES: "ipad",
  });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^would run: E2E_ALL=1 turbo e2e:ios$/m);
  assert.doesNotMatch(r.stdout, /E2E_FLOWS|E2E_MODE|E2E_PASSES/);
});

test("US2-AS1/AS3 FR-005 plain scripts/verify dispatch (dry) prints a plan from the live selection and never E2E_ALL", () => {
  const r = sh("scripts/verify", ["--e2e-plan"], { VERIFY_DRY_E2E: "1", E2E_ALL: "" });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /verify: phone tests: base /, "reports what it chose");
  assert.doesNotMatch(r.stdout, /E2E_ALL=1/);
});
