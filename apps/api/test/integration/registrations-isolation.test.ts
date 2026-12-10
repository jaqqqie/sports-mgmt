// areas: registration, guardians
/**
 * [FR-021, FR-022, FR-010, FR-012, SC-004, US2-AS7, Principle I, II] Isolation: three orgs (two in one league, one standalone), guardians with children
 * registered in two orgs, an admin who is also a guardian, a coach, a registrar and a treasurer. 0 registrations visible to anyone outside the rules,
 * 0 fields beyond FR-012 visible to the org.  * Personas: hal (Chargers admin), dana (Mustangs admin, also Chargers parent), pia (Wimberley admin, standalone), alice+bob (C1 in Chargers and Wimberley),
 * priya (registrar of the Chargers), tom (treasurer), a coach, olga (no children).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { World } from "./_harness.js";
import { makeLeagueAdmin } from "./_league-util.js";
import { addCoachRole, K2N, officeWorld } from "./_office.js";
import {
  childRegistrations,
  guardianWith,
  lookupPage,
  openRegistration,
  regDetail,
  registerOk,
  registrationUrl,
  regList,
  regWorld,
  windowUrl,
} from "./_registration-util.js";
import {
  addDivision,
  createSeason,
  enrollMfa,
  expectError,
  newStandaloneAdminOrg,
  orgToday,
  shiftIso,
} from "./_util.js";
import { createWorld } from "./setup.js";

let w: World;
beforeAll(async () => {
  w = await createWorld();
});
afterAll(async () => {
  await w.close();
});

async function world() {
  const hal = await regWorld(w, "iso-hal"); // an org in a league
  const mustangs = await regWorld(w, "iso-dana"); // another org (own league)
  const chargers = await openRegistration(hal);
  const must = await openRegistration(mustangs);
  const alice = await guardianWith(w, "iso-alice", { firstName: "C1", lastName: "Alpha" });
  const bob = await w.signIn("iso-bob");
  await w.addGuardian(alice.child.id, alice.actor, bob);
  const c2 = await w.createChild(alice.actor, { firstName: "C2", lastName: "Alpha" });
  const r1 = await registerOk(alice.actor, chargers.code, alice.child.id, {
    grade: "3",
    divisionId: hal.division["3rd-4th"] as string,
  });
  const r2 = await registerOk(alice.actor, chargers.code, c2.id, { grade: "k", divisionId: null });
  // dana: admin of the Mustangs and the parent of a child registered at the Chargers
  const danaKid = await w.createChild(mustangs.admin, { firstName: "C3", lastName: "Beta" });
  const r3 = await registerOk(mustangs.admin, chargers.code, danaKid.id, {
    grade: "5",
    divisionId: hal.division["5th"] as string,
  });
  // a standalone org with one registration of C1 as well
  const sa = await newStandaloneAdminOrg(w, "iso-wimb");
  const today = await orgToday(sa.admin, sa.org.orgId);
  const season = await createSeason(sa.admin, sa.org.orgId, {
    name: "Fall 2027",
    startDate: shiftIso(today, 60),
    endDate: shiftIso(today, 150),
    ageAsOf: shiftIso(today, 90),
  });
  await addDivision(sa.admin, sa.org.orgId, season.id, {
    name: "3rd-4th",
    basis: "grade",
    rangeFrom: 3,
    rangeTo: 4,
    weightLimitLb: 100,
  });
  const wimb = await openRegistration({ admin: sa.admin, org: sa.org, seasonId: season.id });
  const r6 = await registerOk(alice.actor, wimb.code, alice.child.id, { grade: "3" });
  return {
    hal,
    mustangs,
    chargers,
    must,
    alice,
    bob,
    c2,
    r1,
    r2,
    r3,
    danaKid,
    sa,
    season,
    wimb,
    r6,
  };
}

describe("[SC-004, FR-021] the org sees its own registrations and no one else's", () => {
  it("each org's admin lists and opens only its own; another org's season and registrations are 404 or 410 and reveal nothing", async () => {
    const x = await world();
    const mine = await regList(x.hal.admin, x.hal.org.orgId, x.hal.seasonId);
    expect(mine.total).toBe(3);
    expect(mine.divisions.flatMap((d) => d.rows).length + mine.needsDivision.length).toBe(3);
    const theirs = await regList(x.mustangs.admin, x.mustangs.org.orgId, x.mustangs.seasonId);
    expect(theirs.total).toBe(0);
    const sa = await regList(x.sa.admin, x.sa.org.orgId, x.season.id);
    expect(sa.total).toBe(1);
    // hal asking for the Mustangs' or Wimberley's pages with his own org id and their ids: nothing
    expect(
      (
        await x.hal.admin.get(
          `/v1/admin/orgs/${x.hal.org.orgId}/seasons/${x.mustangs.seasonId}/registrations`,
        )
      ).status,
    ).toBe(410);
    expectError(
      await x.hal.admin.get(registrationUrl(x.hal.org.orgId, x.hal.seasonId, x.r6)),
      410,
      "gone",
    );
    expectError(
      await x.hal.admin.get(
        `/v1/admin/orgs/${x.mustangs.org.orgId}/seasons/${x.mustangs.seasonId}/registrations`,
      ),
      404,
      "not_found",
    );
    expectError(
      await x.mustangs.admin.get(registrationUrl(x.hal.org.orgId, x.hal.seasonId, x.r1)),
      404,
      "not_found",
    );
    expectError(
      await x.sa.admin.get(registrationUrl(x.hal.org.orgId, x.hal.seasonId, x.r1)),
      404,
      "not_found",
    );
  });
  it("another org's admin cannot place, remove, open, close or change the date of the Chargers' season (404)", async () => {
    const x = await world();
    const base = registrationUrl(x.hal.org.orgId, x.hal.seasonId, x.r1);
    for (const [path, body] of [
      [`${base}/division`, { expectedVersion: 1, divisionId: x.hal.division["5th"] }],
      [`${base}/remove`, { expectedVersion: 1 }],
      [`${windowUrl(x.hal.org.orgId, x.hal.seasonId)}/close`, { expectedVersion: 1 }],
      [
        `${windowUrl(x.hal.org.orgId, x.hal.seasonId)}/open`,
        { expectedVersion: null, closeDate: null },
      ],
      [
        `${windowUrl(x.hal.org.orgId, x.hal.seasonId)}/close-date`,
        { expectedVersion: 1, closeDate: null },
      ],
    ] as const) {
      expectError(await x.mustangs.admin.post(path, body), 404, "not_found");
      expectError(await x.sa.admin.post(path, body), 404, "not_found");
    }
    expect((await regDetail(x.hal.admin, x.hal.org.orgId, x.hal.seasonId, x.r1)).version).toBe(1);
  });
  it("the org's own admin with another org's season id in the path: 410 gone for every write", async () => {
    const x = await world();
    const foreign = `/v1/admin/orgs/${x.hal.org.orgId}/seasons/${x.mustangs.seasonId}/registration`;
    for (const [p, b] of [
      [`${foreign}/close`, { expectedVersion: 1 }],
      [`${foreign}/open`, { expectedVersion: null, closeDate: null }],
    ] as const) {
      expect((await x.hal.admin.post(p, b)).status).toBe(410);
    }
  });
});

describe("[FR-021, Principle V] guardians see their own children's registrations only", () => {
  it("alice sees C1's two and C2's one; bob (C1 only) sees C1's two and gets 404 for C2; dana sees C3's only; olga none", async () => {
    const x = await world();
    expect(
      (await childRegistrations(x.alice.actor, x.alice.child.id)).map((i) => i.orgName).sort(),
    ).toEqual([x.hal.org.orgName, x.sa.org.orgName].sort());
    expect(await childRegistrations(x.alice.actor, x.c2.id)).toHaveLength(1);
    expect(await childRegistrations(x.bob, x.alice.child.id)).toHaveLength(2);
    expectError(await x.bob.get(`/v1/children/${x.c2.id}/registrations`), 404, "not_found");
    expect(await childRegistrations(x.mustangs.admin, x.danaKid.id)).toHaveLength(1);
    expectError(
      await x.mustangs.admin.get(`/v1/children/${x.alice.child.id}/registrations`),
      404,
      "not_found",
    );
    const olga = await w.signIn("iso-olga");
    expectError(await olga.get(`/v1/children/${x.alice.child.id}/registrations`), 404, "not_found");
  });
  it("a guardian cannot use the org routes for their own child's registration (no permission: 404)", async () => {
    const x = await world();
    expectError(
      await x.alice.actor.get(registrationUrl(x.hal.org.orgId, x.hal.seasonId, x.r1)),
      404,
      "not_found",
    );
    expectError(
      await x.alice.actor.post(`${registrationUrl(x.hal.org.orgId, x.hal.seasonId, x.r1)}/remove`, {
        expectedVersion: 1,
      }),
      404,
      "not_found",
    );
  });
  it("[Edge: a guardian who loses access] a removed guardian no longer sees the card; the registration stays for the org", async () => {
    const x = await world();
    const detail = (
      await x.alice.actor.get<{ guardians: { guardianshipId: string; adultId: string }[] }>(
        `/v1/children/${x.alice.child.id}`,
      )
    ).body;
    const gid = detail.guardians.find((g) => g.adultId === x.bob.userId)?.guardianshipId;
    await x.alice.actor.post(`/v1/children/${x.alice.child.id}/guardians/${gid}/remove`);
    expectError(
      await x.bob.get(`/v1/children/${x.alice.child.id}/registrations`),
      404,
      "not_found",
    );
    expect((await regList(x.hal.admin, x.hal.org.orgId, x.hal.seasonId)).total).toBe(3);
  });
});

/** A season of the office world's org with relative dates, one division, registration open and one registered child: something to hide. */
async function somethingToHide(ow: Awaited<ReturnType<typeof officeWorld>>, tag: string) {
  const today = await orgToday(ow.admin, ow.org.orgId);
  const season = await createSeason(ow.admin, ow.org.orgId, {
    name: "Reg Fall",
    startDate: shiftIso(today, 60),
    endDate: shiftIso(today, 150),
    ageAsOf: shiftIso(today, 90),
  });
  await addDivision(ow.admin, ow.org.orgId, season.id, {
    name: "3rd-4th",
    basis: "grade",
    rangeFrom: 3,
    rangeTo: 4,
    weightLimitLb: 100,
  });
  const opened = await openRegistration({ admin: ow.admin, org: ow.org, seasonId: season.id });
  const parent = await guardianWith(w, `${tag}-parent`);
  const rid = await registerOk(parent.actor, opened.code, parent.child.id);
  return { seasonId: season.id, rid, code: opened.code };
}

