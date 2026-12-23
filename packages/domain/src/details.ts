/**
 * What a season's sign-up can ask, and a child's details (047, ADR 0029). Pure: dates are arguments, nothing reads a clock.
 */
import {
  SCHOOL_GRADES,
  type SchoolGrade,
  type SharingInput,
  sharingWording,
} from "./registration.js";
import type { Sport } from "./season.js";

/** Asked of every family. "Never asked" must not look like "no allergies". */
export const ALWAYS_ASKED = ["address", "contact_1", "health"] as const;
export const SWITCHED_ITEMS = [
  "second_guardian",
  "contact_2",
  "school",
  "doctor",
  "insurance",
  "jersey",
  "pants",
  "helmet",
  "height_weight",
  "tshirt",
  "shorts",
  "tackle",
  "jersey_numbers",
  "volunteer",
  "siblings",
] as const;
/** The order of the database enum `app.signup_item`. */
export const SIGNUP_ITEMS = [...ALWAYS_ASKED, ...SWITCHED_ITEMS] as const;
export type SignupItem = (typeof SIGNUP_ITEMS)[number];
export type SwitchedItem = (typeof SWITCHED_ITEMS)[number];

/** Kept on the child and asked "Still right?"; the other items belong to one season's sign-up. */
export const CHILD_ITEMS = [
  "address",
  "contact_1",
  "contact_2",
  "health",
  "doctor",
  "insurance",
  "school",
] as const;
export type ChildItem = (typeof CHILD_ITEMS)[number];
/** An admin opens these with one more tap, and each opening is recorded. */
export const PRIVATE_ITEMS = ["address", "health", "doctor", "insurance"] as const;
export type PrivateItem = (typeof PRIVATE_ITEMS)[number];

export const isChildItem = (i: string): i is ChildItem =>
  (CHILD_ITEMS as readonly string[]).includes(i);

export const SIZES = ["ys", "ym", "yl", "yxl", "as", "am", "al", "axl", "a2xl"] as const;
export type Size = (typeof SIZES)[number];
export const VOLUNTEER_ROLES = [
  "team_parent",
  "chain_crew",
  "concessions",
  "field_setup",
  "assistant_coach",
] as const;
export type VolunteerRole = (typeof VOLUNTEER_ROLES)[number];

/** The list a season starts from. The database holds the same one (`app.season_items`). */
export function defaultItems(sport: Sport): SwitchedItem[] {
  if (sport === "cheer") return ["second_guardian", "tshirt", "shorts", "siblings"];
  if (sport === "flag_football") return ["second_guardian", "jersey", "shorts"];
  return ["second_guardian", "jersey", "pants", "helmet", "height_weight"];
}

/** Whole school years (from Aug 1) between two dates; never negative. */
function schoolYearsBetween(from: string, to: string): number {
  const start = (iso: string) => Number(iso.slice(0, 4)) - (Number(iso.slice(5, 7)) >= 8 ? 0 : 1);
  return Math.max(0, start(to) - start(from));
}

/**
 * Last sign-up's grade moved up to this season's school year. Null when it can't be told: not in school, or past 12th.
 */
export function gradeNow(grade: SchoolGrade, asOf: string, seasonAsOf: string): SchoolGrade | null {
  if (grade === "not_in_school") return null;
  const next = SCHOOL_GRADES[SCHOOL_GRADES.indexOf(grade) + schoolYearsBetween(asOf, seasonAsOf)];
  return next === undefined || next === "not_in_school" ? null : next;
}

/** Days for which a saved answer counts as "Already have it" instead of "Still right?". */
export const CONFIRMED_DAYS = 30;

export function recentlyConfirmed(confirmedAt: string, now: number): boolean {
  return now - Date.parse(confirmedAt) < CONFIRMED_DAYS * 24 * 60 * 60 * 1000;
}

/** Words of the sharing agreement: part of version 3, so a change here needs a new version. */
const SHARED_WORDS: Record<Exclude<SignupItem, "second_guardian">, string> = {
  address: "home address",
  contact_1: "emergency contacts",
  health: "health notes",
  contact_2: "emergency contacts",
  school: "school and district",
  doctor: "doctor",
  insurance: "health insurance",
  jersey: "jersey size",
  pants: "pants size",
  helmet: "head size",
  height_weight: "height and weight",
  tshirt: "T-shirt size",
  shorts: "shorts size",
  tackle: "tackle experience",
  jersey_numbers: "jersey numbers",
  volunteer: "volunteer roles",
  siblings: "whether to keep brothers and sisters together",
};

/**
 * Version 3 (047): version 2's heading and guardians, with every item this season asks and what the team's coaches see.
 */
export function sharingWordingV3(input: SharingInput & { items: readonly SignupItem[] }): {
  heading: string;
  child: string;
  asked: string[];
  guardians: { name: string; detail: string }[];
  coaches: string;
  closing: string;
} {
  const words = SIGNUP_ITEMS.filter((i) => input.items.includes(i)).flatMap((i) =>
    i === "second_guardian" ? [] : [SHARED_WORDS[i]],
  );
  return {
    ...sharingWording(input),
    asked: [...new Set(words)],
    coaches: `Coaches of ${input.childFirstName}’s team will see health notes, emergency contacts, and guardians’ names and phones.`,
  };
}
