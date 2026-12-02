/**
 * Seasons and divisions (004): limits, labels, ordering, org-local date helpers and the field rules the
 * database also enforces (data-model §2). Pure: `today` is always an argument, the org's own date from
 * the API (ADR 0013); nothing here reads a clock, a zone or `Intl`.
 */
import { parseIsoDate } from "./dob.js";

export const SPORTS = ["tackle_football", "flag_football", "cheer"] as const;
export type Sport = (typeof SPORTS)[number];
export const SPORT_LABELS: Record<Sport, string> = {
  tackle_football: "Tackle football",
  flag_football: "Flag football",
  cheer: "Cheer",
};

export const DIVISION_BASES = ["grade", "age"] as const;
export type DivisionBasis = (typeof DIVISION_BASES)[number];
export const BASIS_LABELS: Record<DivisionBasis, string> = { grade: "By grade", age: "By age" };

export const SEASON_LIMITS = {
  seasonNameMax: 60,
  divisionNameMax: 40,
  maxDivisions: 30,
  gradeMin: 0,
  gradeMax: 12,
  ageMin: 3,
  ageMax: 19,
  weightMinLb: 40,
  weightMaxLb: 300,
  dateMin: "2000-01-01",
  dateMax: "2099-12-31",
} as const;

export type SeasonStatus = "upcoming" | "current" | "ended";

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
];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DASH = "–";

// --- Labels ---

/** Grade 0 is kindergarten; the rest are ordinals (1st, 2nd, 3rd, 4th, 11th, 12th). */
export function gradeLabel(grade: number): string {
  if (grade === 0) return "K";
  const lastTwo = grade % 100;
  const last = grade % 10;
  const suffix =
    lastTwo >= 11 && lastTwo <= 13
      ? "th"
      : last === 1
        ? "st"
        : last === 2
          ? "nd"
          : last === 3
            ? "rd"
            : "th";
  return `${grade}${suffix}`;
}

function plainGrade(grade: number): string {
  return grade === 0 ? "K" : String(grade);
}

/** "Grades K–2", "Grade 5", "Ages 7–8", "Age 8". */
export function rangeLabel(basis: DivisionBasis, from: number, to: number): string {
  const word = basis === "grade" ? "Grade" : "Age";
  const f = basis === "grade" ? plainGrade(from) : String(from);
  const t = basis === "grade" ? plainGrade(to) : String(to);
  return from === to ? `${word} ${f}` : `${word}s ${f}${DASH}${t}`;
}

/** "Max 100 lb", or "No weight limit". */
export function weightLabel(weightLimitLb: number | null): string {
  return weightLimitLb === null ? "No weight limit" : `Max ${weightLimitLb} lb`;
}

export type DivisionRangeInput = {
  basis: DivisionBasis;
  rangeFrom: number;
  rangeTo: number;
  weightLimitLb: number | null;
};

/** "Grades 3–4 · Max 100 lb"; ages add "as of <date>"; no weight shown when there is no limit. */
export function divisionSummary(division: DivisionRangeInput, ageAsOf: string): string {
  const parts = [rangeLabel(division.basis, division.rangeFrom, division.rangeTo)];
  if (division.basis === "age") parts.push(`as of ${formatShortDate(ageAsOf)}`);
  if (division.weightLimitLb !== null) parts.push(weightLabel(division.weightLimitLb));
  return parts.join(" · ");
}

// --- Order ---

function cmp(a: string | number, b: string | number): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** FR-008: grade before age, by start of range, then name (case-insensitive), then id. */
export function compareDivisions(
  a: { id: string; name: string; basis: DivisionBasis; rangeFrom: number },
  b: { id: string; name: string; basis: DivisionBasis; rangeFrom: number },
): number {
  return (
    cmp(a.basis === "grade" ? 0 : 1, b.basis === "grade" ? 0 : 1) ||
    cmp(a.rangeFrom, b.rangeFrom) ||
    cmp(a.name.toLowerCase(), b.name.toLowerCase()) ||
    cmp(a.id, b.id)
  );
}

