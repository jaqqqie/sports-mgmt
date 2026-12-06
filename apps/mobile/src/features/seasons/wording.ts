/**
 * Every string the seasons screens say (tasks.md T040: the binding wording). Single owner: screens import
 * from here and never inline or edit these. Dates come from `@sm/domain` (`formatShortDate`, `formatDateRange`,
 * `statusLabel`); instants from `formatWhen`. Offline and generic failures use 001's wording (`../common/errors`).
 */
import type { ChangedBy } from "@sm/contracts";
import {
  BASIS_LABELS,
  type DivisionFieldName,
  type DivisionFieldsInput,
  type DivisionIssue,
  formatDateRange,
  formatShortDate,
  SEASON_LIMITS,
  type SeasonFieldName,
  type SeasonIssue,
  SPORT_LABELS,
  teamCountLabel,
} from "@sm/domain";
import { formatWhen } from "../common/format";

export { BASIS_LABELS, formatDateRange, formatShortDate, SPORT_LABELS };

/** The Seasons card on the org page. */
export const CARD = {
  title: "Seasons",
  empty: "No seasons yet",
  newSeason: "New season",
  divisionCount: (n: number): string =>
    n === 0 ? "No divisions" : n === 1 ? "1 division" : `${n} divisions`,
  archived: (n: number): string => `Archived seasons (${n})`,
} as const;

/** The new-season wizard and the Edit season form (step-1 fields). */
export const SEASON_FORM = {
  newTitle: "New season",
  step1: "Step 1 of 2",
  step2: "Step 2 of 2",
  editTitle: "Edit season",
  name: "Season name",
  sport: "Sport",
  startDate: "Start date",
  endDate: "End date",
  ageAsOf: "Grades and ages as of",
  chooseDate: "Choose a date",
  cancel: "Cancel",
  next: "Next: divisions",
  save: "Save",
} as const;

/** Wizard step 2. */
export const STEP2 = {
  heading: (seasonName: string): string => `Divisions for ${seasonName}`,
  startEmpty: "Start empty",
  copy: (sourceName: string): string => `Copy ${sourceName}'s divisions`,
  chooseAnother: "Choose another season",
  copyTeams: (n: number): string => `Also copy team names (${teamCountLabel(n)})`,
  copyTeamsHint: "Names only. Archived teams aren't copied.",
  archivedMark: "Archived",
  youllGet: "You'll get",
  noneToCopy: "No divisions to copy",
  noneToCopyHint: "You can copy divisions once a season has some.",
  create: "Create season",
  sourceGone: "That season was deleted. Choose again.",
  back: "Back",
  /** The accessible name of the group of choices (copy, start empty). */
  choices: "Where the divisions come from",
} as const;

/** Discard dialog copy: the wizard has its own (buttons stay `useDiscardGuard`'s); the edit forms use its default. */
export const DISCARD_WIZARD = {
  title: "Discard this season?",
  message: "What you entered hasn't been saved.",
} as const;

const SEASON_ISSUE_TEXT: Record<SeasonFieldName, string> = {
  name: "Enter a season name.",
  sport: "Choose a sport.",
  startDate: "Choose a start date.",
  endDate: "Choose an end date.",
  ageAsOf: "Choose the date grades and ages count from.",
};
export const SEASON_ERRORS = {
  nameTooLong: `Use ${SEASON_LIMITS.seasonNameMax} characters or fewer.`,
  endBeforeStart: "The end date can't be before the start date.",
  nameTaken: (name: string): string => `Another season in this organization is called ${name}.`,
} as const;

/** The message under a season field for a domain `validateSeasonFields` issue. */
export function seasonFieldError(field: SeasonFieldName, issue: SeasonIssue): string {
  if (issue === "too_long") return SEASON_ERRORS.nameTooLong;
  if (issue === "end_before_start") return SEASON_ERRORS.endBeforeStart;
  return SEASON_ISSUE_TEXT[field];
}

