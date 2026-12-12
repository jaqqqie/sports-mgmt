/**
 * The Month view's dates (specs/017-schedule-month plan "Interfaces"). Pure strings from ISO dates: no `Intl`, no zone math (ADR 0013);
 * weekdays come from `@sm/domain`. A month is "yyyy-mm", a day "yyyy-mm-dd".
 */
import { weekdayName } from "@sm/domain";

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

/** "December 2026". */
export function monthTitle(month: string): string {
  const { y, m } = parts(month);
  return `${MONTHS_LONG[m - 1] ?? ""} ${y}`;
}

/** "2026-12-31". */
export function lastDay(month: string): string {
  const { y, m } = parts(month);
  return `${month}-${pad(daysIn(y, m))}`;
}

/** The grid's cells, Sunday first: a blank (null) for each weekday before the 1st, then every day of the month. */
export function monthCells(month: string): (string | null)[] {
  const { y, m } = parts(month);
  const lead = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const out: (string | null)[] = Array.from({ length: lead }, () => null);
  for (let d = 1; d <= daysIn(y, m); d++) out.push(`${month}-${pad(d)}`);
  return out;
}

/** "Saturday, December 19, today, 2 events" / "…, 1 event, all cancelled" / "…, no events": a day cell's spoken label. */
export function dayCellLabel(iso: string, today: string, n: number, allCancelled: boolean): string {
  const { m } = parts(iso);
  const date = `${weekdayName(iso)}, ${MONTHS_LONG[m - 1] ?? ""} ${Number(iso.slice(8, 10))}`;
  const count = n === 0 ? "no events" : `${n} event${n === 1 ? "" : "s"}`;
  return [
    date,
    iso === today ? "today" : null,
    count,
    n > 0 && allCancelled ? "all cancelled" : null,
  ]
    .filter((p) => p !== null)
    .join(", ");
}
