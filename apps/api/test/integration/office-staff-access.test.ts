// areas: admin, staff, seasons, teams, coach
/**
 * [US2, FR-004, FR-005, FR-008, SC-003, Principles I, II] What a registrar and a treasurer can reach over HTTP: season setup (GET …/seasons…) after a
 * fresh second-step check and nothing else; staff, people, invites, activity and admins answer 404; every season, division, team and staff write
 * answers 404 (the permission is not held), in their own org and in another org of another league; the org page carries only the Seasons card's data.
 * Tests-first (stage 4): migrations 50-54 do not exist yet, so the role rows are missing and the world cannot be built.
 * Contract: specs/007-office-staff/contracts/api.md §2, §5; spec US2 acceptance scenarios 1-5.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor, World } from "./_harness.js";
import { K2N, type OfficeWorld, officeUser, officeWorld } from "./_office.js";
import {
  ageMfaCheck,
  enrollMfa,
  expectError,
  orgDetail,
  passMfaCheck,
  seasonDetail,
  staffPageOf,
  teamIdOf,
} from "./_util.js";
import { createWorld } from "./setup.js";

let w: World;
beforeAll(async () => {
  w = await createWorld();
});
afterAll(async () => {
  await w.close();
});

type Call = { name: string; method: "get" | "post" | "patch"; path: string; body?: unknown };

/** Every GET of season setup (004, 005): the only routes an office role may use. */
const seasonReads = (o: string, s: string, _sw: OfficeWorld): Call[] => [
  { name: "season page", method: "get", path: `/v1/admin/orgs/${o}/seasons/${s}` },
  { name: "archived seasons", method: "get", path: `/v1/admin/orgs/${o}/seasons/archived` },
  { name: "copy sources", method: "get", path: `/v1/admin/orgs/${o}/seasons/copy-sources` },
];

/** Reads beyond season setup: 404 (permission not held), with the check passed or not. */
const hiddenReads = (o: string, sw: OfficeWorld, adultId: string, membershipId: string): Call[] => [
  { name: "staff page", method: "get", path: `/v1/admin/orgs/${o}/staff` },
  {
    name: "staff page for a season",
    method: "get",
    path: `/v1/admin/orgs/${o}/staff?seasonId=${sw.seasonId}`,
  },
  { name: "a person", method: "get", path: `/v1/admin/orgs/${o}/people/${adultId}` },
  { name: "org activity", method: "get", path: `/v1/admin/orgs/${o}/activity` },
  { name: "an admin row", method: "get", path: `/v1/admin/orgs/${o}/admins/${membershipId}` },
  {
    name: "an acceptance",
    method: "get",
    path: `/v1/admin/invites/${sw.jordan.inviteId}/acceptance`,
  },
];

