/** Reads the flow files: their `tags:` line and the files they `runFlow`. */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export interface FlowInfo {
  name: string;
  tags: string[] | undefined;
  runs: string[];
}

/** The lib name of a ref: `_lib/x` for `x.yaml`, `_lib/x.js` for a script. Refs from inside `_lib` are relative to it. */
export function parseRuns(text: string, inLib: boolean): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(
    /^\s*(?:-\s*)?(?:runFlow|file):\s*["']?([^\s"']+\.(?:yaml|js))["']?\s*$/gm,
  )) {
    const ref = (m[1] as string).replace(/^\.\//, "");
    const name = ref.startsWith("_lib/")
      ? ref
      : inLib && !ref.includes("/")
        ? `_lib/${ref}`
        : undefined;
    if (name) out.add(name.replace(/\.yaml$/, ""));
  }
  return [...out];
}

export function parseTags(text: string): string[] | undefined {
  const head = text.split(/^---\s*$/m)[0] ?? "";
  const m = /^tags:\s*\[([^\]]*)\]\s*$/m.exec(head);
  if (!m) return undefined;
  return (m[1] as string)
    .split(",")
    .map((t) => t.trim().replace(/^["']|["']$/g, ""))
    .filter((t) => t !== "");
}

export function readFlowText(root: string, name: string): string {
  return readFileSync(join(root, "e2e/flows", `${name}.yaml`), "utf8");
}

export function readFlows(root: string): {
  flows: FlowInfo[];
  libs: { name: string; runs: string[] }[];
} {
  const dir = join(root, "e2e/flows");
  const flows: FlowInfo[] = [];
  const libs: { name: string; runs: string[] }[] = [];
  if (!existsSync(dir)) return { flows, libs };
  for (const f of readdirSync(dir)
    .filter((x) => x.endsWith(".yaml"))
    .sort()) {
    const name = f.slice(0, -".yaml".length);
    const text = readFileSync(join(dir, f), "utf8");
    flows.push({ name, tags: parseTags(text), runs: parseRuns(text, false) });
  }
  if (existsSync(join(dir, "_lib")))
    for (const f of readdirSync(join(dir, "_lib"))
      .filter((x) => x.endsWith(".yaml"))
      .sort()) {
      const text = readFileSync(join(dir, "_lib", f), "utf8");
      libs.push({ name: `_lib/${f.slice(0, -".yaml".length)}`, runs: parseRuns(text, true) });
    }
  return { flows, libs };
}
