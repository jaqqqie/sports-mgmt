// areas: rosters, coach
/**
 * [US3-AS1..AS4, FR-010, FR-012, SC-005] The coach's roster: GET /v1/teams/:teamId gains `roster` (null when the caller holds no own_team_rosters.read on the team).
 * Each row is exactly firstName, lastName, grade, ageOnAsOf: no birth date, no "Outside range", no registration details, no guardian, no child or registration id,
 * and nothing about children with no team. Only the coach's own team (006's rule: active assignment, team and season not archived).
 * Spec world: Luis (head) and Kendra on 3rd-4th Navy, Ray on Gold, Marcus an admin who coaches White; Ella Brooks, grade 2 in 3rd-4th, "Outside range" for the admin.
 */
import { randomUUID } from "node:crypto";
import { CoachRosterPlayer, CoachTeamDetail } from "@sm/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor, World } from "./_harness.js";
import { dobForAge, registrationUrl } from "./_registration-util.js";
import {
  coachOf,
  D34,
  divisionRoster,
  enrol,
  GOLD,
  NAVY,
  putOn,
  rosterWorld,
  textOf,
  WHITE,
} from "./_roster-util.js";
import {
  acceptAs,
  addCoAdminWithMfa,
  assignStaff,
  defineTestRole,
  expectError,
  parsed,
  seasonDetail,
} from "./_util.js";
import { createWorld } from "./setup.js";

let w: World;
beforeAll(async () => {
  w = await createWorld();
});
afterAll(async () => {
  await w.close();
});

const FOUR = ["ageOnAsOf", "firstName", "grade", "lastName"];

async function world(tag: string) {
  const rw = await rosterWorld(w, tag);
  const o = rw.org.orgId;
  const s = rw.seasonId;
  const priya = await w.signIn(`${tag}-priya`, {
    profile: { firstName: "Priya", lastName: "Ortega", phone: "+14155550199" },
  });
  const kids = {
    ella: await enrol(w, rw, priya, {
      first: "Ella",
      last: "Brooks",
      grade: "2",
      division: D34,
      age: 8,
    }),
    ava: await enrol(w, rw, priya, { first: "Ava", last: "Nguyen", grade: "4", division: D34 }),
    mia: await enrol(w, rw, priya, { first: "Mia", last: "castillo", grade: "3", division: D34 }),
    leo: await enrol(w, rw, priya, { first: "Leo", last: "Ortega", grade: "3", division: D34 }),
    zoe: await enrol(w, rw, priya, { first: "Zoe", last: "Martinez", grade: "3", division: D34 }),
  };
  for (const k of [kids.ella, kids.ava, kids.mia]) await putOn(rw, k.registrationId, NAVY);
  await putOn(rw, kids.leo.registrationId, GOLD);
  const luis = await coachOf(w, rw, `${tag}-luis`, NAVY, "head", {
    firstName: "Luis",
    lastName: "Ortega",
  });
  const kendra = await coachOf(w, rw, `${tag}-kendra`, NAVY, "assistant", {
    firstName: "Kendra",
    lastName: "Price",
  });
  const ray = await coachOf(w, rw, `${tag}-ray`, GOLD, "head", {
    firstName: "Ray",
    lastName: "Dawson",
  });
  return {
    rw,
    o,
    s,
    priya,
    kids,
    luis,
    kendra,
    ray,
    navy: rw.team[NAVY] as string,
    gold: rw.team[GOLD] as string,
  };
}

const teamGet = (a: Actor, teamId: string) =>
  a.get<{ roster: { players: Record<string, unknown>[] } | null }>(`/v1/teams/${teamId}`);

