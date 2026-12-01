/**
 * Child date-of-birth validation (FR-010). Mirrors `app.check_child_dob()` (data-model §5.6):
 * - future: dob > today + 1 day (one-day tolerance for time zones ahead of UTC);
 * - too_old: dob <= today - 19 years (the 19th birthday itself is too old).
 * `today` is injected as a `YYYY-MM-DD` calendar date in UTC; never read from the clock here.
 */
export const MAX_CHILD_AGE_YEARS = 19;

export type DobIssue = "format" | "future" | "too_old";
export type DobResult = { ok: true } | { ok: false; reason: DobIssue };

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function pad(n: number, width: number): string {
  return String(n).padStart(width, "0");
}

function format(y: number, m: number, d: number): string {
  return `${pad(y, 4)}-${pad(m, 2)}-${pad(d, 2)}`;
}

/** Parse a real calendar date, or null. */
export function parseIsoDate(value: string): { y: number; m: number; d: number } | null {
  const match = ISO.exec(value);
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  if (y < 1 || m < 1 || m > 12 || d < 1 || d > daysInMonth(y, m)) return null;
  return { y, m, d };
}

/** The UTC calendar date of an instant. The only place a clock value is converted. */
export function utcDateOf(now: Date): string {
  return now.toISOString().slice(0, 10);
}

/** Same month/day `years` earlier; Feb 29 clamps to Feb 28 (as Postgres does). */
export function subtractYears(date: string, years: number): string {
  const p = parseIsoDate(date);
  if (!p) throw new RangeError("invalid date");
  const y = p.y - years;
  return format(y, p.m, Math.min(p.d, daysInMonth(y, p.m)));
}

export function addDays(date: string, days: number): string {
  const p = parseIsoDate(date);
  if (!p) throw new RangeError("invalid date");
  const t = new Date(Date.UTC(p.y, p.m - 1, p.d + days));
  return format(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}

export function validateDateOfBirth(dob: string, today: string): DobResult {
  if (!parseIsoDate(dob) || !parseIsoDate(today)) return { ok: false, reason: "format" };
  // ISO dates compare correctly as strings.
  if (dob > addDays(today, 1)) return { ok: false, reason: "future" };
  if (dob <= subtractYears(today, MAX_CHILD_AGE_YEARS)) return { ok: false, reason: "too_old" };
  return { ok: true };
}

const MESSAGES: Record<DobIssue, string> = {
  format: "Enter a valid date of birth.",
  future: "Date of birth can’t be in the future.",
  too_old: "Children must be under 19.",
};

export function dobMessage(issue: DobIssue): string {
  return MESSAGES[issue];
}
