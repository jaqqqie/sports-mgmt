/**
 * The pure integration choice (spec 003b D2, D3): changed files -> the API integration test files to run.
 * Same map and import expansion as the phone choice (`select.ts`), different reach: only server and database
 * files count. No file or git access; `cli.ts` passes the files and the importer map in.
 */
import { type Area, classify, INTEG_CORE } from "./areas.ts";
import { expandAreas } from "./select.ts";

export interface IntegInput {
  changed: string[];
  files: { name: string; areas: string[] }[];
  /** target path -> files that import it (imports.ts); omitted means no expansion. */
  importers?: Record<string, string[]>;
  /** `lockReachesServer()` for a changed `pnpm-lock.yaml`; omitted means it reaches the server (run all). */
  lockReachesServer?: boolean | undefined;
}

export interface IntegSelection {
  mode: "none" | "selected" | "all";
  /** Base names in input order; empty for `none` and `all` (the caller runs everything or nothing). */
  files: string[];
  report: string;
}

const TEST_FILE = /^apps\/api\/test\/integration\/([^/]+)\.test\.ts$/;
const HELPER = /^apps\/api\/test\/integration\/[^/]+$/;
const VITEST_CONFIG = /^apps\/api\/vitest\.config\.[^/]+$/;
const ROOT_BUILD = new Set([
  "package.json",
  "pnpm-lock.yaml",
  "tsconfig.base.json",
  "turbo.json",
  ".nvmrc",
  "scripts/verify",
]);
/**
 * Files that can change how every integration test runs or signs in, or what picks the tests (D2): the test
 * authenticator the suite signs in with, the workspace layout, and this selection code itself. Run everything.
 */
const RUN_ALL = /^(packages\/test-authenticator\/|pnpm-workspace\.yaml$|e2e\/selection\/)/;
/** Files that can change what the server or database does. */
function reachesServer(p: string): boolean {
  if (p.startsWith("apps/api/test/unit/") || p.startsWith("supabase/tests/")) return false;
  return (
    p.startsWith("apps/api/") ||
    p.startsWith("supabase/") ||
    p.startsWith("packages/contracts/") ||
    p.startsWith("packages/domain/")
  );
}

const LOCK_NOTE = "; pnpm-lock.yaml changed outside what the server installs";

const list = (xs: string[], max = 3): string =>
  xs.length <= max ? xs.join(", ") : `${xs.slice(0, max).join(", ")} (+${xs.length - max})`;

export function selectInteg(input: IntegInput): IntegSelection {
  const known = new Set(input.files.map((f) => f.name));
  const allReasons: string[] = [];
  const changedTests = new Set<string>();
  const areaFiles = new Map<Area, string[]>();

  let lockSkipped = false;
  for (const file of input.changed) {
    if (file === "pnpm-lock.yaml" && input.lockReachesServer === false) {
      lockSkipped = true;
      continue;
    }
    const test = TEST_FILE.exec(file);
    if (test) {
      if (known.has(test[1] as string)) changedTests.add(test[1] as string);
      continue;
    }
    if (
      HELPER.test(file) ||
      VITEST_CONFIG.test(file) ||
      ROOT_BUILD.has(file) ||
      RUN_ALL.test(file)
    ) {
      allReasons.push(file);
      continue;
    }
    if (!reachesServer(file)) continue;
    const to = classify(file);
    if (to === undefined || to === "shared") allReasons.push(file);
    else if (to !== "none" && to !== "plans")
      for (const a of to.areas) areaFiles.set(a, [...(areaFiles.get(a) ?? []), file]);
  }

  if (allReasons.length > 0)
    return {
      mode: "all",
      files: [],
      report: `shared server code changed (${list(allReasons)}): every integration test`,
    };
  if (areaFiles.size === 0 && changedTests.size === 0)
    return {
      mode: "none",
      files: [],
      report: `no server change (phone, tooling, docs or unit tests only${lockSkipped ? LOCK_NOTE : ""}): no integration tests`,
    };

  const viaImport = expandAreas(areaFiles, input.importers);
  const wanted = (f: { name: string; areas: string[] }) =>
    f.areas.some((a) => areaFiles.has(a as Area) || viaImport.has(a as Area));
  const byArea = input.files.filter(wanted).map((f) => f.name);
  const core = INTEG_CORE.filter((c) => known.has(c));
  const chosen = new Set([...byArea, ...changedTests, ...core]);
  const files = input.files.map((f) => f.name).filter((n) => chosen.has(n));

  const lines: string[] = [];
  for (const [a, fs] of areaFiles) lines.push(`  ${a.padEnd(10)} <- ${list(fs, 2)}`);
  for (const [a, imp] of viaImport) lines.push(`  ${a.padEnd(10)} <- (imported by) ${imp}`);
  if (changedTests.size > 0)
    lines.push(`  ${"changed".padEnd(10)} ${list([...changedTests].map((t) => `${t}.test.ts`))}`);
  if (byArea.length === 0 && changedTests.size === 0)
    lines.push(`  ${"files".padEnd(10)} none for these areas`);
  lines.push(`  ${"core".padEnd(10)} ${core.join(", ")}`);
  if (lockSkipped) lines.push(`  ${"lockfile".padEnd(10)} ${LOCK_NOTE.slice(2)}`);
  lines.push(
    `  ${"running".padEnd(10)} ${files.length} of ${input.files.length} files; the rest wait for the full --all run`,
  );
  return { mode: "selected", files, report: lines.join("\n") };
}
