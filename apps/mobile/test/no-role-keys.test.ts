/**
 * T012 [FR-003] [SC-005] No app source compares against a role key.
 * Every access decision in the app (tabs, cards, buttons) asks about a permission or a count the service computed
 * (`OrgDetail.permissions`, `LeagueDetail.permissions`, `me.admin.orgCount`, `me.admin.leagueCount`, `me.teams.count`, `can` flags); role words come from
 * `RoleDefinition` (`label`, `pluralLabel`, `positions`). A role key such as "org_admin" or "coach" is opaque data to the
 * app (contracts: `RoleDefinition.key`), so a role added later needs no app release.
 *
 * Scans every `.ts` / `.tsx` file under `apps/mobile/src` (comments removed) for:
 *  - a string literal that is exactly a role key the product knows today or names in the spec ("org_admin", "coach",
 *    "team_manager", "treasurer", "registrar", and, since 008b, "league_admin"), and
 *  - a comparison of a role key with any literal (`roleKey === "x"`, `role.key !== 'x'`, `.roleKey == ...`).
 * The scanner itself is proved on planted samples, so the test can't pass by scanning nothing.
 */

import { describe, expect, it, jest } from "@jest/globals";

const { readdirSync, readFileSync, statSync } = jest.requireActual("node:fs") as {
  readdirSync(dir: string): string[];
  readFileSync(path: string, encoding: "utf8"): string;
  statSync(path: string): { isDirectory(): boolean };
};
const { join } = jest.requireActual("node:path") as { join(...parts: string[]): string };
declare const __dirname: string;

const SRC = join(__dirname, "..", "src");
const ROLE_KEYS = ["org_admin", "coach", "team_manager", "treasurer", "registrar", "league_admin"];

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return /\.tsx?$/.test(name) ? [path] : [];
  });
}

/** Remove comments, keeping string contents (a `//` inside a string, e.g. a URL, stays). */
function stripComments(source: string): string {
  let out = "";
  let i = 0;
  while (i < source.length) {
    const c = source[i] as string;
    const next = source[i + 1];
    if (c === "/" && next === "/") {
      while (i < source.length && source[i] !== "\n") i++;
    } else if (c === "/" && next === "*") {
      i += 2;
      while (i < source.length && !(source[i] === "*" && source[i + 1] === "/")) i++;
      i += 2;
    } else if (c === '"' || c === "'" || c === "`") {
      const quote = c;
      out += c;
      i++;
      while (i < source.length && source[i] !== quote) {
        if (source[i] === "\\") {
          out += source[i] as string;
          i++;
        }
        out += source[i] ?? "";
        i++;
      }
      out += quote;
      i++;
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

const KEY_LITERAL = new RegExp(`(["'\`])(${ROLE_KEYS.join("|")})\\1`, "g");
const ROLE_COMPARE = /\b(?:roleKey|role\.key)\s*[!=]==?\s*["'`]/g;
// Behaviour must not come from label text either: a comparison of a label-ish value with a role or position word.
const LABEL_WORDS = "Admin|Head|Assistant|Coach|Team manager";
const LABEL_COMPARE = new RegExp(
  `\\b(?:roleLabel|positionLabel|role\\.label|label)\\s*[!=]==?\\s*(["'\`])(?:${LABEL_WORDS})\\1|(["'\`])(?:${LABEL_WORDS})\\2\\s*[!=]==?\\s*(?:roleLabel|positionLabel|role\\.label|label)\\b|\\b(?:roleLabel|positionLabel|role\\.label)\\s*\\.\\s*(?:startsWith|includes)\\(|(?:roleLabel|positionLabel)\\b[^;\\n]*\\.test\\(|\\.test\\([^)\\n]*(?:roleLabel|positionLabel)`,
  "g",
);

function findViolations(source: string): string[] {
  const code = stripComments(source);
  return [
    ...code.matchAll(KEY_LITERAL),
    ...code.matchAll(ROLE_COMPARE),
    ...code.matchAll(LABEL_COMPARE),
  ].map((m) => m[0]);
}

describe("[FR-003] the scanner", () => {
  it("finds a role key literal in any quote style", () => {
    expect(findViolations(`if (x === "org_admin") {}`)).toEqual(['"org_admin"']);
    expect(findViolations(`const k = 'coach';`)).toEqual(["'coach'"]);
    expect(findViolations("const k = `treasurer`;")).toEqual(["`treasurer`"]);
    expect(findViolations(`if (role === "league_admin") {}`)).toEqual(['"league_admin"']);
  });

  it("finds a comparison of a role value with a literal, even for a key it has never heard of", () => {
    expect(findViolations(`m.roleKey === "scorekeeper"`)).toHaveLength(1);
    expect(findViolations(`if (role.key !== 'x') {}`)).toHaveLength(1);
  });

  it("ignores comments and words that merely contain a key", () => {
    expect(findViolations(`// the "coach" role is data\n/* "org_admin" */ const a = 1;`)).toEqual(
      [],
    );
    expect(findViolations(`const coachSheet = "coach-sheet"; const labels = "Coach";`)).toEqual([]);
    expect(findViolations(`position === "head"`)).toEqual([]);
  });

  it("finds a comparison of a role or position label with a label word", () => {
    expect(findViolations(`n.roleLabel === "Admin"`)).toHaveLength(1);
    expect(findViolations(`"Head" !== positionLabel`)).toHaveLength(1);
    expect(findViolations(`positionLabel.startsWith("Head")`)).toHaveLength(1);
    expect(findViolations(`/^head/i.test(positionLabel)`)).toHaveLength(1);
    expect(findViolations(`const label = "Admin"; <Heading label="Coach" />`)).toEqual([]);
  });

  it("keeps a // inside a string (a URL) from hiding the rest of the line", () => {
    expect(findViolations(`const u = "https://x.test"; const k = "coach";`)).toEqual(['"coach"']);
  });
});

describe("[FR-003] [SC-005] apps/mobile/src", () => {
  const all = files(SRC);

  it("scans the app (a wrong path would pass vacuously)", () => {
    expect(all.length).toBeGreaterThan(100);
    expect(all.some((f) => f.endsWith("app/(tabs)/_layout.tsx"))).toBe(true);
    // 008b: the league files are in the scan.
    for (const f of ["features/admin/LeaguePage.tsx", "features/admin/useLeagueQueries.ts"]) {
      expect(all.some((p) => p.endsWith(f))).toBe(true);
    }
    expect(all.some((f) => f.endsWith("league/[leagueId]/members.tsx"))).toBe(true);
  });

  it("no file compares against a role key or contains one as a string literal", () => {
    const found = all.flatMap((f) =>
      findViolations(readFileSync(f, "utf8")).map((v) => `${f.slice(SRC.length + 1)}: ${v}`),
    );
    expect(found).toEqual([]);
  });
});
