/**
 * Every string the team screens say (plan "Wording", binding). Single owner: screens import from here and never
 * inline or edit these. Counts and lines come from `@sm/domain` (`teamCountLabel`, `seasonTeamsLine`,
 * `divisionLimitsLine`); dates from `formatShortDate`. Offline and generic failures use 001's wording.
 */
import {
  type DivisionBasis,
  formatShortDate,
  listAnd,
  TEAM_LIMITS,
  type TeamNameIssue,
  teamCountLabel,
} from "@sm/domain";
import { localDay } from "@/features/seasons/wording";

export { formatShortDate, teamCountLabel };

const LIMIT = `A division can have up to ${TEAM_LIMITS.maxPerDivision} teams, archived ones included.`;

/** The division page. */
export const DIVISION_PAGE = {
  seasonLine: (seasonName: string, basis: DivisionBasis, asOf: string): string =>
    `${seasonName} · ${basis === "grade" ? "grades" : "ages"} as of ${formatShortDate(asOf)}`,
  teams: "Teams",
  noTeams: "No teams yet",
  addTeam: "Add a team",
  teamLimit: LIMIT,
  archivedRow: (n: number): string => `Archived teams (${n})`,
  edit: "Edit division",
  remove: "Remove division",
  removed: "This division was removed.",
} as const;

/** The OK-only dialog when removing a division that still has teams (`n` counts archived ones). */
export const REMOVE_REFUSED = {
  title: (name: string, n: number): string => `${name} still has ${teamCountLabel(n)}`,
  message: (name: string, n: number): string =>
    n === 1
      ? `Move it to another division or delete it, then remove ${name}.`
      : `Move them to another division or delete them, then remove ${name}.`,
  ok: "OK",
  /** 050: `division_has_waitlist`. */
  waitlistTitle: (name: string, n: number): string =>
    `${name} still has ${n} ${n === 1 ? "child" : "children"} waiting`,
  waitlistMessage: "Remove them from the waitlist first.",
} as const;

/** The Add a team form. */
export const TEAM_FORM = {
  addTitle: "Add a team",
  name: "Team name",
  hint: "Each team in the season needs its own name.",
  add: "Add team",
  cancel: "Cancel",
} as const;

const ARCHIVE_NOTE = "It leaves the Teams list. You can restore it later.";
const DELETE_NOTE = "This can't be undone.";
const count = (n: number, one: string): string => `${n} ${n === 1 ? one : `${one}s`}`;

/** The team page's settings (040): rename, move, archive, delete and restore, and why one can't be done now. */
export const TEAM_SETTINGS = {
  heading: "Team settings",
  cancel: "Cancel",
  rename: "Rename",
  renameTitle: (team: string): string => `Rename ${team}`,
  save: "Save",
  move: "Move to another division",
  moveTitle: (team: string): string => `Move ${team}`,
  division: "Division",
  now: "now",
  full: `Full: ${TEAM_LIMITS.maxPerDivision} teams at most`,
  moveTo: (division: string): string => `Move to ${division}`,
  pick: "Choose a division",
  archive: "Archive",
  archiveNote: ARCHIVE_NOTE,
  archiveConfirm: {
    title: (team: string): string => `Archive ${team}?`,
    message: ARCHIVE_NOTE,
    confirm: "Archive",
  },
  delete: "Delete",
  deleteNote: DELETE_NOTE,
  deleteConfirm: {
    title: (team: string): string => `Delete ${team}?`,
    message: DELETE_NOTE,
    confirm: "Delete",
  },
  restore: "Restore team",
  archivedOn: (at: string): string => `Archived ${formatShortDate(localDay(at))}`,
  archivedNote: "You can look but not change anything. Restore it to use it again.",
  archivedReadOnly: "You can look but not change anything.",
  onlyDivision: "This season has no other division.",
  /** Move and archive: "Not while it has 2 players and 15 events to come." */
  blocked: (players: number, events: number): string =>
    `Not while it has ${listAnd([
      ...(players > 0 ? [count(players, "player")] : []),
      ...(events > 0 ? [`${count(events, "event")} to come`] : []),
    ])}.`,
  /** Delete: coaches (invited ones too) and any event, past or cancelled, block it as well. */
  deleteBlocked: (
    players: number,
    staff: string | null,
    events: boolean,
    archivable: boolean,
  ): string =>
    `Not while it has ${listAnd([
      ...(players > 0 ? [count(players, "player")] : []),
      ...(staff ? [staff] : []),
      ...(events ? ["events on its schedule"] : []),
    ])}.${archivable ? " Archive it instead." : ""}`,
} as const;

export const TEAM_ERRORS = {
  required: "Enter a team name.",
  tooLong: `Use ${TEAM_LIMITS.nameMax} characters or fewer.`,
  taken: (name: string): string => `Another team in this season is called ${name}.`,
  limit: LIMIT,
  targetFull: (division: string): string =>
    `${division} already has ${TEAM_LIMITS.maxPerDivision} teams. Choose another division.`,
  targetGone: "That division was removed. Choose again.",
  teamArchived: "This team is archived. Restore it to make changes.",
} as const;

/** The message under the name field for a domain `validateTeamName` issue. */
export const teamNameError = (issue: TeamNameIssue): string =>
  issue === "too_long" ? TEAM_ERRORS.tooLong : TEAM_ERRORS.required;

export const DISCARD_TEAM = {
  title: "Discard this team?",
  message: "What you entered hasn't been saved.",
} as const;

/** The line the division page shows (and announces) after a team write. */
export const NOTICE = {
  renamed: (team: string): string => `Renamed to ${team}.`,
  restored: (team: string): string => `Restored ${team}.`,
  moved: (team: string, division: string): string => `Moved ${team} to ${division}.`,
  archived: (team: string): string => `Archived ${team}.`,
  deleted: (team: string): string => `Deleted ${team}.`,
} as const;

export const TEAM_GONE = "This team was removed.";

export const ARCHIVED_TEAMS = { title: "Archived teams" } as const;

/** 011: the OK-only refusal when a team still has events on its schedule (contracts "Wording", row "Team has events"). */
export const TEAM_HAS_EVENTS = {
  /** Move and archive: the events still to come (not cancelled), counted by the service. */
  toCome: (team: string, n: number): string =>
    `${team} has ${n} ${n === 1 ? "event" : "events"} to come.`,
  toComeMessage: "Cancel or delete them first, then try again.",
  /** Delete: any event, past or cancelled, blocks it, so no count. */
  onSchedule: (team: string): string => `${team} has events on its schedule.`,
  onScheduleMessage: "Archive it instead.",
  ok: "OK",
} as const;
