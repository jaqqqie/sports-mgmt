/**
 * Every string the Manage root says (020 plan "Wording", binding). Single owner; the root's parts import from here. My teams keeps
 * 006's words (`MY_TEAMS`, `myTeamCaption` in `@/features/coach/wording`); the not-fresh row keeps 015's.
 */

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

export const MANAGE = {
  title: "Manage",
  adminRow: "Organizations and leagues",
} as const;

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

export const TODO = {
  heading: (n: number): string => `To do · ${n}`,
  /** "Fall 2027: 9 sign-ups with no team". */
  signUps: (season: string, n: number): string =>
    `${season}: ${plural(n, "sign-up", "sign-ups")} with no team`,
  confirm: (name: string): string => `Confirm ${name}`,
  staffInvites: (n: number): string =>
    `${plural(n, "staff invite", "staff invites")} waiting for an answer`,
} as const;

export const ORG_CARD = {
  seasons: "Seasons & teams",
  staff: "Staff",
  admins: "Admins",
  seasonCount: (n: number): string => plural(n, "season", "seasons"),
  peopleCount: (n: number): string => plural(n, "person", "people"),
  adminCount: (n: number): string => plural(n, "admin", "admins"),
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
