// areas: admin, admin-mfa, seasons, teams, staff, coach
/**
 * [SC-004, FR-007, FR-009, US3-5] A coach reads and changes nothing outside FR-009: not the org page, not a season, a team,
 * the staff list, an invite, the activity, MFA status, nor any other team, including other teams of their own org.
 * Three orgs in two leagues (O1 and O2 share a league, O3 is in another); a coach in O1 and one in O2. Every org route
 * (002, 004, 005 and the 006 staff routes) is called as each coach against every org, their own included, and is
 * 404 not_found with a body equal to an unknown id's, and changes nothing. Admins' reads and writes still work.
 * The database-level half of SC-004 (RLS and the read functions) is pgTAP 030/037/038. Tests-first: migrations 36-46 and
 * routes/staff.ts, routes/coach.ts do not exist yet.
 */
import { randomUUID } from "node:crypto";
import { CoachTeamDetail, OrgsResponse } from "@sm/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor, World } from "./_harness.js";
import {
  acceptAs,
  addDivision,
  addTeam,
  assignStaff,
  coachUser,
  createOrg,
  createSeason,
  divisionBody,
  expectError,
  inviteCoach,
  noticeKinds,
  orgDetail,
  parsed,
  seasonBody,
  setUpFirstAdmin,
  staffPageOf,
  teamBody,
  teamStaffUrl,
} from "./_util.js";
import { createWorld } from "./setup.js";

let w: World;
beforeAll(async () => {
  // Several hundred requests as two adults: a clock that moves a second per limiter check keeps the limiter out of the way.
  let t = Date.now();
  w = await createWorld({ limiterNow: () => (t += 1000) });
});
afterAll(async () => {
  await w.close();
});

interface OrgFx {
  orgId: string;
  orgName: string;
  admin: Actor;
  seasonId: string;
  seasonName: string;
  divisionId: string;
  /** "A" is the team the org's coach is on; "B" is another team of the same org with another coach */
  teamA: string;
  teamB: string;
  teamAName: string;
  teamBName: string;
  coachA: Actor;
  coachB: Actor;
  assignmentA: string;
  assignmentB: string;
  membershipB: string;
  adminMembershipId: string;
  pendingInviteId: string;
  awaitingInviteId: string;
}
let o1: OrgFx;
let o2: OrgFx;
let o3: OrgFx;

async function mkOrg(tag: string, org: Awaited<ReturnType<typeof createOrg>>): Promise<OrgFx> {
  const admin = await w.signIn(`ci-admin-${tag}`);
  await setUpFirstAdmin(w, admin, org.orgId);
  const season = await createSeason(admin, org.orgId, { name: `${tag} Fall 2027` });
  const page = await addDivision(admin, org.orgId, season.id, { name: `${tag} 3rd` });
  const divisionId = (page.divisions[0] as { id: string }).id;
  const withA = await addTeam(admin, org.orgId, season.id, divisionId, { name: `${tag} Navy` });
  const withB = await addTeam(admin, org.orgId, season.id, divisionId, { name: `${tag} Gold` });
  const idOf = (p: typeof withB, name: string) =>
    p.divisions.flatMap((d) => d.teams).find((t) => t.name === name)?.id as string;
  const sw = { org, seasonId: season.id };
  const a = await coachUser(w, admin, sw, idOf(withA, `${tag} Navy`), "head", `ci-a-${tag}`, {
    firstName: "Cora",
    lastName: `Alpha${tag}`,
  });
  const b = await coachUser(w, admin, sw, idOf(withB, `${tag} Gold`), "head", `ci-b-${tag}`, {
    firstName: "Bo",
    lastName: `Beta${tag}`,
  });
  const pendingPerson = await w.signIn(`ci-pend-${tag}`);
  const awaitingPerson = await w.signIn(`ci-await-${tag}`);
  const pending = await inviteCoach(admin, org.orgId, idOf(withA, `${tag} Navy`), pendingPerson, {
    position: "assistant",
  });
  const awaiting = await inviteCoach(admin, org.orgId, idOf(withA, `${tag} Navy`), awaitingPerson, {
    position: "assistant",
  });
  await acceptAs(awaitingPerson, awaiting.token);
  const detail = await orgDetail(admin, org.orgId);
  return {
    orgId: org.orgId,
    orgName: org.orgName,
    admin,
    seasonId: season.id,
    seasonName: season.name,
    divisionId,
    teamA: idOf(withA, `${tag} Navy`),
    teamB: idOf(withB, `${tag} Gold`),
    teamAName: `${tag} Navy`,
    teamBName: `${tag} Gold`,
    coachA: a.coach,
    coachB: b.coach,
    assignmentA: a.assignmentId,
    assignmentB: b.assignmentId,
    membershipB: b.membershipId,
    adminMembershipId: (detail.admins[0] as { membershipId: string }).membershipId,
    pendingInviteId: pending.inviteId,
    awaitingInviteId: awaiting.inviteId,
  };
}

