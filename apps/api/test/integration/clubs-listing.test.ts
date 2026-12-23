// areas: admin, league, registration
/**
 * [046 A5] "Who can find us": only that club's or league's admins read or change it, validation, stale saves,
 * one audit entry per change, shown in that club's or league's activity only.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  getListing,
  Listing,
  leagueListingUrl,
  makeClub,
  openSeason,
  orgListingUrl,
  save,
  word,
} from "./_clubs-util.js";
import type { Actor, World } from "./_harness.js";
import { leagueAuditCount, makeLeagueAdmin } from "./_league-util.js";
import { officeUser } from "./_office.js";
import { addCoAdmin, createLeague, expectError, orgAuditCount, parsed } from "./_util.js";
import { createWorld } from "./setup.js";

let w: World;
const tag = word();
type Club = Awaited<ReturnType<typeof makeClub>>;
let league: { id: string; name: string };
let otherLeague: { id: string; name: string };
let club: Club;
let neighbour: Club;
let leagueAdmin: Actor;
let otherLeagueAdmin: Actor;
let parent: Actor;
let registrar: Actor;

const town = { city: "Boerne", state: "TX" };
const fieldsOf = (body: unknown) =>
  Object.keys((body as { error: { fields?: Record<string, string> } }).error.fields ?? {});
const conflictOf = (body: unknown) =>
  (body as { error: { conflict?: { changedBy?: unknown; changedAt?: unknown } } }).error.conflict;
const activity = async (actor: Actor, url: string) => {
  const res = await actor.get(url, { query: { limit: 50 } });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return (res.body as { items: { action: string }[] }).items.map((i) => i.action);
};

beforeAll(async () => {
  w = await createWorld();
  league = await createLeague(w, `League ${tag}`);
  otherLeague = await createLeague(w, `Elsewhere ${tag}`);
  club = await makeClub(w, `Club ${tag}`, league.id);
  neighbour = await makeClub(w, `Neighbour ${tag}`, league.id);
  leagueAdmin = await w.signIn("league-admin");
  await makeLeagueAdmin(w, leagueAdmin, league.id);
  otherLeagueAdmin = await w.signIn("other-league-admin");
  await makeLeagueAdmin(w, otherLeagueAdmin, otherLeague.id);
  parent = await w.signIn("parent");
  registrar = (
    await officeUser(
      w,
      { org: { ...club, orgName: club.name }, admin: club.admin },
      "registrar",
      "reg",
      {
        firstName: "Rita",
        lastName: "Reg",
      },
    )
  ).actor;
});
afterAll(async () => {
  await w.close();
});

describe("[A5] who can open or change it", () => {
  it("a club that never saved is private, with nothing filled in", async () => {
    expect(await getListing(club.admin, orgListingUrl(club.orgId))).toEqual({
      name: club.name,
      isPublic: false,
      city: null,
      state: null,
      version: null,
      preview: { sports: [], openSeasons: [], publicClubCount: null },
    });
  });

  it("only the club's admins", async () => {
    const url = orgListingUrl(club.orgId);
    for (const who of [parent, registrar, neighbour.admin, leagueAdmin]) {
      expectError(await who.get(url), 404, "not_found");
      expectError(
        await who.put(url, { isPublic: true, ...town, expectedVersion: null }),
        404,
        "not_found",
      );
    }
    expectError(await club.admin.get(url, { token: null }), 401, "unauthenticated");
    expect(await orgAuditCount(w, club.orgId, "org.listing_changed")).toBe(0);
    expect((await getListing(club.admin, url)).isPublic).toBe(false);
  });

  it("only the league's admins", async () => {
    const url = leagueListingUrl(league.id);
    for (const who of [parent, registrar, club.admin, otherLeagueAdmin]) {
      expectError(await who.get(url), 404, "not_found");
      expectError(
        await who.put(url, { isPublic: true, ...town, expectedVersion: null }),
        404,
        "not_found",
      );
    }
    expect(await leagueAuditCount(w, league.id, "league.listing_changed")).toBe(0);
    expect((await getListing(leagueAdmin, url)).isPublic).toBe(false);
  });
});

describe("[A5] saving", () => {
  it("refuses bad or missing input, naming the field, and saves nothing", async () => {
    const url = orgListingUrl(club.orgId);
    const cases: [string, Record<string, unknown>][] = [
      ["city", { isPublic: true, city: null, state: "TX" }],
      ["city", { isPublic: true, city: "  ", state: "TX" }],
      ["state", { isPublic: true, city: "Boerne", state: null }],
      ["state", { isPublic: true, city: "Boerne", state: "XX" }],
      ["city", { isPublic: true, city: "a".repeat(61), state: "TX" }],
    ];
    for (const [field, body] of cases) {
      const res = await club.admin.put(url, { ...body, expectedVersion: null });
      expectError(res, 422, "validation_failed");
      expect(fieldsOf(res.body), JSON.stringify(body)).toContain(field);
    }
    expect((await getListing(club.admin, url)).version).toBeNull();
  });

  it("the preview is what parents would see, before going public", async () => {
    const season = await openSeason(club);
    const { preview, isPublic } = await getListing(club.admin, orgListingUrl(club.orgId));
    expect(isPublic).toBe(false);
    expect(preview).toEqual({
      sports: ["tackle_football"],
      openSeasons: [{ name: season.name, feeCents: null }],
      publicClubCount: null,
    });
  });

  it("saves, answers an identical save without a new entry, and refuses a stale one", async () => {
    const url = orgListingUrl(club.orgId);
    const first = await save(club.admin, url, true, { city: " Boerne ", state: "TX" });
    expect(first).toMatchObject({ isPublic: true, city: "Boerne", state: "TX" });
    expect(await orgAuditCount(w, club.orgId, "org.listing_changed")).toBe(1);

    const again = await save(club.admin, url, true, town);
    expect(again.version).toBe(first.version);
    expect(await orgAuditCount(w, club.orgId, "org.listing_changed")).toBe(1);

    const colleague = await w.signIn("co-admin");
    await addCoAdmin(club.admin, club.orgId, colleague);
    await save(colleague, url, true, { city: "Comfort", state: "TX" });
    for (const expectedVersion of [first.version, null]) {
      const stale = await club.admin.put(url, { isPublic: false, ...town, expectedVersion });
      expectError(stale, 409, "edit_conflict");
      expect(conflictOf(stale.body)?.changedBy).toMatchObject({ isMe: false });
      expect(conflictOf(stale.body)?.changedAt).toEqual(expect.any(String));
    }
    expect(await getListing(club.admin, url)).toMatchObject({ isPublic: true, city: "Comfort" });
    expect(await orgAuditCount(w, club.orgId, "org.listing_changed")).toBe(2);

    const rows = await w.sql<{ before: unknown; after: unknown }>(
      `select before, after from audit.entry
        where action = 'org.listing_changed' and organization_ids @> array[$1::uuid] order by id`,
      [club.orgId],
    );
    expect(rows[0]).toEqual({ before: null, after: { isPublic: true, ...town } });
    expect(rows[1]).toEqual({
      before: { isPublic: true, ...town },
      after: { isPublic: true, city: "Comfort", state: "TX" },
    });
  });

  it("a league saves the same way, and counts its public clubs", async () => {
    const url = leagueListingUrl(league.id);
    expect((await getListing(leagueAdmin, url)).preview).toMatchObject({
      openSeasons: [],
      publicClubCount: 1,
    });
    const saved = parsed(
      await leagueAdmin.put(url, { isPublic: true, ...town, expectedVersion: null }),
      200,
      Listing,
    );
    expect(saved).toMatchObject({ name: league.name, isPublic: true, ...town });
    expectError(
      await leagueAdmin.put(url, { isPublic: false, ...town, expectedVersion: null }),
      409,
      "edit_conflict",
    );
    expect(await leagueAuditCount(w, league.id, "league.listing_changed")).toBe(1);
    // the league's setting did not make its private club public
    expect((await getListing(neighbour.admin, orgListingUrl(neighbour.orgId))).isPublic).toBe(
      false,
    );
  });
});

describe("[A5] activity", () => {
  it("each change is in its own club's or league's activity and nowhere else", async () => {
    const orgLog = await activity(club.admin, `/v1/admin/orgs/${club.orgId}/activity`);
    expect(orgLog).toContain("org.listing_changed");
    expect(orgLog).not.toContain("league.listing_changed");

    const other = await activity(neighbour.admin, `/v1/admin/orgs/${neighbour.orgId}/activity`);
    expect(other).not.toContain("org.listing_changed");
    expect(other).not.toContain("league.listing_changed");

    const leagueLog = await activity(leagueAdmin, `/v1/admin/leagues/${league.id}/activity`);
    expect(leagueLog).toContain("league.listing_changed");
    expect(leagueLog).not.toContain("org.listing_changed");

    const elsewhere = await activity(
      otherLeagueAdmin,
      `/v1/admin/leagues/${otherLeague.id}/activity`,
    );
    expect(elsewhere).not.toContain("league.listing_changed");
  });
});
