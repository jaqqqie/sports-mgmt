/**
 * 014 T005 [US1] [SC-002] The old row components are gone: no file under `src/` imports or re-exports `ListItem` or
 * `PressableRow`, and neither file exists. Row is the one row (plan D2).
 */

import { describe, expect, it, jest } from "@jest/globals";

// Same pattern as no-role-keys.test.ts: the app's tsconfig has no Node types.
type Dirent = { name: string; isDirectory(): boolean };
const { existsSync, readdirSync, readFileSync } = jest.requireActual("node:fs") as {
  existsSync(path: string): boolean;
  readdirSync(dir: string, options: { withFileTypes: true }): Dirent[];
  readFileSync(path: string, encoding: "utf8"): string;
};
const { join } = jest.requireActual("node:path") as { join(...parts: string[]): string };
declare const __dirname: string;

const SRC = join(__dirname, "..", "..", "src");

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e: Dirent) =>
    e.isDirectory()
      ? files(join(dir, e.name))
      : /\.(ts|tsx)$/.test(e.name)
        ? [join(dir, e.name)]
        : [],
  );
}

const NAMED = /(?:import|export)\s+(?:type\s+)?\{[^}]*\b(?:ListItem|PressableRow)\b[^}]*\}\s*from/;
const PATH = /from\s+["'][^"']*\/(?:ListItem|PressableRow)["']/;

describe("[SC-002] no old rows", () => {
  it("sees the source tree (the scan is not empty)", () => {
    expect(files(SRC).length).toBeGreaterThan(100);
  });

  it("no file under src imports or exports ListItem or PressableRow", () => {
    const offenders = files(SRC).filter((f) => {
      const text = readFileSync(f, "utf8");
      return NAMED.test(text) || PATH.test(text);
    });
    expect(offenders.map((f) => f.slice(SRC.length + 1))).toEqual([]);
  });

  it("src/ui/ListItem.tsx and src/ui/PressableRow.tsx are deleted", () => {
    expect(existsSync(join(SRC, "ui", "ListItem.tsx"))).toBe(false);
    expect(existsSync(join(SRC, "ui", "PressableRow.tsx"))).toBe(false);
  });
});
