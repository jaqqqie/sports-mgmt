/** `cli.ts check` (C3): every path mapped, every flow tagged with known areas, the core flows present. */
import { existsSync } from "node:fs";
import { join, relative } from "node:path";
import { ALL_PASSES, PENDING, selectFlows } from "../runner/select.ts";
import { AREAS, CORE, classify } from "./areas.ts";
import { type FlowInfo, parseTags, readFlows, readFlowText } from "./flows.ts";
import { allFiles } from "./git.ts";

const known = new Set<string>(AREAS);

function flowProblems(f: { name: string; tags: string[] | undefined }): string[] {
  if (!f.tags || f.tags.length === 0) return [`untagged: ${f.name}`];
  return f.tags.filter((t) => !known.has(t)).map((t) => `unknown tag ${t}: ${f.name}`);
}

/** Some pass runs the flow with {all:true}, or it is PENDING (named with --only until its blocker passes). */
function runnable(name: string): boolean {
  const file = `${name}.yaml`;
  return (
    PENDING.test(file) ||
    ALL_PASSES.some((p) => selectFlows(p.kind, [file], { all: true }).length > 0)
  );
}

export function check(root: string): string[] {
  const out: string[] = [];
  for (const p of allFiles(root))
    if (existsSync(join(root, p)) && classify(p) === undefined) out.push(`unmapped: ${p}`);
  const flows: FlowInfo[] = readFlows(root).flows;
  for (const f of flows) {
    out.push(...flowProblems(f));
    if (!runnable(f.name)) out.push(`unrunnable: ${f.name}`);
  }
  for (const c of CORE) if (!flows.some((f) => f.name === c)) out.push(`missing core: ${c}`);
  return out;
}

/** The same checks for the given paths only (the --fast hook). Paths are relative to `root`. */
export function checkFiles(root: string, paths: string[]): string[] {
  const out: string[] = [];
  for (const given of paths) {
    const p = given.startsWith("/") ? relative(root, given) : given;
    if (!existsSync(join(root, p))) continue; // deleted
    if (classify(p) === undefined) out.push(`unmapped: ${p}`);
    const m = /^e2e\/flows\/([^/]+)\.yaml$/.exec(p);
    if (m)
      out.push(
        ...flowProblems({
          name: m[1] as string,
          tags: parseTags(readFlowText(root, m[1] as string)),
        }),
      );
  }
  return out;
}
