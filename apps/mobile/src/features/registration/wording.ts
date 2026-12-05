/**
 * Every string the registration screens say (specs/009-registration contracts/api.md "Wording (app)"). Single owner:
 * screens import from here and never inline these. `<org>` is the organization's full name everywhere (plan gate Q1);
 * `<child>` is the child's first name (001). Dates come from `@sm/domain`; instants from `localDay`.
 */
import type { SeasonRegistration } from "@sm/contracts";
import {
  formatShortDate,
  gradeLine,
  possessive,
  rangeLabel,
  type SchoolGrade,
  schoolGradeLabel,
} from "@sm/domain";
import { localDay } from "@/features/seasons/wording";

export { gradeLine, schoolGradeLabel };

/** A registration's instant as a calendar day in the phone's time zone: "Jun 1, 2027". */
export const dayOf = (iso: string): string => formatShortDate(localDay(iso));

/** The Registration card on the season page. */
export const CARD = {
  title: "Registration",
  status: { not_opened: "Not open", open: "Open", closed: "Closed" } as const,
  closes: (date: string | null): string =>
    date === null ? "No close date" : `closes ${formatShortDate(date)}`,
  closedReason: (r: NonNullable<SeasonRegistration["closedReason"]>, closeDate: string | null) => {
    switch (r) {
      case "admin":
        return "Closed by an admin";
      case "close_date":
        return closeDate === null
          ? "The close date passed"
          : `The close date passed (${formatShortDate(closeDate)})`;
      case "season_ended":
        return "The season has ended";
      case "season_archived":
        return "The season is archived";
    }
  },
  counts: (registered: number, needsDivision: number): string =>
    registered === 0
      ? "No registrations yet."
      : `${registered} registered${needsDivision > 0 ? ` · ${needsDivision} need a division` : ""}`,
  open: "Open registration",
  share: "Share registration link",
  see: "See registrations",
  changeDate: "Change close date",
  close: "Close registration",
  noDivisions: "Add a division first.",
  ended: "The season has ended.",
  closeConfirm: {
    title: (season: string): string => `Close registration for ${season}?`,
    message: "Families can't register until you open it again. Registrations stay.",
    confirm: "Close registration",
  },
  /** "<n> registered" on a division row of the season page. */
  divisionCount: (n: number): string => `${n} registered`,
} as const;

/** The Open registration / Change close date sheet. */
export const SHEET = {
  openTitle: (season: string): string => `Open registration for ${season}`,
  dateTitle: "Change close date",
  field: "Close date (optional)",
  help: "Families can register until the end of this day, Central time. Leave empty to keep it open until the season ends.",
  open: "Open registration",
  save: "Save",
  cancel: "Cancel",
  clear: "Remove close date",
  badDate: (end: string): string =>
    `Choose a day on or before the end of the season (${formatShortDate(end)}).`,
  noDivisions: "Add a division first.",
  ended: "The season has ended.",
  closed: "Registration is closed. Open it again to change the close date.",
} as const;

/** The Registrations view (by division). */
export const LIST = {
  total: (n: number): string => `Registrations · ${n}`,
  needsDivision: (n: number): string => `Needs a division · ${n}`,
  group: (name: string, n: number): string => `${name} · ${n}`,
  rowTitle: (name: string, grade: SchoolGrade, outside: boolean): string =>
    `${name} · ${gradeLine(grade)}${outside ? " · Outside range" : ""}`,
  rowSubtitle: (guardians: readonly string[], at: string): string =>
    `${guardians.join(", ")} · ${dayOf(at)}`,
  showAll: (n: number): string => `Show all ${n}`,
  empty: "No registrations yet.",
  lostAccess: (org: string): string => `You no longer have access to registrations for ${org}.`,
  lostAccessPrefix: "You no longer have access to registrations for ",
} as const;

/** One registration, as the org sees it. */
export const VIEW = {
  born: (dob: string, age: number, asOf: string): string =>
    `Born ${formatShortDate(dob)} · Age ${age} on ${formatShortDate(asOf)}`,
  grade: (g: SchoolGrade): string => `${gradeLine(g)} (from the guardian)`,
  division: (name: string): string => name,
  divisionOutside: (name: string, recommended: readonly string[]): string =>
    recommended.length > 0
      ? `${name} · Outside range · recommended: ${recommended.join(", ")}`
      : `${name} · Outside range`,
  asked: (org: string): string => `The guardian asked ${org} to choose.`,
  recommended: (names: readonly string[]): string => `Recommended: ${names.join(", ")}`,
  noFit: (g: SchoolGrade): string => `No division takes ${gradeLine(g)}.`,
  guardians: "Guardians",
  registeredBy: (name: string, isMe: boolean, at: string): string =>
    `Registered by ${isMe ? "You" : name} on ${dayOf(at)}`,
  pickerLabel: "Division",
  place: "Place in division",
  move: "Move to division",
  remove: "Remove registration",
  removeConfirm: {
    title: (child: string, season: string): string =>
      `Remove ${possessive(child)} registration for ${season}?`,
    message: "The guardians are told.",
    confirm: "Remove",
  },
  divisionGone: "That division was removed. Choose another.",
  archived: "This season is archived. Restore it to make changes.",
  gone: "This registration is no longer active.",
} as const;

