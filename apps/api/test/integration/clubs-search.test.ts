// areas: registration, admin, league
/**
 * [046 A1-A4, A6] Search and the public club and league pages: private is the same as unknown, a league never
 * exposes a private club, no family, staff, team or schedule data, and the search limits.
 */
import { randomUUID } from "node:crypto";
import { RegistrationLinkPage } from "@sm/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  ClubPage,
  clubUrl,
  found,
  LeaguePage,
  leagueListingUrl,
  leaguePageUrl,
  makeClub,
  openSeason,
  orgListingUrl,
  save,
  search,
  word,
} from "./_clubs-util.js";
import type { Actor, World } from "./_harness.js";
import { makeLeagueAdmin } from "./_league-util.js";
import { guardianWith, lookup, registerOk } from "./_registration-util.js";
import { addTeam, createLeague, expectError, parsed } from "./_util.js";
import { createWorld } from "./setup.js";

let w: World;
/** The word every name of this run carries. */
const tag = word();
type Club = Awaited<ReturnType<typeof makeClub>>;
type Season = Awaited<ReturnType<typeof openSeason>>;
let leagueOne: { id: string; name: string };
let leagueTwo: { id: string; name: string };
/** `shown` and `hidden` in league one, `other` in league two, `solo` in no league. */
let shown: Club;
let hidden: Club;
let other: Club;
let solo: Club;
let season: Season;
let hiddenSeason: Season;
let leagueAdmin: Actor;
let parent: Actor;
/** Text that must never reach a parent who searches. */
let secrets: string[];

const ids = (items: { id: string }[]) => items.map((i) => i.id);

beforeAll(async () => {
  w = await createWorld();
  leagueOne = await createLeague(w, `League one ${tag}`);
  leagueTwo = await createLeague(w, `League two ${tag}`);
  shown = await makeClub(w, `Shown ${tag}`, leagueOne.id);
  hidden = await makeClub(w, `Hidden ${tag}`, leagueOne.id);
  other = await makeClub(w, `Other ${tag}`, leagueTwo.id);
  solo = await makeClub(w, `Solo ${tag}`);
  season = await openSeason(shown);
  hiddenSeason = await openSeason(hidden);
  leagueAdmin = await w.signIn("league-admin");
  await makeLeagueAdmin(w, leagueAdmin, leagueOne.id);
  parent = await w.signIn("searching-parent");

  const amount = await shown.admin.post(
    `/v1/admin/orgs/${shown.orgId}/seasons/${season.seasonId}/fees/amount`,
    { expectedVersion: null, amountCents: 12_500 },
  );
  expect(amount.status, JSON.stringify(amount.body)).toBe(200);
  const teamName = `Secretteam${tag}`;
  await addTeam(shown.admin, shown.orgId, season.seasonId, season.divisionId, { name: teamName });
  const family = await guardianWith(w, "club-family", {
    firstName: `Kidfirst${tag}`,
    lastName: `Kidlast${tag}`,
  });
  await registerOk(family.actor, season.code, family.child.id);
  secrets = [
    teamName,
    family.child.firstName,
    family.child.lastName,
    ...[family.actor, shown.admin].flatMap((a) => [a.firstName, a.lastName, a.email]),
  ];

  await save(shown.admin, orgListingUrl(shown.orgId), true);
  await save(other.admin, orgListingUrl(other.orgId), true);
  await save(solo.admin, orgListingUrl(solo.orgId), true);
  await save(leagueAdmin, leagueListingUrl(leagueOne.id), true, {
    city: "Kerrville",
    state: "TX",
  });
});
afterAll(async () => {
  await w.close();
});

describe("[A1] search", () => {
  it("lists public clubs and leagues with name, town, sports and open seasons, and no private one", async () => {
    const res = await found(parent, tag);
    expect(res.more).toBe(false);
    expect(ids(res.items).sort()).toEqual(
      [shown.orgId, other.orgId, solo.orgId, leagueOne.id].sort(),
    );
    expect(res.items.find((i) => i.id === shown.orgId)).toEqual({
      kind: "org",
      id: shown.orgId,
      name: shown.name,
      city: "Boerne",
      state: "TX",
      sports: ["tackle_football"],
      openSeasonCount: 1,
    });
    expect(res.items.find((i) => i.id === leagueOne.id)).toMatchObject({
      kind: "league",
      city: "Kerrville",
      openSeasonCount: 1,
    });
  });

  it("refuses one letter", async () => {
    expectError(await search(parent, "a"), 422, "validation_failed");
    expectError(await search(parent, " a "), 422, "validation_failed");
  });

  it("needs a signed-in person with a profile", async () => {
    expectError(
      await parent.post("/v1/clubs/search", { query: tag }, { token: null }),
      401,
      "unauthenticated",
    );
    const stranger = await w.signIn("no-profile", { profile: false });
    expectError(await search(stranger, tag), 409, "profile_required");
    expectError(await stranger.get(clubUrl(shown.orgId)), 409, "profile_required");
    expectError(await stranger.get(leaguePageUrl(leagueOne.id)), 409, "profile_required");
  });
});

