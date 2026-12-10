/**
 * FR-001 (spec 003b, plan D1): `readIntegFiles(root)` in e2e/selection/integfiles.ts reads line 1 `// areas: a, b`
 * of apps/api/test/integration/*.test.ts, sorted by name. Temp roots only; the real tree is covered by check.test.ts.
 */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { readIntegFiles } from "../../selection/integfiles.ts";

function withRoot(files: Record<string, string>, run: (root: string) => void) {
  const d = mkdtempSync(join(tmpdir(), "sel-integ-"));
  try {
    const dir = join(d, "apps/api/test/integration");
    mkdirSync(dir, { recursive: true });
    for (const [n, text] of Object.entries(files)) writeFileSync(join(dir, n), text);
    run(d);
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
}

test("FR-001 reads the comma list on line 1, trims, sorts by name, strips .test.ts", () => {
  withRoot(
    {
      "rosters-org.test.ts": "// areas: rosters, teams\nimport x from 'y';\n",
      "chat-posts.test.ts": "// areas: chat\n/** doc */\n",
      "org-isolation.test.ts": "// areas:  auth ,admin,teams  \n",
    },
    (root) => {
      assert.deepEqual(readIntegFiles(root), [
        { name: "chat-posts", areas: ["chat"] },
        { name: "org-isolation", areas: ["auth", "admin", "teams"] },
        { name: "rosters-org", areas: ["rosters", "teams"] },
      ]);
    },
  );
});

test("FR-001 helpers (_*.ts, setup.ts, global-lock.ts, .d.ts) are not test files", () => {
  withRoot(
    {
      "a.test.ts": "// areas: chat\n",
      "_util.ts": "// areas: chat\n",
      "_harness.d.ts": "// areas: chat\n",
      "setup.ts": "export {};\n",
      "global-lock.ts": "export {};\n",
      "notes.md": "x",
    },
    (root) => assert.deepEqual(readIntegFiles(root), [{ name: "a", areas: ["chat"] }]),
  );
});

test("FR-001 a missing comment, a comment on a later line, a different format or an empty list give areas []", () => {
  withRoot(
    {
      "none.test.ts": "import x from 'y';\n",
      "later.test.ts": "/** doc */\n// areas: chat\n",
      "wrong.test.ts": "// area: chat\n",
      "block.test.ts": "/* areas: chat */\n",
      "empty.test.ts": "// areas:\n",
      "blank-first.test.ts": "\n// areas: chat\n",
    },
    (root) => {
      const got = readIntegFiles(root);
      assert.deepEqual(
        got.map((f) => f.name),
        ["blank-first", "block", "empty", "later", "none", "wrong"],
      );
      for (const f of got) assert.deepEqual(f.areas, [], f.name);
    },
  );
});

test("FR-001 an empty file and a file with CRLF line endings", () => {
  withRoot({ "empty.test.ts": "", "crlf.test.ts": "// areas: chat, teams\r\nx\r\n" }, (root) => {
    assert.deepEqual(readIntegFiles(root), [
      { name: "crlf", areas: ["chat", "teams"] },
      { name: "empty", areas: [] },
    ]);
  });
});

test("FR-001 the unknown-area names are returned as written (check.ts reports them)", () => {
  withRoot({ "a.test.ts": "// areas: chat, bogus\n" }, (root) =>
    assert.deepEqual(readIntegFiles(root), [{ name: "a", areas: ["chat", "bogus"] }]),
  );
});