const STATUS_ORDER: Record<SeasonStatus, number> = { current: 0, upcoming: 1, ended: 2 };

/** The org page card: current, upcoming, ended; start date descending; name; id. */
export function compareSeasonsForCard(
  a: { id: string; name: string; status: SeasonStatus; startDate: string },
  b: { id: string; name: string; status: SeasonStatus; startDate: string },
): number {
  return (
    cmp(STATUS_ORDER[a.status], STATUS_ORDER[b.status]) ||
    cmp(b.startDate, a.startDate) ||
    cmp(a.name.toLowerCase(), b.name.toLowerCase()) ||
    cmp(a.id, b.id)
  );
}

// --- Dates (YYYY-MM-DD strings compare chronologically) ---

export function isCalendarDate(value: string): boolean {
  return parseIsoDate(value) !== null;
}

/** "Nov 14, 2027". Input that isn't a calendar date comes back unchanged. */
export function formatShortDate(iso: string): string {
  const p = parseIsoDate(iso);
  return p ? `${MONTHS[p.m - 1]} ${p.d}, ${p.y}` : iso;
}

/** "April 2, 2016" (the month in full, for accessibility labels). Input that isn't a calendar date comes back unchanged. */
export function formatDate(iso: string): string {
  const p = parseIsoDate(iso);
  return p ? `${MONTHS_LONG[p.m - 1]} ${p.d}, ${p.y}` : iso;
}

/** "Aug 3 – Nov 14, 2027" within a year, "Nov 1, 2027 – Feb 28, 2028" across years. */
export function formatDateRange(start: string, end: string): string {
  const s = parseIsoDate(start);
  const e = parseIsoDate(end);
  if (!s || !e) return `${start} ${DASH} ${end}`;
  if (start === end) return formatShortDate(start);
  if (s.y === e.y) return `${MONTHS[s.m - 1]} ${s.d} ${DASH} ${formatShortDate(end)}`;
  return `${formatShortDate(start)} ${DASH} ${formatShortDate(end)}`;
}

export function seasonStatus(startDate: string, endDate: string, today: string): SeasonStatus {
  if (today < startDate) return "upcoming";
  if (today > endDate) return "ended";
  return "current";
}

/** Status as text, never by colour alone. */
export function statusLabel(status: SeasonStatus, endDate: string): string {
  switch (status) {
    case "current":
      return "Current";
    case "upcoming":
      return "Upcoming";
    case "ended":
      return `Ended ${formatShortDate(endDate)}`;
  }
}

// --- Validation (mirrors the database checks; data-model §2) ---

export type SeasonFieldName = "name" | "sport" | "startDate" | "endDate" | "ageAsOf";
export type SeasonIssue =
  | "required"
  | "too_long"
  | "invalid"
  | "invalid_date"
  | "out_of_range"
  | "end_before_start";
export type SeasonFieldIssues = Partial<Record<SeasonFieldName, SeasonIssue>>;

export type SeasonFieldsInput = {
  name: string;
  sport: string;
  startDate: string;
  endDate: string;
  ageAsOf: string;
};

function dateIssue(value: string): SeasonIssue | null {
  if (value === "") return "required";
  if (!isCalendarDate(value)) return "invalid_date";
  if (value < SEASON_LIMITS.dateMin || value > SEASON_LIMITS.dateMax) return "out_of_range";
  return null;
}

/** An empty result means valid. `end_before_start` is reported on `endDate`, only when both dates are fine. */
export function validateSeasonFields(input: SeasonFieldsInput): SeasonFieldIssues {
  const issues: SeasonFieldIssues = {};
  const name = input.name.trim();
  if (name === "") issues.name = "required";
  else if (name.length > SEASON_LIMITS.seasonNameMax) issues.name = "too_long";

  if (input.sport === "") issues.sport = "required";
  else if (!(SPORTS as readonly string[]).includes(input.sport)) issues.sport = "invalid";

  const start = dateIssue(input.startDate);
  const end = dateIssue(input.endDate);
  const asOf = dateIssue(input.ageAsOf);
  if (start) issues.startDate = start;
  if (end) issues.endDate = end;
  if (asOf) issues.ageAsOf = asOf;
  if (!start && !end && input.endDate < input.startDate) issues.endDate = "end_before_start";
  return issues;
}