/** Every write the app can make (002, 004, 005, 006, 007), with valid bodies: a refusal must come from the permission, not from validation. */
const writes = (o: string, sw: OfficeWorld, adminMembershipId: string): Call[] => {
  const s = `/v1/admin/orgs/${o}/seasons/${sw.seasonId}`;
  const team = sw.team[K2N] as string;
  return [
    {
      name: "create season",
      method: "post",
      path: `/v1/admin/orgs/${o}/seasons`,
      body: {
        id: randomUUID(),
        name: "Nope 2028",
        sport: "tackle_football",
        startDate: "2028-08-01",
        endDate: "2028-11-01",
        ageAsOf: "2028-09-01",
        copyFromSeasonId: null,
        copyTeams: false,
      },
    },
    {
      name: "edit season",
      method: "patch",
      path: s,
      body: { expectedVersion: 1, name: "Renamed" },
    },
    { name: "archive season", method: "post", path: `${s}/archive`, body: { expectedVersion: 1 } },
    { name: "restore season", method: "post", path: `${s}/restore`, body: { expectedVersion: 1 } },
    { name: "delete season", method: "post", path: `${s}/delete`, body: { expectedVersion: 1 } },
    {
      name: "add division",
      method: "post",
      path: `${s}/divisions`,
      body: {
        id: randomUUID(),
        name: "New Div",
        basis: "grade",
        rangeFrom: 0,
        rangeTo: 2,
        weightLimitLb: null,
      },
    },
    {
      name: "edit division",
      method: "patch",
      path: `${s}/divisions/${sw.division["3rd–4th"]}`,
      body: { expectedVersion: 1, name: "Renamed Div" },
    },
    {
      name: "remove division",
      method: "post",
      path: `${s}/divisions/${sw.division["6th"]}/remove`,
      body: { expectedVersion: 1 },
    },
    {
      name: "add team",
      method: "post",
      path: `${s}/divisions/${sw.division["3rd–4th"]}/teams`,
      body: { id: randomUUID(), name: "New Team" },
    },
    {
      name: "edit team",
      method: "patch",
      path: `${s}/teams/${team}`,
      body: { expectedVersion: 1, name: "Renamed Team" },
    },
    {
      name: "archive team",
      method: "post",
      path: `${s}/teams/${team}/archive`,
      body: { expectedVersion: 1 },
    },
    {
      name: "restore team",
      method: "post",
      path: `${s}/teams/${team}/restore`,
      body: { expectedVersion: 1 },
    },
    {
      name: "delete team",
      method: "post",
      path: `${s}/teams/${team}/delete`,
      body: { expectedVersion: 1 },
    },
    {
      name: "assign staff",
      method: "post",
      path: `${s}/teams/${sw.team["5th Gold"]}/staff`,
      body: { id: randomUUID(), adultId: sw.tom.actor.userId, roleKey: "coach", position: "head" },
    },
    {
      name: "change a position",
      method: "post",
      path: `${s}/teams/${team}/staff/${sw.priya.assignmentId}/position`,
      body: { expectedVersion: 1, position: "head", expectedHeadAssignmentId: null },
    },
    {
      name: "remove from a team",
      method: "post",
      path: `${s}/teams/${team}/staff/${sw.priya.assignmentId}/remove`,
      body: { expectedVersion: 1 },
    },
    {
      name: "invite",
      method: "post",
      path: `/v1/admin/orgs/${o}/invites`,
      body: {
        id: randomUUID(),
        inviteeName: "Pat Lee",
        contact: { kind: "email", value: "patlee@invite.example.test" },
        roleKey: "registrar",
      },
    },
    {
      name: "reshare an invite",
      method: "post",
      path: `/v1/admin/invites/${sw.jordan.inviteId}/reshare`,
    },
    {
      name: "revoke an invite",
      method: "post",
      path: `/v1/admin/invites/${sw.jordan.inviteId}/revoke`,
    },
    {
      name: "confirm an acceptance",
      method: "post",
      path: `/v1/admin/invites/${sw.jordan.inviteId}/confirm`,
    },
    {
      name: "reject an acceptance",
      method: "post",
      path: `/v1/admin/invites/${sw.jordan.inviteId}/reject`,
    },
    {
      name: "remove an admin",
      method: "post",
      path: `/v1/admin/orgs/${o}/admins/${adminMembershipId}/remove`,
    },
    {
      name: "reset an admin's second step",
      method: "post",
      path: `/v1/admin/orgs/${o}/admins/${adminMembershipId}/reset-mfa`,
    },
    {
      name: "reset a treasurer's second step",
      method: "post",
      path: `/v1/admin/orgs/${o}/admins/${sw.tom.membershipId}/reset-mfa`,
    },
    { name: "leave the org", method: "post", path: `/v1/admin/orgs/${o}/leave` },
    {
      name: "Remove as",
      method: "post",
      path: `/v1/admin/orgs/${o}/memberships/${sw.tom.membershipId}/remove-from-staff`,
      body: { expectedAssignmentIds: [] },
    },
    {
      name: "Remove from staff",
      method: "post",
      path: `/v1/admin/orgs/${o}/people/${sw.priya.actor.userId}/remove-from-staff`,
      body: {
        expectedMembershipIds: [sw.priya.registrarMembershipId, sw.priya.coachMembershipId],
        expectedAssignmentIds: [sw.priya.assignmentId],
      },
    },
  ];
};

const run = (a: Actor, c: Call) =>
  c.method === "get"
    ? a.get(c.path)
    : c.method === "patch"
      ? a.patch(c.path, c.body)
      : a.post(c.path, c.body);

describe("[US2-5, FR-004] before the second-step check: season setup is 403 mfa_required, everything else is 404", () => {
  it("Priya (no second step set up at all) and Tom on a session with no check", async () => {
    const sw = await officeWorld(w, "oa-gate");
    const o = sw.org.orgId;
    const tomPhone = await w.secondSession(sw.tom.actor); // a new session: signed in, no check
    for (const [, actor] of [
      ["priya", sw.priya.actor],
      ["tom, second session", tomPhone],
    ] as const) {
      for (const c of seasonReads(o, sw.seasonId, sw)) {
        const res = await run(actor, c);
        expectError(res, 403, "mfa_required");
      }
      expectError(await actor.get(`/v1/admin/orgs/${o}`), 403, "mfa_required");
    }
    // and after the check, 200
    expect((await passMfaCheck(tomPhone, sw.tom.mfa)).status).toBe(200);
    expect((await tomPhone.get(`/v1/admin/orgs/${o}/seasons/${sw.seasonId}`)).status).toBe(200);
  });

  it("a check older than 7 days is no check", async () => {
    const sw = await officeWorld(w, "oa-stale");
    const o = sw.org.orgId;
    expect((await sw.tom.actor.get(`/v1/admin/orgs/${o}/seasons/${sw.seasonId}`)).status).toBe(200);
    await ageMfaCheck(w, sw.tom.actor, "8 days");
    expectError(
      await sw.tom.actor.get(`/v1/admin/orgs/${o}/seasons/${sw.seasonId}`),
      403,
      "mfa_required",
    );
  });
});

