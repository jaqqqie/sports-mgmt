/**
 * Registration (009): school grades, ages on the as-of date, division recommendations and the
 * wording of what a guardian shares (FR-006, FR-007). Pure: dates are arguments, nothing reads a clock.
 */
import { parseIsoDate } from "./dob.js";
import { type DivisionBasis, gradeLabel } from "./season.js";

export const SCHOOL_GRADES = [
  "pre_k",
  "k",
  "1",
  "2",
  "3",
  "4",
  "5",
  "6",
  "7",
  "8",
  "9",
  "10",
  "11",
  "12",
  "not_in_school",
] as const;
export type SchoolGrade = (typeof SCHOOL_GRADES)[number];

/** K is 0, "1".."12" are themselves; Pre-K and Not in school have no number. */
export function gradeNumber(g: SchoolGrade): number | null {
  if (g === "k") return 0;
  if (g === "pre_k" || g === "not_in_school") return null;
  return Number(g);
}

/** "Pre-K", "K", "3rd", "12th", "Not in school" (form, picker). */
export function schoolGradeLabel(g: SchoolGrade): string {
  if (g === "pre_k") return "Pre-K";
  if (g === "not_in_school") return "Not in school";
  return gradeLabel(gradeNumber(g) ?? 0);
}

/** "Grade 3", "Kindergarten", "Pre-K", "Not in school" (list rows). */
export function gradeLine(g: SchoolGrade): string {
  if (g === "pre_k") return "Pre-K";
  if (g === "not_in_school") return "Not in school";
  if (g === "k") return "Kindergarten";
  return `Grade ${g}`;
}

/** "2027–28 school year": a school year runs Aug 1 Y to Jul 31 Y+1. */
export function schoolYearLabel(ageAsOf: string): string {
  const p = parseIsoDate(ageAsOf);
  if (!p) return ageAsOf;
  const start = p.m >= 8 ? p.y : p.y - 1;
  const end = String((start + 1) % 100).padStart(2, "0");
  return `${start}–${end} school year`;
}

/** Whole years on `on`; a Feb 29 birthday counts on Mar 1 in other years. */
export function ageOn(dateOfBirth: string, on: string): number {
  const b = parseIsoDate(dateOfBirth);
  const o = parseIsoDate(on);
  if (!b || !o) return 0;
  const had = o.m > b.m || (o.m === b.m && o.d >= b.d);
  return Math.max(0, o.y - b.y - (had ? 0 : 1));
}

type RangeDivision = { basis: DivisionBasis; rangeFrom: number; rangeTo: number };

function covers(d: RangeDivision, grade: SchoolGrade, ageOnAsOf: number): boolean {
  const value = d.basis === "grade" ? gradeNumber(grade) : ageOnAsOf;
  return value !== null && value >= d.rangeFrom && value <= d.rangeTo;
}

/** Grade divisions covering the grade, age divisions covering the age; the caller's order is kept. */
export function recommendDivisions<D extends RangeDivision & { id: string }>(
  divisions: readonly D[],
  grade: SchoolGrade,
  ageOnAsOf: number,
): D[] {
  return divisions.filter((d) => covers(d, grade, ageOnAsOf));
}

/** One fit: its id; none: "let_org_choose"; several: null (the guardian picks). */
export function preselect(
  recommended: readonly { id: string }[],
): string | "let_org_choose" | null {
  const [first] = recommended;
  if (recommended.length === 0) return "let_org_choose";
  return recommended.length === 1 && first ? first.id : null;
}

/** False when there is no division (Needs a division). */
export function isOutsideRange(
  division: RangeDivision | null,
  grade: SchoolGrade,
  ageOnAsOf: number,
): boolean {
  return division !== null && !covers(division, grade, ageOnAsOf);
}

/** Pinned: a change to any line needs a new version (FR-007, Principle VII). */
export const SHARING_WORDING_VERSION = "registration.sharing.v1";

function listAnd(parts: readonly string[]): string {
  if (parts.length <= 1) return parts.join("");
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

export function sharingLines(input: {
  childFirstName: string;
  orgName: string;
  guardians: readonly { firstName: string; lastName: string; isMe: boolean }[];
}): string[] {
  const names = input.guardians.map((g) =>
    g.isMe ? `You (${g.firstName} ${g.lastName})` : `${g.firstName} ${g.lastName}`,
  );
  return [
    `${input.orgName} will see:`,
    `${input.childFirstName}’s name, birth date and grade`,
    `The name, phone and email of ${listAnd(names)}`,
    `Nothing else on ${input.childFirstName}’s profile is shared.`,
  ];
}
