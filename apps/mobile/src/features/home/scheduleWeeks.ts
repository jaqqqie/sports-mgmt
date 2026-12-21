/**
 * The Schedule list's weeks (specs/032-schedule-list): Monday-to-Sunday groups, their headings, the cut after the 4th week and the
 * month "See more in Month" opens. Pure strings from ISO dates (ADR 0013): no `Intl`, no zone math.
 */
import type { FamilyEvent } from "./familyApi";
import { monthOf } from "./month";

/** The list reaches this many weeks: this week and the ones after it. */
export const LIST_WEEKS = 4;

const MONTHS_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

const DAY_MS = 86_400_000;
const toMs = (iso: string): number => {
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1);
};
const fromMs = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

/** "2026-12-21" plus `n` days. */
export const addDays = (iso: string, n: number): string => fromMs(toMs(iso) + n * DAY_MS);

/** The Monday on or before `iso`. */
export function mondayOf(iso: string): string {
  const sinceMonday = (new Date(toMs(iso)).getUTCDay() + 6) % 7;
  return addDays(iso, -sinceMonday);
}

/** The last day the list shows: the Sunday ending its last week. */
export const listEnd = (today: string): string => addDays(mondayOf(today), LIST_WEEKS * 7 - 1);

/** The month "See more in Month" opens: the one holding the day after the list's last day. */
export const handOverMonth = (today: string): string => monthOf(addDays(listEnd(today), 1));

const monthDay = (iso: string): string =>
  `${MONTHS_SHORT[Number(iso.slice(5, 7)) - 1] ?? ""} ${Number(iso.slice(8, 10))}`;

/** "Sep 6–12", "Sep 28–Oct 4", "Dec 28–Jan 3" (the year is never shown: the list is 4 weeks). */
export function weekRange(monday: string): string {
  const sunday = addDays(monday, 6);
  const end =
    monday.slice(5, 7) === sunday.slice(5, 7)
      ? String(Number(sunday.slice(8, 10)))
      : monthDay(sunday);
  return `${monthDay(monday)}–${end}`;
}

/** "This week · Sep 6–12", "Next week · Sep 13–19", then "Week of Sep 20". */
export function weekHeading(monday: string, today: string): string {
  const first = mondayOf(today);
  if (monday === first) return `This week · ${weekRange(monday)}`;
  if (monday === addDays(first, 7)) return `Next week · ${weekRange(monday)}`;
  return `Week of ${monthDay(monday)}`;
}

export type Week = { monday: string; heading: string; events: FamilyEvent[] };

/**
 * The events of the next 4 weeks (from this week's Monday to `listEnd`) grouped by week, in the order given; weeks with none are left
 * out. An event dated before this Monday (another zone's evening) sits in this week.
 */
export function weeksOf(events: readonly FamilyEvent[], today: string): Week[] {
  const first = mondayOf(today);
  const end = listEnd(today);
  const byMonday = new Map<string, FamilyEvent[]>();
  for (const e of events) {
    if (e.date > end) continue;
    const monday = e.date < first ? first : mondayOf(e.date);
    const week = byMonday.get(monday);
    if (week) week.push(e);
    else byMonday.set(monday, [e]);
  }
  return [...byMonday.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([monday, list]) => ({
      monday,
      heading: weekHeading(monday, today),
      // The server orders by start instant; across org time zones that can differ from date order. Stable: a day keeps the server's order.
      events: [...list].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)),
    }));
}
