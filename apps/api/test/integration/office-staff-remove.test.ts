// areas: staff, admin, notices, coach
/**
 * [US4, FR-011..FR-016, SC-005, Q1, R4, R5, R6] Remove as <role> (POST …/memberships/:membershipId/remove-from-staff, now one role) and Remove from
 * staff (POST …/people/:adultId/remove-from-staff, every non-admin role and assignment in one change), the staff member page's role cards data
 * (memberships[].secondStep, can.removeRole, can.resetSecondStep), 204/409/410, one audit entry and one notice per change, reset of a treasurer's
 * second step, and the race: concurrent removals on one person leave one entry each and never deadlock (pattern: staff-race.test.ts).
 * Tests-first (stage 4): migrations 50-54 and the 007 contract fields do not exist yet. New fields are read from raw bodies (see _office.ts).
 * Contract: specs/007-office-staff/contracts/api.md §1, §2, §3; data-model §3.1, §3.2, §4, §5.
 */
import { randomUUID } from "node:crypto";
import {
  NoticesResponse,
  STAFF_PUSH_BODIES,
  STAFF_PUSH_CONSENT_WORDING_VERSION,
} from "@sm/contracts";
import { orgActivitySentence } from "@sm/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor, World } from "./_harness.js";
import {
  addCoachRole,
  addOfficeRole,
  K2N,
  memberOf,
  type OfficeWorld,
  officeUser,
  officeWorld,
} from "./_office.js";
import {
  addCoAdminWithMfa,
  assignStaff,
  conflictBody,
  defineTestRole,
  enrollMfa,
  expectError,
  gotrueFactorCount,
  orgActivityItems,
  orgAuditCount,
  parsed,
  passMfaCheck,
  staffPageOf,
  staffWorld,
} from "./_util.js";
import { createWorld } from "./setup.js";

let w: World;
beforeAll(async () => {
  let t = Date.now();
  w = await createWorld({ limiterNow: () => (t += 1000) });
});
afterAll(async () => {
  await w.close();
});

const ROLE_REMOVED_PUSH = "Your staff role changed. Open the app to see it."; // contracts T006: STAFF_PUSH_BODIES.staff_role_removed
const asRoleUrl = (o: string, membershipId: string) =>
  `/v1/admin/orgs/${o}/memberships/${membershipId}/remove-from-staff`;
const fromStaffUrl = (o: string, adultId: string) =>
  `/v1/admin/orgs/${o}/people/${adultId}/remove-from-staff`;
const notices = async (a: Actor) =>
  parsed(await a.get("/v1/notices", { query: { limit: 50 } }), 200, NoticesResponse).items;
/** The newest notice of a kind; `kind` is a plain string because NoticeKind learns staff_role_removed only with 007's contracts (T006). */
const noticeOf = async (a: Actor, kind: string) =>
  (await notices(a)).find((n) => (n.kind as string) === kind);
const removalKinds = async (a: Actor) =>
  (await notices(a))
    .map((n) => n.kind)
    .filter((k) => k.startsWith("staff_") && k !== "staff_confirmed" && k !== "staff_assigned");
const personName = (a: Actor) => `${a.firstName} ${a.lastName}`;
const fullName = (a: Actor) => `${a.firstName} ${a.lastName}`;

async function priyaIds(sw: OfficeWorld) {
  const m = await memberOf(sw.admin, sw.org.orgId, sw.priya.actor.userId);
  return {
    membershipIds: m.memberships.map((x) => x.membershipId),
    assignmentIds: m.seasons.flatMap((s) => s.assignments.map((a) => a.assignmentId)),
  };
}

