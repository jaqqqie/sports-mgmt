/**
 * Every string the team screens say (plan "Wording", binding). Single owner: screens import from here and never
 * inline or edit these. Counts and lines come from `@sm/domain` (`teamCountLabel`, `seasonTeamsLine`,
 * `divisionLimitsLine`); dates from `formatShortDate`. Offline and generic failures use 001's wording.
 */
import {
  type DivisionBasis,
  formatShortDate,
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
} as const;

/** The Add and Edit team forms. */
export const TEAM_FORM = {
  addTitle: "Add a team",
  editTitle: "Edit team",
  name: "Team name",
  hint: "Each team in the season needs its own name.",
  add: "Add team",
  save: "Save",
  cancel: "Cancel",
  division: "Division",
  archive: "Archive team",
  archiveConfirm: {
    title: (team: string): string => `Archive ${team}?`,
    message: "It leaves the Teams card. You can restore it later.",
    confirm: "Archive",
  },
  delete: "Delete team",
  deleteConfirm: {
    title: (team: string): string => `Delete ${team}?`,
    message: "This can't be undone.",
    confirm: "Delete",
  },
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
  moved: (team: string, division: string): string => `Moved ${team} to ${division}.`,
  archived: (team: string): string => `Archived ${team}.`,
  deleted: (team: string): string => `Deleted ${team}.`,
} as const;

/** The read-only team view (archived team, or archived season). */
export const TEAM_VIEW = {
  archivedLine: (division: string, at: string): string =>
    `${division} · Archived ${formatShortDate(localDay(at))}`,
  activeLine: (division: string): string => division,
  restore: "Restore team",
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
