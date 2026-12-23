import { ACCEPTED_WAITLIST_VERSIONS, OFFER_DAYS_MAX, OFFER_DAYS_MIN, OFFERS_MAX } from "@sm/domain";
import { z } from "zod";
import { IsoDate, IsoDateTime, Uuid } from "./common.js";
import { RegistrationCode, SchoolGrade } from "./registrations.js";

/**
 * Places and the waitlist (050, ADR 0032). The pieces other responses carry live with them: `places` and a child's entry
 * on the sign-up page in `registrations.ts`, the season's switches in `seasons.ts`.
 */

// --- Family side ---
export const JoinWaitlistRequest = z.object({
  /** Made when the form opens; the same on every retry (ADR 0014). It becomes the entry's id. */
  id: Uuid,
  code: RegistrationCode,
  childId: Uuid,
  grade: SchoolGrade,
  divisionId: Uuid,
  sharingWordingVersion: z.enum(ACCEPTED_WAITLIST_VERSIONS),
});
export type JoinWaitlistRequest = z.infer<typeof JoinWaitlistRequest>;
export const JoinWaitlistResponse = z.object({ entryId: Uuid });
export type JoinWaitlistResponse = z.infer<typeof JoinWaitlistResponse>;
export const ChildWaitlistParams = z.object({ childId: Uuid, entryId: Uuid });

// --- Club side ---
export const WaitlistEntryParams = z.object({ orgId: Uuid, seasonId: Uuid, entryId: Uuid });

export const WaitlistRow = z.object({
  id: Uuid,
  version: z.number().int().min(1),
  child: z.object({ firstName: z.string(), lastName: z.string() }),
  grade: SchoolGrade,
  ageOnAsOf: z.number().int().min(0),
  outsideRange: z.boolean(),
  joinedAt: IsoDateTime,
  /** The name of the guardian who joined. */
  joinedBy: z.string(),
  /** Place in line; null while an offer is running. */
  position: z.number().int().min(1).nullable(),
  /** The last day of the offer, running or run out; null when waiting with no offer. */
  offerUntil: IsoDate.nullable(),
  offerRanOut: z.boolean(),
});
export type WaitlistRow = z.infer<typeof WaitlistRow>;
export const SeasonWaitlist = z.object({
  /** Only divisions with someone in them, in the season page's order. */
  divisions: z.array(
    z.object({
      id: Uuid,
      name: z.string(),
      placeLimit: z.number().int().nullable(),
      held: z.number().int().min(0),
      /** null = no limit. */
      free: z.number().int().min(0).nullable(),
      /** By when they joined. */
      rows: z.array(WaitlistRow),
    }),
  ),
  can: z.object({ offer: z.boolean() }),
});
export type SeasonWaitlist = z.infer<typeof SeasonWaitlist>;

export const OfferPlacesRequest = z.object({
  entries: z
    .array(z.object({ id: Uuid, expectedVersion: z.number().int().min(1) }))
    .min(1)
    .max(OFFERS_MAX),
  overLimit: z.boolean(),
});
export type OfferPlacesRequest = z.infer<typeof OfferPlacesRequest>;
export const TakeBackOfferRequest = z.object({ expectedVersion: z.number().int().min(1) });
export type TakeBackOfferRequest = z.infer<typeof TakeBackOfferRequest>;
export const RemoveFromWaitlistQuery = z.object({
  expectedVersion: z.coerce.number().int().min(1),
});

export const SetWaitlistSettingRequest = z.object({
  expectedVersion: z.number().int().min(0),
  on: z.boolean(),
  afterClose: z.boolean(),
  offerDays: z.number().int().min(OFFER_DAYS_MIN).max(OFFER_DAYS_MAX),
});
export type SetWaitlistSettingRequest = z.infer<typeof SetWaitlistSettingRequest>;