export type DivisionFieldName = "name" | "basis" | "rangeFrom" | "rangeTo" | "weightLimitLb";
export type DivisionIssue =
  | "required"
  | "too_long"
  | "invalid"
  | "out_of_range"
  | "from_after_to"
  | "not_whole";
export type DivisionFieldIssues = Partial<Record<DivisionFieldName, DivisionIssue>>;

export type DivisionFieldsInput = {
  name: string;
  basis: string;
  rangeFrom: number;
  rangeTo: number;
  weightLimitLb: number | null;
};

function bounds(basis: DivisionBasis): { min: number; max: number } {
  return basis === "grade"
    ? { min: SEASON_LIMITS.gradeMin, max: SEASON_LIMITS.gradeMax }
    : { min: SEASON_LIMITS.ageMin, max: SEASON_LIMITS.ageMax };
}

/** An empty result means valid. `from_after_to` is reported on `rangeTo`. Overlapping ranges are allowed. */
export function validateDivisionFields(input: DivisionFieldsInput): DivisionFieldIssues {
  const issues: DivisionFieldIssues = {};
  const name = input.name.trim();
  if (name === "") issues.name = "required";
  else if (name.length > SEASON_LIMITS.divisionNameMax) issues.name = "too_long";

  if ((DIVISION_BASES as readonly string[]).includes(input.basis)) {
    const { min, max } = bounds(input.basis as DivisionBasis);
    const fromOk =
      Number.isInteger(input.rangeFrom) && input.rangeFrom >= min && input.rangeFrom <= max;
    const toOk = Number.isInteger(input.rangeTo) && input.rangeTo >= min && input.rangeTo <= max;
    if (!fromOk) issues.rangeFrom = "out_of_range";
    if (!toOk) issues.rangeTo = "out_of_range";
    if (fromOk && toOk && input.rangeFrom > input.rangeTo) issues.rangeTo = "from_after_to";
  } else {
    issues.basis = "invalid";
  }

  const w = input.weightLimitLb;
  if (w !== null) {
    if (!Number.isInteger(w)) issues.weightLimitLb = "not_whole";
    else if (w < SEASON_LIMITS.weightMinLb || w > SEASON_LIMITS.weightMaxLb) {
      issues.weightLimitLb = "out_of_range";
    }
  }
  return issues;
}

/**
 * The range a new division starts with: a two-wide range just above the highest division of the same
 * basis (clamped at the top), or the bottom of the basis when there is none. Grade is the default basis.
 */
export function nextDivisionDefaults(
  existing: readonly { basis: DivisionBasis; rangeFrom: number; rangeTo: number }[],
  basis: DivisionBasis = "grade",
): { basis: DivisionBasis; rangeFrom: number; rangeTo: number } {
  const { min, max } = bounds(basis);
  const same = existing.filter((d) => d.basis === basis);
  if (same.length === 0) return { basis, rangeFrom: min, rangeTo: min + 1 };
  const highest = Math.max(...same.map((d) => d.rangeTo));
  const from = Math.min(highest + 1, max);
  return { basis, rangeFrom: from, rangeTo: Math.min(from + 1, max) };
}

/** "Grades 3–4 · Max 100 lb", "Ages 7–8" (no weight limit: the range only; no "as of"). */
export function divisionLimitsLine(division: DivisionRangeInput): string {
  const parts = [rangeLabel(division.basis, division.rangeFrom, division.rangeTo)];
  if (division.weightLimitLb !== null) parts.push(weightLabel(division.weightLimitLb));
  return parts.join(" · ");
}
