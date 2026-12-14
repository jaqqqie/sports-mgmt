// areas: staff
/**
 * [US4, FR-015, FR-012] The Staff page (GET .../staff?seasonId=) and the org page's Staff row (OrgDetail.staff).
 * Season choice by the three rules, with dates set relative to the org's today. The example world is the spec's
 * (Luis, Kendra, Ray, Marcus, Ashley's pending invite). Tests-first: routes/staff.ts and migrations 36-46 do not exist yet.
 * Hand counts (spec US4 independent test): coaches = Luis, Kendra, Ray, Marcus (coach role) + Ashley's pending invite = 5;
 * teams without = K-2nd Navy, K-2nd Gold, 5th Gold = 3 (3rd-4th White has a pending invite, so it is NOT without: the
 * obvious alternative that ignores invites would say 4); teamCount = 8.
 */
import { randomUUID } from "node:crypto";
import { type RolesResponse, StaffSummary } from "@sm/contracts";
import { staffRowText } from "@sm/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { World } from "./_harness.js";
import { K2N, officeWorld, REGISTRAR_DESCRIPTION, TREASURER_DESCRIPTION } from "./_office.js";
import {
  addCoAdminWithMfa,
  assignStaff,
  coachUser,
  createSeason,
  expectError,
  inviteCoach,
  newAdminOrg,
  orgDetail,
  orgToday,
  shiftIso,
  staffPageOf,
  staffWorld,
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
const T34W = "3rd–4th White";

async function season(
  admin: Parameters<typeof createSeason>[0],
  orgId: string,
  name: string,
  start: string,
  end: string,
) {
  return createSeason(admin, orgId, { name, startDate: start, endDate: end, ageAsOf: start });
}

describe("[FR-015] the season the Staff page and the org row use", () => {
  it("1. the season whose dates include today wins over an upcoming and an ended one", async () => {
    const { org, admin } = await newAdminOrg(w, "sg-current");
    const today = await orgToday(admin, org.orgId);
    const ended = await season(
      admin,
      org.orgId,
      "Ended",
      shiftIso(today, -400),
      shiftIso(today, -300),
    );
    const current = await season(
      admin,
      org.orgId,
      "Current",
      shiftIso(today, -10),
      shiftIso(today, 40),
    );
    const upcoming = await season(
      admin,
      org.orgId,
      "Upcoming",
      shiftIso(today, 100),
      shiftIso(today, 200),
    );
    const page = await staffPageOf(admin, org.orgId);
    expect(page.seasonId).toBe(current.id);
    expect(page.seasons.map((s) => s.id)).toEqual([upcoming.id, current.id, ended.id]); // start descending
    expect(page.seasons.find((s) => s.id === current.id)).toMatchObject({
      name: "Current",
      status: "current",
    });
    expect((await orgDetail(admin, org.orgId)).staff?.seasonId).toBe(current.id);
  });

  it("2. otherwise the soonest upcoming season (not the latest, not the ended one)", async () => {
    const { org, admin } = await newAdminOrg(w, "sg-upcoming");
    const today = await orgToday(admin, org.orgId);
    await season(admin, org.orgId, "Ended", shiftIso(today, -400), shiftIso(today, -300));
    await season(admin, org.orgId, "Later", shiftIso(today, 300), shiftIso(today, 400));
    const sooner = await season(
      admin,
      org.orgId,
      "Sooner",
      shiftIso(today, 100),
      shiftIso(today, 200),
    );
    expect((await staffPageOf(admin, org.orgId)).seasonId).toBe(sooner.id);
  });

  it("3. otherwise the most recently ended season that is not archived", async () => {
    const { org, admin } = await newAdminOrg(w, "sg-ended");
    const today = await orgToday(admin, org.orgId);
    await season(admin, org.orgId, "Old", shiftIso(today, -500), shiftIso(today, -400));
    const recent = await season(
      admin,
      org.orgId,
      "Recent",
      shiftIso(today, -200),
      shiftIso(today, -100),
    );
    const newest = await season(
      admin,
      org.orgId,
      "Newest but archived",
      shiftIso(today, -60),
      shiftIso(today, -20),
    );
    expect(
      (
        await admin.post(`/v1/admin/orgs/${org.orgId}/seasons/${newest.id}/archive`, {
          expectedVersion: newest.version,
        })
      ).status,
    ).toBe(200);
    const page = await staffPageOf(admin, org.orgId);
    expect(page.seasonId).toBe(recent.id);
    expect(page.seasons.map((s) => s.name)).toEqual(["Recent", "Old"]); // archived seasons are not offered
  });

  it("no season: seasonId null, the people are still listed, the row says so", async () => {
    const { org, admin } = await newAdminOrg(w, "sg-none");
    const page = await staffPageOf(admin, org.orgId);
    expect(page).toMatchObject({ seasonId: null, seasons: [], invites: [] });
    expect(page.people.map((p) => p.adultId)).toEqual([admin.userId]);
    expect(page.people[0]).toMatchObject({ isMe: true });
    const summary = (await orgDetail(admin, org.orgId)).staff;
    expect(summary).toMatchObject({
      seasonId: null,
      seasonName: null,
      count: 0,
      teamsWithout: 0,
      teamCount: 0,
    });
    expect(
      staffRowText(summary as never, [
        { key: "coach", label: "Coach", pluralLabel: "Coaches", positions: null },
      ]),
    ).toBe("Staff · No seasons yet");
  });

  it("?seasonId= picks any non-archived season; an archived, unknown or other org's season is 410", async () => {
    const a = await newAdminOrg(w, "sg-q-a");
    const b = await newAdminOrg(w, "sg-q-b");
    const today = await orgToday(a.admin, a.org.orgId);
    const s1 = await season(a.admin, a.org.orgId, "One", shiftIso(today, 10), shiftIso(today, 60));
    const s2 = await season(
      a.admin,
      a.org.orgId,
      "Two",
      shiftIso(today, 100),
      shiftIso(today, 160),
    );
    const gone = await season(
      a.admin,
      a.org.orgId,
      "Gone",
      shiftIso(today, 200),
      shiftIso(today, 260),
    );
    const foreign = await season(
      b.admin,
      b.org.orgId,
      "Foreign",
      shiftIso(today, 10),
      shiftIso(today, 60),
    );
    await a.admin.post(`/v1/admin/orgs/${a.org.orgId}/seasons/${gone.id}/archive`, {
      expectedVersion: gone.version,
    });
    expect((await staffPageOf(a.admin, a.org.orgId, s2.id)).seasonId).toBe(s2.id);
    expect((await staffPageOf(a.admin, a.org.orgId)).seasonId).toBe(s1.id);
    for (const id of [gone.id, randomUUID(), foreign.id])
      expectError(
        await a.admin.get(`/v1/admin/orgs/${a.org.orgId}/staff`, { query: { seasonId: id } }),
        410,
        "gone",
      );
  });
});

describe("[US4-1, US4-2] the spec's example world", () => {
  it("people, invites, limits and the org row: 5 coaches, 3 teams without a coach", async () => {
    const sw = await staffWorld(w, "sp-world");
    const o = sw.org.orgId;
    const t = (n: string) => sw.team[n] as string;
    const luis = await coachUser(w, sw.admin, sw, t(T34N), "head", "sp-luis", {
      firstName: "Luis",
      lastName: "Ortega",
    });
    const kendra = await coachUser(w, sw.admin, sw, t(T34N), "assistant", "sp-kendra", {
      firstName: "Kendra",
      lastName: "Price",
    });
    const ray = await coachUser(w, sw.admin, sw, t(T34G), "head", "sp-ray", {
      firstName: "Ray",
      lastName: "Dawson",
    });
    await assignStaff(sw.admin, o, sw.seasonId, t("5th Navy"), ray.coach.userId, "head");
    const marcus = await w.signIn("sp-marcus", {
      profile: { firstName: "Marcus", lastName: "Reyes", phone: "+15125550163" },
    });
    await addCoAdminWithMfa(sw.admin, o, marcus);
    await assignStaff(sw.admin, o, sw.seasonId, t("6th Navy"), marcus.userId, "head");
    const ashleyUser = await w.signIn("sp-ashley");
    const invite = await inviteCoach(sw.admin, o, t(T34W), ashleyUser, {
      position: "head",
      name: "Ashley Moore",
    });

    const page = await staffPageOf(sw.admin, o);
    expect(page.seasonId).toBe(sw.seasonId);
    const people = page.people;
    expect(people.map((p) => p.adultId).sort()).toEqual(
      [
        sw.admin.userId,
        marcus.userId,
        luis.coach.userId,
        kendra.coach.userId,
        ray.coach.userId,
      ].sort(),
    );
    const names = people.map((p) => `${p.firstName} ${p.lastName}`);
    const idx = (n: string) => names.indexOf(n);
    expect(idx("Kendra Price")).toBeLessThan(idx("Luis Ortega")); // by first then last name
    expect(idx("Luis Ortega")).toBeLessThan(idx("Marcus Reyes"));
    expect(idx("Marcus Reyes")).toBeLessThan(idx("Ray Dawson"));
    expect(people.find((p) => p.adultId === sw.admin.userId)?.isMe).toBe(true);
    const byId = (id: string) => people.find((p) => p.adultId === id);
    expect(
      byId(marcus.userId)
        ?.memberships.map((m) => m.roleKey)
        .sort(),
    ).toEqual(["coach", "org_admin"]);
    expect(
      byId(ray.coach.userId)
        ?.assignments.map((a) => [a.teamName, a.position])
        .sort(),
    ).toEqual([
      [T34G, "head"],
      ["5th Navy", "head"],
    ]);
    expect(byId(kendra.coach.userId)?.assignments).toMatchObject([
      { teamName: T34N, position: "assistant", divisionId: sw.division["3rd–4th"] },
    ]);
    expect(page.invites).toHaveLength(1);
    expect(page.invites[0]).toMatchObject({
      inviteId: invite.inviteId,
      inviteeName: "Ashley Moore",
      roleKey: "coach",
      position: "head",
      status: "pending",
      team: { name: T34W, seasonId: sw.seasonId },
    });
    expect(page.limits).toEqual({ maxStaffAndInvites: 100, used: 5, maxPerTeam: 6 }); // 4 coach memberships + 1 invite
    expect(page.can.invite).toBe(true);

    const detail = await orgDetail(sw.admin, o);
    expect(detail.staff).toEqual({
      seasonId: sw.seasonId,
      seasonName: "Fall 2027",
      roleKey: "coach",
      count: 5,
      teamsWithout: 3,
      teamCount: 8,
    });
    expect(StaffSummary.safeParse(detail.staff).success).toBe(true);
    expect(detail.permissions).toEqual([
      "season_setup.read",
      "season_setup.manage",
      "staff.read",
      "staff.manage",
      "activity.read",
      "admin_mfa.manage",
      "own_teams.read",
      "registrations.read",
      "registrations.manage",
      "rosters.manage",
      "schedules.read",
      "schedules.manage",
      "team_chats.read",
      "team_chats.moderate",
      "chat_reports.manage",
      "fees.read",
      "fees.manage",
    ]);
    const roles = (await sw.admin.get<RolesResponse>("/v1/roles")).body.roles;
    expect(staffRowText(detail.staff as never, roles)).toBe(
      "Staff · 5 coaches, 3 teams without a coach",
    );
    // F4: the Admins card has admins only
    expect(detail.admins.map((a) => a.adultId).sort()).toEqual(
      [sw.admin.userId, marcus.userId].sort(),
    );

    // [SI-6] the count is people in the role, not assignments: a coach with no team still counts, and covers nothing
    const cody = await coachUser(w, sw.admin, sw, t("K–2nd Navy"), "assistant", "sp-cody", {
      firstName: "Cody",
      lastName: "Webb",
    });
    expect((await orgDetail(sw.admin, o)).staff).toMatchObject({ count: 6, teamsWithout: 2 });
    await sw.admin.post(
      `/v1/admin/orgs/${o}/seasons/${sw.seasonId}/teams/${t("K–2nd Navy")}/staff/${cody.assignmentId}/remove`,
      { expectedVersion: 1 },
    );
    expect((await orgDetail(sw.admin, o)).staff).toMatchObject({ count: 6, teamsWithout: 3 });
    // an invite revoked stops counting as cover
    await sw.admin.post(`/v1/admin/invites/${invite.inviteId}/revoke`);
    expect((await orgDetail(sw.admin, o)).staff).toMatchObject({ count: 5, teamsWithout: 4 });
  });

  it("another season's page shows the same people but none of this season's assignments; assignments are per season (spec edge)", async () => {
    const sw = await staffWorld(w, "sp-seasons");
    const o = sw.org.orgId;
    const luis = await coachUser(w, sw.admin, sw, sw.team[T34N] as string, "head", "sp-luis");
    const spring = await season(sw.admin, o, "Spring 2028", "2028-02-01", "2028-05-01");
    const page = await staffPageOf(sw.admin, o, spring.id);
    expect(page.seasonId).toBe(spring.id);
    const p = page.people.find((x) => x.adultId === luis.coach.userId);
    expect(p).toBeDefined();
    expect(p?.assignments).toEqual([]);
    expect(
      (await staffPageOf(sw.admin, o, sw.seasonId)).people.find(
        (x) => x.adultId === luis.coach.userId,
      )?.assignments,
    ).toHaveLength(1);
  });
});

// ===================================================================================================================
// 007 (specs/007-office-staff, T030): office staff on the Staff page, the roles list, the 100-person limit and the org row.
// Example staff: Priya Natarajan (registrar and assistant on K–2nd Navy), Tom Becker (treasurer), Jordan Ellis (pending registrar invite).
// ===================================================================================================================
describe("[US3, FR-010, FR-006] office staff on the Staff page", () => {
  it("lists Priya with both roles, Tom, and Jordan's invite as a registrar; org-wide roles do not depend on the season", async () => {
    const sw = await officeWorld(w, "sp7-page");
    const o = sw.org.orgId;
    const page = await staffPageOf(sw.admin, o);
    const priya = page.people.find((p) => p.adultId === sw.priya.actor.userId);
    expect(priya?.memberships.map((m) => m.roleKey).sort()).toEqual(["coach", "registrar"]);
    expect(priya?.assignments.map((a) => [a.teamName, a.position])).toEqual([[K2N, "assistant"]]);
    const tom = page.people.find((p) => p.adultId === sw.tom.actor.userId);
    expect(tom?.memberships.map((m) => m.roleKey)).toEqual(["treasurer"]);
    expect(tom?.assignments).toEqual([]);
    expect(page.invites).toHaveLength(1);
    expect(page.invites[0]).toMatchObject({
      inviteId: sw.jordan.inviteId,
      inviteeName: "Jordan Ellis",
      roleKey: "registrar",
      position: null,
      status: "pending",
      team: null,
    });
    // another season: Priya's registrar role, Tom and Jordan are the same; her team assignment is not this season's
    const spring = await season(sw.admin, o, "Spring 2028", "2028-02-01", "2028-05-01");
    const other = await staffPageOf(sw.admin, o, spring.id);
    expect(other.seasonId).toBe(spring.id);
    expect(other.invites.map((i) => i.inviteId)).toEqual([sw.jordan.inviteId]);
    const priyaOther = other.people.find((p) => p.adultId === sw.priya.actor.userId);
    expect(priyaOther?.memberships.map((m) => m.roleKey).sort()).toEqual(["coach", "registrar"]);
    expect(priyaOther?.assignments).toEqual([]);
    expect(
      other.people
        .find((p) => p.adultId === sw.tom.actor.userId)
        ?.memberships.map((m) => m.roleKey),
    ).toEqual(["treasurer"]);
  });

  it("[FR-006, analyze C6] limits.used counts every non-admin membership and open invite: Priya's two, Tom's one and Jordan's invite = 4", async () => {
    const sw = await officeWorld(w, "sp7-limit");
    const page = await staffPageOf(sw.admin, sw.org.orgId);
    // hand count: priya registrar 1 + priya coach 1 + tom treasurer 1 + jordan's pending registrar invite 1 (the admin's own admin membership is not staff)
    expect(page.limits).toEqual({ maxStaffAndInvites: 100, used: 4, maxPerTeam: 6 });
    expect(page.can.invite).toBe(true);
  });

  it("[US3-5] the org page's Staff row still counts coaches only: Priya's coach role, no registrar, no treasurer, no office invite", async () => {
    const sw = await officeWorld(w, "sp7-row");
    const detail = await orgDetail(sw.admin, sw.org.orgId);
    // hand count: coaches = Priya's one coach membership (no coach invites); teams without = 8 teams - K–2nd Navy (covered by Priya) = 7
    expect(detail.staff).toEqual({
      seasonId: sw.seasonId,
      seasonName: "Fall 2027",
      roleKey: "coach",
      count: 1,
      teamsWithout: 7,
      teamCount: 8,
    });
    // the Admins card is admins only: office staff are not in it
    expect(detail.admins.map((a) => a.adultId)).toEqual([sw.admin.userId]);
    expect(detail.openInvites).toEqual([]);
  });

  it("[FR-001, US1-1] GET /v1/roles lists Admin, Registrar, Treasurer, Coach in the roles' order, with label, plural label, description and scope from the data", async () => {
    const sw = await officeWorld(w, "sp7-roles");
    const roles = (await sw.admin.get<RolesResponse>("/v1/roles")).body.roles;
    const ours = roles.filter((r) =>
      ["org_admin", "registrar", "treasurer", "coach"].includes(r.key),
    );
    expect(ours.map((r) => r.key)).toEqual(["org_admin", "registrar", "treasurer", "coach"]);
    expect(ours.find((r) => r.key === "registrar")).toMatchObject({
      label: "Registrar",
      pluralLabel: "Registrars",
      description: REGISTRAR_DESCRIPTION,
      needsMfa: true,
      scope: "org",
      invitable: true,
      isAdmin: false,
      positions: null,
      retired: false,
      permissions: ["season_setup.read"],
    });
    expect(ours.find((r) => r.key === "treasurer")).toMatchObject({
      label: "Treasurer",
      pluralLabel: "Treasurers",
      description: TREASURER_DESCRIPTION,
      needsMfa: true,
      scope: "org",
      invitable: true,
      isAdmin: false,
      permissions: ["season_setup.read"],
    });
    // every signed-in adult can read the definitions (research F15)
    expect((await sw.tom.actor.get("/v1/roles")).status).toBe(200);
  });
});
