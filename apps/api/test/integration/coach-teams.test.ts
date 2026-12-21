// areas: coach
/**
 * [US3, FR-009, FR-018, FR-019] A coach's own views: GET /v1/teams, GET /v1/teams/:teamId, POST /v1/teams/:teamId/step-down.
 * Spec world: Luis (head) and Kendra (assistant) on 3rd-4th Navy, Ray on two teams, Marcus an admin who coaches 6th Navy.
 * Tests-first: routes/coach.ts and migrations 36-46 do not exist yet. Contract: contracts/api.md "Coach routes".
 */
import { CoachTeamDetail, MyTeamsResponse } from "@sm/contracts";
import { orgActivitySentence } from "@sm/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor, World } from "./_harness.js";
import {
  acceptAs,
  addCoAdminWithMfa,
  addDivision,
  addTeam,
  assignStaff,
  coachUser,
  conflictBody,
  createSeason,
  divisionIdOf,
  expectError,
  inviteCoach,
  isoDate,
  orgActivityItems,
  orgAuditCount,
  parsed,
  staffPageOf,
  staffWorld,
  teamIdOf,
  teamStaffUrl,
} from "./_util.js";
import { createWorld } from "./setup.js";

let w: World;
beforeAll(async () => {
  w = await createWorld();
});
afterAll(async () => {
  await w.close();
});

const T34N = "3rd–4th Navy";
const T34G = "3rd–4th Gold";
const teams = async (a: Actor) => parsed(await a.get("/v1/teams"), 200, MyTeamsResponse);

async function world(tag: string) {
  const sw = await staffWorld(w, tag);
  const navy = sw.team[T34N] as string;
  const luis = await coachUser(w, sw.admin, sw, navy, "head", `${tag}-luis`, {
    firstName: "Luis",
    lastName: "Ortega",
  });
  const kendra = await coachUser(w, sw.admin, sw, navy, "assistant", `${tag}-kendra`, {
    firstName: "Kendra",
    lastName: "Price",
  });
  return { sw, navy, luis, kendra };
}