describe("[US2-1, US2-2, FR-004] after the check: season setup and nothing else", () => {
  it("Tom (treasurer): every season-setup read is 200; the org page has only season data", async () => {
    const sw = await officeWorld(w, "oa-tom");
    const o = sw.org.orgId;
    const tom = sw.tom.actor;
    for (const c of seasonReads(o, sw.seasonId, sw)) {
      const res = await run(tom, c);
      expect(res.status, `${c.name}: ${JSON.stringify(res.body)}`).toBe(200);
    }
    const detail = await orgDetail(tom, o);
    expect(detail).toMatchObject({
      id: o,
      name: sw.org.orgName,
      league: { name: sw.org.leagueName },
    });
    expect(detail.permissions).toEqual(["season_setup.read"]);
    expect(detail.staff).toBeNull();
    expect(detail.admins).toEqual([]);
    expect(detail.openInvites).toEqual([]);
    expect(detail.activity).toEqual([]);
    expect(detail.can).toEqual({ invite: false, leave: false });
    expect(detail.seasons.items.map((i) => i.name)).toEqual(["Fall 2027"]);
    expect(JSON.stringify(detail)).not.toContain(sw.priya.actor.email);
    expect(JSON.stringify(detail)).not.toContain(sw.priya.actor.phone);
    // season page: no coach names, no staff, can.* all false
    const season = await seasonDetail(tom, o, sw.seasonId);
    const teams = season.divisions.flatMap((d) => d.teams);
    expect(teams).toHaveLength(8);
    for (const t of teams) expect(t.staff).toBeNull();
    expect(JSON.stringify(season)).not.toContain("Priya");
    expect(season.can).toMatchObject({ edit: false, archive: false, delete: false });
    // 009: no registrations.read, so no registration card and no per-division counts
    expect(season.registration).toBeNull();
    for (const d of season.divisions) expect(d.registeredCount).toBeNull();
    // the org list shows the org with the one permission
    const list = (
      await tom.get<{ orgs: { id: string; permissions: string[] }[] }>("/v1/admin/orgs")
    ).body;
    expect(list.orgs.find((x) => x.id === o)?.permissions).toEqual(["season_setup.read"]);
  });

  it("Tom: staff, people, activity, admins and invites are 404; every write is 404, and nothing changed", async () => {
    const sw = await officeWorld(w, "oa-tom2");
    const o = sw.org.orgId;
    const tom = sw.tom.actor;
    const adminMembership = (await orgDetail(sw.admin, o)).admins[0]?.membershipId as string;
    for (const c of hiddenReads(o, sw, sw.priya.actor.userId, adminMembership)) {
      expectError(await run(tom, c), 404, "not_found");
    }
    const before = await w.sql<{ n: number }>(
      "select count(*)::int as n from audit.entry where organization_ids @> array[$1::uuid]",
      [o],
    );
    for (const c of writes(o, sw, adminMembership)) {
      const res = await run(tom, c);
      expect(res.status, `${c.name}: ${JSON.stringify(res.body)}`).toBe(404);
    }
    const after = await w.sql<{ n: number }>(
      "select count(*)::int as n from audit.entry where organization_ids @> array[$1::uuid]",
      [o],
    );
    expect(after[0]?.n, "no audit entry was written").toBe(before[0]?.n);
    // the world is as it was: both Priya roles, Tom's role and Jordan's invite
    const page = await staffPageOf(sw.admin, o);
    expect(
      page.people
        .find((p) => p.adultId === sw.priya.actor.userId)
        ?.memberships.map((m) => m.roleKey)
        .sort(),
    ).toEqual(["coach", "registrar"]);
    expect(page.invites.map((i) => i.inviteId)).toContain(sw.jordan.inviteId);
  });

  it("a registrar with no other role: the same, including her own membership's removal", async () => {
    const sw = await officeWorld(w, "oa-reg");
    const o = sw.org.orgId;
    const rita = await officeUser(w, sw, "registrar", "oa-reg-r", {
      firstName: "Rita",
      lastName: "Soto",
    });
    await enrollMfa(rita.actor);
    for (const c of seasonReads(o, sw.seasonId, sw)) {
      const res = await run(rita.actor, c);
      expect(res.status, `${c.name}: ${JSON.stringify(res.body)}`).toBe(200);
    }
    expect((await orgDetail(rita.actor, o)).permissions).toEqual(["season_setup.read"]);
    const adminMembership = (await orgDetail(sw.admin, o)).admins[0]?.membershipId as string;
    for (const c of hiddenReads(o, sw, sw.priya.actor.userId, adminMembership))
      expectError(await run(rita.actor, c), 404, "not_found");
    for (const c of [
      ...writes(o, sw, adminMembership),
      {
        name: "remove herself",
        method: "post",
        path: `/v1/admin/orgs/${o}/memberships/${rita.membershipId}/remove-from-staff`,
        body: { expectedAssignmentIds: [] },
      } as Call,
      {
        name: "remove herself from staff",
        method: "post",
        path: `/v1/admin/orgs/${o}/people/${rita.actor.userId}/remove-from-staff`,
        body: { expectedMembershipIds: [rita.membershipId], expectedAssignmentIds: [] },
      } as Call,
    ]) {
      const res = await run(rita.actor, c);
      expect(res.status, `${c.name}: ${JSON.stringify(res.body)}`).toBe(404);
    }
    // she is still a registrar
    expect(
      (await staffPageOf(sw.admin, o)).people
        .find((p) => p.adultId === rita.actor.userId)
        ?.memberships.map((m) => m.roleKey),
    ).toEqual(["registrar"]);
  });

  it("[US2-3] Priya (registrar and coach): the Admin side is the registrar's, the Teams side is 006's, and the two add up to nothing more", async () => {
    const sw = await officeWorld(w, "oa-priya");
    const o = sw.org.orgId;
    await enrollMfa(sw.priya.actor);
    expect((await sw.priya.actor.get(`/v1/admin/orgs/${o}/seasons/${sw.seasonId}`)).status).toBe(
      200,
    );
    // "usable now": the registrar's season_setup.read and the coach's own_teams.read and own_team_rosters.read (no card in the Admin tab) and nothing else
    expect((await orgDetail(sw.priya.actor, o)).permissions).toEqual([
      "season_setup.read",
      "own_teams.read",
      "own_team_rosters.read",
      "own_team_schedules.read",
      "own_team_chat.participate",
    ]);
    expect((await orgDetail(sw.priya.actor, o)).staff).toBeNull();
    expectError(await sw.priya.actor.get(`/v1/admin/orgs/${o}/staff`), 404, "not_found");
    const teams = (
      await sw.priya.actor.get<{
        orgs: { teams: { teamId?: string; id?: string; name: string }[] }[];
      }>("/v1/teams")
    ).body;
    expect(JSON.stringify(teams)).toContain("K–2nd Navy");
    const adminMembership = (await orgDetail(sw.admin, o)).admins[0]?.membershipId as string;
    for (const c of writes(o, sw, adminMembership)) {
      const res = await run(sw.priya.actor, c);
      expect(res.status, `${c.name}: ${JSON.stringify(res.body)}`).toBe(404);
    }
  });
});

