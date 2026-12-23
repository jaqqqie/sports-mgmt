/** Every string of the waitlist screens (050). Screens import from here and never inline them. */
import type { Division } from "@sm/contracts";
import { formatShortDate, gradeLine, type SchoolGrade } from "@sm/domain";

/** "1st", "2nd", "3rd", "4th", "11th", "22nd". */
export function ordinal(n: number): string {
  const teens = n % 100 >= 11 && n % 100 <= 13;
  const suffix = teens ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th");
  return `${n}${suffix}`;
}

const places = (n: number): string => (n === 1 ? "1 place" : `${n} places`);

/** The family's side: step 2, the join page, step 1 and the check. */
export const JOIN = {
  placesLeft: (n: number): string => `${places(n)} left`,
  full: "Full",
  fullWaitlist: "Full · waitlist",
  inLineAlready: (child: string, division: string): string =>
    `${child} is already in line for ${division}.`,
  heading: (division: string): string => `${division} is full`,
  card: "Join the waitlist",
  position: (child: string, n: number): string =>
    `${child} would be ${ordinal(n)} in line. It costs nothing today.`,
  ifOpens: (org: string): string =>
    `If a place opens, ${org} offers it, you get a message, and you then have some days to finish the sign-up.`,
  chooses: (org: string): string => `${org} decides whom to offer a place.`,
  nothingYet: "No waivers, sizes or documents until you have a place.",
  join: "Join the waitlist · $0",
  other: "Pick another division",
  joined: (child: string, division: string): string =>
    `${child} is on the waitlist for ${division}.`,
  inLine: (division: string, position: number | null): string =>
    position === null
      ? `In line for ${division}`
      : `In line for ${division} · ${ordinal(position)}`,
  offered: (division: string, until: string): string =>
    `A place in ${division} is yours until ${formatShortDate(until)}`,
  finish: "Finish sign-up",
  closed: "Sign-ups have closed.",
  closedCanJoin: "You can still join the waitlist for a division.",
  closedCanFinish: "A child with an offered place can still finish signing up.",
  closedNothing: "No new children can be added.",
  leavesLine: (child: string, division: string): string =>
    `Signing up takes ${child} off the waitlist for ${division}.`,
  nowFull: (division: string | null): string =>
    division === null
      ? "Every division is full now. Choose one to see what you can do."
      : `${division} is full now. Nothing you typed was lost.`,
  nowOpen: (division: string, child: string): string =>
    `${division} has a place now. You can sign ${child} up.`,
  off: (division: string): string =>
    `${division} is full and the waitlist is not taking new children.`,
  already: (child: string): string => `${child} is already on the waitlist for this season.`,
  ended: (child: string): string =>
    `${child} is no longer on that waitlist. Check below and try again.`,
} as const;

/** The child's page. */
export const ENTRY = {
  seasonLine: (season: string, org: string): string => `${season} · ${org}`,
  position: (n: number): string => `${ordinal(n)} in line`,
  offered: (until: string): string => `A place is yours until ${formatShortDate(until)}`,
  leave: "Leave the waitlist",
  noThanks: "No thanks",
  finish: "Finish sign-up",
  payBy: (date: string): string => `Pay by ${formatShortDate(date)}`,
  leaveAsk: {
    title: (child: string, division: string): string =>
      `Take ${child} off the waitlist for ${division}?`,
    message: "The place in line is given up.",
    confirm: "Leave the waitlist",
  },
  declineAsk: {
    title: (child: string, division: string): string =>
      `Turn down ${child}'s place in ${division}?`,
    message: "The place goes back to the club and the child leaves the waitlist.",
    confirm: "No thanks",
  },
  cancel: "Cancel",
} as const;

/** The club's side. */
export const LINE = {
  waiting: (n: number): string => `${n} waiting`,
  order: "In the order they joined.",
  free: (n: number): string => (n === 0 ? "No places free" : `${places(n)} free`),
  child: (grade: SchoolGrade, age: number): string => `${gradeLine(grade)} · Age ${age}`,
  joined: (date: string, by: string): string => `Joined ${date} · ${by}`,
  outside: "Outside range",
  position: (n: number): string => `${ordinal(n)} in line`,
  until: (date: string): string => `Offered until ${formatShortDate(date)}`,
  ranOut: (date: string): string => `Offer ran out ${formatShortDate(date)}`,
  offer: "Offer",
  takeBack: "Take back",
  remove: "Remove",
  offerSpoken: (name: string): string => `Offer a place to ${name}`,
  takeBackSpoken: (name: string): string => `Take back the offer to ${name}`,
  removeSpoken: (name: string): string => `Remove ${name} from the waitlist`,
  several: "Offer several",
  severalTitle: (division: string): string => `Offer places in ${division}`,
  severalCount: "How many, from the front of the line",
  severalSubmit: (n: number): string => (n === 1 ? "Offer 1 place" : `Offer ${n} places`),
  offered: (n: number): string => (n === 1 ? "1 place offered." : `${n} places offered.`),
  tookBack: (name: string): string => `The offer to ${name} was taken back.`,
  removed: (name: string): string => `${name} was removed from the waitlist.`,
  changed: "The waitlist changed. Check it and try again.",
  archived: "This season is archived. Restore it to make changes.",
  ended: "The season has ended.",
  removeAsk: {
    title: (name: string): string => `Remove ${name} from the waitlist?`,
    message: "The guardians are told.",
    confirm: "Remove",
  },
  cancel: "Cancel",
} as const;

/** Going over a division's limit. */
export const OVER = {
  title: (division: string, held: number | null, limit: number | null, count: number): string => {
    if (held === null || limit === null) return `${division} is full`;
    return held >= limit
      ? `${division} is full: ${held} of ${limit} places taken`
      : `${count} places goes over ${division}'s limit: ${held} of ${limit} places taken`;
  },
  waiting: (division: string, n: number): string =>
    n === 1 ? `1 other is waiting for ${division}` : `${n} others are waiting for ${division}`,
  offer: "Offer anyway?",
  place: "Place anyway?",
  confirmOffer: "Offer anyway",
  confirmPlace: "Place anyway",
  cancel: "Cancel",
} as const;

/** A season's waitlist page. */
export const SETTINGS = {
  title: "Waitlist",
  rowDetail: "Full divisions, late families, days to answer",
  on: "Start a waitlist when a division is full",
  afterClose: "Also take late families after sign-ups close",
  days: "Days to answer an offer",
  save: "Save",
  archived: "This season is archived. Restore it to make changes.",
  refused: "Something went wrong. Try again.",
} as const;

/** The "Places" field of the division form. */
export const PLACES = {
  field: "Places (optional)",
  invalid: "Enter a whole number from 1 to 999, or leave it empty.",
} as const;

/** "41 of 44 places taken · Full · 3 waiting"; null when the caller may not know. */
export function placesLine(
  d: Pick<Division, "placeLimit" | "placesHeld" | "waitingCount" | "registeredCount">,
): string | null {
  const held = d.placesHeld ?? null;
  if (held === null) return null;
  const limit = d.placeLimit ?? null;
  const waiting = d.waitingCount ?? 0;
  const taken =
    limit === null
      ? `${d.registeredCount ?? held} signed up · no limit`
      : `${held} of ${limit} places taken`;
  if (waiting === 0) return taken;
  return `${taken} · ${limit !== null && held >= limit ? "Full · " : ""}${waiting} waiting`;
}
