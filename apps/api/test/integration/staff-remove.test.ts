// areas: staff, coach
/**
 * [US2-5, US2-6, FR-017, FR-022] Remove from a team (POST .../staff/:assignmentId/remove), remove from staff
 * (POST .../memberships/:membershipId/remove-from-staff) and the person page (GET .../people/:adultId).
 * Access ends at once, on every session. Tests-first: routes/staff.ts and migrations 36-46 do not exist yet.
 */
import { randomUUID } from "node:crypto";
import { SeasonDetail, StaffMember } from "@sm/contracts";
import { orgActivitySentence } from "@sm/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { World } from "./_harness.js";
import {
  addCoAdminWithMfa,
  assignStaff,
  coachUser,
  expectError,
  orgActivityItems,
  orgAuditCount,
  orgDetail,
  parsed,
  staffPageOf,
  staffWorld,
  teamStaffOf,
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

const T34G = "3rd–4th Gold";
const T34N = "3rd–4th Navy";

describe("[US2-5] the staff member page", () => {
  it("shows the name, roles, teams by season with the position, and Remove from staff for a coach", async () => {
    const sw = await staffWorld(w, "sr-page");
    const o = sw.org.orgId;
    const ray = await coachUser(w, sw.admin, sw, sw.team[T34G] as string, "head", "sr-ray", {
      firstName: "Ray",
      lastName: "Dawson",
    });
    await assignStaff(
      sw.admin,
      o,
      sw.seasonId,
      sw.team["5th Navy"] as string,
      ray.coach.userId,
      "head",
    );
    const person = parsed(
      await sw.admin.get(`/v1/admin/orgs/${o}/people/${ray.coach.userId}`),
      200,
      StaffMember,
    );
    expect(person).toMatchObject({
      adultId: ray.coach.userId,
      firstName: "Ray",
      lastName: "Dawson",
      isMe: false,
      can: { removeFromStaff: true },
    });
    expect(person.memberships.map((m) => m.roleKey)).toEqual(["coach"]);
    expect(person.seasons).toHaveLength(1);
    expect(person.seasons[0]?.season).toMatchObject({
      id: sw.seasonId,
      name: "Fall 2027",
      status: "upcoming",
    });
    expect(person.seasons[0]?.assignments.map((a) => [a.teamName, a.position]).sort()).toEqual([
      [T34G, "head"],
      ["5th Navy", "head"],
    ]);
    // no contact values, ever
    expect(JSON.stringify(person)).not.toContain(ray.coach.email);
    expect(JSON.stringify(person)).not.toContain(ray.coach.phone);
  });

  it("an admin-only person has no Remove from staff; an admin who also coaches does; an unknown or removed person is 410", async () => {
    const sw = await staffWorld(w, "sr-adminpage");
    const o = sw.org.orgId;
    const marcus = await w.signIn("sr-marcus");
    await addCoAdminWithMfa(sw.admin, o, marcus);
    const get = (id: string) => sw.admin.get(`/v1/admin/orgs/${o}/people/${id}`);
    expect(parsed(await get(marcus.userId), 200, StaffMember).can.removeFromStaff).toBe(false);
    await assignStaff(
      sw.admin,
      o,
      sw.seasonId,
      sw.team["6th Navy"] as string,
      marcus.userId,
      "head",
    );
    const both = parsed(await get(marcus.userId), 200, StaffMember);
    expect(both.can.removeFromStaff).toBe(true);
    expect(both.memberships.map((m) => m.roleKey).sort()).toEqual(["coach", "org_admin"]);
    expectError(await get(randomUUID()), 410, "gone");
    const gone = await coachUser(w, sw.admin, sw, sw.team[T34G] as string, "head", "sr-gone");
    await sw.admin.post(`/v1/admin/orgs/${o}/memberships/${gone.membershipId}/remove-from-staff`, {
      expectedAssignmentIds: [gone.assignmentId],
    });
    expectError(await get(gone.coach.userId), 410, "gone");
  });
});

describe("[US2-6] Remove from staff", () => {
  it("ends the membership and every assignment in one change; access ends at once on every session; one entry; one activity line", async () => {
    const sw = await staffWorld(w, "sr-staff");
    const o = sw.org.orgId;
    const ray = await coachUser(w, sw.admin, sw, sw.team[T34G] as string, "head", "sr-ray", {
      firstName: "Ray",
      lastName: "Dawson",
    });
    const second = await assignStaff(
      sw.admin,
      o,
      sw.seasonId,
      sw.team["5th Navy"] as string,
      ray.coach.userId,
      "head",
    );
    const secondAssignment = second.divisions
      .flatMap((d) => d.teams)
      .find((t) => t.name === "5th Navy")
      ?.staff?.find((e) => e.kind === "member");
    const otherPhone = await w.secondSession(ray.coach);
    // before: both sessions see the team
    expect((await ray.coach.get(`/v1/teams/${sw.team[T34G]}`)).status).toBe(200);
    expect((await otherPhone.get(`/v1/teams/${sw.team["5th Navy"]}`)).status).toBe(200);

    const before = await orgAuditCount(w, o);
    const res = await sw.admin.post(
      `/v1/admin/orgs/${o}/memberships/${ray.membershipId}/remove-from-staff`,
      {
        expectedAssignmentIds: [
          ray.assignmentId,
          (secondAssignment as { assignmentId: string }).assignmentId,
        ],
      },
    );
    expect(res.status, JSON.stringify(res.body)).toBe(204);
    expect(await orgAuditCount(w, o)).toBe(before + 1);
    expect(await orgAuditCount(w, o, "staff.removed")).toBe(1);

    for (const phone of [ray.coach, otherPhone]) {
      expectError(await phone.get(`/v1/teams/${sw.team[T34G]}`), 404, "not_found");
      expectError(await phone.get(`/v1/teams/${sw.team["5th Navy"]}`), 404, "not_found");
      expect((await phone.get<{ orgs: unknown[] }>("/v1/teams")).body).toEqual({
        orgs: [],
      });
      expect((await phone.get<{ teams: unknown }>("/v1/me")).body.teams).toEqual({
        count: 0,
        memberOrgCount: 0,
      });
    }
    for (const team of [T34G, "5th Navy"])
      expect(await teamStaffOf(sw.admin, o, sw.seasonId, sw.team[team] as string)).toEqual([]);
    expect((await staffPageOf(sw.admin, o)).people.map((p) => p.adultId)).toEqual([
      sw.admin.userId,
    ]);
    const item = (await orgActivityItems(sw.admin, o))[0];
    expect(item?.action).toBe("staff.removed");
    expect(item?.staff?.teams.map((t) => t.name)).toEqual([T34G, "5th Navy"]);
    expect(orgActivitySentence(item as never)).toBe(
      `You removed Ray Dawson from staff (was coach of ${T34G} and 5th Navy)`,
    );
  });

  it("a coach with no team can be removed with an empty list; the line has no teams", async () => {
    const sw = await staffWorld(w, "sr-noteam");
    const o = sw.org.orgId;
    const c = await coachUser(w, sw.admin, sw, sw.team[T34G] as string, "head", "sr-nt", {
      firstName: "Cody",
      lastName: "Webb",
    });
    expect(
      (
        await sw.admin.post(
          `${teamStaffUrl(o, sw.seasonId, sw.team[T34G] as string)}/${c.assignmentId}/remove`,
          { expectedVersion: 1 },
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await sw.admin.post(`/v1/admin/orgs/${o}/memberships/${c.membershipId}/remove-from-staff`, {
          expectedAssignmentIds: [],
        })
      ).status,
    ).toBe(204);
    const item = (await orgActivityItems(sw.admin, o))[0];
    expect(orgActivitySentence(item as never)).toBe("You removed Cody Webb from staff");
  });

  it("[FR-022] a stale list of teams is 409 edit_conflict and nothing changes; retrying with the refreshed list works", async () => {
    const sw = await staffWorld(w, "sr-stale");
    const o = sw.org.orgId;
    const ray = await coachUser(w, sw.admin, sw, sw.team[T34G] as string, "head", "sr-ray");
    // Dana's confirmation names one team; another admin adds a second meanwhile
    await assignStaff(
      sw.admin,
      o,
      sw.seasonId,
      sw.team["5th Navy"] as string,
      ray.coach.userId,
      "head",
    );
    const url = `/v1/admin/orgs/${o}/memberships/${ray.membershipId}/remove-from-staff`;
    const before = await orgAuditCount(w, o);
    const res = await sw.admin.post(url, { expectedAssignmentIds: [ray.assignmentId] });
    expectError(res, 409, "edit_conflict");
    expect((res.body as { error: { current?: unknown } }).error.current).toBeUndefined(); // no season in the path
    expectError(
      await sw.admin.post(url, { expectedAssignmentIds: [randomUUID()] }),
      409,
      "edit_conflict",
    );
    expect(await orgAuditCount(w, o)).toBe(before);
    expect(
      (await staffPageOf(sw.admin, o)).people.find((p) => p.adultId === ray.coach.userId)
        ?.assignments,
    ).toHaveLength(2);
    const person = parsed(
      await sw.admin.get(`/v1/admin/orgs/${o}/people/${ray.coach.userId}`),
      200,
      StaffMember,
    );
    const ids = person.seasons.flatMap((s) => s.assignments.map((a) => a.assignmentId));
    expect((await sw.admin.post(url, { expectedAssignmentIds: ids })).status).toBe(204);
  });

  it("an admin membership is 409 not_eligible_target (002's Remove admin governs admins); an unknown, another org's or already ended membership is 410", async () => {
    const sw = await staffWorld(w, "sr-elig");
    const other = await staffWorld(w, "sr-elig-o");
    const o = sw.org.orgId;
    const adminMembership = (await orgDetail(sw.admin, o)).admins[0]?.membershipId as string;
    const mk = (org: string, id: string) =>
      sw.admin.post(`/v1/admin/orgs/${org}/memberships/${id}/remove-from-staff`, {
        expectedAssignmentIds: [],
      });
    expectError(await mk(o, adminMembership), 409, "not_eligible_target");
    expectError(await mk(o, randomUUID()), 410, "gone");
    const foreign = await coachUser(
      w,
      other.admin,
      other,
      other.team[T34G] as string,
      "head",
      "sr-foreign",
    );
    expectError(await mk(o, foreign.membershipId), 410, "gone");
    const c = await coachUser(w, sw.admin, sw, sw.team[T34G] as string, "head", "sr-twice");
    const body = { expectedAssignmentIds: [c.assignmentId] };
    const url = `/v1/admin/orgs/${o}/memberships/${c.membershipId}/remove-from-staff`;
    expect((await sw.admin.post(url, body)).status).toBe(204);
    expectError(await sw.admin.post(url, body), 410, "gone");
  });

  it("[Edge, Marcus] removing an admin who also coaches ends only the coach role: still an admin, no teams", async () => {
    const sw = await staffWorld(w, "sr-marcus");
    const o = sw.org.orgId;
    const marcus = await w.signIn("sr-marcus-m");
    await addCoAdminWithMfa(sw.admin, o, marcus);
    const page = await assignStaff(
      sw.admin,
      o,
      sw.seasonId,
      sw.team["6th Navy"] as string,
      marcus.userId,
      "head",
    );
    const mine = page.divisions
      .flatMap((d) => d.teams)
      .find((t) => t.name === "6th Navy")
      ?.staff?.find((e) => e.kind === "member");
    const person = (await staffPageOf(sw.admin, o)).people.find((p) => p.adultId === marcus.userId);
    const coachMembership = person?.memberships.find((m) => m.roleKey === "coach")
      ?.membershipId as string;
    expect(
      (
        await sw.admin.post(
          `/v1/admin/orgs/${o}/memberships/${coachMembership}/remove-from-staff`,
          {
            expectedAssignmentIds: [(mine as { assignmentId: string }).assignmentId],
          },
        )
      ).status,
    ).toBe(204);
    const me = (await marcus.get<{ admin: { orgCount: number }; teams: unknown }>("/v1/me")).body;
    expect(me.admin.orgCount).toBe(1);
    expect(me.teams).toEqual({ count: 0, memberOrgCount: 0 });
    expect((await marcus.get(`/v1/admin/orgs/${o}`)).status).toBe(200);
  });
});

describe("[US2-3] Remove from this team", () => {
  it("ends that assignment only (the coach stays on staff), one entry, one line; a stale version is 409 edit_conflict; access to that team ends on every session", async () => {
    const sw = await staffWorld(w, "sr-team");
    const o = sw.org.orgId;
    const team = sw.team[T34N] as string;
    const luis = await coachUser(w, sw.admin, sw, team, "head", "sr-luis", {
      firstName: "Luis",
      lastName: "Ortega",
    });
    const kendra = await coachUser(w, sw.admin, sw, team, "assistant", "sr-kendra", {
      firstName: "Kendra",
      lastName: "Price",
    });
    const phone = await w.secondSession(kendra.coach);
    const url = `${teamStaffUrl(o, sw.seasonId, team)}/${kendra.assignmentId}/remove`;
    expectError(await sw.admin.post(url, { expectedVersion: 7 }), 409, "edit_conflict");
    const before = await orgAuditCount(w, o);
    const page = parsed(await sw.admin.post(url, { expectedVersion: 1 }), 200, SeasonDetail);
    expect(
      page.divisions
        .flatMap((d) => d.teams)
        .find((t) => t.id === team)
        ?.staff?.map((e) => (e.kind === "member" ? e.adultId : null)),
    ).toEqual([luis.coach.userId]);
    expect(await orgAuditCount(w, o)).toBe(before + 1);
    expect(await orgAuditCount(w, o, "staff.unassigned")).toBe(1);
    expect(orgActivitySentence((await orgActivityItems(sw.admin, o))[0] as never)).toBe(
      `You removed Kendra Price from ${T34N} (Fall 2027)`,
    );
    for (const p of [kendra.coach, phone])
      expectError(await p.get(`/v1/teams/${team}`), 404, "not_found");
    // still on staff, with no team
    const person = (await staffPageOf(sw.admin, o)).people.find(
      (x) => x.adultId === kendra.coach.userId,
    );
    expect(person?.memberships.map((m) => m.roleKey)).toEqual(["coach"]);
    expect(person?.assignments).toEqual([]);
    expect((await kendra.coach.get<{ teams: unknown }>("/v1/me")).body.teams).toEqual({
      count: 0,
      memberOrgCount: 1,
    });
    // removing again: the assignment is no longer active
    expectError(await sw.admin.post(url, { expectedVersion: 2 }), 410, "gone");
  });
});
