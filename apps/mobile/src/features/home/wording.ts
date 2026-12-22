/**
 * Every string Home and the Schedule list say (specs/015-home-tabs contracts/api.md "Wording"). Event words are today's
 * (`@sm/domain`: `eventTitle`, `eventLine`, `changedText`, `dayLabel`, `listAnd`; `features/schedules/wording`); only the 015 ones are here.
 * Dates and times come from `@sm/domain`, never from `Intl`.
 */
import {
  changedText,
  eventLine,
  eventTitle,
  formatShortDate,
  listAnd,
  timeLabel,
  weekdayName,
} from "@sm/domain";
import type { FamilyEvent } from "./familyApi";

export const HOME = {
  nextUp: "Next up",
  thisWeek: "This week",
  nothingElse: "Nothing else this week",
  everyone: "Everyone",
  fullSchedule: "Full schedule",
  admin: "Admin",
  adminMode: "Admin mode",
  account: "Account",
  activity: "Activity",
  scheduleHeading: "Schedule",
  nothingScheduled: "Nothing scheduled",
  noChildren: "No children yet",
  noChildrenBody: "Add a child to see their games and practices here.",
  addChild: "Add a child",
  changed: "Changed",
} as const;

/** "2027-09-11" from a phone's date (its own zone). */
export function isoOfDate(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export const kindWord = (e: Pick<FamilyEvent, "kind">): string =>
  e.kind === "game" ? "Game" : "Practice";

/** "Hawks 10U · Game vs Riverside". */
export const cardTitle = (e: FamilyEvent): string => `${e.team.name} · ${eventTitle(e)}`;

/** The Next up card's team line (023 US2-1): "3rd–4th Navy" for a practice, "Hawks 10U vs Riverside" for a game; the card's
 * top line already says the kind. `cardTitle` stays for the spoken label's sources and the phone calendar. */
export const cardTeamLine = (e: Pick<FamilyEvent, "kind" | "opponent" | "team">): string =>
  e.kind === "game" ? `${e.team.name} vs ${e.opponent ?? "TBD"}` : e.team.name;

/** "Arrive 8:30 AM". */
export const arriveLine = (time: string): string => `Arrive ${timeLabel(time)}`;

/** "Ava and Ben": the adult's children on the event's team. */
export const childNames = (e: FamilyEvent): string => listAnd(e.children.map((c) => c.name));

/** The child whose event page a tap opens: the server sends the children by display name, so the first is first by first name. */
export const firstChild = (e: FamilyEvent): FamilyEvent["children"][number] => {
  const first = e.children[0];
  if (!first) throw new Error("a family event always has a child");
  return first;
};

/** The unchanged "Changed: was …" sentence of today's schedule rows. */
export const changedLine = (e: FamilyEvent): string | null => changedText(e);

/** A row's team-and-event line: "Hawks 10U · Game vs Riverside · 9:00 AM". */
export const rowTitle = (e: FamilyEvent): string => `${e.team.name} · ${eventLine(e)}`;

/** Needs you (specs/016-needs-you contracts/api.md "Wording"). `children` is `listAnd` of the names, in the server's order. */
export const NEEDS = {
  heading: "Needs you",
  signUp: (children: string, season: string, closeDate: string | null): string =>
    closeDate === null
      ? `${children} · ${season} sign-up is open`
      : `${children} · ${season} sign-up closes ${formatShortDate(closeDate)}`,
  signUpButton: "Sign up",
  signUpSpoken: (children: string, season: string): string => `Sign up ${children} for ${season}`,
} as const;

/** The Schedule tab's List / Month switch, child chips and Month view (specs/017-schedule-month plan "Wording"). */
export const SCHEDULE_VIEW = {
  list: "List",
  month: "Month",
  all: "All",
  previousMonth: "Previous month",
  nextMonth: "Next month",
  weekdays: ["M", "T", "W", "T", "F", "S", "S"],
  nothingThisDay: "Nothing on this day",
  nothingThisMonth: "Nothing scheduled this month",
  seeMoreInMonth: "See more in Month",
  nothingInWeeks: "Nothing in the next 4 weeks",
} as const;

/** "Add these to my phone's calendar" (specs/017-schedule-month US2, plan "Wording"). */
export const CALENDAR = {
  link: "Add these to my phone's calendar",
  getting: "Getting events…",
  question: (n: number): string => `Add ${n} event${n === 1 ? "" : "s"} to your phone's calendar?`,
  body: "Changes made later won't update your calendar.",
  add: "Add",
  cancel: "Cancel",
  added: (added: number, already: number): string =>
    added === 0
      ? already === 1
        ? "It was already there"
        : `All ${already} were already there`
      : already === 0
        ? `${added} event${added === 1 ? "" : "s"} added`
        : `${added} event${added === 1 ? "" : "s"} added · ${already} ${already === 1 ? "was" : "were"} already there`,
  denied: "Calendar access is off. Turn it on in Settings to add events.",
  openSettings: "Open Settings",
  failed: "Couldn't add the events. Try again.",
  nothing: "Nothing to add: every event is cancelled or over.",
  notes: (children: string): string => `${children} · from the Sports app`,
} as const;

/** A This week row's time line: "9:00 AM · arrive by 8:15 AM", or "Now 11:00 AM · was 10:00 AM" when the start moved. */
export const weekTimeLine = (e: FamilyEvent): string => {
  const time = timeLabel(e.startTime);
  const was = e.changed?.was.startTime;
  const when = was === undefined ? time : `Now ${time} · was ${timeLabel(was)}`;
  return e.arriveTime ? `${when} · arrive by ${timeLabel(e.arriveTime)}` : when;
};

/** The "Changed: was …" sentence a This week row adds, unless the start time alone moved (its time line says that). */
export const weekChangedLine = (e: FamilyEvent): string | null => {
  const was = e.changed?.was;
  if (!was) return null;
  const onlyStart = Object.keys(was).every((k) => k === "startTime");
  return onlyStart ? null : changedLine(e);
};

/** A This week row's date block: "THU" and "9". */
export const dateBlock = (date: string): { weekday: string; day: string } => ({
  weekday: weekdayName(date).slice(0, 3).toUpperCase(),
  day: String(Number(date.slice(8, 10))),
});