beforeAll(async () => {
  const c1 = await createOrg(w, { leagueName: "HCYFL" });
  const c2 = await createOrg(w, { leagueId: c1.leagueId, leagueName: "HCYFL" });
  const c3 = await createOrg(w, { leagueName: "Hill Country" });
  o1 = await mkOrg("alp", c1);
  o2 = await mkOrg("bra", c2);
  o3 = await mkOrg("cha", c3);
}, 180_000);

type Route = {
  name: string;
  method: "GET" | "POST" | "PATCH";
  path: (o: OrgFx) => string;
  body?: (o: OrgFx) => unknown;
};
const sUrl = (o: OrgFx) => `/v1/admin/orgs/${o.orgId}/seasons/${o.seasonId}`;
const ROUTES: Route[] = [
  { name: "list orgs", method: "GET", path: () => "/v1/admin/orgs" },
  { name: "org page", method: "GET", path: (o) => `/v1/admin/orgs/${o.orgId}` },
  { name: "org activity", method: "GET", path: (o) => `/v1/admin/orgs/${o.orgId}/activity` },
  {
    name: "create admin invite",
    method: "POST",
    path: (o) => `/v1/admin/orgs/${o.orgId}/invites`,
    body: () => ({
      inviteeName: "Intruder",
      contact: { kind: "email", value: "intruder@example.test" },
    }),
  },
  {
    name: "create coach invite",
    method: "POST",
    path: (o) => `/v1/admin/orgs/${o.orgId}/invites`,
    body: (o) => ({
      id: randomUUID(),
      inviteeName: "Intruder",
      contact: { kind: "email", value: "intruder@example.test" },
      roleKey: "coach",
      teamId: o.teamB,
      position: "assistant",
    }),
  },
  {
    name: "admin detail",
    method: "GET",
    path: (o) => `/v1/admin/orgs/${o.orgId}/admins/${o.adminMembershipId}`,
  },
  {
    name: "coach as admin detail",
    method: "GET",
    path: (o) => `/v1/admin/orgs/${o.orgId}/admins/${o.membershipB}`,
  },
  {
    name: "remove admin",
    method: "POST",
    path: (o) => `/v1/admin/orgs/${o.orgId}/admins/${o.adminMembershipId}/remove`,
  },
  {
    name: "reset second step",
    method: "POST",
    path: (o) => `/v1/admin/orgs/${o.orgId}/admins/${o.adminMembershipId}/reset-mfa`,
  },
  { name: "leave", method: "POST", path: (o) => `/v1/admin/orgs/${o.orgId}/leave` },
  {
    name: "reshare invite",
    method: "POST",
    path: (o) => `/v1/admin/invites/${o.pendingInviteId}/reshare`,
  },
  {
    name: "revoke invite",
    method: "POST",
    path: (o) => `/v1/admin/invites/${o.pendingInviteId}/revoke`,
  },
  {
    name: "acceptance",
    method: "GET",
    path: (o) => `/v1/admin/invites/${o.awaitingInviteId}/acceptance`,
  },
  {
    name: "confirm",
    method: "POST",
    path: (o) => `/v1/admin/invites/${o.awaitingInviteId}/confirm`,
  },
  { name: "reject", method: "POST", path: (o) => `/v1/admin/invites/${o.awaitingInviteId}/reject` },
  {
    name: "archived seasons",
    method: "GET",
    path: (o) => `/v1/admin/orgs/${o.orgId}/seasons/archived`,
  },
  {
    name: "copy sources",
    method: "GET",
    path: (o) => `/v1/admin/orgs/${o.orgId}/seasons/copy-sources`,
  },
  {
    name: "create season",
    method: "POST",
    path: (o) => `/v1/admin/orgs/${o.orgId}/seasons`,
    body: () => seasonBody({ name: "Intruder Season" }),
  },
  { name: "season page", method: "GET", path: sUrl },
  {
    name: "edit season",
    method: "PATCH",
    path: sUrl,
    body: () => ({ name: "Intruder Rename", expectedVersion: 1 }),
  },
  {
    name: "archive season",
    method: "POST",
    path: (o) => `${sUrl(o)}/archive`,
    body: () => ({ expectedVersion: 1 }),
  },
  {
    name: "restore season",
    method: "POST",
    path: (o) => `${sUrl(o)}/restore`,
    body: () => ({ expectedVersion: 1 }),
  },
  {
    name: "delete season",
    method: "POST",
    path: (o) => `${sUrl(o)}/delete`,
    body: () => ({ expectedVersion: 1 }),
  },
  {
    name: "add division",
    method: "POST",
    path: (o) => `${sUrl(o)}/divisions`,
    body: () => divisionBody({ name: "Intruder Division" }),
  },
  {
    name: "edit division",
    method: "PATCH",
    path: (o) => `${sUrl(o)}/divisions/${o.divisionId}`,
    body: () => ({ name: "Intruder", expectedVersion: 1 }),
  },
  {
    name: "remove division",
    method: "POST",
    path: (o) => `${sUrl(o)}/divisions/${o.divisionId}/remove`,
    body: () => ({ expectedVersion: 1 }),
  },
  {
    name: "add team",
    method: "POST",
    path: (o) => `${sUrl(o)}/divisions/${o.divisionId}/teams`,
    body: () => teamBody({ name: "Intruder Team" }),
  },
  {
    name: "edit team",
    method: "PATCH",
    path: (o) => `${sUrl(o)}/teams/${o.teamB}`,
    body: () => ({ name: "Intruder", expectedVersion: 1 }),
  },
  {
    name: "archive team",
    method: "POST",
    path: (o) => `${sUrl(o)}/teams/${o.teamB}/archive`,
    body: () => ({ expectedVersion: 1 }),
  },
  {
    name: "restore team",
    method: "POST",
    path: (o) => `${sUrl(o)}/teams/${o.teamB}/restore`,
    body: () => ({ expectedVersion: 1 }),
  },
  {
    name: "delete team",
    method: "POST",
    path: (o) => `${sUrl(o)}/teams/${o.teamB}/delete`,
    body: () => ({ expectedVersion: 1 }),
  },
  // 006
  { name: "staff page", method: "GET", path: (o) => `/v1/admin/orgs/${o.orgId}/staff` },
  {
    name: "staff page, a season",
    method: "GET",
    path: (o) => `/v1/admin/orgs/${o.orgId}/staff?seasonId=${o.seasonId}`,
  },
  {
    name: "person page",
    method: "GET",
    path: (o) => `/v1/admin/orgs/${o.orgId}/people/${o.coachB.userId}`,
  },
  {
    name: "assign staff",
    method: "POST",
    path: (o) => teamStaffUrl(o.orgId, o.seasonId, o.teamA),
    body: (o) => ({
      id: randomUUID(),
      adultId: o.coachB.userId,
      roleKey: "coach",
      position: "assistant",
    }),
  },
  {
    name: "change position",
    method: "POST",
    path: (o) => `${teamStaffUrl(o.orgId, o.seasonId, o.teamB)}/${o.assignmentB}/position`,
    body: () => ({ expectedVersion: 1, position: "assistant", expectedHeadAssignmentId: null }),
  },
  {
    name: "remove from team",
    method: "POST",
    path: (o) => `${teamStaffUrl(o.orgId, o.seasonId, o.teamB)}/${o.assignmentB}/remove`,
    body: () => ({ expectedVersion: 1 }),
  },
  {
    name: "remove from staff",
    method: "POST",
    path: (o) => `/v1/admin/orgs/${o.orgId}/memberships/${o.membershipB}/remove-from-staff`,
    body: (o) => ({ expectedAssignmentIds: [o.assignmentB] }),
  },
];
const UNKNOWN: OrgFx = {
  ...({} as OrgFx),
  orgId: "00000000-0000-4000-8000-0000000000b1",
  orgName: "",
  seasonId: "00000000-0000-4000-8000-0000000000b2",
  divisionId: "00000000-0000-4000-8000-0000000000b3",
  teamA: "00000000-0000-4000-8000-0000000000b4",
  teamB: "00000000-0000-4000-8000-0000000000b5",
  assignmentA: "00000000-0000-4000-8000-0000000000b6",
  assignmentB: "00000000-0000-4000-8000-0000000000b7",
  membershipB: "00000000-0000-4000-8000-0000000000b8",
  adminMembershipId: "00000000-0000-4000-8000-0000000000b9",
  pendingInviteId: "00000000-0000-4000-8000-0000000000ba",
  awaitingInviteId: "00000000-0000-4000-8000-0000000000bb",
  coachB: { userId: "00000000-0000-4000-8000-0000000000bc" } as Actor,
};
const hit = (who: Actor, r: Route, o: OrgFx) =>
  who.request(r.method, r.path(o), r.body === undefined ? {} : { json: r.body(o) });
