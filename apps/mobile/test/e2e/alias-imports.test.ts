/**
 * Metro swaps a file for the e2e build only when it is imported by its alias (`@/features/fees/paymentSheet`). A relative
 * import (`./paymentSheet`) or a direct one (`@/features/fees/paymentSheet.e2e`) reaches the file without the swap, so
 * the e2e build runs the real module (013: the Pay button opened nothing in the e2e build). Checks every swapped file.
 */
import { describe, expect, it, jest } from "@jest/globals";

const { resolveE2eAlias, ALIASED } = jest.requireActual("../../metro.e2e-alias") as {
  resolveE2eAlias: (name: string, variant: string | undefined) => string | null;
  ALIASED: string[];
};
// The mobile tsconfig has no Node types: name only what this file uses.
interface Entry {
  name: string;
  isDirectory(): boolean;
}
const fs = jest.requireActual("node:fs") as {
  readdirSync(p: string, o: { withFileTypes: true }): Entry[];
  readFileSync(p: string, enc: "utf8"): string;
};
const path = jest.requireActual("node:path") as {
  join(...p: string[]): string;
  resolve(...p: string[]): string;
  dirname(p: string): string;
  relative(from: string, to: string): string;
};

const SRC = path.join(process.cwd(), "src");
const noExt = (p: string) => p.replace(/\.(tsx?|jsx?)$/, "");

/** Every swapped target (both variants), without extension. */
const targets = new Set(
  ALIASED.flatMap((a) => [resolveE2eAlias(a, "e2e"), resolveE2eAlias(a, "prod")]).filter(
    (p): p is string => p !== null,
  ),
);

/** The file an alias names itself (e.g. `src/e2e/session-link.ts`): what TypeScript and Jest see, never bundled. */
const aliasFiles = new Set(ALIASED.map((a) => noExt(path.join(SRC, a.slice(2)))));

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return sourceFiles(p);
    return /\.(tsx?|jsx?)$/.test(e.name) ? [p] : [];
  });
}

// `import … from "x"`, `export … from "x"`, `import("x")`, `require("x")`; `import type` is erased, so it can't bypass.
const SPEC =
  /(?:^|\n)\s*(import|export)(\s+type)?[^"'\n]*?\sfrom\s+["']([^"']+)["']|(?:import|require)\(\s*["']([^"']+)["']\s*\)/g;

function resolveSpec(file: string, spec: string): string | null {
  if (spec.startsWith("@/")) return noExt(path.join(SRC, spec.slice(2)));
  if (spec.startsWith(".")) return noExt(path.resolve(path.dirname(file), spec));
  return null;
}

describe("swapped e2e files are reached only through their alias", () => {
  it("the alias table lists the swapped files", () => {
    expect(ALIASED.length).toBeGreaterThan(0);
    expect(targets.size).toBe(ALIASED.length * 2);
  });

  it("no source file imports a swapped file by a relative or direct path", () => {
    const hits: string[] = [];
    for (const file of sourceFiles(SRC)) {
      if (aliasFiles.has(noExt(file))) continue;
      const text = fs.readFileSync(file, "utf8");
      for (const m of text.matchAll(SPEC)) {
        if (m[2]) continue; // import type / export type
        const spec = m[3] ?? m[4];
        if (spec === undefined || ALIASED.includes(spec)) continue;
        const resolved = resolveSpec(file, spec);
        if (resolved !== null && targets.has(resolved))
          hits.push(`${path.relative(process.cwd(), file)}: ${spec}`);
      }
    }
    expect(hits).toEqual([]);
  });
});
