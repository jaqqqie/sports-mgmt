/**
 * A reverse import graph over the app and API sources (spec 003 review): `importers[target]` lists the files
 * that import `target`, so a change to a module also selects the areas of the code that depends on it.
 * Regex based, no parser: static `import … from`, `export … from`, side-effect `import "x"`, `import("x")`, `require("x")`.
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, posix } from "node:path";

const SOURCE = /^(?:apps\/mobile\/src|apps\/api\/src|packages\/[^/]+\/src)\/.+\.(?:ts|tsx|js|mjs)$/;
const EXTS = [".ts", ".tsx", ".js", ".jsx", ".mjs"];
const SPEC = [
  /(?:import|export)\s[^'"`;]*?from\s*["']([^"']+)["']/g,
  /import\s*["']([^"']+)["']/g,
  /import\(\s*["']([^"']+)["']\s*\)/g,
  /require\(\s*["']([^"']+)["']\s*\)/g,
];

export function specifiers(text: string): string[] {
  const out = new Set<string>();
  for (const re of SPEC) for (const m of text.matchAll(re)) out.add(m[1] as string);
  return [...out];
}

/** The known file a path (without or with an extension, or a folder) points at. */
function pick(base: string, known: Set<string>): string | undefined {
  const stem = base.replace(/\.(?:js|jsx|mjs)$/, "");
  const cands = [
    base,
    ...EXTS.map((e) => stem + e),
    ...EXTS.map((e) => `${base}${e}`),
    ...EXTS.map((e) => `${base}/index${e}`),
  ];
  return cands.find((c) => known.has(c));
}

export function resolveSpec(
  root: string,
  from: string,
  spec: string,
  known: Set<string>,
): string | undefined {
  if (spec.startsWith(".")) return pick(posix.normalize(posix.join(dirname(from), spec)), known);
  if (spec.startsWith("@/") && from.startsWith("apps/mobile/"))
    return pick(`apps/mobile/src/${spec.slice(2)}`, known);
  const m = /^@sm\/([^/]+)(?:\/(.+))?$/.exec(spec);
  if (!m) return undefined;
  const pkg = `packages/${m[1]}`;
  if (m[2]) return pick(`${pkg}/src/${m[2]}`, known);
  const manifest = join(root, pkg, "package.json");
  if (existsSync(manifest)) {
    const main = (JSON.parse(readFileSync(manifest, "utf8")) as { main?: string }).main;
    if (main) return pick(posix.normalize(`${pkg}/${main}`), known);
  }
  return pick(`${pkg}/src/index`, known);
}

export function buildImporters(root: string, files: string[]): Record<string, string[]> {
  const sources = files.filter((f) => SOURCE.test(f) && existsSync(join(root, f)));
  const known = new Set(sources);
  const importers: Record<string, string[]> = {};
  for (const from of sources) {
    const text = readFileSync(join(root, from), "utf8");
    const targets = new Set<string>();
    for (const spec of specifiers(text)) {
      const to = resolveSpec(root, from, spec, known);
      if (to && to !== from) targets.add(to);
    }
    for (const to of targets) {
      const list = importers[to] ?? [];
      list.push(from);
      importers[to] = list;
    }
  }
  return importers;
}