const errorOf = (b: unknown) => (b as { error: { code: string; message: string } }).error;

/** What the three orgs look like to their admins, for "nothing was changed". */
async function snapshot(): Promise<string> {
  const out: unknown[] = [];
  for (const o of [o1, o2, o3]) {
    out.push(
      await w.sql(
        "select adult_id, role, status::text from app.membership where organization_id = $1 order by id",
        [o.orgId],
      ),
      await w.sql(
        "select id, status::text, role, team_id, position::text from app.admin_invite where organization_id = $1 order by id",
        [o.orgId],
      ),
      await w.sql(
        "select count(*)::int as n from audit.entry where organization_ids @> array[$1::uuid]",
        [o.orgId],
      ),
      await w.sql(
        "select id, name, version, archived_at from app.season where organization_id = $1 order by id",
        [o.orgId],
      ),
      await w.sql(
        "select id, name, division_id, version, archived_at from app.team where organization_id = $1 order by id",
        [o.orgId],
      ),
      await w.sql(
        "select id, team_id, membership_id, position::text, status::text, version from app.team_assignment where organization_id = $1 order by id",
        [o.orgId],
      ),
    );
  }
  return JSON.stringify(out);
}

describe("[SC-004, FR-007, FR-009] a coach is refused on every org route, their own org included", () => {
  const coaches = (): [string, Actor, OrgFx][] => [
    ["cora (coach of O1's Navy)", o1.coachA, o1],
    ["bo (coach of O1's Gold)", o1.coachB, o1],
    ["cora of O2", o2.coachA, o2],
    ["cora of O3 (another league)", o3.coachA, o3],
  ];

  it("every route answers 404 not_found for every org, the body equals an unknown id's, and nothing changes", async () => {
    const before = await snapshot();
    let n = 0;
    for (const [label, who] of coaches()) {
      const unknown = await Promise.all(ROUTES.map((r) => hit(who, r, UNKNOWN)));
      for (const o of [o1, o2, o3]) {
        const answers = await Promise.all(
          ROUTES.filter((r) => r.name !== "list orgs").map((r) => hit(who, r, o)),
        );
        answers.forEach((res, i) => {
          const r = ROUTES.filter((x) => x.name !== "list orgs")[i] as Route;
          const u = unknown[ROUTES.findIndex((x) => x.name === r.name)] as typeof res;
          expectError(res, 404, "not_found");
          expect(errorOf(res.body).message, `${label} ${r.name}`).toBe(errorOf(u.body).message);
          expect(JSON.stringify(res.body), `${label} ${r.name}`).not.toContain(o.orgName);
          n++;
        });
      }
    }
    expect(n).toBeGreaterThan(400);
    expect(await snapshot(), "nothing half-applied").toBe(before);
  }, 120_000);

  it("the Admin list is empty and the second-step calls say not_admin", async () => {
    for (const [, who] of coaches()) {
      expect(parsed(await who.get("/v1/admin/orgs"), 200, OrgsResponse).orgs).toEqual([]);
      expectError(await who.post("/v1/mfa/enroll", { kind: "totp" }), 403, "not_admin");
      expectError(await who.post("/v1/mfa/challenge"), 403, "not_admin");
      expect((await who.get<{ admin: { orgCount: number } }>("/v1/me")).body.admin.orgCount).toBe(
        0,
      );
    }
  });

  it("a coach opens only their own team: other teams of their own org, other orgs and unknown ids are 404 not_found", async () => {
    const own = parsed(await o1.coachA.get(`/v1/teams/${o1.teamA}`), 200, CoachTeamDetail);
    expect(own.team.id).toBe(o1.teamA);
    const unknown = await o1.coachA.get(`/v1/teams/${UNKNOWN.teamA}`);
    expectError(unknown, 404, "not_found");
    for (const id of [o1.teamB, o2.teamA, o2.teamB, o3.teamA, o3.teamB]) {
      const res = await o1.coachA.get(`/v1/teams/${id}`);
      expectError(res, 404, "not_found");
      expect(errorOf(res.body).message).toBe(errorOf(unknown.body).message);
    }
    // and each coach lists only their own
    const list = async (a: Actor) =>
      (
        await a.get<{
          orgs: { org: { id: string }; seasons: { teams: { teamId: string }[] }[] }[];
        }>("/v1/teams")
      ).body.orgs;
    expect(
      (await list(o1.coachA)).flatMap((x) =>
        x.seasons.flatMap((s) => s.teams.map((t) => t.teamId)),
      ),
    ).toEqual([o1.teamA]);
    expect((await list(o2.coachB)).map((x) => x.org.id)).toEqual([o2.orgId]);
  });

  it("what a coach's own team page shows names nothing of other teams, other orgs, invites, contacts or the activity", async () => {
    const res = await o1.coachA.get(`/v1/teams/${o1.teamA}`);
    const text = JSON.stringify(res.body);
    for (const secret of [
      o1.teamBName,
      o1.coachB.userId,
      o1.coachB.email,
      o1.admin.email,
      o1.admin.userId,
      o1.admin.phone,
      o2.orgName,
      o2.teamAName,
      o3.orgName,
      o3.teamAName,
      "Intruder",
      "mfa",
      "invite",
    ])
      expect(text, `no "${secret}"`).not.toContain(secret);
    // notices stay in their org, and no admin notice reaches a coach
    const kinds = await noticeKinds(o1.coachA);
    expect(kinds.every((k) => k.startsWith("staff_"))).toBe(true);
    const orgIds = (
      await o1.coachA.get<{ items: { organizationId: string | null }[] }>("/v1/notices")
    ).body.items.map((i) => i.organizationId);
    expect(orgIds.every((id) => id === o1.orgId)).toBe(true);
    // no family data through coaching
    expect((await o1.coachA.get("/v1/children")).body).toEqual({ children: [] });
  });
});

