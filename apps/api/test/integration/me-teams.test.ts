// areas: auth, coach, admin-mfa
/**
 * [FR-019, R13] GET /v1/me: admin.orgCount (orgs in my Admin area), teams.count (my active team assignments in
 * non-archived seasons) and teams.memberOrgCount (orgs where I hold a team-scoped role). The Teams tab shows for
 * teams.count > 0 only; the Admin tab keeps 002's rule. GET /v1/mfa adminOrgCount counts roles that need the second step.
 * Tests-first: migrations 36-46 do not exist yet. Contract: contracts/api.md "GET /v1/me".
 */
import { MfaStatus } from "@sm/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor, World } from "./_harness.js";
import {
  acceptAs,
  addCoAdminWithMfa,
  assignStaff,
  coachUser,
  expectError,
  inviteCoach,
  parsed,
  staffWorld,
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
type Me = { admin: { orgCount: number }; teams: { count: number; memberOrgCount: number } };
const me = async (a: Actor) => {
  const r = await a.get<Me>("/v1/me");
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return { admin: r.body.admin, teams: r.body.teams };
};

describe("[FR-019] the numbers behind the Admin and Teams tabs", () => {
  it("a coach: no Admin tab, a Teams tab; a second team raises the count, not memberOrgCount", async () => {
    const sw = await staffWorld(w, "mt-coach");
    const c = await coachUser(w, sw.admin, sw, sw.team[T34N] as string, "head", "mt-c");
    expect(await me(c.coach)).toEqual({
      admin: { orgCount: 0, leagueCount: 0, receivesUpdates: false },
      teams: { count: 1, memberOrgCount: 1 },
    });
    await assignStaff(
      sw.admin,
      sw.org.orgId,
      sw.seasonId,
      sw.team[T34G] as string,
      c.coach.userId,
      "assistant",
    );
    expect(await me(c.coach)).toEqual({
      admin: { orgCount: 0, leagueCount: 0, receivesUpdates: false },
      teams: { count: 2, memberOrgCount: 1 },
    });
  });

  it("an admin only: the Admin tab, no Teams tab", async () => {
    const sw = await staffWorld(w, "mt-admin");
    expect(await me(sw.admin)).toEqual({
      admin: { orgCount: 1, leagueCount: 0, receivesUpdates: true },
      teams: { count: 0, memberOrgCount: 0 },
    });
  });

  it("an admin who is also a coach (Marcus) has both", async () => {
    const sw = await staffWorld(w, "mt-both");
    const marcus = await w.signIn("mt-marcus");
    await addCoAdminWithMfa(sw.admin, sw.org.orgId, marcus);
    expect(await me(marcus)).toEqual({
      admin: { orgCount: 1, leagueCount: 0, receivesUpdates: true },
      teams: { count: 0, memberOrgCount: 0 },
    });
    await assignStaff(
      sw.admin,
      sw.org.orgId,
      sw.seasonId,
      sw.team["6th Navy"] as string,
      marcus.userId,
      "head",
    );
    expect(await me(marcus)).toEqual({
      admin: { orgCount: 1, leagueCount: 0, receivesUpdates: true },
      teams: { count: 1, memberOrgCount: 1 },
    });
  });

  it("a coach removed from staff: back to nothing, at once, on every session; a coach with no team keeps memberOrgCount", async () => {
    const sw = await staffWorld(w, "mt-removed");
    const o = sw.org.orgId;
    const gone = await coachUser(w, sw.admin, sw, sw.team[T34N] as string, "head", "mt-gone");
    const idle = await coachUser(w, sw.admin, sw, sw.team[T34G] as string, "head", "mt-idle");
    const phone2 = await w.secondSession(gone.coach);
    await sw.admin.post(
      `${teamStaffUrl(o, sw.seasonId, sw.team[T34G] as string)}/${idle.assignmentId}/remove`,
      { expectedVersion: 1 },
    );
    expect(await me(idle.coach)).toEqual({
      admin: { orgCount: 0, leagueCount: 0, receivesUpdates: false },
      teams: { count: 0, memberOrgCount: 1 },
    });
    const res = await sw.admin.post(
      `/v1/admin/orgs/${o}/memberships/${gone.membershipId}/remove-from-staff`,
      { expectedAssignmentIds: [gone.assignmentId] },
    );
    expect(res.status, JSON.stringify(res.body)).toBe(204);
    for (const p of [gone.coach, phone2])
      expect(await me(p)).toEqual({
        admin: { orgCount: 0, leagueCount: 0, receivesUpdates: false },
        teams: { count: 0, memberOrgCount: 0 },
      });
  });

  it("a coach in two orgs of two leagues: memberOrgCount 2; a pending invite or a guardian role adds nothing", async () => {
    const a = await staffWorld(w, "mt-two-a");
    const b = await staffWorld(w, "mt-two-b");
    const c = await coachUser(w, a.admin, a, a.team[T34N] as string, "head", "mt-two");
    const guardianOnly = await w.signIn("mt-guardian");
    await w.createChild(guardianOnly);
    expect(await me(guardianOnly)).toEqual({
      admin: { orgCount: 0, leagueCount: 0, receivesUpdates: false },
      teams: { count: 0, memberOrgCount: 0 },
    });
    const inv = await inviteCoach(b.admin, b.org.orgId, b.team[T34N] as string, c.coach, {
      position: "head",
    });
    expect((await me(c.coach)).teams).toEqual({ count: 1, memberOrgCount: 1 }); // not confirmed yet
    await acceptAs(c.coach, inv.token);
    expect((await me(c.coach)).teams).toEqual({ count: 1, memberOrgCount: 1 }); // accepted, still waiting
    expect((await b.admin.post(`/v1/admin/invites/${inv.inviteId}/confirm`)).status).toBe(200);
    expect(await me(c.coach)).toEqual({
      admin: { orgCount: 0, leagueCount: 0, receivesUpdates: false },
      teams: { count: 2, memberOrgCount: 2 },
    });
  });

  it("an archived team leaves the count but not the membership", async () => {
    const sw = await staffWorld(w, "mt-archived");
    const c = await coachUser(w, sw.admin, sw, sw.team[T34N] as string, "head", "mt-arch");
    await sw.admin.post(
      `/v1/admin/orgs/${sw.org.orgId}/seasons/${sw.seasonId}/teams/${sw.team[T34N]}/archive`,
      { expectedVersion: 1 },
    );
    expect((await me(c.coach)).teams).toEqual({ count: 0, memberOrgCount: 1 });
  });
});

describe("[R13, ADR 0011] the second sign-in step is for roles that need it", () => {
  it("GET /v1/mfa says adminOrgCount 0 for a pure coach, and /v1/mfa/enroll is 403 not_admin; an admin who coaches counts 1", async () => {
    const sw = await staffWorld(w, "mt-mfa");
    const c = await coachUser(w, sw.admin, sw, sw.team[T34N] as string, "head", "mt-mfa-c");
    expect(parsed(await c.coach.get("/v1/mfa"), 200, MfaStatus).adminOrgCount).toBe(0);
    expectError(await c.coach.post("/v1/mfa/enroll", { kind: "totp" }), 403, "not_admin");
    expect(parsed(await sw.admin.get("/v1/mfa"), 200, MfaStatus).adminOrgCount).toBe(1);
  });
});