describe("[FR-011, Q1] the staff member page: role cards data", () => {
  it("memberships carry secondStep (null for a coach; set_up or not_set_up for registrar and treasurer) and the can flags", async () => {
    const sw = await officeWorld(w, "or-page");
    const o = sw.org.orgId;
    const priya = await memberOf(sw.admin, o, sw.priya.actor.userId);
    expect(priya.memberships.map((m) => [m.roleKey, m.secondStep]).sort()).toEqual([
      ["coach", null],
      ["registrar", "not_set_up"],
    ]);
    // [US4-1] two non-admin roles: Remove as on each card; no second step to reset yet
    expect(priya.can).toEqual({ removeFromStaff: true, removeRole: true, resetSecondStep: false });
    const tom = await memberOf(sw.admin, o, sw.tom.actor.userId);
    expect(tom.memberships.map((m) => [m.roleKey, m.secondStep])).toEqual([
      ["treasurer", "set_up"],
    ]);
    expect(tom.can).toEqual({ removeFromStaff: true, removeRole: false, resetSecondStep: true });
    // Priya sets up her second step: the card says so and reset becomes available
    await enrollMfa(sw.priya.actor);
    const after = await memberOf(sw.admin, o, sw.priya.actor.userId);
    expect(after.memberships.find((m) => m.roleKey === "registrar")?.secondStep).toBe("set_up");
    expect(after.can.resetSecondStep).toBe(true);
    // the admin's own page: never "reset" for yourself
    const me = await memberOf(sw.admin, o, sw.admin.userId);
    expect(me.can).toEqual({ removeFromStaff: false, removeRole: false, resetSecondStep: false });
    // no contact values, ever
    for (const m of [priya, tom])
      expect(JSON.stringify(m)).not.toMatch(/@invite\.example|@.*example\.test|\+1512555/);
  });

  it("a caller who can read staff but not manage MFA gets secondStep null and no reset; one who cannot manage staff gets no remove flags", async () => {
    const sw = await officeWorld(w, "or-nomfa");
    const o = sw.org.orgId;
    const roleKey = await defineTestRole(w, {
      label: "Staff reader",
      pluralLabel: "Staff readers",
      scope: "org",
      needsMfa: true,
      permissions: ["season_setup.read", "staff.read"],
    });
    const reader = await w.signIn("or-nomfa-reader", {
      profile: { firstName: "Rae", lastName: "Reader", phone: "+15125550251" },
    });
    await addOfficeRole(sw, reader, roleKey);
    await enrollMfa(reader);
    const tomSeenByReader = await memberOf(reader, o, sw.tom.actor.userId);
    expect(tomSeenByReader.memberships.map((m) => m.secondStep)).toEqual([null]);
    expect(tomSeenByReader.can).toEqual({
      removeFromStaff: false,
      removeRole: false,
      resetSecondStep: false,
    });
  });
});

