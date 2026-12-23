/**
 * scripts/lib/db-lock.sh and scripts/db: one user of the local database at a time. Everything runs in a temp folder with a
 * stub `pnpm`, so no real database is touched.
 */
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const CACHE = "node_modules/.cache";

function withRepo(
  run: (dir: string, db: (...a: string[]) => ReturnType<typeof spawnSync>) => void,
) {
  const d = mkdtempSync(join(tmpdir(), "db-lock-"));
  try {
    for (const f of ["scripts/db", "scripts/lib/db-lock.sh"]) {
      mkdirSync(dirname(join(d, f)), { recursive: true });
      copyFileSync(join(ROOT, f), join(d, f));
    }
    mkdirSync(join(d, CACHE), { recursive: true });
    mkdirSync(join(d, "bin"));
    writeFileSync(
      join(d, "bin/pnpm"),
      `#!/usr/bin/env bash\necho "$* held-by=$(cat ${CACHE}/verify-db.pid)" >> calls\nexit "\${STUB_EXIT:-0}"\n`,
      { mode: 0o755 },
    );
    run(d, (...a) =>
      spawnSync("bash", ["scripts/db", ...a], {
        cwd: d,
        encoding: "utf8",
        timeout: 30_000,
        env: { ...process.env, PATH: `${join(d, "bin")}:${process.env.PATH}`, DB_LOCK_WAIT: "1" },
      }),
    );
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
}
const lock = (d: string, name = "verify-db.pid") => join(d, CACHE, name);
const calls = (d: string) =>
  existsSync(join(d, "calls")) ? readFileSync(join(d, "calls"), "utf8") : "";

test("reset runs while holding the lock, and frees it", () => {
  withRepo((d, db) => {
    assert.equal(db("reset").status, 0);
    assert.match(calls(d), /^exec supabase db reset held-by=\d+$/m);
    assert.equal(existsSync(lock(d)), false);
  });
});

test("a live holder keeps others out; a dead one doesn't", () => {
  withRepo((d, db) => {
    const other = spawn("sleep", ["30"]);
    try {
      writeFileSync(lock(d), String(other.pid));
      assert.equal(db("reset").status, 1);
      assert.equal(calls(d), "");
      assert.equal(readFileSync(lock(d), "utf8"), String(other.pid), "the holder's lock stays");
    } finally {
      other.kill();
    }
    writeFileSync(lock(d), String(spawnSync("true").pid));
    assert.equal(db("reset").status, 0);
  });
});

test("refuses beside a full verify or an integration run, and frees the lock", () => {
  for (const name of ["verify-full.pid", "verify-integration.pid"])
    withRepo((d, db) => {
      writeFileSync(lock(d, name), String(process.pid));
      assert.equal(db("test").status, 1);
      assert.equal(calls(d), "");
      assert.equal(existsSync(lock(d)), false);
    });
});

test("test --fresh resets first and passes the files on; a failure exits non-zero", () => {
  withRepo((d, db) => {
    assert.equal(db("test", "--fresh", "a.sql").status, 0);
    assert.match(calls(d), /supabase db reset .*\n.*supabase test db a\.sql /);
  });
  withRepo((_d, db) => {
    process.env.STUB_EXIT = "1";
    try {
      assert.equal(db("test").status, 1);
    } finally {
      delete process.env.STUB_EXIT;
    }
  });
});