describe("[US3-1] GET /v1/teams groups by org, then season, with the position and the other coaches", () => {
  it("Luis: one org, Fall 2027 (upcoming), 3rd-4th Navy, head, with Kendra Price; Kendra sees Luis", async () => {
    const { sw, navy, luis, kendra } = await world("ct-list");
    const out = await teams(luis.coach);
    expect(out.orgs).toHaveLength(1);
    expect(out.orgs[0]?.org).toEqual({ id: sw.org.orgId, name: sw.org.orgName });
    expect(out.orgs[0]?.seasons).toHaveLength(1);
    expect(out.orgs[0]?.seasons[0]?.season).toMatchObject({
      id: sw.seasonId,
      name: "Fall 2027",
      status: "upcoming",
      startDate: "2027-08-03",
      endDate: "2027-11-14",
    });
    expect(out.orgs[0]?.seasons[0]?.teams).toEqual([
      {
        teamId: navy,
        teamName: T34N,
        role: { key: "coach", label: "Coach" },
        position: { key: "head", label: "Head coach" },
        others: [{ name: "Kendra Price" }],
      },
    ]);
    const k = (await teams(kendra.coach)).orgs[0]?.seasons[0]?.teams[0];
    expect(k).toMatchObject({
      position: { key: "assistant", label: "Assistant" },
      others: [{ name: "Luis Ortega" }],
    });
  });

  it("seasons are start ascending with their status; a coach of two teams in two seasons sees both", async () => {
    const { sw, luis } = await world("ct-seasons");
    const o = sw.org.orgId;
    const today = isoDate(0);
    const winter = await createSeason(sw.admin, o, {
      name: "Winter",
      startDate: isoDate(-10),
      endDate: isoDate(40),
      ageAsOf: today,
    });
    const page = await addDivision(sw.admin, o, winter.id, { name: "All" });
    const withTeam = await addTeam(sw.admin, o, winter.id, divisionIdOf(page, "All"), {
      name: "Winter Navy",
    });
    await assignStaff(
      sw.admin,
      o,
      winter.id,
      teamIdOf(withTeam, "Winter Navy"),
      luis.coach.userId,
      "assistant",
    );
    const seasons = (await teams(luis.coach)).orgs[0]?.seasons ?? [];
    expect(seasons.map((s) => [s.season.name, s.season.status])).toEqual([
      ["Winter", "current"],
      ["Fall 2027", "upcoming"],
    ]);
    expect(seasons[0]?.teams.map((t) => t.teamName)).toEqual(["Winter Navy"]);
  });

  it("[US3-2, Marcus] an admin who also coaches sees only the teams they coach; the Admin area is separate", async () => {
    const { sw } = await world("ct-marcus");
    const o = sw.org.orgId;
    const marcus = await w.signIn("ct-marcus-m");
    await addCoAdminWithMfa(sw.admin, o, marcus);
    await assignStaff(
      sw.admin,
      o,
      sw.seasonId,
      sw.team["6th Navy"] as string,
      marcus.userId,
      "head",
    );
    const mine = (await teams(marcus)).orgs[0]?.seasons.flatMap((s) =>
      s.teams.map((t) => t.teamName),
    );
    expect(mine).toEqual(["6th Navy"]);
    expect((await marcus.get(`/v1/admin/orgs/${o}`)).status).toBe(200);
  });

  it("a coach of two orgs in two leagues sees both, by org name, and nothing crosses", async () => {
    const a = await world("ct-two-a");
    const b = await staffWorld(w, "ct-two-b");
    const ray = a.luis.coach; // Luis also coaches in org B
    const inv = await inviteCoach(b.admin, b.org.orgId, b.team[T34G] as string, ray, {
      position: "head",
    });
    expect(await acceptAs(ray, inv.token)).toBe("staff");
    const out = await teams(ray);
    expect(out.orgs.map((o) => o.org.name)).toEqual([a.sw.org.orgName, b.org.orgName].sort());
    expect(b.org.leagueId).not.toBe(a.sw.org.leagueId);
    expect((await ray.get(`/v1/teams/${a.navy}`)).status).toBe(200);
    expect((await ray.get(`/v1/teams/${b.team[T34G]}`)).status).toBe(200);
    // Kendra (org A only) cannot open org B's team
    expectError(await a.kendra.coach.get(`/v1/teams/${b.team[T34G]}`), 404, "not_found");
  });

  it("an adult with no team, and an invitee who has not accepted yet, get an empty list; accepting puts the team on the list at once (025)", async () => {
    const { sw } = await world("ct-empty");
    const olga = await w.signIn("ct-olga");
    expect((await olga.get("/v1/teams")).body).toEqual({ orgs: [] });
    const pending = await w.signIn("ct-pending");
    const inv = await inviteCoach(sw.admin, sw.org.orgId, sw.team[T34G] as string, pending);
    expect((await pending.get("/v1/teams")).body).toEqual({ orgs: [] });
    expectError(await pending.get(`/v1/teams/${sw.team[T34G]}`), 404, "not_found");
    await acceptAs(pending, inv.token);
    expect(((await pending.get("/v1/teams")).body as { orgs: unknown[] }).orgs).toHaveLength(1);
    expect((await pending.get(`/v1/teams/${sw.team[T34G]}`)).status).toBe(200);
  });
});

