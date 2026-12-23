/**
 * 046 (find a club): helpers and response shapes for the two integration files.
 * The shapes are written here, not imported from `@sm/contracts`, and are strict: a key outside the brief's list
 * fails the parse. That is the access rule of A6 (no child, family, staff, team or schedule data).
 */
import { randomBytes } from "node:crypto";
import { expect } from "vitest";
import { z } from "zod";
import type { Actor, World } from "./_harness.js";
import { openRegistration } from "./_registration-util.js";
import {
  addDivision,
  createSeason,
  HCYFL_DIVISIONS,
  orgToday,
  parsed,
  setUpFirstAdmin,
  shiftIso,
} from "./_util.js";

/** A letters-only word no other run has used, so a search meets only this run's rows. */
export const word = () =>
  Array.from(randomBytes(8), (b) => String.fromCharCode(97 + (b % 26))).join("");

const Sports = z.array(z.enum(["tackle_football", "flag_football", "cheer"]));
export const ClubSummary = z.strictObject({
  kind: z.enum(["org", "league"]),
  id: z.uuid(),
  name: z.string(),
  city: z.string(),
  state: z.string(),
  sports: Sports,
  openSeasonCount: z.number().int(),
});
export const SearchResponse = z.strictObject({ items: z.array(ClubSummary), more: z.boolean() });
const publicFacts = {
  id: z.uuid(),
  name: z.string(),
  city: z.string(),
  state: z.string(),
  sports: Sports,
};
export const ClubPage = z.strictObject({
  ...publicFacts,
  seasons: z.array(
    z.strictObject({
      id: z.uuid(),
      name: z.string(),
      sport: z.string(),
      startDate: z.string(),
      endDate: z.string(),
      closeDate: z.string().nullable(),
      feeCents: z.number().int().nullable(),
      divisions: z.array(
        z.strictObject({
          id: z.uuid(),
          name: z.string(),
          basis: z.string(),
          rangeFrom: z.number().int(),
          rangeTo: z.number().int(),
          weightLimitLb: z.number().int().nullable(),
        }),
      ),
      code: z.string(),
    }),
  ),
});
export const LeaguePage = z.strictObject({ ...publicFacts, clubs: z.array(ClubSummary) });
export const Listing = z.strictObject({
  name: z.string(),
  isPublic: z.boolean(),
  city: z.string().nullable(),
  state: z.string().nullable(),
  version: z.number().int().nullable(),
  preview: z.strictObject({
    sports: Sports,
    openSeasons: z.array(
      z.strictObject({ name: z.string(), feeCents: z.number().int().nullable() }),
    ),
    publicClubCount: z.number().int().nullable(),
  }),
});

export const orgListingUrl = (orgId: string) => `/v1/admin/orgs/${orgId}/listing`;
export const leagueListingUrl = (leagueId: string) => `/v1/admin/leagues/${leagueId}/listing`;
export const clubUrl = (orgId: string) => `/v1/clubs/orgs/${orgId}`;
export const leaguePageUrl = (leagueId: string) => `/v1/clubs/leagues/${leagueId}`;

export const search = (actor: Actor, query: string) => actor.post("/v1/clubs/search", { query });
export async function found(actor: Actor, query: string) {
  return parsed(await search(actor, query), 200, SearchResponse);
}

export async function getListing(admin: Actor, url: string) {
  return parsed(await admin.get(url), 200, Listing);
}

/** Saves at the current version and asserts 200. */
export async function save(
  admin: Actor,
  url: string,
  isPublic: boolean,
  town: { city: string | null; state: string | null } = { city: "Boerne", state: "TX" },
) {
  const { version } = await getListing(admin, url);
  return parsed(
    await admin.put(url, { isPublic, ...town, expectedVersion: version }),
    200,
    Listing,
  );
}

/** A club with one admin, in `leagueId` or in no league. */
export async function makeClub(w: World, name: string, leagueId: string | null = null) {
  const rows = await w.sql<{ id: string }>("select ops.create_org($1::uuid, $2) as id", [
    leagueId,
    name,
  ]);
  const orgId = (rows[0] as { id: string }).id;
  const admin = await w.signIn("club-admin");
  await setUpFirstAdmin(w, admin, orgId);
  return { orgId, name, admin };
}

/** One season with one division and registration open. Dates are relative to the club's today. */
export async function openSeason(club: { orgId: string; admin: Actor }, name = "Fall signups") {
  const today = await orgToday(club.admin, club.orgId);
  const season = await createSeason(club.admin, club.orgId, {
    name,
    startDate: shiftIso(today, 60),
    endDate: shiftIso(today, 150),
    ageAsOf: shiftIso(today, 90),
  });
  const withDivision = await addDivision(club.admin, club.orgId, season.id, {
    ...HCYFL_DIVISIONS[1],
    basis: "grade",
  });
  const rw = { admin: club.admin, org: { orgId: club.orgId }, seasonId: season.id };
  const { code } = await openRegistration(rw);
  const divisionId = withDivision.divisions[0]?.id;
  expect(divisionId).toBeDefined();
  return { seasonId: season.id, divisionId: divisionId as string, code, name };
}
