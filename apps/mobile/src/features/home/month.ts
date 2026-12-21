/**
 * The Month view's dates (specs/017-schedule-month plan "Interfaces"). Pure strings from ISO dates: no `Intl`, no zone math (ADR 0013);
 * weekdays come from `@sm/domain`. A month is "yyyy-mm", a day "yyyy-mm-dd".
 */
import { listAnd, weekdayName } from "@sm/domain";
import type { FamilyEvent } from "./familyApi";

const MONTHS_LONG = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

const pad = (n: number) => String(n).padStart(2, "0");
const parts = (month: string): { y: number; m: number } => {
  const [y, m] = month.split("-").map(Number);
  return { y: y ?? 1970, m: m ?? 1 };
};
const daysIn = (y: number, m: number): number => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** "2026-12-19" -> "2026-12". */
export const monthOf = (iso: string): string => iso.slice(0, 7);

/** "2026-12", 1 -> "2027-01". */
export function addMonths(month: string, n: number): string {
  const { y, m } = parts(month);
  const k = y * 12 + (m - 1) + n;
  return `${Math.floor(k / 12)}-${pad((k % 12) + 1)}`;
}

/** The month as the Month view's screen title: "September", or "January 2028" when it is not `thisYear`. */
export function monthHeading(month: string, thisYear: number): string {
  const { y, m } = parts(month);
  const name = MONTHS_LONG[m - 1] ?? "";
  return y === thisYear ? name : `${name} ${y}`;
}

/** "2026-12-31". */
export function lastDay(month: string): string {
  const { y, m } = parts(month);
  return `${month}-${pad(daysIn(y, m))}`;
}

/** The grid's cells, Monday first: a blank (null) for each weekday before the 1st, then every day of the month. */
export function monthCells(month: string): (string | null)[] {
  const { y, m } = parts(month);
  const lead = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
  const out: (string | null)[] = Array.from({ length: lead }, () => null);
  for (let d = 1; d <= daysIn(y, m); d++) out.push(`${month}-${pad(d)}`);
  return out;
}

/** A child's mark on a day: their id, name and colour slot. */
export type DayChild = { id: string; name: string; slot: number };

/** What is on one day, for its cell: the marks (at most `MAX_MARKS`, then `more`), a game mark, and the spoken contents. */
export type DayContents = {
  marks: DayChild[];
  /** Children with something on that day beyond the marks shown ("+N"). */
  more: number;
  game: boolean;
  allCancelled: boolean;
  /** "game for Leo, practice for Leo and Sofia" / "all cancelled". */
  spoken: string;
};

export const MAX_MARKS = 2;

type DayEvent = Pick<FamilyEvent, "kind" | "cancelled" | "children">;

/**
 * What a day's events (already on that day) show in the Month grid, or null when there are none. Only not-cancelled events
 * count for marks and words; `childId` (the chip) narrows an event's children to that child. Children are ordered by colour slot
 * (then name); one the Kids list has not given a slot yet is spoken and counted in `more`, without a mark.
 */
export function dayContents(
  events: readonly DayEvent[],
  slots: ReadonlyMap<string, number>,
  childId: string | null,
): DayContents | null {
  if (events.length === 0) return null;
  const live = events.filter((e) => e.cancelled === null);
  if (live.length === 0)
    return { marks: [], more: 0, game: false, allCancelled: true, spoken: "all cancelled" };
  const order = (a: { id: string; name: string }, b: { id: string; name: string }) =>
    (slots.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (slots.get(b.id) ?? Number.MAX_SAFE_INTEGER) ||
    a.name.localeCompare(b.name);
  const kids = (list: readonly DayEvent[]) => {
    const seen = new Map<string, { id: string; name: string }>();
    for (const e of list)
      for (const c of e.children) if (childId === null || c.id === childId) seen.set(c.id, c);
    return [...seen.values()].sort(order);
  };
  const all = kids(live);
  const known = all.filter((c) => slots.has(c.id));
  const marks = known.slice(0, MAX_MARKS).map((c) => ({
    id: c.id,
    name: c.name,
    slot: slots.get(c.id) ?? 0,
  }));
  const game = live.some((e) => e.kind === "game");
  const spoken = (["game", "practice"] as const)
    .map((kind) => {
      const of = live.filter((e) => (e.kind === "game") === (kind === "game"));
      const names = kids(of).map((c) => c.name);
      return of.length === 0 || names.length === 0 ? null : `${kind} for ${listAnd(names)}`;
    })
    .filter((p) => p !== null)
    .join(", ");
  return {
    marks,
    // Every child beyond the marks shown, unslotted ones included (the Kids list loading or failed), so a day with events never looks empty.
    more: all.length - marks.length,
    game,
    allCancelled: false,
    spoken,
  };
}

/**
 * A day cell's spoken label: "Tuesday, September 7, practice for Leo and Sofia" / "…, today, game for Leo" /
 * "Thursday, September 9, all cancelled". A day with nothing on is just its date. "Selected" is the cell's own state.
 */
export function dayCellLabel(iso: string, today: string, contents: DayContents | null): string {
  const { m } = parts(iso);
  const date = `${weekdayName(iso)}, ${MONTHS_LONG[m - 1] ?? ""} ${Number(iso.slice(8, 10))}`;
  return [date, iso === today ? "today" : null, contents?.spoken || null]
    .filter((p) => p !== null)
    .join(", ");
}
