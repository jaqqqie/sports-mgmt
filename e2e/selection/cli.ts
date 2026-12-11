/**
 * `node e2e/selection/cli.ts check | check-files <path>... | select [--base <ref>]` (C3, D7).
 * Plain node (S6): erasable TypeScript only, `.ts` import specifiers. Never imports e2e/runner/run.ts.
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { check, checkFiles } from "./check.ts";
import { readFlows } from "./flows.ts";
import { allFiles, baseRef, changedFiles, diffU0, shortSha, showAt } from "./git.ts";
import { buildImporters } from "./imports.ts";
import { selectInteg } from "./integ.ts";
import { readIntegFiles } from "./integfiles.ts";
import { lockReachesServer } from "./lockfile.ts";
import { plansHunks } from "./plans.ts";
import { select } from "./select.ts";

/** SM_SELECTION_ROOT points the CLI at another checkout (tests use a temp repo). */
const ROOT =
  process.env.SM_SELECTION_ROOT ?? join(dirname(fileURLToPath(import.meta.url)), "../..");

/** Native inputs: a change to any of these needs a cold build (the runner's .e2e/derived is stale). */
const NATIVE = /^(apps\/mobile\/(app\.config\.ts|package\.json|ios\/.*)|pnpm-lock\.yaml)$/;

function runSelect(args: string[]): number {
  let base: string | undefined;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--base" && args[i + 1]) base = args[++i];
    else return usage();
  }
  const ref = baseRef(ROOT, base);
  const changed = changedFiles(ROOT, ref);
  const { flows, libs } = readFlows(ROOT);
  const names = new Set(flows.map((f) => f.name));
  const hunks = changed.some((p) => /^e2e\/runner\/plans[^/]*\.ts$/.test(p))
    ? plansHunks(diffU0(ROOT, ref, "e2e/runner/plans*.ts"), names, {
        newLines: (f) =>
          existsSync(join(ROOT, f)) ? readFileSync(join(ROOT, f), "utf8").split("\n") : undefined,
        oldLines: (f) => showAt(ROOT, ref, f)?.split("\n"),
      })
    : [];
  const importers = buildImporters(ROOT, allFiles(ROOT));
  const sel = select({
    changed,
    flows: flows.map((f) => ({ ...f, tags: f.tags ?? [] })),
    libs,
    plansHunks: hunks,
    importers,
  });
  const lock = "pnpm-lock.yaml";
  const integ = selectInteg({
    changed,
    files: readIntegFiles(ROOT),
    importers,
    lockReachesServer: changed.includes(lock)
      ? lockReachesServer(
          showAt(ROOT, ref, lock),
          existsSync(join(ROOT, lock)) ? readFileSync(join(ROOT, lock), "utf8") : undefined,
        )
      : undefined,
  });
  const cold = !existsSync(join(ROOT, ".e2e/derived")) || changed.some((p) => NATIVE.test(p));
  const head = `verify: phone tests: base ${base ?? "origin/main"}@${shortSha(ROOT, ref)}, ${changed.length} changed files`;
  const tail =
    sel.mode === "none"
      ? ""
      : `\n  build      ${cold ? "cold (adds about 6 min)" : "warm (a cold build adds about 6 min; not counted against the PR target)"}`;
  console.error(
    sel.mode === "none"
      ? `${head}\n  ${sel.report}`
      : `${head}\n${sel.report.startsWith("  ") ? sel.report : `  ${sel.report}`}${tail}`,
  );
  console.error(
    `verify: integration tests: ${integ.mode === "none" ? "" : `${integ.mode}\n`}${integ.mode === "none" ? integ.report : integ.report.startsWith("  ") ? integ.report : `  ${integ.report}`}`,
  );
  console.log(`E2E_MODE=${sel.mode}`);
  console.log(`E2E_FLOWS=${sel.flows.join(",")}`);
  console.log(`E2E_PASSES=${sel.passes.join(",")}`);
  console.log(`E2E_COLD=${cold ? 1 : 0}`);
  console.log(`INTEG_MODE=${integ.mode}`);
  console.log(`INTEG_FILES=${integ.files.join(",")}`);
  return 0;
}

function usage(): number {
  console.error("usage: cli.ts check | check-files <path>... | select [--base <ref>]");
  return 2;
}

function main(argv: string[]): number {
  const [cmd, ...rest] = argv;
  if (cmd === "check" && rest.length === 0) return report(check(ROOT));
  if (cmd === "check-files") return report(checkFiles(ROOT, rest));
  if (cmd === "select") return runSelect(rest);
  return usage();
}

function report(problems: string[]): number {
  for (const p of problems) console.log(p);
  return problems.length > 0 ? 1 : 0;
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (e) {
  console.error(`cli: ${e instanceof Error ? e.message : String(e)}`);
  process.exitCode = 1;
}
