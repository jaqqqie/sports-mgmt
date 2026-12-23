/** Places and the waitlist (050, ADR 0032). The database holds the rules; these are its bounds and the family's words. */

export const PLACE_LIMIT_MIN = 1;
export const PLACE_LIMIT_MAX = 999;
/** Days a family has to answer an offer, per season. */
export const OFFER_DAYS_MIN = 1;
export const OFFER_DAYS_MAX = 14;
export const OFFER_DAYS_DEFAULT = 3;
/** Offers in one step. */
export const OFFERS_MAX = 50;

export type WaitlistSharingInput = { orgName: string; childFirstName: string };

/**
 * What a parent agrees to by joining a waitlist, by version. An entry stores the version it was joined under, so a text
 * here is a record: never edit one. A change to any word is a new version.
 */
const WORDINGS = {
  "waitlist.sharing.v1": ({ orgName, childFirstName }: WaitlistSharingInput) =>
    `${orgName} will see ${childFirstName}'s name, grade and age, when you joined, and your name. Nothing else is shared until you sign up.`,
} as const;
export type WaitlistSharingVersion = keyof typeof WORDINGS;
export const WAITLIST_SHARING_VERSION: WaitlistSharingVersion = "waitlist.sharing.v1";
/** What the API takes: every version an installed build still shows. */
export const ACCEPTED_WAITLIST_VERSIONS = ["waitlist.sharing.v1"] as const;

export function waitlistSharingWording(
  input: WaitlistSharingInput,
  version: WaitlistSharingVersion = WAITLIST_SHARING_VERSION,
): string {
  return WORDINGS[version](input);
}