describe("[US4-3, FR-012, R4] Remove as <role>", () => {
  it("an org-wide role while a coach role remains: 204, one staff.role_removed entry, the coach role and team stay, access to Admin ends at once", async () => {
    const sw = await officeWorld(w, "or-as1");
    const o = sw.org.orgId;
    const priyaMfa = await enrollMfa(sw.priya.actor);
    const phone2 = await w.secondSession(sw.priya.actor);
    expect((await passMfaCheck(phone2, priyaMfa)).status).toBe(200);
    expect((await phone2.get(`/v1/admin/orgs/${o}`)).status).toBe(200);
    const before = await orgAuditCount(w, o);
    const res = await sw.admin.post(asRoleUrl(o, sw.priya.registrarMembershipId), {
      expectedAssignmentIds: [],
    });
    expect(res.status, JSON.stringify(res.body)).toBe(204);
    expect(await orgAuditCount(w, o)).toBe(before + 1);
    expect(await orgAuditCount(w, o, "staff.role_removed")).toBe(1);
    expect(await orgAuditCount(w, o, "staff.removed")).toBe(0);
    const m = await memberOf(sw.admin, o, sw.priya.actor.userId);
    expect(m.memberships.map((x) => x.roleKey)).toEqual(["coach"]);
    expect(m.seasons.flatMap((s) => s.assignments.map((a) => a.teamName))).toEqual([K2N]);
    expect(m.can).toMatchObject({ removeFromStaff: true, removeRole: false });
    for (const phone of [sw.priya.actor, phone2]) {
      expectError(await phone.get(`/v1/admin/orgs/${o}`), 404, "not_found");
      expectError(await phone.get(`/v1/admin/orgs/${o}/seasons/${sw.seasonId}`), 404, "not_found");
      expect((await phone.get(`/v1/teams/${sw.team[K2N]}`)).status).toBe(200);
      const me = (await phone.get<{ admin: unknown; teams: unknown }>("/v1/me")).body;
      expect(me).toMatchObject({
        admin: { orgCount: 0, leagueCount: 0, receivesUpdates: false },
        teams: { count: 1, memberOrgCount: 1 },
      });
    }
    expect(orgActivitySentence((await orgActivityItems(sw.admin, o))[0] as never)).toBe(
      `You removed ${personName(sw.priya.actor)} as registrar`,
    );
    // the person is told once, with the role (staff_role_removed), and the admins get no staff notice
    expect(await removalKinds(sw.priya.actor)).toEqual(["staff_role_removed"]);
    expect((await noticeOf(sw.priya.actor, "staff_role_removed"))?.params).toMatchObject({
      actorName: fullName(sw.admin),
      orgName: sw.org.orgName,
      roleLabel: "Registrar",
    });
    expect(await removalKinds(sw.admin)).toEqual([]);
  });

  it("a team role while a registrar role remains: the assignment ends with it, one staff.role_removed entry that names the team", async () => {
    const sw = await officeWorld(w, "or-as2");
    const o = sw.org.orgId;
    const res = await sw.admin.post(asRoleUrl(o, sw.priya.coachMembershipId), {
      expectedAssignmentIds: [sw.priya.assignmentId],
    });
    expect(res.status, JSON.stringify(res.body)).toBe(204);
    expect(await orgAuditCount(w, o, "staff.role_removed")).toBe(1);
    expect(await orgAuditCount(w, o, "staff.removed")).toBe(0);
    const m = await memberOf(sw.admin, o, sw.priya.actor.userId);
    expect(m.memberships.map((x) => x.roleKey)).toEqual(["registrar"]);
    expect(m.seasons).toEqual([]);
    const item = (await orgActivityItems(sw.admin, o))[0];
    expect(orgActivitySentence(item as never)).toBe(
      `You removed Priya Natarajan as coach (was coach of ${K2N})`,
    );
    expectError(await sw.priya.actor.get(`/v1/teams/${sw.team[K2N]}`), 404, "not_found");
  });

  it("the last non-admin role: staff.removed as 006, with the role named in the notice; Tom's only role", async () => {
    const sw = await officeWorld(w, "or-as3");
    const o = sw.org.orgId;
    const res = await sw.admin.post(asRoleUrl(o, sw.tom.membershipId), {
      expectedAssignmentIds: [],
    });
    expect(res.status, JSON.stringify(res.body)).toBe(204);
    expect(await orgAuditCount(w, o, "staff.removed")).toBe(1);
    expect(await orgAuditCount(w, o, "staff.role_removed")).toBe(0);
    expect(orgActivitySentence((await orgActivityItems(sw.admin, o))[0] as never)).toBe(
      "You removed Tom Becker from staff (was treasurer)",
    );
    expect(await removalKinds(sw.tom.actor)).toEqual(["staff_removed"]);
    expect((await noticeOf(sw.tom.actor, "staff_removed"))?.params).toMatchObject({
      roleLabel: "Treasurer",
      orgName: sw.org.orgName,
    });
  });

  it("push: the body is a constant with no name, org or role, under staff_notices", async () => {
    const sw = await officeWorld(w, "or-push");
    const o = sw.org.orgId;
    const t = sw.priya.actor;
    await t.put(`/v1/push-registrations/${t.installationId}`, {
      expoPushToken: t.pushToken,
      platform: "ios",
    });
    const c = await t.post("/v1/consent", {
      installationId: t.installationId,
      channel: "push",
      purpose: "staff_notices",
      granted: true,
      consentWordingVersion: STAFF_PUSH_CONSENT_WORDING_VERSION,
    });
    expect(c.status, JSON.stringify(c.body)).toBe(204);
    await w.runDispatcher();
    w.push.clear();
    expect(
      (
        await sw.admin.post(asRoleUrl(o, sw.priya.registrarMembershipId), {
          expectedAssignmentIds: [],
        })
      ).status,
    ).toBe(204);
    await w.runDispatcher();
    expect(w.push.messages.filter((m) => m.to === t.pushToken).map((m) => m.body)).toEqual([
      ROLE_REMOVED_PUSH,
    ]);
    for (const secret of ["Registrar", "registrar", sw.org.orgName, sw.admin.firstName, "Priya"])
      expect(JSON.stringify(w.push.messages)).not.toContain(secret);
    // staff_removed uses its own constant, which is the same sentence
    expect(STAFF_PUSH_BODIES.staff_removed).toBe(ROLE_REMOVED_PUSH);
  });

  it("[FR-014] 409 edit_conflict with who and when when the assignments changed; 410 for a repeat, an unknown or another org's membership; 409 not_eligible_target for an admin", async () => {
    const sw = await officeWorld(w, "or-as4");
    const o = sw.org.orgId;
    const marcus = await w.signIn("or-as4-marcus", {
      profile: { firstName: "Marcus", lastName: "Reyes", phone: "+15125550252" },
    });
    await addCoAdminWithMfa(sw.admin, o, marcus);
    // Marcus puts Priya on a second team meanwhile: Dana's confirmation named one team
    await assignStaff(
      marcus,
      o,
      sw.seasonId,
      sw.team["5th Gold"] as string,
      sw.priya.actor.userId,
      "assistant",
    );
    const before = await orgAuditCount(w, o);
    const stale = await sw.admin.post(asRoleUrl(o, sw.priya.coachMembershipId), {
      expectedAssignmentIds: [sw.priya.assignmentId],
    });
    expectError(stale, 409, "edit_conflict");
    expect(conflictBody(stale.body)?.changedBy).toMatchObject({
      name: personName(marcus),
      isMe: false,
    });
    expect(typeof conflictBody(stale.body)?.changedAt).toBe("string");
    expect(await orgAuditCount(w, o)).toBe(before);
    expectError(
      await sw.admin.post(asRoleUrl(o, sw.priya.coachMembershipId), {
        expectedAssignmentIds: [randomUUID()],
      }),
      409,
      "edit_conflict",
    );
    // an admin membership: Remove admin governs it
    const adminMembership = (await staffPageOf(sw.admin, o)).people
      .find((p) => p.adultId === marcus.userId)
      ?.memberships.find((x) => x.roleKey === "org_admin")?.membershipId as string;
    expectError(
      await sw.admin.post(asRoleUrl(o, adminMembership), { expectedAssignmentIds: [] }),
      409,
      "not_eligible_target",
    );
    // 410: unknown, another org's, and a repeat
    expectError(
      await sw.admin.post(asRoleUrl(o, randomUUID()), { expectedAssignmentIds: [] }),
      410,
      "gone",
    );
    const other = await officeWorld(w, "or-as4-o");
    expectError(
      await sw.admin.post(asRoleUrl(o, other.tom.membershipId), { expectedAssignmentIds: [] }),
      410,
      "gone",
    );
    expect(
      (await sw.admin.post(asRoleUrl(o, sw.tom.membershipId), { expectedAssignmentIds: [] }))
        .status,
    ).toBe(204);
    const entries = await orgAuditCount(w, o);
    expectError(
      await sw.admin.post(asRoleUrl(o, sw.tom.membershipId), { expectedAssignmentIds: [] }),
      410,
      "gone",
    );
    expect(await orgAuditCount(w, o), "a repeat writes no second entry").toBe(entries);
  }, 30_000); // builds its own office world; timed out at 15 s in two full runs (024, 025) and passes alone
});

