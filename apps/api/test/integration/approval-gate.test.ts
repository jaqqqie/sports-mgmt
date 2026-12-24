// areas: registration, fees, seasons
/**
 * [051 A6] Waiting or declined: a club is set up fully but can't open sign-ups, be listed or connect card payments, and
 * no Stripe account is asked for. After approval all three work. Two leagues with two clubs each; one side can't reach
 * the other.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  addClub,
  approve,
  decline,
  giveClubAdmin,
  leagueUrl,
  limiterClock,
  startClub,
  startLeague,
} from "./_approval-util.js";
import { getListing, leagueListingUrl, orgListingUrl, save } from "./_clubs-util.js";
import { setQuestions } from "./_details-util.js";
import { connectUrl, connectViaFake, type FeesWorld, gw, setFee } from "./_fees-util.js";
import type { Actor } from "./_harness.js";
import { openRegistration, windowUrl } from "./_registration-util.js";
import {
  addDivision,
  addTeam,
  createSeason,
  expectError,
  HCYFL_DIVISIONS,
  orgToday,
  shiftIso,
} from "./_util.js";
import { setWaiver } from "./_waivers-util.js";
import { createWorld } from "./setup.js";

let w: FeesWorld;
beforeAll(async () => {
  w = (await createWorld(limiterClock())) as FeesWorld;
});
afterAll(async () => {
  await w.close();
});

/** Everything a club does before families arrive: all of it works while waiting. */
async function setUp(orgId: string, orgName: string, admin: Actor) {
  const today = await orgToday(admin, orgId);
  const season = await createSeason(admin, orgId, {
    name: "Fall",
    startDate: shiftIso(today, 60),
    endDate: shiftIso(today, 150),
    ageAsOf: shiftIso(today, 90),
  });
  const page = await addDivision(admin, orgId, season.id, {
    ...HCYFL_DIVISIONS[1],
    basis: "grade",
  });
  await addTeam(admin, orgId, season.id, page.divisions[0]?.id as string, { name: "Navy" });
  const rw = { admin, org: { orgId, orgName }, seasonId: season.id };
  await setQuestions(rw, ["school"]);
  await setWaiver(w, { ...rw, code: "" } as never, "liability", false);
  await setFee(rw as never, 10_000);
  return rw;
}
type Rw = Awaited<ReturnType<typeof setUp>>;

const accountsAskedFor = (orgId: string) =>
  gw(w).requests.filter(
    (r) => r.method === "createAccount" && (r.args as { orgId: string }[])[0]?.orgId === orgId,
  ).length;

async function expectShut(club: Rw) {
  const { admin, seasonId } = club;
  const { orgId } = club.org;
  expectError(
    await admin.post(`${windowUrl(orgId, seasonId)}/open`, {
      expectedVersion: null,
      closeDate: null,
    }),
    409,
    "not_approved",
  );
  const listing = await getListing(admin, orgListingUrl(orgId));
  expectError(
    await admin.put(orgListingUrl(orgId), {
      isPublic: true,
      city: "Boerne",
      state: "TX",
      expectedVersion: listing.version,
    }),
    409,
    "not_approved",
  );
  expectError(await admin.post(connectUrl(orgId), { seasonId }), 409, "not_approved");
  expect(accountsAskedFor(orgId), "no Stripe account before approval").toBe(0);
}

async function expectOpen(club: Rw) {
  await save(club.admin, orgListingUrl(club.org.orgId), true);
  await connectViaFake(w, club as never);
  expect(accountsAskedFor(club.org.orgId)).toBe(1);
  return openRegistration(club);
}

async function leagueWithTwoClubs() {
  const owner = await w.signIn("league-owner");
  const other = await w.signIn("club-runner");
  const league = await startLeague(owner);
  const own = await addClub(owner, league.id, true);
  const theirs = await addClub(owner, league.id, false);
  await giveClubAdmin(owner, league.id, theirs.id, other);
  return {
    owner,
    other,
    league,
    own: await setUp(own.id, own.name, owner),
    theirs: await setUp(theirs.id, theirs.name, other),
  };
}

describe("a league waiting for our check", () => {
  it("is shut until approved, and approving it opens only its own clubs", {
    timeout: 90_000,
  }, async () => {
    const a = await leagueWithTwoClubs();
    const b = await leagueWithTwoClubs();
    await expectShut(a.own);
    await expectShut(a.theirs);
    expectError(
      await a.owner.put(leagueListingUrl(a.league.id), {
        isPublic: true,
        city: "Boerne",
        state: "TX",
        expectedVersion: null,
      }),
      409,
      "not_approved",
    );
    // a private listing may be saved
    await save(a.owner, leagueListingUrl(a.league.id), false);

    await approve(w, "league", a.league.id, a.league.name);
    await save(a.owner, leagueListingUrl(a.league.id), true);
    const open = await expectOpen(a.theirs);
    await expectOpen(a.own);

    expect(open.code).toBeTruthy();
    const parent = await w.signIn("parent");

    // the other league is still shut, and neither side reaches the other
    await expectShut(b.own);
    await expectShut(b.theirs);
    const mine = a.theirs.org.orgId;
    for (const outsider of [a.owner, b.owner, b.other, parent]) {
      expectError(await outsider.get(`/v1/admin/orgs/${mine}`), 404, "not_found");
      expectError(
        await outsider.get(`/v1/admin/orgs/${mine}/seasons/${a.theirs.seasonId}`),
        404,
        "not_found",
      );
    }
    expectError(await b.owner.get(leagueUrl(a.league.id)), 404, "not_found");
  });
});

describe("a standalone club", () => {
  it("waiting, then declined, stays shut; corrected and approved, it opens to families", {
    timeout: 60_000,
  }, async () => {
    const admin = await w.signIn("solo");
    const made = await startClub(admin);
    const club = await setUp(made.id, made.name, admin);
    await expectShut(club);
    await decline(w, "org", made.id, "We could not confirm it");
    await expectShut(club);
    const again = await admin.post(`/v1/admin/orgs/${made.id}/send-again`, { name: made.name });
    expect(again.status, JSON.stringify(again.body)).toBeLessThan(300);
    await expectShut(club);
    await approve(w, "org", made.id, made.name);
    const { code } = await expectOpen(club);
    const parent = await w.signIn("parent");
    const res = await parent.post("/v1/registration-links/lookup", { code });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toMatchObject({ state: "open" });
  });
});
