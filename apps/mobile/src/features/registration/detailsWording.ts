/** Every string the 047 screens say: a child's details, a season's questions, and what an admin sees of them. */
import type { ChildItem, PrivateItem, Size, SwitchedItem, VolunteerRole } from "@sm/domain";
import { listAnd, possessive } from "@sm/domain";

export const ITEM_LABELS: Record<ChildItem, string> = {
  address: "Home address",
  contact_1: "Emergency contact",
  contact_2: "Second emergency contact",
  health: "Allergies, conditions, medicines",
  doctor: "Doctor",
  insurance: "Health insurance",
  school: "School and district",
};

export const SIZE_LABELS: Record<Size, string> = {
  ys: "Youth S",
  ym: "Youth M",
  yl: "Youth L",
  yxl: "Youth XL",
  as: "Adult S",
  am: "Adult M",
  al: "Adult L",
  axl: "Adult XL",
  a2xl: "Adult 2XL",
};

export const VOLUNTEER_LABELS: Record<VolunteerRole, string> = {
  team_parent: "Team parent",
  chain_crew: "Chain crew",
  concessions: "Concessions",
  field_setup: "Field set-up",
  assistant_coach: "Assistant coach",
};

export const ANSWER_LABELS = {
  jersey: "Jersey size",
  pants: "Pants size",
  tshirt: "T-shirt size",
  shorts: "Shorts size",
  headIn: "Around the head, in inches",
  heightIn: "Height",
  heightFt: "Height, feet",
  heightInches: "Height, inches",
  weightLb: "Weight, in pounds",
  tackleSeasons: "Seasons of tackle football played",
  jerseyNumbers: "Jersey numbers, up to 3",
  volunteer: "I can volunteer as",
  siblingsTogether: "Keep brothers and sisters together",
} as const;

export const FIELD_LABELS = {
  line1: "Street address",
  line2: "Apartment or unit (optional)",
  city: "City",
  state: "State (2 letters)",
  zip: "ZIP code",
  name: "Name",
  relationship: "Relationship",
  phone: "Phone",
  note: "What should we know?",
  company: "Insurance company",
  policyNumber: "Policy number",
  school: "School",
  district: "District (optional)",
} as const;

export const FIELD_ERRORS = {
  required: "Enter this, or leave the whole answer empty.",
  state: "Use the 2-letter state code.",
  zip: "Enter a 5-digit ZIP code.",
  phone: "Enter a phone number with area code.",
  number: "Enter a number in range.",
  jerseyNumbers: "Up to 3 different numbers from 0 to 99.",
} as const;

export const DETAILS = {
  title: (child: string): string => `${possessive(child)} details`,
  row: "Details",
  lead: "Check what we have and fill in what’s missing.",
  have: "Already have it",
  stillRight: "Still right?",
  needed: "Needed for this season",
  change: "Change",
  add: "Add",
  clear: "Remove",
  undo: "Undo",
  willClear: "Will be removed when you save.",
  notGiven: "Not given",
  nothing: "Nothing to tell",
  optional: "You can skip this.",
  requiredItem: "Needed to sign up.",
  checkItem: "Check this answer.",
  savedNow: (summary: string): string => `Saved now: ${summary}`,
  coachesSee: (child: string): string => `${possessive(child)} coaches will see this.`,
  hidden: (orgs: readonly string[]): string => `Hidden under a court order. Ask ${listAnd(orgs)}.`,
  hiddenFrom: (guardian: string, org: string): string =>
    `Hidden from ${guardian} under a court order (${org}).`,
  seenBy: (names: readonly string[]): string => `${listAnd(names)} will see this address.`,
  withhold: "Don’t enter it here: we have a court order",
  withheldNote: "The club will be told to speak with you.",
  secondGuardian: "Second guardian",
  secondGuardianNone: (child: string): string =>
    `You can invite one later from ${possessive(child)} page.`,
  sameAs: (sibling: string): string => `Same as ${possessive(sibling)}`,
  nothingToCopy: (sibling: string): string =>
    `Nothing to copy from ${possessive(sibling)} details.`,
  copyFailed: "Couldn’t copy. Try again.",
  questionsChanged: "The club changed what it asks. Check the details again.",
  detailsChanged: (labels: readonly string[]): string =>
    labels.length === 0
      ? "Some details changed. Check them again."
      : `${listAnd(labels)} changed since you looked. Check again.`,
  nowHidden: "The address is now hidden under a court order.",
  fix: "Check the answers marked below.",
  save: "Save",
  continue: "Continue",
} as const;

