/** FR-003/FR-004 (C2): the glob dialect of e2e/selection/glob.ts. `*` = one segment, `**` = any depth (zero too), `{a,b}`. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { matchGlob } from "../../selection/glob.ts";

test("FR-003 star matches inside one segment only", () => {
  assert.equal(matchGlob("apps/*/test/**", "apps/mobile/test/a.ts"), true);
  assert.equal(matchGlob("apps/*/test/**", "apps/mobile/x/test/a.ts"), false);
  assert.equal(matchGlob("a/*.ts", "a/b.ts"), true);
  assert.equal(matchGlob("a/*.ts", "a/b/c.ts"), false);
  assert.equal(matchGlob("a/*", "a"), false);
});

test("FR-003 double star matches any depth, including zero segments", () => {
  assert.equal(matchGlob("docs/**", "docs/x.md"), true);
  assert.equal(matchGlob("docs/**", "docs/a/b/c.md"), true);
  assert.equal(matchGlob("docs/**", "other/docs/x.md"), false);
  assert.equal(matchGlob("a/**/b.ts", "a/b.ts"), true);
  assert.equal(matchGlob("a/**/b.ts", "a/x/y/b.ts"), true);
  assert.equal(matchGlob("**/*.md", "README.md"), true);
  assert.equal(matchGlob("**/*.md", "a/b/README.md"), true);
  assert.equal(matchGlob("**/*.md", "a/b/README.mdx"), false);
});

test("FR-003 brace sets expand to alternatives", () => {
  assert.equal(
    matchGlob("supabase/migrations/*_{01,02}_*.sql", "supabase/migrations/2026_01_x.sql"),
    true,
  );
  assert.equal(
    matchGlob("supabase/migrations/*_{01,02}_*.sql", "supabase/migrations/2026_02_x.sql"),
    true,
  );
  assert.equal(
    matchGlob("supabase/migrations/*_{01,02}_*.sql", "supabase/migrations/2026_03_x.sql"),
    false,
  );
  assert.equal(
    matchGlob("apps/mobile/{app.config.ts,package.json}", "apps/mobile/package.json"),
    true,
  );
  assert.equal(
    matchGlob("apps/mobile/{app.config.ts,package.json}", "apps/mobile/other.json"),
    false,
  );
});

test("FR-004 parentheses, brackets and dots in a path are literal (route groups and [id] folders)", () => {
  assert.equal(
    matchGlob(
      "apps/mobile/src/app/(tabs)/admin/**",
      "apps/mobile/src/app/(tabs)/admin/[orgId]/x.tsx",
    ),
    true,
  );
  assert.equal(matchGlob("a/[id]/x.tsx", "a/[id]/x.tsx"), true);
  assert.equal(matchGlob("a/[id]/x.tsx", "a/i/x.tsx"), false);
  assert.equal(matchGlob("a/x.ts", "a/xyts"), false);
  assert.equal(matchGlob("a/*/c.tsx", "a/[orgId]/c.tsx"), true);
});

test("FR-004 a glob must match the whole path", () => {
  assert.equal(matchGlob("a/b.ts", "x/a/b.ts"), false);
  assert.equal(matchGlob("a/b.ts", "a/b.tsx"), false);
});