describe("[SC-004, FR-007] admins are unchanged: their own org works, the others' do not", () => {
  it("each admin reads their own org, season, staff page and people, and gets 404 on the other orgs' ids (410 inside their own paths)", async () => {
    for (const [o, others] of [
      [o1, [o2, o3]],
      [o2, [o1, o3]],
      [o3, [o1, o2]],
    ] as [OrgFx, OrgFx[]][]) {
      expect((await o.admin.get(`/v1/admin/orgs/${o.orgId}`)).status).toBe(200);
      expect((await o.admin.get(`${sUrl(o)}`)).status).toBe(200);
      const staff = await staffPageOf(o.admin, o.orgId);
      const text = JSON.stringify(staff);
      expect(staff.people.map((p) => p.adultId)).toContain(o.coachB.userId);
      for (const x of others) {
        expect(text).not.toContain(x.coachA.userId);
        expect(text).not.toContain(x.teamAName);
        expectError(await o.admin.get(`/v1/admin/orgs/${x.orgId}/staff`), 404, "not_found");
        expectError(
          await o.admin.get(`/v1/admin/orgs/${x.orgId}/people/${x.coachB.userId}`),
          404,
          "not_found",
        );
        // a foreign person under my own path is gone, not leaked
        expectError(
          await o.admin.get(`/v1/admin/orgs/${o.orgId}/people/${x.coachB.userId}`),
          410,
          "gone",
        );
        // a foreign assignment or team under my own path is 410
        expectError(
          await o.admin.post(
            `${teamStaffUrl(o.orgId, o.seasonId, o.teamB)}/${x.assignmentB}/remove`,
            { expectedVersion: 1 },
          ),
          410,
          "gone",
        );
        expectError(
          await o.admin.post(teamStaffUrl(o.orgId, o.seasonId, x.teamB), {
            id: randomUUID(),
            adultId: o.coachB.userId,
            roleKey: "coach",
            position: "assistant",
          }),
          410,
          "gone",
        );
        // assigning a foreign org's coach is 410 fields.adultId
        const res = await o.admin.post(teamStaffUrl(o.orgId, o.seasonId, o.teamA), {
          id: randomUUID(),
          adultId: x.coachB.userId,
          roleKey: "coach",
          position: "assistant",
        });
        expectError(res, 410, "gone");
        expect((res.body as { error: { fields?: unknown } }).error.fields).toEqual({
          adultId: "gone",
        });
      }
    }
  }, 60_000);

  it("an admin's invite to a foreign org's team is 410 gone with fields.teamId", async () => {
    const res = await o1.admin.post(`/v1/admin/orgs/${o1.orgId}/invites`, {
      id: randomUUID(),
      inviteeName: "X Y",
      contact: { kind: "email", value: "xy@example.test" },
      roleKey: "coach",
      teamId: o2.teamA,
      position: "assistant",
    });
    expectError(res, 410, "gone");
    expect((res.body as { error: { fields?: unknown } }).error.fields).toEqual({ teamId: "gone" });
  });

  it("assigning an own-org coach never gives them access to another org (an assignment in O1 shows nothing of O2)", async () => {
    await assignStaff(o1.admin, o1.orgId, o1.seasonId, o1.teamB, o1.coachA.userId, "assistant");
    const list = (await o1.coachA.get<{ orgs: { org: { id: string } }[] }>("/v1/teams")).body.orgs;
    expect(list.map((x) => x.org.id)).toEqual([o1.orgId]);
    expectError(await o1.coachA.get(`/v1/teams/${o2.teamA}`), 404, "not_found");
  });
});
