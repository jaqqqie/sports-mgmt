/**
 * Every string the roster screens say (specs/010-rosters contracts/api.md "Wording"). Single owner: screens import from here
 * and never inline these. `<child>` is a first name, `<First Last>` the full name; counts use singular forms at 1.
 */
import type { RosterPlayer } from "@sm/contracts";
import { gradeLine } from "@sm/domain";
import { dayOf } from "@/features/registration/wording";

/** "5 players", "1 player", "No players". */
export const playersLabel = (n: number): string =>
  n === 0 ? "No players" : n === 1 ? "1 player" : `${n} players`;

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

export const fullName = (c: { firstName: string; lastName: string }): string =>
  `${c.firstName} ${c.lastName}`;

/** "Grade 4 · Age 9" (+ " · Outside range" for the admin's views). */
export const gradeAge = (p: Pick<RosterPlayer, "grade" | "ageOnAsOf">, outside = false): string =>
  `${gradeLine(p.grade)} · Age ${p.ageOnAsOf}${outside ? " · Outside range" : ""}`;

/** The Roster card on the admin team page. */
export const ROSTER = {
  heading: (n: number): string => `Players · ${n}`,
  noTeamLine: (n: number, division: string): string =>
    n === 1 ? `1 child in ${division} has no team` : `${n} children in ${division} have no team`,
  add: "Add players",
  remove: "Remove",
  removeLabel: (name: string): string => `Remove ${name}`,
  empty: "No players yet",
  removeConfirm: {
    title: (name: string, team: string): string => `Take ${name} off ${team}?`,
    message: "The guardians are told.",
    confirm: "Remove",
    cancel: "Cancel",
  },
} as const;

/** Add players (full screen). */
export const ADD = {
  title: (team: string): string => `Add players to ${team}`,
  cancel: "Cancel",
  filterNone: (n: number): string => `No team · ${n}`,
  filterOther: (n: number): string => `On another team · ${n}`,
  rowSecond: (p: RosterPlayer, otherTeam: string | null): string =>
    `${gradeAge(p, p.outsideRange)} · Registered ${dayOf(p.registeredAt)}${otherTeam ? ` · on ${otherTeam}` : ""}`,
  /** Posted on the team page (and announced) when a save found the team or its season archived. */
  archived: (team: string): string => `Nothing was saved. ${team} or its season was archived.`,
  needsDivision: (n: number, season: string): string =>
    n === 1
      ? `1 registration in ${season} needs a division. Place it in a division first.`
      : `${n} registrations in ${season} need a division. Place them in a division first.`,
  emptyNone: (division: string): string => `Everyone in ${division} is on a team.`,
  emptyOther: "No one is on another team.",
  /** The button: nothing ticked, only adds, only moves, or both. */
  submit: (add: number, move: number): string => {
    if (add > 0 && move > 0) return `Add ${add}, move ${move}`;
    if (move > 0) return `Move ${plural(move, "player", "players")}`;
    if (add > 0) return `Add ${plural(add, "player", "players")}`;
    return "Add players";
  },
  /** Announced from the save's `result`, never the ticks. Rows the save left unchanged are not mentioned. */
  saved: (r: { added: number; moved: number }, team: string): string | null => {
    if (r.added > 0 && r.moved > 0)
      return `Added ${plural(r.added, "player", "players")} and moved ${r.moved} to ${team}.`;
    if (r.moved > 0) return `Moved ${plural(r.moved, "player", "players")} to ${team}.`;
    if (r.added > 0) return `Added ${plural(r.added, "player", "players")} to ${team}.`;
    return null;
  },
} as const;

/** The division page's team counts, No team yet card and Assign sheet. */
export const NO_TEAM_YET = {
  heading: (n: number): string => `No team yet · ${n}`,
  assign: "Assign",
  assignLabel: (name: string): string => `Assign ${name}`,
} as const;

export const ASSIGN = {
  title: (name: string): string => `Put ${name} on`,
  team: (team: string, n: number): string => `${team} · ${playersLabel(n)}`,
  cancel: "Cancel",
  /** Announced after a save from the sheet or the Team card. */
  isOn: (name: string, team: string): string => `${name} is on ${team}.`,
  hasNoTeam: (name: string): string => `${name} has no team.`,
} as const;

/** Move, archive and delete refused while a team has players. */
export const TEAM_HAS_PLAYERS = {
  title: (team: string, n: number): string => `${team} has ${plural(n, "player", "players")}`,
  message: "Take them off the team first, then try again.",
  ok: "OK",
} as const;

/** The coach's roster card. */
export const COACH_ROSTER = {
  heading: (n: number): string => `Roster · ${n}`,
  empty: (org: string): string => `No players yet. ${org} adds them.`,
} as const;
