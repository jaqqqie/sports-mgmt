/**
 * Teams (005): limits, natural name order, name validation and count labels. Pure; the database
 * enforces the same limits (data-model §2).
 */

export const TEAM_LIMITS = { nameMax: 40, maxPerDivision: 20 } as const;

function cmp(a: string | number, b: string | number): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function tokens(s: string): string[] {
  return s.toLowerCase().match(/\d+|\D+/g) ?? [];
}

function cmpToken(a: string, b: string): number {
  const aDigits = /^\d/.test(a);
  const bDigits = /^\d/.test(b);
  if (aDigits && bDigits) {
    const x = a.replace(/^0+/, "");
    const y = b.replace(/^0+/, "");
    return cmp(x.length, y.length) || cmp(x, y);
  }
  return cmp(a, b);
}

function naturalCompare(a: string, b: string): number {
  const ta = tokens(a);
  const tb = tokens(b);
  const n = Math.min(ta.length, tb.length);
  for (let i = 0; i < n; i++) {
    const c = cmpToken(ta[i] as string, tb[i] as string);
    if (c !== 0) return c;
  }
  return cmp(ta.length, tb.length);
}

/** Natural order ("Team 2" before "Team 10"), case-insensitive, then the raw name, then id. */
export function compareTeamNames(
  a: { id: string; name: string },
  b: { id: string; name: string },
): number {
  return naturalCompare(a.name, b.name) || cmp(a.name, b.name) || cmp(a.id, b.id);
}

export type TeamNameIssue = "required" | "too_long";

/** Null when valid. The name is trimmed first. */
export function validateTeamName(name: string): TeamNameIssue | null {
  const t = name.trim();
  if (t === "") return "required";
  if (t.length > TEAM_LIMITS.nameMax) return "too_long";
  return null;
}

/** "No teams", "1 team", "3 teams". */
export function teamCountLabel(n: number): string {
  if (n <= 0) return "No teams";
  return n === 1 ? "1 team" : `${n} teams`;
}

/** "8 teams in 4 divisions", "1 team in 1 division", "No teams yet". */
export function seasonTeamsLine(teams: number, divisions: number): string {
  if (teams <= 0) return "No teams yet";
  const d = divisions === 1 ? "1 division" : `${divisions} divisions`;
  return `${teams === 1 ? "1 team" : `${teams} teams`} in ${d}`;
}
