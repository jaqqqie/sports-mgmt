/**
 * Every string the registration screens say (specs/009-registration contracts/api.md "Wording (app)"). Single owner:
 * screens import from here and never inline these. `<org>` is the organization's full name everywhere (plan gate Q1);
 * `<child>` is the child's first name (001). Dates come from `@sm/domain`; instants from `localDay`.
 */
import type { SeasonRegistration } from "@sm/contracts";
import {
  formatShortDate,
  gradeLine,
  listAnd,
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

/** Whether sign-ups are open, in a few words: "Open until Jul 15, 2027", "Closed" (the Season screen and the Sign-ups list). */
export function windowLine(r: SeasonRegistration): string {
  if (r.state === "not_opened") return "Not open yet";
  if (r.state === "open")
    return r.closeDate ? `Open until ${formatShortDate(r.closeDate)}` : "Open";
  return r.closedReason === "close_date" && r.closeDate
    ? `Closed ${formatShortDate(r.closeDate)}`
    : "Closed";
}

const noTeam = "No team yet";
const noDivision = "No division yet";

/** The Sign-ups list, by division (039, H-3). */
export const LIST = {
  title: "Sign-ups",
  filterAll: "All",
  filterDivision: "No division",
  filterNone: "No team",
  needsDivision: "Needs a division",
  /** Beside a division's name: "Grades 3–4 · Max 100 lb · 14". */
  groupMeta: (summary: string, n: number): string => `${summary} · ${n}`,
  /** The same under the No team filter: "3 of 14 have no team". */
  groupNoTeam: (n: number, of: number): string =>
    `${n} of ${of} ${n === 1 ? "has" : "have"} no team`,
  allPlaced: "Everyone has a division.",
  noneLeft: "Everyone has a team.",
  noTeam,
  noDivision,
  /** Under the child's name: "Grade 4 · 3rd–4th Blue", "Grade 5 · Outside range". */
  detail: (grade: SchoolGrade, outside: boolean, team: string | null): string =>
    [gradeLine(grade), outside ? "Outside range" : null, team].filter(Boolean).join(" · "),
  place: "Place",
  placeLabel: (name: string): string => `Place ${name}`,
  showAll: (n: number): string => `Show all ${n}`,
  empty: "No sign-ups yet",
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

/** The sign-up, step 1 and the pages that offer none (the guardian's side). */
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
  /** After `noFit`: what happens then, since the choice already made ("let <org> choose") is the last of the list. */
  orgChooses: (org: string): string => `${org} will choose, or pick one.`,
  several: "More than one is recommended. Pick one to continue.",
  otherGrade: "Other grade…",
  submit: (child: string): string => `Sign ${child} up`,
  alreadyRegistered: (child: string, season: string): string =>
    `${child} is already registered for ${season}.`,
  closed: (season: string): string =>
    `Registration for ${season} closed while you were filling this in.`,
  divisionGone: "That division was removed. Choose another.",
  linkGone: "This link doesn't work any more. Ask the organization for a new one.",
} as const;

/** The frame of the three steps (037). */
export const STEPS = {
  of: (n: number, total: number): string => `Step ${n} of ${total}`,
  back: "Back",
  backTo: (n: number): string => `Back to step ${n}`,
  close: "Close sign-up",
  division: (child: string): string => `${possessive(child)} division`,
  where: (season: string, org: string): string => `${season} · ${org}`,
  next: "Continue",
  check: "Check and sign up",
  change: "Change",
  /** "Grade 3 · 3rd–4th · Spring 2028". */
  summary: (grade: string, division: string, season: string): string =>
    `${grade} · ${division} · ${season}`,
  orgChooses: (org: string): string => `${org} will choose the division`,
} as const;

/** The child page: the Seasons card, the confirmation banner and the withdraw dialog. */
export const SEASONS = {
  /** 018: the child page's section (team first in each row). */
  title: "Teams & seasons",
  registered: "Registered",
  none: "Not signed up for a season yet.",
  seeScheduleSpoken: (team: string): string => `See schedule, ${team}`,
  banner: (child: string, season: string, org: string): string =>
    `${child} is registered for ${season} with ${org}.`,
  seasonLine: (season: string, org: string): string => `${season} · ${org}`,
  needsDivision: "Needs a division",
  by: (name: string, isMe: boolean, at: string): string =>
    `Registered by ${isMe ? "you" : name} on ${dayOf(at)}`,
  noTeam: "Team not assigned yet",
  team: (name: string): string => `Team: ${name}`,
  /** "Coach: Ray Dawson (head)", "Coaches: Luis Ortega (head), Kendra Price"; the label comes from role data, one person takes the singular. */
  staff: (g: {
    label: string;
    pluralLabel: string;
    people: readonly { firstName: string; lastName: string; isHead: boolean }[];
  }): string =>
    `${g.people.length === 1 ? g.label : g.pluralLabel}: ${g.people
      .map((p) => `${p.firstName} ${p.lastName}${p.isHead ? " (head)" : ""}`)
      .join(", ")}`,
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

/** The Team card on one registration (010 US2-2/3). */
export const TEAM_CARD = {
  heading: "Team",
  option: (team: string, n: number): string =>
    `${team} · ${n === 0 ? "No players" : n === 1 ? "1 player" : `${n} players`}`,
  now: "now",
  none: "No team",
  save: "Save team",
  needsDivision: (child: string): string => `Place ${child} in a division first.`,
  label: "Team",
} as const;

/** The Place sheet (039, H-4): the division first when there is none, then the team. */
export const PLACE = {
  title: (name: string): string => `Place ${name}`,
  signedUp: (grade: SchoolGrade, by: string, isMe: boolean): string =>
    `${gradeLine(grade)} · signed up by ${isMe ? "you" : by}`,
  chooseDivision: "Choose a division",
  chooseDivisionFirst: "Choose a division first",
  teams: (division: string): string => `Teams in ${division}`,
  noTeams: (division: string): string => `${division} has no teams yet.`,
  recommended: "Recommended",
  now: "now",
  coaches: (staff: readonly { name: string; head: boolean }[]): string =>
    staff.map((s) => (s.head ? `${s.name} (head)` : s.name)).join(", "),
  noHead: (position: string): string => `No ${position.toLowerCase()} yet`,
  /** "Rosa Castillo is told, and joins the team chat." */
  toldTeam: (names: readonly string[]): string =>
    `${listAnd(names)} ${names.length === 1 ? "is told, and joins" : "are told, and join"} the team chat.`,
  toldDivision: (names: readonly string[]): string =>
    `${listAnd(names)} ${names.length === 1 ? "is" : "are"} told. Next: choose a team.`,
  putOn: (child: string, team: string): string => `Put ${child} on ${team}`,
  putIn: (child: string, division: string): string => `Put ${child} in ${division}`,
  pickTeam: "Choose a team",
  pickDivision: "Choose a division",
  changeDivision: "Move to another division",
  backToTeams: "Back to teams",
  /** Announced after the first step. */
  isIn: (name: string, division: string): string => `${name} is in ${division}.`,
  /** What is saved, for an adult who can't change it from here. */
  saved: (name: string, division: string | null, team: string | null): string =>
    division === null
      ? `${name} has no division.`
      : `${name} is in ${division}, ${team ?? "no team yet"}.`,
  /** On the list, when a save fails after its sheet was closed. */
  notSaved: (name: string): string => `${name} was not placed. Try again.`,
  changed: "That choice is no longer there. Choose another.",
} as const;
