/**
 * FR-001, FR-009 (spec 003b, T003): `check` and `checkFiles` (e2e/selection/check.ts) on integration declarations and
 * INTEG_CORE. Kept in its own file until the implementation lands; then merge into check.test.ts or keep (add to test:unit).
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { check, checkFiles } from "../../selection/check.ts";

// ---- spec 003b FR-001, FR-009: integration declarations and INTEG_CORE ----

const INTEG_CORE_NAMES = [
  "org-isolation",
  "league-isolation",
  "coach-isolation",
  "access-after-removal",
  "sc005-admin-gate",
  "role-as-data",
];

function integRepo(files: Record<string, string>, withCore = true): string {
  const d = mkdtempSync(join(tmpdir(), "sel-check-integ-"));
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: d });
  mkdirSync(join(d, "e2e/flows"), { recursive: true });
  mkdirSync(join(d, "apps/api/test/integration"), { recursive: true });
  const all = { ...files };
  if (withCore) for (const c of INTEG_CORE_NAMES) all[`${c}.test.ts`] ??= "// areas: auth\n";
  for (const [n, t] of Object.entries(all))
    writeFileSync(join(d, "apps/api/test/integration", n), t);
  execFileSync("git", ["add", "-A"], { cwd: d });
  return d;
}

test("FR-001 check names an integration file with no areas, one with an unknown area, and passes a good one", async () => {
  const d = integRepo({
    "bare.test.ts": "import x from 'y';\n",
    "later.test.ts": "/** doc */\n// areas: chat\n",
    "bad.test.ts": "// areas: chat, bogus\n",
    "good.test.ts": "// areas: chat, teams\n",
  });
  try {
    const out = (await check(d)).filter((l) => l.startsWith("integration"));
    assert.deepEqual(out.sort(), [
      "integration file with unknown area: apps/api/test/integration/bad.test.ts (bogus)",
      "integration file without areas: apps/api/test/integration/bare.test.ts",
      "integration file without areas: apps/api/test/integration/later.test.ts",
    ]);
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

test("D3 an integration file whose base name is not [a-z0-9-] is a problem (check and checkFiles)", async () => {
  const d = integRepo({
    "Bad_Name.test.ts": "// areas: chat\n",
    "a,b.test.ts": "// areas: chat\n",
    "fine-1.test.ts": "// areas: chat\n",
  });
  try {
    const out = (await check(d)).filter((l) => l.startsWith("integration"));
    assert.deepEqual(out.sort(), [
      "integration file name not allowed: apps/api/test/integration/Bad_Name.test.ts",
      "integration file name not allowed: apps/api/test/integration/a,b.test.ts",
    ]);
    const one = await checkFiles(d, ["apps/api/test/integration/Bad_Name.test.ts"]);
    assert.deepEqual(one, [
      "integration file name not allowed: apps/api/test/integration/Bad_Name.test.ts",
    ]);
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

test("FR-001 helpers in the integration directory name no areas and are not reported", async () => {
  const d = integRepo({
    "_util.ts": "export {};\n",
    "setup.ts": "export {};\n",
    "global-lock.ts": "export {};\n",
  });
  try {
    assert.deepEqual(
      (await check(d)).filter((l) => l.startsWith("integration")),
      [],
    );
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

test("FR-009 INTEG_CORE names a missing file: each absent core name is reported once", async () => {
  const d = integRepo({ "good.test.ts": "// areas: chat\n" }, false);
  try {
    // only two of the six core files exist
    for (const c of ["org-isolation", "role-as-data"])
      writeFileSync(join(d, `apps/api/test/integration/${c}.test.ts`), "// areas: auth\n");
    const out = (await check(d)).filter((l) => l.startsWith("INTEG_CORE"));
    assert.deepEqual(
      out.sort(),
      [
        "INTEG_CORE names a missing file: access-after-removal",
        "INTEG_CORE names a missing file: coach-isolation",
        "INTEG_CORE names a missing file: league-isolation",
        "INTEG_CORE names a missing file: sc005-admin-gate",
      ].sort(),
    );
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

test("FR-009 the core check runs only when apps/api/test/integration exists (flow-only temp repos have none)", async () => {
  const d = mkdtempSync(join(tmpdir(), "sel-check-"));
  try {
    execFileSync("git", ["init", "-q", "-b", "main"], { cwd: d });
    mkdirSync(join(d, "e2e/flows"), { recursive: true });
    const out = await check(d);
    assert.ok(
      !out.some((l) => l.startsWith("INTEG_CORE") || l.startsWith("integration")),
      out.join("\n"),
    );
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

test("FR-001 checkFiles reports a changed integration test file's missing or unknown areas, and ignores helpers and good files", () => {
  const d = integRepo({
    "bare.test.ts": "x\n",
    "bad.test.ts": "// areas: bogus\n",
    "good.test.ts": "// areas: chat\n",
    "_util.ts": "export {};\n",
  });
  try {
    const dir = "apps/api/test/integration";
    assert.deepEqual(checkFiles(d, [`${dir}/bare.test.ts`]), [
      `integration file without areas: ${dir}/bare.test.ts`,
    ]);
    assert.deepEqual(checkFiles(d, [join(d, `${dir}/bad.test.ts`)]), [
      `integration file with unknown area: ${dir}/bad.test.ts (bogus)`,
    ]);
    assert.deepEqual(checkFiles(d, [`${dir}/good.test.ts`, `${dir}/_util.ts`]), []);
    assert.deepEqual(checkFiles(d, [`${dir}/deleted.test.ts`]), [], "deleted file is ignored");
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});