describe("[US3-3, FR-009] GET /v1/teams/:teamId is read-only and shows names and positions only", () => {
  it("the whole page for Luis: details, coaches with (you), org contacts as names, my assignment", async () => {
    const { sw, navy, luis, kendra } = await world("ct-detail");
    const marcus = await w.signIn("ct-detail-m");
    await addCoAdminWithMfa(sw.admin, sw.org.orgId, marcus);
    const res = await luis.coach.get(`/v1/teams/${navy}`);
    const d = parsed(res, 200, CoachTeamDetail);
    expect(d.org).toEqual({ id: sw.org.orgId, name: sw.org.orgName });
    expect(d.leagueName).toBe(sw.org.leagueName);
    expect(d.team).toEqual({ id: navy, name: T34N });
    expect(d.division).toEqual({
      name: "3rd–4th",
      basis: "grade",
      rangeFrom: 3,
      rangeTo: 4,
      weightLimitLb: 100,
    });
    expect(d.season).toMatchObject({
      id: sw.seasonId,
      name: "Fall 2027",
      status: "upcoming",
      startDate: "2027-08-03",
      endDate: "2027-11-14",
      ageAsOf: "2027-09-01",
    });
    expect(d.staff).toEqual([
      {
        name: "Luis Ortega",
        role: { key: "coach", label: "Coach", pluralLabel: "Coaches" },
        position: { key: "head", label: "Head coach" },
        isMe: true,
      },
      {
        name: "Kendra Price",
        role: { key: "coach", label: "Coach", pluralLabel: "Coaches" },
        position: { key: "assistant", label: "Assistant" },
        isMe: false,
      },
    ]);
    expect(d.admins.map((a) => a.name).sort()).toEqual(
      [
        `${sw.admin.firstName} ${sw.admin.lastName}`,
        `${marcus.firstName} ${marcus.lastName}`,
      ].sort(),
    );
    expect(d.admins.every((a) => Object.keys(a).join() === "name")).toBe(true);
    expect(d.me).toEqual({ assignmentId: luis.assignmentId, version: 1 });
    // FR-009 / Principle II: no ids of other adults, no contact, no MFA state
    const text = JSON.stringify(res.body);
    for (const secret of [
      kendra.coach.userId,
      sw.admin.userId,
      marcus.userId,
      kendra.coach.email,
      sw.admin.email,
      kendra.coach.phone,
      sw.admin.phone,
      "mfa",
    ])
      expect(text).not.toContain(secret);
  });

  it("another team of the same org, an unknown id and another org's team are all 404 not_found with the same body", async () => {
    const { sw, luis } = await world("ct-other");
    const b = await staffWorld(w, "ct-other-b");
    const unknown = await luis.coach.get("/v1/teams/00000000-0000-4000-8000-0000000000c1");
    expectError(unknown, 404, "not_found");
    for (const id of [sw.team[T34G], sw.team["5th Navy"], b.team[T34N]]) {
      const res = await luis.coach.get(`/v1/teams/${id}`);
      expectError(res, 404, "not_found");
      expect((res.body as { error: { message: string } }).error.message).toBe(
        (unknown.body as { error: { message: string } }).error.message,
      );
    }
  });

  it("[Edge] an archived team and a team of an archived season leave the list and the page; restoring the team brings it back", async () => {
    const { sw, navy, luis } = await world("ct-archive");
    const o = sw.org.orgId;
    const base = `/v1/admin/orgs/${o}/seasons/${sw.seasonId}`;
    expect(
      (await sw.admin.post(`${base}/teams/${navy}/archive`, { expectedVersion: 1 })).status,
    ).toBe(200);
    expect((await teams(luis.coach)).orgs).toEqual([
      { org: { id: o, name: sw.org.orgName }, seasons: [] },
    ]);
    expectError(await luis.coach.get(`/v1/teams/${navy}`), 404, "not_found");
    expect((await luis.coach.get<{ teams: unknown }>("/v1/me")).body.teams).toEqual({
      count: 0,
      memberOrgCount: 1,
    });
    expect(
      (await sw.admin.post(`${base}/teams/${navy}/restore`, { expectedVersion: 2 })).status,
    ).toBe(200);
    expect((await luis.coach.get(`/v1/teams/${navy}`)).status).toBe(200);
    // the whole season archived
    const cur = (await sw.admin.get<{ version: number }>(base)).body.version;
    expect((await sw.admin.post(`${base}/archive`, { expectedVersion: cur })).status).toBe(200);
    expect((await teams(luis.coach)).orgs[0]?.seasons).toEqual([]);
    expectError(await luis.coach.get(`/v1/teams/${navy}`), 404, "not_found");
  });
});

