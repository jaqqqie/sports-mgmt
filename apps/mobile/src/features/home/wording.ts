/**
 * Every string Home and the Schedule list say (specs/015-home-tabs contracts/api.md "Wording"). Event words are today's
 * (`@sm/domain`: `eventTitle`, `eventLine`, `changedText`, `dayLabel`, `listAnd`; `features/schedules/wording`); only the 015 ones are here.
 * Dates and times come from `@sm/domain`, never from `Intl`.
 */
import {
  changedText,
  dayLabel,
  eventLine,
  eventTitle,
  formatShortDate,
  listAnd,
  timeLabel,
  weekdayName,
} from "@sm/domain";
import type { FamilyEvent } from "./familyApi";

export const HOME = {
  nothingToday: "Nothing on today",
  nextUp: "Next up",
  fullSchedule: "Full schedule",
  chat: "Chat",
  allChats: "All chats",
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

/** The Home heading: "Saturday, Dec 12" (weekday name, then the month and day of `dayLabel`). */
export function headingDate(iso: string): string {
  const short = dayLabel(iso);
  return `${weekdayName(iso)}, ${short.slice(short.indexOf(", ") + 2)}`;
}

/** "2 events today" / "1 event today" / "Nothing on today". */
export function eventsToday(n: number): string {
  if (n === 0) return HOME.nothingToday;
  return `${n} event${n === 1 ? "" : "s"} today`;
}

export const kindWord = (e: Pick<FamilyEvent, "kind">): string =>
  e.kind === "game" ? "Game" : "Practice";

/** "Hawks 10U · Game vs Riverside". */
export const cardTitle = (e: FamilyEvent): string => `${e.team.name} · ${eventTitle(e)}`;

/** The banner card's team line (023 US2-1): "3rd–4th Navy" for a practice, "Hawks 10U vs Riverside" for a game; the card's
 * top line already says the kind. `cardTitle` stays for the spoken label's sources and the phone calendar. */
export const cardTeamLine = (e: Pick<FamilyEvent, "kind" | "opponent" | "team">): string =>
  e.kind === "game" ? `${e.team.name} vs ${e.opponent ?? "TBD"}` : e.team.name;

/** "Arrive 8:30 AM". */
export const arriveLine = (time: string): string => `Arrive ${timeLabel(time)}`;

/** "card 1 of 2" (the banner card's position, spoken). */
export const cardPosition = (index: number, count: number): string =>
  `card ${index + 1} of ${count}`;

/** "3 of 9". */
export const counter = (index: number, count: number): string => `${index + 1} of ${count}`;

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
  confirm: (child: string, accepter: string): string =>
    `${child} · ${accepter} accepted the guardian invite`,
  review: "Review",
  reviewSpoken: (child: string, accepter: string): string => `Review ${accepter} for ${child}`,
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
  weekdays: ["S", "M", "T", "W", "T", "F", "S"],
  nothingThisDay: "Nothing on this day",
  nothingThisMonth: "Nothing scheduled this month",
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