describe("[FR-010, Assumptions] no other role gets registration access in 009", () => {
  it("a registrar and a treasurer of the Chargers: refused on every registration route; the Season page shows no registration and no counts", async () => {
    const ow = await officeWorld(w, "iso-office");
    const h = await somethingToHide(ow, "iso-office");
    // tom has a fresh check (the 007 world); priya has no second step set up: both are refused, neither learns anything
    for (const who of [ow.priya.actor, ow.tom.actor]) {
      for (const [path, body] of [
        [`${windowUrl(ow.org.orgId, h.seasonId)}/open`, { expectedVersion: null, closeDate: null }],
        [`${windowUrl(ow.org.orgId, h.seasonId)}/close`, { expectedVersion: 1 }],
        [`${registrationUrl(ow.org.orgId, h.seasonId, h.rid)}/remove`, { expectedVersion: 1 }],
      ] as const) {
        const res = await who.post(path, body);
        expect([403, 404], `${path}: ${JSON.stringify(res.body)}`).toContain(res.status);
      }
      expect([403, 404]).toContain(
        (await who.get(`/v1/admin/orgs/${ow.org.orgId}/seasons/${h.seasonId}/registrations`))
          .status,
      );
      expect([403, 404]).toContain(
        (await who.get(registrationUrl(ow.org.orgId, h.seasonId, h.rid))).status,
      );
    }
    const tomPage = await ow.tom.actor.get<{
      registration: unknown;
      divisions: { registeredCount: unknown }[];
    }>(`/v1/admin/orgs/${ow.org.orgId}/seasons/${h.seasonId}`);
    expect(tomPage.status, JSON.stringify(tomPage.body)).toBe(200);
    expect(tomPage.body.registration).toBeNull();
    for (const d of tomPage.body.divisions) expect(d.registeredCount).toBeNull();
    // and the registration is untouched
    expect((await regList(ow.admin, ow.org.orgId, h.seasonId)).total).toBe(1);
  });
  it("[SC-004] a coach: no registrations, no window, no counts", async () => {
    const ow = await officeWorld(w, "iso-coach");
    const h = await somethingToHide(ow, "iso-coach");
    const coach = await w.signIn("iso-coach-c");
    await addCoachRole(ow, coach, ow.team[K2N] as string, "assistant");
    expectError(
      await coach.get(`/v1/admin/orgs/${ow.org.orgId}/seasons/${h.seasonId}/registrations`),
      404,
      "not_found",
    );
    expectError(
      await coach.post(`${windowUrl(ow.org.orgId, h.seasonId)}/close`, { expectedVersion: 1 }),
      404,
      "not_found",
    );
    expectError(
      await coach.get(registrationUrl(ow.org.orgId, h.seasonId, h.rid)),
      404,
      "not_found",
    );
  });
  it("[US2-AS7, FR-021] a league admin of the Chargers' league reads none of it", async () => {
    const hal = await regWorld(w, "iso-league");
    const o = await openRegistration(hal);
    const parent = await guardianWith(w, "iso-league-parent");
    const rid = await registerOk(parent.actor, o.code, parent.child.id);
    const carla = await w.signIn("iso-league-carla");
    await makeLeagueAdmin(w, carla, hal.org.leagueId);
    await enrollMfa(carla);
    expectError(
      await carla.get(`/v1/admin/orgs/${hal.org.orgId}/seasons/${hal.seasonId}/registrations`),
      404,
      "not_found",
    );
    expectError(
      await carla.get(registrationUrl(hal.org.orgId, hal.seasonId, rid)),
      404,
      "not_found",
    );
    expectError(
      await carla.post(`${windowUrl(hal.org.orgId, hal.seasonId)}/close`, { expectedVersion: 1 }),
      404,
      "not_found",
    );
  });
});

