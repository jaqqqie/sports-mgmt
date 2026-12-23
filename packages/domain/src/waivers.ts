/** Signed waivers (049, ADR 0031). */
import { formatMoney } from "./fees.js";

/** The order of the database enum `app.waiver_kind`. */
export const WAIVER_KINDS = [
  "concussion",
  "liability",
  "conduct",
  "photo",
  "equipment",
  "volunteer",
] as const;
export type WaiverKind = (typeof WAIVER_KINDS)[number];

/** Where the child's signature starts on when a club adds the paper. The club can change it for each one. */
export const CHILD_SIGNS_AT_FIRST: ReadonlySet<WaiverKind> = new Set(["concussion", "liability"]);

export const WAIVER_MAX_BYTES = 5 * 1024 * 1024;
export const WAIVER_NAME_MAX = 120;
/** What a club can ask for gear that is not returned. */
export const EQUIPMENT_MIN_CENTS = 100;
export const EQUIPMENT_MAX_CENTS = 200_000;

export type WaiverSignInput = { childFirstName: string; seasonName: string; orgName: string };

/**
 * What a parent agrees to by signing, by version: the words above the Sign button, and the equipment promise. A signature stores the version it was made under, so a text here is a record: never
 * edit one. A change to any word is a new version.
 */
const WORDINGS = {
  "waiver.sign.v1": {
    sign: ({ childFirstName, seasonName, orgName }: WaiverSignInput) =>
      `By typing your name and tapping Sign, you sign this paper on screen instead of on paper, for ${childFirstName} and ${seasonName}. We keep your name, the date and time, and the exact PDF you opened. If you want to sign on paper, ask ${orgName} before you sign up.`,
    equipment: (cents: number) =>
      `You agree to pay ${formatMoney(cents)} if the equipment is not returned.`,
  },
} as const;
export type WaiverWordingVersion = keyof typeof WORDINGS;
export const WAIVER_WORDING_VERSION: WaiverWordingVersion = "waiver.sign.v1";
/** What the API takes: every version an installed build still shows. */
export const ACCEPTED_WAIVER_VERSIONS = ["waiver.sign.v1"] as const;

export function waiverSignWording(input: WaiverSignInput, version = WAIVER_WORDING_VERSION) {
  return WORDINGS[version].sign(input);
}

/** The equipment promise as it read under `version`, a stored signature's own; null for one this build doesn't know. */
export function waiverEquipmentWording(
  cents: number,
  version: string = WAIVER_WORDING_VERSION,
): string | null {
  return version in WORDINGS ? WORDINGS[version as WaiverWordingVersion].equipment(cents) : null;
}

/** Characters nobody can see, or that reorder what is seen; joiners are part of some scripts. The database refuses these and a few more. */
const INVISIBLE = /(?!\u200c|\u200d)(?:\p{Cc}|\p{Cf}|\p{Zl}|\p{Zp})/u;
/** A typed name somebody can read. */
export const isReadableName = (typed: string): boolean =>
  typed.trim().length <= 100 && /\p{L}/u.test(typed) && !INVISIBLE.test(typed.trim());

/** A typed signature: at least two words with letters, up to 100 characters (the database checks the same). */
export function isFullName(typed: string): boolean {
  return isReadableName(typed) && typed.split(/\s+/).filter((w) => /\p{L}/u.test(w)).length >= 2;
}
