/** FR-004 (C3): `check(root)` in e2e/selection/check.ts returns the problem lines `cli.ts check` prints. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { check } from "../../selection/check.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");

test("FR-004 the real tree is clean: every file mapped, every flow tagged with a known area, CORE present", async () => {
  // A floor against reading an empty or wrong folder, not a count of the suite: pruning flows must not break it (041).
  assert.ok(readdirSync(join(ROOT, "e2e/flows")).filter((f) => f.endsWith(".yaml")).length >= 40);
  assert.deepEqual(await check(ROOT), []);
});

// A temp fixture, not the real tree: a file written into apps/mobile/src made a lint run beside this test fail
// (ESLint listed the file, then found it gone).
test("FR-004 a new untracked file nobody mapped is reported as unmapped, then clears when removed (temp fixture)", async () => {
  const d = mkdtempSync(join(tmpdir(), "sel-check-"));
  try {
    execFileSync("git", ["init", "-q", "-b", "main"], { cwd: d });
    mkdirSync(join(d, "e2e/flows"), { recursive: true });
    mkdirSync(join(d, "apps/mobile/src"), { recursive: true });
    const f = join(d, "apps/mobile/src/zzz.ts");
    writeFileSync(f, "export {};\n");
    assert.ok((await check(d)).includes("unmapped: apps/mobile/src/zzz.ts"));
    rmSync(f, { force: true });
    assert.ok(!(await check(d)).includes("unmapped: apps/mobile/src/zzz.ts"));
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

test("FR-004 an untagged flow, an unknown tag and missing core flows are each named (temp fixture, not the real flows)", async () => {
  const d = mkdtempSync(join(tmpdir(), "sel-check-"));
  try {
    execFileSync("git", ["init", "-q", "-b", "main"], { cwd: d });
    mkdirSync(join(d, "e2e/flows"), { recursive: true });
    writeFileSync(
      join(d, "e2e/flows/bad-untagged.yaml"),
      'appId: x\nname: "a"\n---\n- launchApp\n',
    );
    writeFileSync(
      join(d, "e2e/flows/bad-tag.yaml"),
      'appId: x\nname: "b"\ntags: [bogus]\n---\n- launchApp\n',
    );
    writeFileSync(
      join(d, "e2e/flows/ok.yaml"),
      'appId: x\nname: "c"\ntags: [auth]\n---\n- launchApp\n',
    );
    execFileSync("git", ["add", "-A"], { cwd: d });
    const out = await check(d);
    assert.ok(out.includes("untagged: bad-untagged"), out.join("\n"));
    assert.ok(out.includes("unknown tag bogus: bad-tag"), out.join("\n"));
    assert.ok(!out.some((l) => /^(untagged|unknown tag .*): ok$/.test(l)), out.join("\n"));
    for (const c of ["us1-01-signin-code", "us2-03-accept-confirm", "admin-us2-02-accept-confirm"])
      assert.ok(out.includes(`missing core: ${c}`), c);
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

test("FR-004 a flow no pass selects is unrunnable (a new feature's prefix is not in MAIN yet)", async () => {
  const d = mkdtempSync(join(tmpdir(), "sel-check-"));
  try {
    execFileSync("git", ["init", "-q", "-b", "main"], { cwd: d });
    mkdirSync(join(d, "e2e/flows"), { recursive: true });
    for (const n of ["pay-013-us1-x", "us1-01-signin-code", "ipad-01-smoke", "a11y-09-tour"])
      writeFileSync(
        join(d, `e2e/flows/${n}.yaml`),
        'appId: x\nname: "a"\ntags: [auth]\n---\n- launchApp\n',
      );
    execFileSync("git", ["add", "-A"], { cwd: d });
    const out = await check(d);
    assert.deepEqual(
      out.filter((l) => l.startsWith("unrunnable")),
      ["unrunnable: pay-013-us1-x"],
    );
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});