describe("[FR-004, FR-022] the link page reveals nothing to a stranger", () => {
  it("any signed-in adult sees the public details; no registration, name or count of the org's families", async () => {
    const x = await world();
    const olga = await w.signIn("iso-stranger");
    const res = await olga.post("/v1/registration-links/lookup", { code: x.chargers.code });
    const text = JSON.stringify(res.body);
    expect(res.status).toBe(200);
    expect(text).not.toMatch(/C1|C2|C3|Alpha|Beta|registeredCount|needsDivision/);
    expect(text).not.toContain(x.alice.actor.firstName);
    const page = await lookupPage(olga, x.chargers.code);
    expect(page.state === "open" && page.children).toEqual([]);
  });
  it("[FR-012] 0 fields beyond FR-012 for the org: the one-registration body holds exactly the listed keys", async () => {
    const x = await world();
    const res = await x.hal.admin.get<Record<string, unknown>>(
      registrationUrl(x.hal.org.orgId, x.hal.seasonId, x.r1),
    );
    expect(Object.keys(res.body).sort()).toEqual([
      "can",
      "child",
      "division",
      "divisions",
      "grade",
      "guardians",
      "id",
      "orgName",
      "outsideRange",
      "recommended",
      "registeredAt",
      "registeredBy",
      "season",
      "team",
      "teamChoices",
      "updatedAt",
      "updatedBy",
      "version",
    ]);
  });
});