describe("[SC-003, Principle I] tenant isolation: an office role of one org is nothing in another org of another league", () => {
  it("Rita (registrar of org A) reads and writes nothing of org B; a treasurer of B reads nothing of A", async () => {
    const a = await officeWorld(w, "oa-iso-a");
    const b = await officeWorld(w, "oa-iso-b");
    const rita = await officeUser(w, a, "registrar", "oa-iso-r", {
      firstName: "Rita",
      lastName: "Soto",
    });
    await enrollMfa(rita.actor);
    expect(a.org.leagueId).not.toBe(b.org.leagueId);
    const bAdminMembership = (await orgDetail(b.admin, b.org.orgId)).admins[0]
      ?.membershipId as string;
    for (const c of [
      ...seasonReads(b.org.orgId, b.seasonId, b),
      ...hiddenReads(b.org.orgId, b, b.priya.actor.userId, bAdminMembership),
    ]) {
      const res = await run(rita.actor, c);
      expect(res.status, `${c.name}: ${JSON.stringify(res.body)}`).toBe(404);
    }
    expectError(await rita.actor.get(`/v1/admin/orgs/${b.org.orgId}`), 404, "not_found");
    for (const c of writes(b.org.orgId, b, bAdminMembership)) {
      const res = await run(rita.actor, c);
      expect(res.status, `${c.name}: ${JSON.stringify(res.body)}`).toBe(404);
    }
    // the org list shows only org A
    const list = (await rita.actor.get<{ orgs: { id: string }[] }>("/v1/admin/orgs")).body;
    expect(list.orgs.map((x) => x.id)).toEqual([a.org.orgId]);
    // B's treasurer on A
    for (const c of seasonReads(a.org.orgId, a.seasonId, a)) {
      const res = await run(b.tom.actor, c);
      expect(res.status, `${c.name}: ${JSON.stringify(res.body)}`).toBe(404);
    }
    expect(teamIdOf(await seasonDetail(a.admin, a.org.orgId, a.seasonId), K2N)).toBe(a.team[K2N]);
  });
});