export const QUESTION_LABELS: Record<SwitchedItem, string> = {
  second_guardian: "Second guardian",
  contact_2: "Second emergency contact",
  school: "School and district",
  doctor: "Doctor’s name and phone",
  insurance: "Health insurance",
  jersey: "Jersey",
  pants: "Pants",
  helmet: "Helmet",
  height_weight: "Height and weight",
  tshirt: "T-shirt",
  shorts: "Shorts",
  tackle: "Tackle experience",
  jersey_numbers: "Jersey number, 3 choices",
  volunteer: "Volunteer roles",
  siblings: "Keep brothers and sisters together",
};

export const QUESTION_GROUPS: readonly { title: string; items: readonly SwitchedItem[] }[] = [
  { title: "Family", items: ["second_guardian", "contact_2", "school", "siblings"] },
  { title: "Health", items: ["doctor", "insurance"] },
  { title: "Sizes", items: ["jersey", "pants", "helmet", "height_weight", "tshirt", "shorts"] },
  { title: "Season", items: ["tackle", "jersey_numbers", "volunteer"] },
];

export const QUESTIONS = {
  row: "Questions",
  rowDetail: "What sign-up asks",
  title: "Questions",
  lead: "Switch on only what you will use. Each one makes the form longer.",
  always: "Always asked",
  locked: [
    "Guardian’s name, email, phone",
    "Child’s name and birth date",
    "Grade",
    "Division",
    "Home address",
    "Emergency contact",
    "Allergies, conditions, medicines",
  ],
  archived: "This season is archived. Restore it to make changes.",
  save: "Save",
} as const;

export const ADMIN_DETAILS = {
  title: "Sign-up answers",
  withheld:
    "This sign-up doesn’t share the address because of a court order. Speak with the family.",
  open: "Show private details",
  openNote: (labels: readonly string[]): string => `${listAnd(labels)}. Opening this is recorded.`,
  hiddenFromYou: (orgs: readonly string[]): string =>
    `Hidden under a court order. Ask ${listAnd(orgs)}.`,
  private: {
    address: "Home address",
    health: "Allergies, conditions, medicines",
    doctor: "Doctor",
    insurance: "Health insurance",
  } satisfies Record<PrivateItem, string>,
  hide: "Hide address",
  hideTitle: (guardian: string): string => `Hide the address from ${guardian}`,
  orderDate: "Date of the court order",
  holdsOrder: "The club holds a copy of the order",
  hideSchool: "Hide the school too",
  hideSave: "Hide address",
  marked: (org: string, school: boolean): string =>
    `${school ? "Address and school" : "Address"} hidden under a court order (${org})`,
  setBy: (date: string, at: string, by: string | null): string =>
    `Order dated ${date}. Set ${at}${by ? ` by ${by}` : ""}.`,
  stop: "Stop hiding",
  stopTitle: (guardian: string): string => `Stop hiding the address from ${guardian}?`,
  stopMessage: "They will be able to see it again.",
  stopStillHidden: "Another restriction still hides it, so they won’t see it yet.",
  hiddenDone: (guardian: string): string => `Address hidden from ${guardian}.`,
  ownChild: "You’re this child’s guardian, so another admin has to do this.",
  gone: "That has changed. Look at the registration again.",
  badDate: "Choose a date that isn’t in the future.",
} as const;
