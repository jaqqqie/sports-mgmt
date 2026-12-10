/**
 * The pure selection (C3, D7): changed files -> the flows that run on the phone. No file or git access:
 * `cli.ts` reads the flows and the plans hunks and passes them in.
 */
import { ALL_PASSES, firstPassOf } from "../runner/select.ts";
import { type Area, CORE, classify } from "./areas.ts";

export interface SelectInput {
  changed: string[];
  flows: { name: string; tags: string[]; runs: string[] }[];
  libs: { name: string; runs: string[] }[];
  plansHunks: { file: string; keys: string[] }[];
  /** target path -> files that import it (imports.ts); omitted means no expansion. */
  importers?: Record<string, string[]>;
}

export interface Selection {
  mode: "none" | "selected" | "shared";
  flows: string[];
  passes: string[];
  runs: { flow: string; pass: string }[];
  report: string;
}

const SHARED_PASSES = ["light-iphone15", "dark-iphone15"];
const FLOW_FILE = /^e2e\/flows\/([^/]+)\.yaml$/;
const LIB_FILE = /^e2e\/flows\/(_lib\/[^/]+?)(?:\.yaml)?$/;

const list = (xs: string[], max = 2): string =>
  xs.length <= max ? xs.join(", ") : `${xs.slice(0, max).join(", ")} (+${xs.length - max})`;

function passesOf(flows: string[]): string[] {
  const used = new Set(flows.map(firstPassOf));
  return ALL_PASSES.map((p) => p.id).filter((id) => used.has(id));
}

/**
 * Import expansion: the areas of every file that (transitively) imports a changed area file, each with the first
 * importer that reached it. A `shared` or unmapped importer stops the walk (a root layout or an index file would
 * otherwise make everything shared); `none` importers (tests) are ignored. Used by the phone and the integration choice.
 */
export function expandAreas(
  areaFiles: Map<Area, string[]>,
  importers: Record<string, string[]> | undefined,
): Map<Area, string> {
  const viaImport = new Map<Area, string>();
  if (importers) {
    const seen = new Set<string>();
    const queue = [...areaFiles.values()].flat();
    for (let f = queue.shift(); f !== undefined; f = queue.shift()) {
      for (const imp of importers[f] ?? []) {
        if (seen.has(imp)) continue;
        seen.add(imp);
        const to = classify(imp);
        if (to === undefined || to === "shared" || to === "none" || to === "plans") continue;
        for (const a of to.areas) if (!areaFiles.has(a) && !viaImport.has(a)) viaImport.set(a, imp);
        queue.push(imp);
      }
    }
  }
  return viaImport;
}

export function select(input: SelectInput): Selection {
  const flowNames = new Set(input.flows.map((f) => f.name));
  const areaFiles = new Map<Area, string[]>();
  const sharedFiles: string[] = [];
  const changedFlows = new Set<string>();
  const changedLibs = new Set<string>();
  const planFlows = new Set<string>();
  let touchedOther = false;

  for (const file of input.changed) {
    const lib = LIB_FILE.exec(file);
    const flow = FLOW_FILE.exec(file);
    if (lib) {
      changedLibs.add(lib[1] as string);
      continue;
    }
    if (flow) {
      if (flowNames.has(flow[1] as string)) changedFlows.add(flow[1] as string);
      continue;
    }
    const to = classify(file);
    if (to === undefined || to === "shared")
      sharedFiles.push(file); // an unmapped file is the safe side: `check` reports it
    else if (to === "plans") {
      const hunks = input.plansHunks.filter((h) => h.file === file);
      if (hunks.length === 0 || hunks.some((h) => h.keys.length === 0)) sharedFiles.push(file);
      for (const h of hunks) for (const k of h.keys) if (flowNames.has(k)) planFlows.add(k);
      touchedOther = true;
    } else if (to !== "none") {
      for (const a of to.areas) areaFiles.set(a, [...(areaFiles.get(a) ?? []), file]);
    }
  }

  if (sharedFiles.length > 0)
    return {
      mode: "shared",
      flows: [],
      passes: SHARED_PASSES,
      runs: [],
      report: `shared code changed (${list(sharedFiles, 1)}): every phone test on iPhone 15`,
    };

  const viaImport = expandAreas(areaFiles, input.importers);

  // Flows that runFlow a changed _lib file, directly or through other _lib files.
  const affectedLibs = new Set(changedLibs);
  for (let grew = true; grew; ) {
    grew = false;
    for (const l of input.libs)
      if (!affectedLibs.has(l.name) && l.runs.some((r) => affectedLibs.has(r))) {
        affectedLibs.add(l.name);
        grew = true;
      }
  }
  const viaLib = input.flows
    .filter((f) => f.runs.some((r) => affectedLibs.has(r)))
    .map((f) => f.name);

  const byArea = input.flows
    .filter((f) => f.tags.some((t) => areaFiles.has(t as Area) || viaImport.has(t as Area)))
    .map((f) => f.name);
  const core = areaFiles.size > 0 ? CORE.filter((c) => flowNames.has(c)) : [];

  const chosen = new Set([...byArea, ...changedFlows, ...viaLib, ...planFlows, ...core]);
  const flows = input.flows.map((f) => f.name).filter((n) => chosen.has(n));
  if (flows.length === 0 && areaFiles.size === 0 && !touchedOther)
    return {
      mode: "none",
      flows: [],
      passes: [],
      runs: [],
      report: "only docs/specs/tooling/tests changed: no phone tests",
    };

  const runs = flows.map((flow) => ({ flow, pass: firstPassOf(flow) }));
  const passes = passesOf(flows);
  const lines: string[] = [];
  for (const [a, files] of areaFiles) lines.push(`  ${a.padEnd(10)} <- ${list(files)}`);
  for (const [a, imp] of viaImport) lines.push(`  ${a.padEnd(10)} <- (imported by) ${imp}`);
  if (changedFlows.size > 0)
    lines.push(`  ${"changed".padEnd(10)} ${[...changedFlows].map((f) => `${f}.yaml`).join(", ")}`);
  if (changedLibs.size > 0)
    lines.push(`  ${"_lib".padEnd(10)} ${[...changedLibs].join(", ")} -> ${viaLib.length} flows`);
  if (planFlows.size > 0) lines.push(`  ${"plans".padEnd(10)} ${[...planFlows].join(", ")}`);
  if (core.length > 0) lines.push(`  ${"core".padEnd(10)} ${core.join(", ")}`);
  const per = passes.map((p) => `${runs.filter((r) => r.pass === p).length} on ${p}`).join(", ");
  lines.push(
    `  ${"running".padEnd(10)} ${runs.length} runs ${per ? `(${per})` : ""}; ${input.flows.length - flows.length} flows left to the full --all run`,
  );
  return { mode: "selected", flows, passes, runs, report: lines.join("\n") };
}