describe("[US3-AS1, FR-012, SC-005] exactly four fields per player", () => {
  it("Luis sees Navy's three players, sorted by last name ignoring case, each row exactly the four keys and strictly parsed", async () => {
    const x = await world("rc-four");
    const res = await teamGet(x.luis.coach, x.navy);
    parsed(res, 200, CoachTeamDetail);
    const players = res.body.roster?.players ?? [];
    expect(players.map((p) => `${p.firstName} ${p.lastName}`)).toEqual([
      "Ella Brooks",
      "Mia castillo",
      "Ava Nguyen",
    ]);
    for (const p of players) {
      expect(Object.keys(p).sort()).toEqual(FOUR);
      expect(CoachRosterPlayer.safeParse(p).success).toBe(true);
    }
  });
  it("[analysis F7] Ella's row is exactly {firstName, lastName, grade: '2', ageOnAsOf} for the coach, though the admin's view marks her", async () => {
    const x = await world("rc-ella");
    for (const who of [x.luis.coach, x.kendra.coach]) {
      const row = (await teamGet(who, x.navy)).body.roster?.players.find(
        (p) => p.firstName === "Ella",
      );
      expect(row).toEqual({ firstName: "Ella", lastName: "Brooks", grade: "2", ageOnAsOf: 8 });
    }
    const admin = await divisionRoster(x.rw.admin, x.o, x.s, x.rw.division[D34] as string);
    expect(admin.players.find((p) => p.child.firstName === "Ella")?.outsideRange).toBe(true);
  });
  it("the whole response holds no birth date, no 'Outside range', no registration date or id, no guardian, and no word about children with no team", async () => {
    const x = await world("rc-text");
    const res = await teamGet(x.luis.coach, x.navy);
    const text = textOf(res);
    for (const age of [8, 9, 10]) expect(text).not.toContain(dobForAge(x.rw.ageAsOf, age));
    expect(text).not.toMatch(
      /dateOfBirth|date_of_birth|outsideRange|Outside range|registeredAt|registeredBy|registrationId|guardian|noTeam/i,
    );
    for (const k of Object.values(x.kids)) {
      expect(text).not.toContain(k.registrationId);
      expect(text).not.toContain(k.childId);
    }
    expect(text).not.toContain(x.priya.phone);
    expect(text).not.toContain(x.priya.email);
    expect(text).not.toContain("Priya");
    expect(text).not.toContain("Zoe"); // no team: not mentioned, not counted
    expect(text).not.toContain("Leo"); // on another team
    expect(res.body.roster?.players).toHaveLength(3);
  });
  it("a team with no players has an empty roster, not null; the count of 'Roster · N' is the length of the list", async () => {
    const x = await world("rc-empty");
    const wanda = await coachOf(w, x.rw, "rc-empty-wanda", WHITE, "assistant", {
      firstName: "Wanda",
      lastName: "Coach",
    });
    const res = await teamGet(wanda.coach, x.rw.team[WHITE] as string);
    expect(res.status).toBe(200);
    expect(res.body.roster).toEqual({ players: [] });
  });
  it("[Edge] a coach who is also a player's guardian sees the same four columns for their own child as for the others", async () => {
    const x = await world("rc-own");
    const own = await enrol(w, x.rw, x.luis.coach, {
      first: "Lia",
      last: "Ortega",
      grade: "3",
      division: D34,
    });
    await putOn(x.rw, own.registrationId, NAVY);
    const players = (await teamGet(x.luis.coach, x.navy)).body.roster?.players ?? [];
    expect(players.find((p) => p.firstName === "Lia")).toEqual({
      firstName: "Lia",
      lastName: "Ortega",
      grade: "3",
      ageOnAsOf: 8,
    });
    for (const p of players) expect(Object.keys(p).sort()).toEqual(FOUR);
  });
});

