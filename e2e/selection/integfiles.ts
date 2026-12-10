/** The API integration test files and the areas each declares on line 1 (`// areas: a, b`; spec 003b D1). */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const INTEG_DIR = "apps/api/test/integration";
const TEST_FILE = /^(.+)\.test\.ts$/;

/** The areas on the first line of a test file's text; [] when line 1 isn't `// areas: …`. */
export function parseIntegAreas(text: string): string[] {
  const first = (text.split("\n")[0] ?? "").replace(/\r$/, "");
  const m = /^\/\/ areas:(.*)$/.exec(first);
  if (!m) return [];
  return (m[1] as string)
    .split(",")
    .map((a) => a.trim())
    .filter((a) => a !== "");
}

/** Every `*.test.ts` in the integration directory (helpers are not test files), sorted by name. */
export function readIntegFiles(root: string): { name: string; areas: string[] }[] {
  const dir = join(root, INTEG_DIR);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .map((f) => TEST_FILE.exec(f)?.[1])
    .filter((n): n is string => n !== undefined && !n.endsWith(".d"))
    .sort()
    .map((name) => ({
      name,
      areas: parseIntegAreas(readFileSync(join(dir, `${name}.test.ts`), "utf8")),
    }));
}