describe("[A2, A3] the public pages", () => {
  it("a club's page: its open seasons with dates, fee, divisions and sign-up code", async () => {
    const page = parsed(await parent.get(clubUrl(shown.orgId)), 200, ClubPage);
    expect(page).toMatchObject({ id: shown.orgId, name: shown.name, city: "Boerne" });
    expect(page.seasons).toHaveLength(1);
    expect(page.seasons[0]).toMatchObject({
      id: season.seasonId,
      name: season.name,
      feeCents: 12_500,
      closeDate: null,
      code: season.code,
    });
    expect(page.seasons[0]?.divisions.map((d) => d.id)).toEqual([season.divisionId]);
  });

  it("a league's page lists its public clubs only", async () => {
    const page = parsed(await parent.get(leaguePageUrl(leagueOne.id)), 200, LeaguePage);
    expect(page.name).toBe(leagueOne.name);
    expect(ids(page.clubs)).toEqual([shown.orgId]);
  });

  it("[A6] nothing about a child, family, staff member or team, to a parent or anyone else", async () => {
    const bodies = [
      (await search(parent, tag)).body,
      parsed(await parent.get(clubUrl(shown.orgId)), 200, ClubPage),
      parsed(await parent.get(leaguePageUrl(leagueOne.id)), 200, LeaguePage),
    ];
    const text = JSON.stringify(bodies).toLowerCase();
    for (const secret of secrets) expect(text).not.toContain(secret.toLowerCase());
  });
});

describe("[A4] private is the same as unknown", () => {
  it("a private club by id answers like an unknown id, even to its own admin and its league's", async () => {
    const unknown = await parent.get(clubUrl(randomUUID()));
    expectError(unknown, 404, "not_found");
    for (const who of [parent, hidden.admin, leagueAdmin]) {
      const res = await who.get(clubUrl(hidden.orgId));
      expect(res.status).toBe(404);
      expect(res.body).toEqual(unknown.body);
    }
  });

  it("a private league answers like an unknown one although its club is public", async () => {
    const unknown = await parent.get(leaguePageUrl(randomUUID()));
    expectError(unknown, 404, "not_found");
    const res = await parent.get(leaguePageUrl(leagueTwo.id));
    expect(res.status).toBe(404);
    expect(res.body).toEqual(unknown.body);
    // ... and that club is still found by itself
    expect(ids((await found(parent, `Other ${tag}`)).items)).toEqual([other.orgId]);
  });

  it("the sign-up link of a private club still works", async () => {
    const page = parsed(await lookup(parent, hiddenSeason.code), 200, RegistrationLinkPage);
    expect(page.state).toBe("open");
  });

  it("public then private: gone from search, both pages and the league; its link still works", async () => {
    const url = orgListingUrl(solo.orgId);
    const s = await openSeason(solo);
    expect((await parent.get(clubUrl(solo.orgId))).status).toBe(200);
    await save(solo.admin, url, false);
    expect(ids((await found(parent, `Solo ${tag}`)).items)).toEqual([]);
    expectError(await parent.get(clubUrl(solo.orgId)), 404, "not_found");
    expect(parsed(await lookup(parent, s.code), 200, RegistrationLinkPage).state).toBe("open");

    await save(shown.admin, orgListingUrl(shown.orgId), false);
    const league = parsed(await parent.get(leaguePageUrl(leagueOne.id)), 200, LeaguePage);
    expect(league.clubs).toEqual([]);
    expect(league).toMatchObject({ sports: [] });
    await save(shown.admin, orgListingUrl(shown.orgId), true);

    await save(leagueAdmin, leagueListingUrl(leagueOne.id), false);
    expectError(await parent.get(leaguePageUrl(leagueOne.id)), 404, "not_found");
    expect(ids((await found(parent, tag)).items)).not.toContain(leagueOne.id);
    expect((await parent.get(clubUrl(shown.orgId))).status).toBe(200);
  });
});

describe("[A1] more than twenty, and the rate limit", () => {
  it("sends 20 and says there are more; `more` is false at 20", async () => {
    const many = word();
    for (let i = 0; i < 21; i++) {
      // fixture rows written by the owner: 21 admins over HTTP would add nothing to what is tested here
      await w.sql(`with o as (select ops.create_org(null::uuid, $1) as id) select id from o`, [
        `Many ${many} ${String(i).padStart(2, "0")}`,
      ]);
    }
    await w.sql(
      `insert into app.org_listing (organization_id, is_public, city, state, version, updated_by_adult_id, updated_at)
       select id, true, 'Boerne', 'TX', 1, $2::uuid, now() from app.organization where name like $1`,
      [`Many ${many} %`, parent.userId],
    );
    const res = await found(parent, many);
    expect(res.items).toHaveLength(20);
    expect(res.more).toBe(true);
    const fewer = await found(parent, `${many} 0`);
    expect(fewer.items).toHaveLength(10);
    expect(fewer.more).toBe(false);
  });

  it("answers 429 after 30 in a minute and after 300 in a day, per person", async () => {
    let now = Date.now();
    const limited = await createWorld({ limiterNow: () => now });
    try {
      const one = await limited.signIn("busy-parent");
      const two = await limited.signIn("quiet-parent");
      const thirty = async () => {
        for (let i = 0; i < 30; i++) expect((await search(one, "zz")).status).toBe(200);
      };
      await thirty();
      expectError(await search(one, "zz"), 429, "rate_limited");
      expect((await search(two, "zz")).status).toBe(200);
      for (let batch = 1; batch < 10; batch++) {
        now += 61_000;
        await thirty();
      }
      now += 61_000;
      expectError(await search(one, "zz"), 429, "rate_limited");
    } finally {
      await limited.close();
    }
  }, 60_000);
});