describe("[US3-AS2, FR-010, SC-005] only the coach's own team", () => {
  it("another team of the same org: 404 for Luis (Gold), for Ray (Navy), for Kendra (Gold); the admin's own roster route is not a coach route", async () => {
    const x = await world("rc-same");
    expectError(await teamGet(x.luis.coach, x.gold), 404, "not_found");
    expectError(await teamGet(x.ray.coach, x.navy), 404, "not_found");
    expectError(await teamGet(x.kendra.coach, x.gold), 404, "not_found");
    expectError(await teamGet(x.luis.coach, x.rw.team[WHITE] as string), 404, "not_found");
    expect(
      (await teamGet(x.ray.coach, x.gold)).body.roster?.players.map((p) => p.firstName),
    ).toEqual(["Leo"]);
    // a coach has no admin permission: the division roster is 404 for them
    expectError(
      await x.luis.coach.get(
        `/v1/admin/orgs/${x.o}/seasons/${x.s}/divisions/${x.rw.division[D34]}/roster`,
      ),
      404,
      "not_found",
    );
  });
  it("another org's team: 404, and an unknown team id: 404", async () => {
    const x = await world("rc-org");
    const y = await world("rc-org2");
    expectError(await teamGet(x.luis.coach, y.navy), 404, "not_found");
    expectError(await teamGet(y.luis.coach, x.navy), 404, "not_found");
    expectError(await teamGet(x.luis.coach, randomUUID()), 404, "not_found");
    // a guardian (not a coach) and a stranger: 404
    expectError(await teamGet(x.priya, x.navy), 404, "not_found");
    expectError(await teamGet(await w.signIn("rc-org-olga"), x.navy), 404, "not_found");
  });
  it("[US3-AS3, Marcus] an admin who coaches White sees White's roster as any coach does; Navy (not his team) is 404 for him; the Admin view stays whole", async () => {
    const x = await world("rc-marcus");
    const marcus = await w.signIn("rc-marcus-m");
    await addCoAdminWithMfa(x.rw.admin, x.o, marcus);
    await assignStaff(x.rw.admin, x.o, x.s, x.rw.team[WHITE] as string, marcus.userId, "head");
    await putOn(x.rw, x.kids.zoe.registrationId, WHITE);
    const asCoach = await teamGet(marcus, x.rw.team[WHITE] as string);
    expect(asCoach.body.roster?.players).toEqual([
      { firstName: "Zoe", lastName: "Martinez", grade: "3", ageOnAsOf: 8 },
    ]);
    expectError(await teamGet(marcus, x.navy), 404, "not_found");
    const asAdmin = await divisionRoster(marcus, x.o, x.s, x.rw.division[D34] as string);
    expect(asAdmin.players).toHaveLength(5);
    expect(asAdmin.players.find((p) => p.child.firstName === "Ella")).toMatchObject({
      outsideRange: true,
    });
  });
});

