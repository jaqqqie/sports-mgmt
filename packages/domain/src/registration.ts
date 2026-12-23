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

const LAST_NUMBERED_GRADE = SCHOOL_GRADES.indexOf("12");

/** Three grades in a row near a child's age (037): 8 gives 2nd, 3rd, 4th. A shortcut only: the parent still picks. */
export function likelyGrades(ageOnAsOf: number): SchoolGrade[] {
  const first = SCHOOL_GRADES.indexOf("k") + (ageOnAsOf - 5) - 1;
  const from = Math.min(Math.max(first, 0), LAST_NUMBERED_GRADE - 2);
  return SCHOOL_GRADES.slice(from, from + 3);
}

/** False when there is no division (Needs a division). */
export function isOutsideRange(
  division: RangeDivision | null,
  grade: SchoolGrade,
  ageOnAsOf: number,
): boolean {
  return division !== null && !covers(division, grade, ageOnAsOf);
}

/**
 * The wording the app shows now. Pinned: a change to any word needs a new version (009 FR-007, Principle VII, ADR 0009): add it here
 * and to `ACCEPTED_SHARING_VERSIONS`, and keep the old text as `sharingLinesV1` is kept, the record of what earlier families agreed to.
 */
export const SHARING_WORDING_VERSION = "registration.sharing.v3";
/** What the API takes: every version an installed build still shows. A version leaves once no such build is in use. */
export const ACCEPTED_SHARING_VERSIONS = [
  "registration.sharing.v1",
  "registration.sharing.v2",
  "registration.sharing.v3",
] as const;

function listAnd(parts: readonly string[]): string {
  if (parts.length <= 1) return parts.join("");
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

export type SharingInput = {
  childFirstName: string;
  orgName: string;
  guardians: readonly { firstName: string; lastName: string; isMe: boolean }[];
};

/**
 * Version 2 (037): what the organization will see, in the parts the sign-up's last step lays out. No longer shown: kept as the
 * record of what `registration.sharing.v2` said, and the heading and guardian lines of version 3 (`sharingWordingV3`, details.ts).
 */
export function sharingWording(input: SharingInput): {
  heading: string;
  child: string;
  guardians: { name: string; detail: string }[];
  closing: string;
} {
  return {
    heading: `What ${input.orgName} will see`,
    child: `${input.childFirstName}’s name, birth date and grade`,
    guardians: input.guardians.map((g) => ({
      name: `${g.firstName} ${g.lastName}${g.isMe ? " (you)" : ""}`,
      detail: "Name, phone and email",
    })),
    closing: `Nothing else on ${input.childFirstName}’s profile is shared.`,
  };
}

/** Version 1 (009), no longer shown: the record of what `registration.sharing.v1` said. */
export function sharingLinesV1(input: SharingInput): string[] {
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