describe("[US3-4, FR-018] Step down", () => {
  it("ends the assignment, keeps the membership, drops the team count, writes one entry and one activity line", async () => {
    const { sw, navy, luis, kendra } = await world("ct-step");
    const o = sw.org.orgId;
    const before = await orgAuditCount(w, o);
    const res = await luis.coach.post(`/v1/teams/${navy}/step-down`, {
      assignmentId: luis.assignmentId,
      expectedVersion: 1,
    });
    const out = parsed(res, 200, MyTeamsResponse);
    expect(out.orgs).toEqual([{ org: { id: o, name: sw.org.orgName }, seasons: [] }]); // an org with no teams: seasons []
    expect(await orgAuditCount(w, o)).toBe(before + 1);
    expect(await orgAuditCount(w, o, "staff.stepped_down")).toBe(1);
    expect((await luis.coach.get<{ teams: unknown }>("/v1/me")).body.teams).toEqual({
      count: 0,
      memberOrgCount: 1,
    });
    expectError(await luis.coach.get(`/v1/teams/${navy}`), 404, "not_found");
    const person = (await staffPageOf(sw.admin, o)).people.find(
      (p) => p.adultId === luis.coach.userId,
    );
    expect(person?.memberships.map((m) => m.roleKey)).toEqual(["coach"]); // still on staff
    expect(person?.assignments).toEqual([]);
    const item = (await orgActivityItems(sw.admin, o))[0];
    expect(item?.action).toBe("staff.stepped_down");
    expect(orgActivitySentence(item as never)).toBe(
      `Luis Ortega stepped down from ${T34N} (Fall 2027)`,
    );
    expect((await teams(kendra.coach)).orgs[0]?.seasons[0]?.teams[0]?.others).toEqual([]);
    // the same call again: the assignment is not active any more
    expectError(
      await luis.coach.post(`/v1/teams/${navy}/step-down`, {
        assignmentId: luis.assignmentId,
        expectedVersion: 1,
      }),
      404,
      "not_found",
    );
  });

  it("[FR-022] a stale version is 409 edit_conflict without a current page; after a refetch it works", async () => {
    const { sw, navy, luis, kendra } = await world("ct-step-stale");
    // an admin changes Luis (version 2) while his page is open at version 1
    expect(
      (
        await sw.admin.post(
          `${teamStaffUrl(sw.org.orgId, sw.seasonId, navy)}/${luis.assignmentId}/position`,
          { expectedVersion: 1, position: "assistant", expectedHeadAssignmentId: null },
        )
      ).status,
    ).toBe(200);
    const res = await luis.coach.post(`/v1/teams/${navy}/step-down`, {
      assignmentId: luis.assignmentId,
      expectedVersion: 1,
    });
    expectError(res, 409, "edit_conflict");
    expect(conflictBody(res.body)?.current).toBeUndefined();
    const fresh = parsed(await luis.coach.get(`/v1/teams/${navy}`), 200, CoachTeamDetail);
    expect(fresh.me.version).toBe(2);
    expect(
      (
        await luis.coach.post(`/v1/teams/${navy}/step-down`, {
          assignmentId: fresh.me.assignmentId,
          expectedVersion: 2,
        })
      ).status,
    ).toBe(200);
    void kendra;
  });

  it("someone else's assignment, an unknown one, and a team that is not mine are 404, and nothing changes", async () => {
    const { sw, navy, luis, kendra } = await world("ct-step-foreign");
    const o = sw.org.orgId;
    const before = await orgAuditCount(w, o);
    const body = (assignmentId: string) => ({ assignmentId, expectedVersion: 1 });
    expectError(
      await luis.coach.post(`/v1/teams/${navy}/step-down`, body(kendra.assignmentId)),
      404,
      "not_found",
    );
    expectError(
      await luis.coach.post(
        `/v1/teams/${navy}/step-down`,
        body("00000000-0000-4000-8000-0000000000c2"),
      ),
      404,
      "not_found",
    );
    expectError(
      await luis.coach.post(`/v1/teams/${sw.team[T34G]}/step-down`, body(luis.assignmentId)),
      404,
      "not_found",
    );
    expect(await orgAuditCount(w, o)).toBe(before);
    expect((await luis.coach.get(`/v1/teams/${navy}`)).status).toBe(200);
  });

  it("a coach cannot step down from an archived team (their view of it is gone: 404)", async () => {
    const { sw, navy, luis } = await world("ct-step-arch");
    await sw.admin.post(
      `/v1/admin/orgs/${sw.org.orgId}/seasons/${sw.seasonId}/teams/${navy}/archive`,
      { expectedVersion: 1 },
    );
    expectError(
      await luis.coach.post(`/v1/teams/${navy}/step-down`, {
        assignmentId: luis.assignmentId,
        expectedVersion: 1,
      }),
      404,
      "not_found",
    );
  });
});