/** The phone-local calendar day of an instant as `YYYY-MM-DD`. */
export function localDay(iso: string): string {
  const d = new Date(iso);
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${mm}-${dd}`;
}

/** The season page. */
export const PAGE = {
  asOf: (iso: string): string => `Grades and ages as of ${formatShortDate(iso)}`,
  divisions: "Divisions",
  noDivisions: "No divisions yet",
  addDivision: "Add a division",
  divisionLimit: `A season can have up to ${SEASON_LIMITS.maxDivisions} divisions.`,
  edit: "Edit season",
  archive: "Archive season",
  archiveConfirm: {
    title: (name: string): string => `Archive ${name}?`,
    message: "It leaves the Seasons card and can't be changed until you restore it.",
    confirm: "Archive",
  },
  delete: "Delete season",
  deleteConfirm: {
    title: (name: string): string => `Delete ${name}?`,
    message: "This can't be undone.",
    confirm: "Delete",
  },
  /** The day it was archived, in the phone's time zone (an instant, unlike the season's own calendar dates). */
  archivedOn: (at: string): string => `Archived ${formatShortDate(localDay(at))}`,
  restore: "Restore season",
  deleted: "This season was deleted.",
  seasonArchived: "This season is archived. Restore it to make changes.",
  seasonNotEmpty: "Remove its divisions first, or archive the season instead.",
} as const;

/** The division form. */
export const DIVISION_FORM = {
  addTitle: "Add a division",
  editTitle: "Edit division",
  name: "Division name",
  basis: "Who can play",
  from: "From",
  to: "To",
  weight: "Weight limit in pounds (optional)",
  save: "Save",
  remove: "Remove division",
  removeConfirm: {
    title: (division: string, season: string): string => `Remove ${division} from ${season}?`,
    message: "You can add it again later.",
    confirm: "Remove",
  },
  removed: "This division was removed.",
  /** `division_limit`: the same text as the card's. */
  limit: PAGE.divisionLimit,
} as const;

const DIVISION_ISSUE_TEXT = {
  nameRequired: "Enter a division name.",
  nameTooLong: `Use ${SEASON_LIMITS.divisionNameMax} characters or fewer.`,
  toBelowFromGrade: "The “to” grade can't be below the “from” grade.",
  toBelowFromAge: "The “to” age can't be below the “from” age.",
  weight: `Enter a whole number from ${SEASON_LIMITS.weightMinLb} to ${SEASON_LIMITS.weightMaxLb}, or leave it empty.`,
} as const;
export const DIVISION_ERRORS = {
  nameTaken: (name: string): string => `Another division in this season is called ${name}.`,
} as const;

/** The message under a division field for a domain `validateDivisionFields` issue (`basis` picks the range wording). */
export function divisionFieldError(
  field: DivisionFieldName,
  issue: DivisionIssue,
  basis: DivisionFieldsInput["basis"],
): string {
  if (field === "name")
    return issue === "too_long"
      ? DIVISION_ISSUE_TEXT.nameTooLong
      : DIVISION_ISSUE_TEXT.nameRequired;
  if (field === "weightLimitLb") return DIVISION_ISSUE_TEXT.weight;
  if (field === "rangeTo" && issue === "from_after_to") {
    return basis === "age"
      ? DIVISION_ISSUE_TEXT.toBelowFromAge
      : DIVISION_ISSUE_TEXT.toBelowFromGrade;
  }
  return "Choose a valid range.";
}

/** The archived list. */
export const ARCHIVED = { title: "Archived seasons" } as const;

/** Edit conflict (FR-014, SI-7): who and when are two separate choices, joined, then "Here's what's saved now." */
const MOMENT_MS = 5 * 60 * 1000;
export const CONFLICT_NOW = "Here's what's saved now.";

export const CONFLICT_YOU = "You";
export const CONFLICT_OTHER = "Another admin";

/** "You" for the caller (002's convention), the name for another admin, "Another admin" when unknown. */
export function conflictWho(changedBy: ChangedBy | null): string {
  if (!changedBy) return CONFLICT_OTHER;
  return changedBy.isMe ? CONFLICT_YOU : changedBy.name;
}

/** "a moment ago" when the change was at most 5 minutes ago, else "at <formatWhen(changedAt)>". */
export function conflictWhen(changedAt: string, now: number = Date.now()): string {
  const age = now - new Date(changedAt).getTime();
  return age <= MOMENT_MS ? "a moment ago" : `at ${formatWhen(changedAt, now)}`;
}

/** "<who> changed this <when>." */
export function conflictSentence(
  changedBy: ChangedBy | null,
  changedAt: string,
  now: number = Date.now(),
): string {
  return `${conflictWho(changedBy)} changed this ${conflictWhen(changedAt, now)}.`;
}

/** The banner text: "Marcus Lee changed this a moment ago. Here's what's saved now." */
export function conflictText(
  changedBy: ChangedBy | null,
  changedAt: string,
  now: number = Date.now(),
): string {
  return `${conflictSentence(changedBy, changedAt, now)} ${CONFLICT_NOW}`;
}

/** 011: the OK-only refusal when a new date range would leave events outside it (contracts "Wording", row "Season events outside"). */
export const SEASON_EVENTS_OUTSIDE = {
  title: (n: number, start: string, end: string): string =>
    `${n} ${n === 1 ? "event falls" : "events fall"} outside ${formatDateRange(start, end)}.`,
  message: "Move or delete them first.",
  ok: "OK",
} as const;