/** The link page and the register form (the guardian's side). */
export const SIGN_UP = {
  title: "Registration",
  asOf: (iso: string): string => `Grades and ages as of ${formatShortDate(iso)}`,
  divisions: "Divisions",
  closes: (date: string | null): string =>
    date === null
      ? "Registration is open until the season ends."
      : `Registration closes ${formatShortDate(date)}.`,
  fees: (org: string): string => `Fees are paid to ${org} outside the app.`,
  children: "Your children",
  register: "Register",
  already: (division: string | null): string =>
    `Already registered · ${division ?? "Needs a division"}`,
  noChildren: "You haven't added a child yet.",
  addChild: "Add a child",
  closed: (season: string): string => `Registration for ${season} is closed.`,
  notOpen: (season: string): string => `${season} isn't open for registration.`,
  invalid: "This link doesn't work. Ask the organization for a new one.",
  unavailable: "This registration page isn't available. Go back and open the link again.",
} as const;

export const FORM = {
  heading: (child: string): string => `Register ${child}`,
  gradeQuestion: (child: string, schoolYear: string): string =>
    `${possessive(child)} grade in the ${schoolYear}`,
  divisionHeading: "Division",
  recommended: "Recommended",
  letOrgChoose: (org: string): string => `Not sure: let ${org} choose`,
  noFit: (g: SchoolGrade, season: string): string =>
    `${gradeLine(g)} isn't in any ${season} division.`,
  offRange: (
    division: string,
    basis: "grade" | "age",
    from: number,
    to: number,
    org: string,
    child: string,
  ): string =>
    `${division} is for ${rangeLabel(basis, from, to).toLowerCase()}. ${org} may move ${child}.`,
  canMove: (org: string, child: string): string => `${org} can move ${child} if needed.`,
  submit: (child: string): string => `Register ${child}`,
  alreadyRegistered: (child: string, season: string): string =>
    `${child} is already registered for ${season}.`,
  closed: (season: string): string =>
    `Registration for ${season} closed while you were filling this in.`,
  divisionGone: "That division was removed. Choose another.",
  linkGone: "This link doesn't work any more. Ask the organization for a new one.",
} as const;

/** The child page: the Seasons card, the confirmation banner and the withdraw dialog. */
export const SEASONS = {
  title: "Seasons",
  banner: (child: string, season: string, org: string): string =>
    `${child} is registered for ${season} with ${org}.`,
  seasonLine: (season: string, org: string): string => `${season} · ${org}`,
  needsDivision: "Needs a division",
  by: (name: string, isMe: boolean, at: string): string =>
    `Registered by ${isMe ? "you" : name} on ${dayOf(at)}`,
  noTeam: "Team not assigned yet",
  withdraw: "Withdraw",
  ask: (org: string): string => `To withdraw, ask ${org}.`,
  confirm: {
    title: (child: string, season: string): string => `Withdraw ${child} from ${season}?`,
    message: "The other guardians are told.",
    confirm: "Withdraw",
  },
  started: (season: string, org: string): string =>
    `${season} has started. To withdraw, ask ${org}.`,
} as const;

/** Refusals on removing a division or deleting a season that hold registrations (FR-015, spec "Changed after approval"). */
export const REFUSED = {
  divisionTitle: (name: string, n: number): string =>
    `${name} still has ${n} ${n === 1 ? "registration" : "registrations"}`,
  divisionMessage: (n: number): string =>
    n === 1
      ? "Move or remove its registration first."
      : `Move or remove its ${n} registrations first.`,
  seasonHasRegistrations: "This season has registrations. Archive it instead.",
} as const;

/** Is this gone-notice the registrations one (shown on the org page) rather than Kids' "no longer an admin"? */
export const isLostRegistrationsNotice = (message: string): boolean =>
  message.startsWith(LIST.lostAccessPrefix);
