import { SPORTS } from "@sm/domain";
import { z } from "zod";
import { IsoDate, Uuid } from "./common.js";
import { RegistrationCode, RegistrationDivision } from "./registrations.js";

/**
 * Finding a club (046, ADR 0028): what any signed-in adult may read of a public club or league, and the setting its own
 * admins change. Facts about the club only: never a child, family, staff member, team or schedule.
 */
const Sport = z.enum(SPORTS);

// --- Parent side ---
export const ClubSearchRequest = z.object({ query: z.string().trim().min(2).max(100) });
export type ClubSearchRequest = z.infer<typeof ClubSearchRequest>;

export const ClubSummary = z.object({
  kind: z.enum(["org", "league"]),
  id: Uuid,
  name: z.string(),
  city: z.string(),
  state: z.string(),
  /** Of the seasons not archived and not ended; a league's are its public clubs'. */
  sports: z.array(Sport),
  openSeasonCount: z.number().int().min(0),
});
export type ClubSummary = z.infer<typeof ClubSummary>;
/** At most 20 items; `more`: the search matched others. */
export const ClubSearchResponse = z.object({ items: z.array(ClubSummary), more: z.boolean() });
export type ClubSearchResponse = z.infer<typeof ClubSearchResponse>;

export const ClubSeason = z.object({
  id: Uuid,
  name: z.string(),
  sport: Sport,
  startDate: IsoDate,
  endDate: IsoDate,
  closeDate: IsoDate.nullable(),
  feeCents: z.number().int().nullable(),
  divisions: z.array(RegistrationDivision),
  /** The season's sign-up code: opens the same sign-up as its shared link. */
  code: RegistrationCode,
});
export type ClubSeason = z.infer<typeof ClubSeason>;

const PublicListing = z.object({
  id: Uuid,
  name: z.string(),
  city: z.string(),
  state: z.string(),
  sports: z.array(Sport),
});
/** `seasons`: open for sign-up now, by start date. */
export const ClubPage = PublicListing.extend({ seasons: z.array(ClubSeason) });
export type ClubPage = z.infer<typeof ClubPage>;
/** `clubs`: the league's clubs that are public themselves. */
export const LeagueClubsPage = PublicListing.extend({ clubs: z.array(ClubSummary) });
export type LeagueClubsPage = z.infer<typeof LeagueClubsPage>;

// --- Admin side: "Who can find us" ---
export const Listing = z.object({
  name: z.string(),
  isPublic: z.boolean(),
  city: z.string().nullable(),
  state: z.string().nullable(),
  /** null = never saved (private); send it back as expectedVersion. */
  version: z.number().int().min(1).nullable(),
  /** What parents would see if it were public now. */
  preview: z.object({
    sports: z.array(Sport),
    openSeasons: z.array(z.object({ name: z.string(), feeCents: z.number().int().nullable() })),
    /** A league's public clubs; null for a club. */
    publicClubCount: z.number().int().min(0).nullable(),
  }),
});
export type Listing = z.infer<typeof Listing>;

/** The database checks the town and the state (one of the 50 states or DC), and that a public listing has both. */
export const SaveListingRequest = z.object({
  isPublic: z.boolean(),
  city: z.string().max(200).nullable(),
  state: z.string().max(20).nullable(),
  expectedVersion: z.number().int().min(1).nullable(),
});
export type SaveListingRequest = z.infer<typeof SaveListingRequest>;