describe("[US4-4, FR-013, R5] Remove from staff", () => {
  it("ends every non-admin role and the team in one change: 204, ONE entry, ONE activity line, ONE notice; access ends on every session", async () => {
    const sw = await officeWorld(w, "or-fs1");
    const o = sw.org.orgId;
    const priyaMfa = await enrollMfa(sw.priya.actor);
    const phone2 = await w.secondSession(sw.priya.actor);
    expect((await passMfaCheck(phone2, priyaMfa)).status).toBe(200);
    const ids = await priyaIds(sw);
    expect(ids.membershipIds).toHaveLength(2);
    const before = await orgAuditCount(w, o);
    const res = await sw.admin.post(fromStaffUrl(o, sw.priya.actor.userId), {
      expectedMembershipIds: ids.membershipIds,
      expectedAssignmentIds: ids.assignmentIds,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(204);
    expect(await orgAuditCount(w, o)).toBe(before + 1);
    expect(await orgAuditCount(w, o, "staff.removed")).toBe(1);
    expect(await orgAuditCount(w, o, "staff.role_removed")).toBe(0);
    expect(orgActivitySentence((await orgActivityItems(sw.admin, o))[0] as never)).toBe(
      `You removed Priya Natarajan from staff (was registrar, and coach of ${K2N})`,
    );
    for (const phone of [sw.priya.actor, phone2]) {
      expectError(await phone.get(`/v1/admin/orgs/${o}/seasons/${sw.seasonId}`), 404, "not_found");
      expectError(await phone.get(`/v1/teams/${sw.team[K2N]}`), 404, "not_found");
      expect((await phone.get<{ admin: unknown; teams: unknown }>("/v1/me")).body).toMatchObject({
        admin: { orgCount: 0, leagueCount: 0, receivesUpdates: false },
        teams: { count: 0, memberOrgCount: 0 },
      });
    }
    expect(await removalKinds(sw.priya.actor)).toEqual(["staff_removed"]);
    const n = await noticeOf(sw.priya.actor, "staff_removed");
    expect(n?.params).toMatchObject({ actorName: fullName(sw.admin), orgName: sw.org.orgName });
    expect(n?.params.roleLabel ?? null).toBeNull();
    expect((await staffPageOf(sw.admin, o)).people.map((p) => p.adultId)).not.toContain(
      sw.priya.actor.userId,
    );
    // the K–2nd Navy has no coach again
    expectError(
      await sw.admin.get(`/v1/admin/orgs/${o}/people/${sw.priya.actor.userId}`),
      410,
      "gone",
    );
  });

  it("with one non-admin role it is 006's behaviour through the new route; an admin who is also staff stays an admin", async () => {
    const sw = await officeWorld(w, "or-fs2");
    const o = sw.org.orgId;
    const tomIds = (await memberOf(sw.admin, o, sw.tom.actor.userId)).memberships.map(
      (m) => m.membershipId,
    );
    expect(
      (
        await sw.admin.post(fromStaffUrl(o, sw.tom.actor.userId), {
          expectedMembershipIds: tomIds,
          expectedAssignmentIds: [],
        })
      ).status,
    ).toBe(204);
    expect(orgActivitySentence((await orgActivityItems(sw.admin, o))[0] as never)).toBe(
      "You removed Tom Becker from staff (was treasurer)",
    );
    // Marcus: admin, registrar and coach
    const marcus = await w.signIn("or-fs2-marcus", {
      profile: { firstName: "Marcus", lastName: "Reyes", phone: "+15125550253" },
    });
    await addCoAdminWithMfa(sw.admin, o, marcus);
    await addOfficeRole(sw, marcus, "registrar");
    await addCoachRole(sw, marcus, sw.team["6th Navy"] as string, "head");
    const m = await memberOf(sw.admin, o, marcus.userId);
    const nonAdmin = m.memberships.filter((x) => x.roleKey !== "org_admin");
    expect(nonAdmin.map((x) => x.roleKey).sort()).toEqual(["coach", "registrar"]);
    const res = await sw.admin.post(fromStaffUrl(o, marcus.userId), {
      expectedMembershipIds: nonAdmin.map((x) => x.membershipId),
      expectedAssignmentIds: m.seasons.flatMap((s) => s.assignments.map((a) => a.assignmentId)),
    });
    expect(res.status, JSON.stringify(res.body)).toBe(204);
    expect((await memberOf(sw.admin, o, marcus.userId)).memberships.map((x) => x.roleKey)).toEqual([
      "org_admin",
    ]);
    expect((await marcus.get<{ admin: unknown }>("/v1/me")).body.admin).toMatchObject({
      orgCount: 1,
      leagueCount: 0,
      receivesUpdates: true,
    });
    expect((await marcus.get(`/v1/admin/orgs/${o}`)).status).toBe(200);
    // naming the admin membership as the thing to end finds nothing to end
    const adminMembership = m.memberships.find((x) => x.roleKey === "org_admin")
      ?.membershipId as string;
    expectError(
      await sw.admin.post(fromStaffUrl(o, marcus.userId), {
        expectedMembershipIds: [adminMembership],
        expectedAssignmentIds: [],
      }),
      410,
      "gone",
    );
  });

  it("[FR-014] a changed role set or team set is 409 edit_conflict with changedBy and changedAt and nothing changes; the refreshed lists work", async () => {
    const sw = await officeWorld(w, "or-fs3");
    const o = sw.org.orgId;
    const marcus = await w.signIn("or-fs3-marcus", {
      profile: { firstName: "Marcus", lastName: "Reyes", phone: "+15125550254" },
    });
    await addCoAdminWithMfa(sw.admin, o, marcus);
    const seen = await priyaIds(sw);
    // changed roles: Marcus makes Priya a treasurer too
    await addOfficeRole({ org: sw.org, admin: marcus }, sw.priya.actor, "treasurer");
    const before = await orgAuditCount(w, o);
    const url = fromStaffUrl(o, sw.priya.actor.userId);
    const stale = await sw.admin.post(url, {
      expectedMembershipIds: seen.membershipIds,
      expectedAssignmentIds: seen.assignmentIds,
    });
    expectError(stale, 409, "edit_conflict");
    expect(conflictBody(stale.body)?.changedBy).toMatchObject({
      name: fullName(sw.priya.actor), // Priya accepted the treasurer role herself (025)
      isMe: false,
    });
    expect(typeof conflictBody(stale.body)?.changedAt).toBe("string");
    expect(await orgAuditCount(w, o)).toBe(before);
    // changed teams: the role list is current, the assignment list is not
    const fresh = await priyaIds(sw);
    await assignStaff(
      marcus,
      o,
      sw.seasonId,
      sw.team["5th Gold"] as string,
      sw.priya.actor.userId,
      "assistant",
    );
    // Marcus's assignment writes its own entry; the refused removal must write none.
    const beforeTeams = await orgAuditCount(w, o);
    expectError(
      await sw.admin.post(url, {
        expectedMembershipIds: fresh.membershipIds,
        expectedAssignmentIds: fresh.assignmentIds,
      }),
      409,
      "edit_conflict",
    );
    expect(await orgAuditCount(w, o)).toBe(beforeTeams);
    const now = await priyaIds(sw);
    expect(now.membershipIds).toHaveLength(3);
    expect(
      (
        await sw.admin.post(url, {
          expectedMembershipIds: now.membershipIds,
          expectedAssignmentIds: now.assignmentIds,
        })
      ).status,
    ).toBe(204);
    expect(await orgAuditCount(w, o, "staff.removed")).toBe(1);
  });

  it("[FR-014, R6] a repeat is 410 gone and writes no second entry; an unknown adult is 410; request limits: 1 to 20 membership ids, at most 200 assignment ids", async () => {
    const sw = await officeWorld(w, "or-fs4");
    const o = sw.org.orgId;
    const ids = await priyaIds(sw);
    const url = fromStaffUrl(o, sw.priya.actor.userId);
    const body = {
      expectedMembershipIds: ids.membershipIds,
      expectedAssignmentIds: ids.assignmentIds,
    };
    expect((await sw.admin.post(url, body)).status).toBe(204);
    const n = await orgAuditCount(w, o);
    expectError(await sw.admin.post(url, body), 410, "gone");
    expect(await orgAuditCount(w, o)).toBe(n);
    expectError(await sw.admin.post(fromStaffUrl(o, randomUUID()), body), 410, "gone");
    const bad = async (b: unknown) =>
      (await sw.admin.post(fromStaffUrl(o, sw.tom.actor.userId), b)).status;
    expect(await bad({ expectedMembershipIds: [], expectedAssignmentIds: [] })).toBe(422);
    expect(
      await bad({
        expectedMembershipIds: Array.from({ length: 21 }, () => randomUUID()),
        expectedAssignmentIds: [],
      }),
    ).toBe(422);
    expect(
      await bad({
        expectedMembershipIds: [randomUUID()],
        expectedAssignmentIds: Array.from({ length: 201 }, () => randomUUID()),
      }),
    ).toBe(422);
    expect(await bad({ expectedMembershipIds: ["not-a-uuid"], expectedAssignmentIds: [] })).toBe(
      422,
    );
  });

  it("[FR-004, 002] only an admin with a fresh check; another org's admin and an office role are 404, a stale check 403", async () => {
    const sw = await officeWorld(w, "or-fs5");
    const o = sw.org.orgId;
    const other = await officeWorld(w, "or-fs5-o");
    const ids = await priyaIds(sw);
    const body = {
      expectedMembershipIds: ids.membershipIds,
      expectedAssignmentIds: ids.assignmentIds,
    };
    expectError(
      await other.admin.post(fromStaffUrl(o, sw.priya.actor.userId), body),
      404,
      "not_found",
    );
    expectError(
      await sw.tom.actor.post(fromStaffUrl(o, sw.priya.actor.userId), body),
      404,
      "not_found",
    );
    expectError(
      await sw.priya.actor.post(fromStaffUrl(o, sw.priya.actor.userId), body),
      404,
      "not_found",
    );
    const w2 = await w.secondSession(sw.admin);
    expectError(await w2.post(fromStaffUrl(o, sw.priya.actor.userId), body), 403, "mfa_required");
    expect((await memberOf(sw.admin, o, sw.priya.actor.userId)).memberships).toHaveLength(2);
  });
});

describe("[Q1] reset a treasurer's second step from the staff member page", () => {
  it("POST …/admins/:membershipId/reset-mfa on Tom's treasurer membership: 204, the factor is gone, the card says not set up, the page no longer offers reset", async () => {
    const sw = await officeWorld(w, "or-reset");
    const o = sw.org.orgId;
    expect(await gotrueFactorCount(w, sw.tom.actor.userId)).toBe(1);
    const res = await sw.admin.post(`/v1/admin/orgs/${o}/admins/${sw.tom.membershipId}/reset-mfa`);
    expect(res.status, JSON.stringify(res.body)).toBe(204);
    expect(await gotrueFactorCount(w, sw.tom.actor.userId)).toBe(0);
    const m = await memberOf(sw.admin, o, sw.tom.actor.userId);
    expect(m.memberships[0]?.secondStep).toBe("not_set_up");
    expect(m.can.resetSecondStep).toBe(false);
    // his old check no longer opens season setup
    // 002 signs him out on every phone: the old session is 401, a new session has no check (403)
    expectError(
      await sw.tom.actor.get(`/v1/admin/orgs/${o}/seasons/${sw.seasonId}`),
      401,
      "unauthenticated",
    );
    const tomAgain = await w.secondSession(sw.tom.actor);
    expectError(
      await tomAgain.get(`/v1/admin/orgs/${o}/seasons/${sw.seasonId}`),
      403,
      "mfa_required",
    );
    // an office role cannot reset anyone's
    const rita = await officeUser(w, sw, "registrar", "or-reset-r", {
      firstName: "Rita",
      lastName: "Soto",
    });
    await enrollMfa(rita.actor);
    expectError(
      await rita.actor.post(
        `/v1/admin/orgs/${o}/admins/${sw.priya.registrarMembershipId}/reset-mfa`,
      ),
      404,
      "not_found",
    );
  });
});

describe("[SC-005, R2] concurrent removals: one entry each, no deadlock", () => {
  it("two admins removing a person's two roles at once (4 rounds): exactly one staff.role_removed and one staff.removed per person", async () => {
    const sw = await officeWorld(w, "or-race");
    const o = sw.org.orgId;
    const marcus = await w.signIn("or-race-marcus", {
      profile: { firstName: "Marcus", lastName: "Reyes", phone: "+15125550255" },
    });
    await addCoAdminWithMfa(sw.admin, o, marcus);
    // 4 rounds, inviting admin alternates: invite creation is capped at 20 per actor per day
    for (let round = 0; round < 4; round++) {
      const inv = { org: sw.org, admin: round % 2 === 0 ? sw.admin : marcus };
      const p = await w.signIn(`or-race-p${round}`, {
        profile: {
          firstName: `Pia${round}`,
          lastName: "Race",
          phone: `+1512555${String(3000 + round)}`,
        },
      });
      const reg = await addOfficeRole(inv, p, "registrar");
      await addCoachRole(inv, p, sw.team[K2N] as string, "assistant");
      const m = await memberOf(sw.admin, o, p.userId);
      const coach = m.memberships.find((x) => x.roleKey === "coach")?.membershipId as string;
      const assignment = m.seasons.flatMap((s) => s.assignments.map((a) => a.assignmentId));
      const roleRemovedBefore = await orgAuditCount(w, o, "staff.role_removed");
      const removedBefore = await orgAuditCount(w, o, "staff.removed");
      const [a, b] = await Promise.all([
        sw.admin.post(asRoleUrl(o, reg.membershipId), { expectedAssignmentIds: [] }),
        marcus.post(asRoleUrl(o, coach), { expectedAssignmentIds: assignment }),
      ]);
      expect([a.status, b.status], `round ${round}: ${JSON.stringify([a.body, b.body])}`).toEqual([
        204, 204,
      ]);
      expect(await orgAuditCount(w, o, "staff.role_removed"), `round ${round}`).toBe(
        roleRemovedBefore + 1,
      );
      expect(await orgAuditCount(w, o, "staff.removed"), `round ${round}`).toBe(removedBefore + 1);
      expect((await removalKinds(p)).sort(), `round ${round} notices`).toEqual([
        "staff_removed",
        "staff_role_removed",
      ]);
    }
  }, 180_000);

  it("Remove as against Remove from staff on one person: one wins, the other is 409 or 410, and exactly one entry is written", async () => {
    const sw = await officeWorld(w, "or-race2");
    const o = sw.org.orgId;
    const marcus = await w.signIn("or-race2-marcus", {
      profile: { firstName: "Marcus", lastName: "Reyes", phone: "+15125550256" },
    });
    await addCoAdminWithMfa(sw.admin, o, marcus);
    // 4 rounds, inviting admin alternates: invite creation is capped at 20 per actor per day
    for (let round = 0; round < 4; round++) {
      const inv = { org: sw.org, admin: round % 2 === 0 ? sw.admin : marcus };
      const p = await w.signIn(`or-race2-p${round}`, {
        profile: {
          firstName: `Pam${round}`,
          lastName: "Race",
          phone: `+1512555${String(4000 + round)}`,
        },
      });
      const reg = await addOfficeRole(inv, p, "registrar");
      await addCoachRole(inv, p, sw.team[K2N] as string, "assistant");
      const m = await memberOf(sw.admin, o, p.userId);
      const ids = m.memberships.map((x) => x.membershipId);
      const assignment = m.seasons.flatMap((s) => s.assignments.map((a) => a.assignmentId));
      const before =
        (await orgAuditCount(w, o, "staff.role_removed")) +
        (await orgAuditCount(w, o, "staff.removed"));
      const [a, b] = await Promise.all([
        sw.admin.post(asRoleUrl(o, reg.membershipId), { expectedAssignmentIds: [] }),
        marcus.post(fromStaffUrl(o, p.userId), {
          expectedMembershipIds: ids,
          expectedAssignmentIds: assignment,
        }),
      ]);
      const statuses = [a.status, b.status].sort();
      expect(
        [
          [204, 409],
          [204, 410],
        ],
        `round ${round}: ${statuses} ${JSON.stringify([a.body, b.body])}`,
      ).toContainEqual(statuses);
      const added =
        (await orgAuditCount(w, o, "staff.role_removed")) +
        (await orgAuditCount(w, o, "staff.removed")) -
        before;
      // Remove as first: Remove from staff then sees fewer roles than it was shown (409). Remove from staff first: Remove as finds its role gone (410).
      expect(statuses, `round ${round}`).not.toEqual([204, 204]);
      expect(added, `round ${round}: one winner, one entry`).toBe(1);
    }
  }, 180_000);

  it("two admins removing the same role: one 204, one 410, one entry", async () => {
    const sw = await officeWorld(w, "or-race3");
    const o = sw.org.orgId;
    const marcus = await w.signIn("or-race3-marcus", {
      profile: { firstName: "Marcus", lastName: "Reyes", phone: "+15125550257" },
    });
    await addCoAdminWithMfa(sw.admin, o, marcus);
    const [a, b] = await Promise.all([
      sw.admin.post(asRoleUrl(o, sw.tom.membershipId), { expectedAssignmentIds: [] }),
      marcus.post(asRoleUrl(o, sw.tom.membershipId), { expectedAssignmentIds: [] }),
    ]);
    expect([a.status, b.status].sort()).toEqual([204, 410]);
    expect(await orgAuditCount(w, o, "staff.removed")).toBe(1);
  });
});

describe("[T057, FR-014] an assignment in an archived season is not in the page's lists", () => {
  const archiveSeason = async (sw: OfficeWorld) => {
    const base = `/v1/admin/orgs/${sw.org.orgId}/seasons/${sw.seasonId}`;
    const cur = (await sw.admin.get<{ version: number }>(base)).body.version;
    expect((await sw.admin.post(`${base}/archive`, { expectedVersion: cur })).status).toBe(200);
  };
  const assignmentStatus = async (id: string) =>
    (
      await w.sql<{ status: string; ended_reason: string | null }>(
        "select status::text, ended_reason::text from app.team_assignment where id = $1",
        [id],
      )
    )[0];

  it("Remove as (coach): the app sends only the visible ids (none), the call is 204 and the frozen assignment ends", async () => {
    const sw = await officeWorld(w, "or-arch1");
    const o = sw.org.orgId;
    await archiveSeason(sw);
    const m = await memberOf(sw.admin, o, sw.priya.actor.userId);
    expect(m.seasons.flatMap((x) => x.assignments)).toEqual([]);
    const res = await sw.admin.post(asRoleUrl(o, sw.priya.coachMembershipId), {
      expectedAssignmentIds: [],
    });
    expect(res.status, JSON.stringify(res.body)).toBe(204);
    expect(await assignmentStatus(sw.priya.assignmentId)).toEqual({
      status: "ended",
      ended_reason: "left_staff",
    });
    expect(await orgAuditCount(w, o, "staff.role_removed")).toBe(1);
  });

  it("Remove from staff: the visible ids (both memberships, no assignments) give 204, one entry, and the frozen assignment ends", async () => {
    const sw = await officeWorld(w, "or-arch2");
    const o = sw.org.orgId;
    await archiveSeason(sw);
    const ids = await priyaIds(sw);
    expect(ids.assignmentIds).toEqual([]);
    const res = await sw.admin.post(fromStaffUrl(o, sw.priya.actor.userId), {
      expectedMembershipIds: ids.membershipIds,
      expectedAssignmentIds: ids.assignmentIds,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(204);
    expect(await assignmentStatus(sw.priya.assignmentId)).toEqual({
      status: "ended",
      ended_reason: "left_staff",
    });
    expect(await orgAuditCount(w, o, "staff.removed")).toBe(1);
  });
});

describe("[T060, FR-014] who changed it comes only from staff changes", () => {
  it("an MFA event after the page loaded does not become changedBy: it names the admin who changed the roles", async () => {
    const sw = await officeWorld(w, "or-who");
    const o = sw.org.orgId;
    const marcus = await w.signIn("or-who-marcus", {
      profile: { firstName: "Marcus", lastName: "Reyes", phone: "+15125550258" },
    });
    await addCoAdminWithMfa(sw.admin, o, marcus);
    const seen = await priyaIds(sw);
    // Marcus changes Priya's teams; later she sets up her second step and Dana resets it (newer entries about Priya)
    await assignStaff(
      marcus,
      o,
      sw.seasonId,
      sw.team["5th Gold"] as string,
      sw.priya.actor.userId,
      "assistant",
    );
    await enrollMfa(sw.priya.actor);
    expect(
      (
        await sw.admin.post(
          `/v1/admin/orgs/${o}/admins/${sw.priya.registrarMembershipId}/reset-mfa`,
        )
      ).status,
    ).toBe(204);
    const stale = await sw.admin.post(fromStaffUrl(o, sw.priya.actor.userId), {
      expectedMembershipIds: seen.membershipIds,
      expectedAssignmentIds: seen.assignmentIds,
    });
    expectError(stale, 409, "edit_conflict");
    expect(conflictBody(stale.body)?.changedBy).toMatchObject({
      name: fullName(marcus),
      isMe: false,
    });
    // the Remove as route answers the same way
    const stale2 = await sw.admin.post(asRoleUrl(o, sw.priya.coachMembershipId), {
      expectedAssignmentIds: seen.assignmentIds,
    });
    expectError(stale2, 409, "edit_conflict");
    expect(conflictBody(stale2.body)?.changedBy).toMatchObject({ name: fullName(marcus) });
  });
});

describe("[T059, FR-016] a second step reset from another club is masked in this club's activity", () => {
  it("Dana of Mustangs resets Tom: Chargers shows 'An admin of another organization', Mustangs shows her name", async () => {
    const chargers = await officeWorld(w, "or-xorg-a");
    const mustangs = await staffWorld(w, "or-xorg-b");
    expect(await gotrueFactorCount(w, chargers.tom.actor.userId)).toBe(1);
    // Tom is treasurer of both clubs: one factor serves both (002's model)
    const tomThere = await addOfficeRole(mustangs, chargers.tom.actor, "treasurer");
    const res = await mustangs.admin.post(
      `/v1/admin/orgs/${mustangs.org.orgId}/admins/${tomThere.membershipId}/reset-mfa`,
    );
    expect(res.status, JSON.stringify(res.body)).toBe(204);

    const here = (await orgActivityItems(chargers.admin, chargers.org.orgId)).find(
      (i) => i.action === "admin.mfa_reset",
    );
    expect(here?.actor).toEqual({ kind: "elsewhere" });
    expect(JSON.stringify(here)).not.toContain(mustangs.admin.firstName);
    const lineHere = orgActivitySentence(here as never);
    expect(lineHere).toMatch(/^An admin of another organization reset/);
    expect(lineHere).toContain("Tom Becker");

    const there = (await orgActivityItems(mustangs.admin, mustangs.org.orgId)).find(
      (i) => i.action === "admin.mfa_reset",
    );
    expect(there?.actor).toMatchObject({ kind: "adult", isMe: true });
    // other actions keep names: Dana's own confirmation in Mustangs is named, and a former member would be too
    const confirmed = (await orgActivityItems(chargers.admin, chargers.org.orgId)).find(
      (i) => i.action === "admin_invite.confirmed",
    );
    expect(confirmed?.actor).toMatchObject({ kind: "adult" });
  });
});
