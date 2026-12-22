/**
 * What search and the team cards say (020 plan "Wording", binding). Single owner. My teams keeps
 * 006's words (`MY_TEAMS`, `myTeamCaption` in `@/features/coach/wording`).
 */

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

export const SEARCH = {
  label: "Search players, teams and families",
  clear: "Clear",
  players: "Players",
  families: "Families",
  teams: "Teams",
  none: "No matches",
  /** "3 players, 1 family, 2 teams": said when the results change. */
  announce: (players: number, families: number, teams: number): string =>
    [
      plural(players, "player", "players"),
      plural(families, "family", "families"),
      plural(teams, "team", "teams"),
    ].join(", "),
  /** A player's second line: "3rd–4th Navy · Fall 2027" or "No team · Fall 2027". */
  playerLine: (team: string | null, season: string): string => `${team ?? "No team"} · ${season}`,
  /** A family's second line: "Guardian of Leo Ortega". */
  familyLine: (child: string): string => `Guardian of ${child}`,
  /** A team's second line: "3rd–4th · Fall 2027". */
  teamLine: (division: string, season: string): string => `${division} · ${season}`,
} as const;

/** The quick actions under a team card. */
export const QUICK = {
  roster: "Roster",
  schedule: "Schedule",
  chat: "Chat",
} as const;

/** What a screen reader hears for a control that repeats per team or org: "Roster, 3rd–4th Navy". */
export const spoken = (...parts: (string | undefined)[]): string =>
  parts.filter((p): p is string => p !== undefined && p !== "").join(", ");