describe("[US3-AS4] the roster is no longer readable when the coach's rights end", () => {
  it("after stepping down: 404; the other coach still reads it", async () => {
    const x = await world("rc-step");
    expect((await teamGet(x.kendra.coach, x.navy)).status).toBe(200);
    const res = await x.kendra.coach.post(`/v1/teams/${x.navy}/step-down`, {
      assignmentId: x.kendra.assignmentId,
      expectedVersion: 1,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expectError(await teamGet(x.kendra.coach, x.navy), 404, "not_found");
    expect((await teamGet(x.luis.coach, x.navy)).status).toBe(200);
  });
  it("after the season is archived: 404", async () => {
    const x = await world("rc-season");
    const page = (await x.rw.admin.get<{ version: number }>(`/v1/admin/orgs/${x.o}/seasons/${x.s}`))
      .body;
    expect(
      (
        await x.rw.admin.post(`/v1/admin/orgs/${x.o}/seasons/${x.s}/archive`, {
          expectedVersion: page.version,
        })
      ).status,
    ).toBe(200);
    expectError(await teamGet(x.luis.coach, x.navy), 404, "not_found");
  });
  it("after the team is archived (an empty team: a team with players cannot be): 404", async () => {
    const x = await world("rc-team");
    const wanda = await coachOf(w, x.rw, "rc-team-wanda", WHITE, "head", {
      firstName: "Wanda",
      lastName: "Coach",
    });
    const white = x.rw.team[WHITE] as string;
    expect((await teamGet(wanda.coach, white)).body.roster).toEqual({ players: [] });
    // the team has staff: 005's refusal comes first; remove the coach's assignment, then archive
    const gone = await wanda.coach.post(`/v1/teams/${white}/step-down`, {
      assignmentId: wanda.assignmentId,
      expectedVersion: 1,
    });
    expect(gone.status, JSON.stringify(gone.body)).toBe(200);
    const version = (await seasonDetail(x.rw.admin, x.o, x.s)).divisions
      .flatMap((d) => d.teams)
      .find((t) => t.id === white)?.version;
    const arch = await x.rw.admin.post(
      `/v1/admin/orgs/${x.o}/seasons/${x.s}/teams/${white}/archive`,
      { expectedVersion: version },
    );
    expect(arch.status, JSON.stringify(arch.body)).toBe(200);
    expectError(await teamGet(wanda.coach, white), 404, "not_found");
  });
  it("a child who leaves the team (removed, withdrawn, taken off) leaves the coach's list at once", async () => {
    const x = await world("rc-leave");
    const rm = await x.rw.admin.post(
      `${registrationUrl(x.o, x.s, x.kids.ava.registrationId)}/remove`,
      {
        expectedVersion: 2,
      },
    );
    expect(rm.status, JSON.stringify(rm.body)).toBe(204);
    expect(
      (await teamGet(x.luis.coach, x.navy)).body.roster?.players.map((p) => p.firstName),
    ).toEqual(["Ella", "Mia"]);
  });
});

/** invite (no position), accept and confirm a team-scoped role with no positions; returns the holder. */
async function holder(
  x: Awaited<ReturnType<typeof world>>,
  roleKey: string,
  tag: string,
): Promise<Actor> {
  const who = await w.signIn(tag);
  const res = await x.rw.admin.post(`/v1/admin/orgs/${x.o}/invites`, {
    id: randomUUID(),
    inviteeName: "Mo Manager",
    contact: { kind: "email", value: who.email },
    roleKey,
    teamId: x.navy,
  });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  const out = res.body as { inviteUrl: string; invite: { inviteId: string } };
  expect(await acceptAs(who, out.inviteUrl.split("#t=")[1] as string)).toBe(
    "awaiting_confirmation",
  );
  const conf = await x.rw.admin.post(`/v1/admin/invites/${out.invite.inviteId}/confirm`);
  expect(conf.status, JSON.stringify(conf.body)).toBe(200);
  return who;
}

describe("[FR-010] the roster follows a permission held as data, not a role", () => {
  it("a team role with own_teams.read only: the page opens and `roster` is null; adding own_team_rosters.read to the role shows the roster on the next request, with no code change", async () => {
    const x = await world("rc-data");
    const roleKey = await defineTestRole(w, {
      label: "Team manager",
      pluralLabel: "Team managers",
      description: "Helps run a team.",
      permissions: ["own_teams.read"],
    });
    const mo = await holder(x, roleKey, "rc-data-mo");
    const before = await teamGet(mo, x.navy);
    expect(before.status, JSON.stringify(before.body)).toBe(200);
    expect(Object.keys(before.body)).toContain("roster");
    expect(before.body.roster).toBeNull();
    await defineTestRole(w, {
      key: roleKey,
      label: "Team manager",
      pluralLabel: "Team managers",
      description: "Helps run a team.",
      permissions: ["own_teams.read", "own_team_rosters.read"],
    });
    const after = await teamGet(mo, x.navy);
    expect(after.body.roster?.players.map((p) => p.firstName)).toEqual(["Ella", "Mia", "Ava"]);
    for (const p of after.body.roster?.players ?? []) expect(Object.keys(p).sort()).toEqual(FOUR);
    // and only for the team they hold the role on
    expectError(await teamGet(mo, x.gold), 404, "not_found");
  });
});
