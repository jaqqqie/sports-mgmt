// areas: admin, staff, notices
/**
 * [US1-3..US1-7, FR-006, FR-007, FR-008, FR-009, FR-016, FR-009 gate facts] Invite a registrar or treasurer over HTTP: share text, lookup with the
 * role's description and scope, accept and confirm, who is told (staff notices, push under staff_notices with the new wording version), and the
 * numbers behind the Admin gate and Account (GET /v1/me: admin.receivesUpdates, teams.memberOrgCount).
 * Tests-first (stage 4): migrations 50-54 and the 007 contract fields do not exist yet. New fields are read from raw bodies (see _office.ts).
 * Contract: specs/007-office-staff/contracts/api.md §1, §2, §3; data-model §3.3, §4, §5.
 */
import {
  AdminInviteLookupResponse,
  NoticesResponse,
  STAFF_PUSH_BODIES,
  type StaffInviteRow,
} from "@sm/contracts";
import { orgActivitySentence } from "@sm/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor, World } from "./_harness.js";
import {
  addCoachRole,
  addOfficeRole,
  inviteOffice,
  K2N,
  officeUser,
  REGISTRAR_DESCRIPTION,
  TREASURER_DESCRIPTION,
} from "./_office.js";
import {
  acceptAs,
  addCoAdminWithMfa,
  expectError,
  orgActivityItems,
  orgDetail,
  parsed,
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

const notices = async (a: Actor) =>
  parsed(await a.get("/v1/notices", { query: { limit: 50 } }), 200, NoticesResponse).items;
const kindsOf = async (a: Actor) => (await notices(a)).map((n) => `${n.kind}:${n.audience}`);
const lookup = async (a: Actor, token: string) => {
  const res = await a.post("/v1/admin-invites/lookup", { token });
  parsed(res, 200, AdminInviteLookupResponse);
  return res.body as Record<string, unknown>;
};
type Me = {
  admin: { orgCount: number; leagueCount: number; receivesUpdates: boolean };
  teams: { count: number; memberOrgCount: number };
};
const me = async (a: Actor) => {
  const r = await a.get<Me>("/v1/me");
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return { admin: r.body.admin, teams: r.body.teams };
};

describe("[US1-3, FR-006] Invite a registrar: share text and the Staff page", () => {
  it("the share text names the role and no club; Jordan is pending under the roles regardless of the season", async () => {
    const sw = await staffWorld(w, "oi-share");
    const jordan = await w.signIn("oi-share-jordan", {
      profile: { firstName: "Jordan", lastName: "Ellis", phone: "+15125550241" },
    });
    const inv = await inviteOffice(sw.admin, sw.org.orgId, "registrar", jordan);
    expect(inv.message).toContain(`${sw.admin.firstName} invited you to be a registrar on`);
    expect(inv.message).not.toContain(sw.org.orgName);
    expect(inv.message.endsWith(inv.url)).toBe(true);
    const page = await staffPageOf(sw.admin, sw.org.orgId);
    const row = page.invites.find((i) => i.inviteId === inv.inviteId) as StaffInviteRow;
    expect(row).toMatchObject({
      roleKey: "registrar",
      inviteeName: "Jordan Ellis",
      status: "pending",
      team: null,
      position: null,
    });
    // [FR-010] org-wide: the same row for any season choice
    expect(
      (await staffPageOf(sw.admin, sw.org.orgId, sw.seasonId)).invites.map((i) => i.inviteId),
    ).toContain(inv.inviteId);
    const t = await inviteOffice(sw.admin, sw.org.orgId, "treasurer", jordan, "Tom Becker");
    expect(t.message).toContain("invited you to be a treasurer on");
  });

  it("the invite form sends no team and no position: a team or a position with an org-wide role is refused", async () => {
    const sw = await staffWorld(w, "oi-form");
    const body = (extra: object) => ({
      inviteeName: "Pat Lee",
      contact: { kind: "email", value: "patlee@invite.example.test" },
      roleKey: "registrar",
      ...extra,
    });
    const withTeam = await sw.admin.post(
      `/v1/admin/orgs/${sw.org.orgId}/invites`,
      body({ teamId: sw.team[K2N] }),
    );
    expect(withTeam.status, JSON.stringify(withTeam.body)).toBeGreaterThanOrEqual(400);
    expect(withTeam.status).toBeLessThan(500);
    const withPosition = await sw.admin.post(
      `/v1/admin/orgs/${sw.org.orgId}/invites`,
      body({ position: "head" }),
    );
    expect(withPosition.status, JSON.stringify(withPosition.body)).toBeGreaterThanOrEqual(400);
    expect(withPosition.status).toBeLessThan(500);
  });
});

describe("[US1-4, FR-007] lookup: the role's description and scope", () => {
  it("a registrar invite shows label, description (data), needsMfa, isAdmin false and scope org, with no team", async () => {
    const sw = await staffWorld(w, "oi-look");
    const jordan = await w.signIn("oi-look-jordan");
    const inv = await inviteOffice(sw.admin, sw.org.orgId, "registrar", jordan);
    const out = await lookup(jordan, inv.token);
    expect(out).toMatchObject({
      state: "valid",
      inviteId: inv.inviteId,
      inviter: { kind: "adult", firstName: sw.admin.firstName },
      orgName: sw.org.orgName,
      leagueName: sw.org.leagueName,
      needsConfirmation: true,
      role: {
        key: "registrar",
        label: "Registrar",
        description: REGISTRAR_DESCRIPTION,
        needsMfa: true,
        isAdmin: false,
        scope: "org",
      },
    });
    expect(out.team ?? null).toBeNull();
    const t = await inviteOffice(sw.admin, sw.org.orgId, "treasurer", jordan, "Tom Becker");
    expect((await lookup(jordan, t.token)).role).toMatchObject({
      key: "treasurer",
      label: "Treasurer",
      description: TREASURER_DESCRIPTION,
      needsMfa: true,
      isAdmin: false,
      scope: "org",
    });
  });

  it("the other roles carry description and scope too: a coach is team-scoped, an admin invite is org-scoped and isAdmin", async () => {
    const sw = await staffWorld(w, "oi-look2");
    const coachUserActor = await w.signIn("oi-look2-c");
    const c = await sw.admin.post(`/v1/admin/orgs/${sw.org.orgId}/invites`, {
      inviteeName: "Ashley Moore",
      contact: { kind: "email", value: coachUserActor.email },
      roleKey: "coach",
      teamId: sw.team[K2N],
      position: "assistant",
    });
    expect(c.status, JSON.stringify(c.body)).toBe(201);
    const url = (c.body as { inviteUrl: string }).inviteUrl;
    const token = /#t=([A-Za-z0-9_-]+)$/.exec(url)?.[1] as string;
    const out = await lookup(coachUserActor, token);
    expect((out.role as { scope: string; description: string }).scope).toBe("team");
    expect(typeof (out.role as { description: string }).description).toBe("string");
    expect((out.role as { description: string }).description.length).toBeGreaterThan(0);
  });
});

describe("[US1-5, FR-008, FR-016] confirm: the person is told as staff, the admins as before", () => {
  it("Jordan is confirmed: staff_confirmed (subject), no admin_acceptance_confirmed; params name the role and the second step; no team target", async () => {
    const sw = await staffWorld(w, "oi-conf");
    const marcus = await w.signIn("oi-conf-marcus");
    await addCoAdminWithMfa(sw.admin, sw.org.orgId, marcus);
    const jordan = await w.signIn("oi-conf-jordan", {
      profile: { firstName: "Jordan", lastName: "Ellis", phone: "+15125550242" },
    });
    const { membershipId } = await addOfficeRole(sw, jordan, "registrar");
    expect(membershipId).toBeTruthy();
    // exactly one notice for the whole flow: nothing at accept (as for a coach, 071), then staff_confirmed. Not the admin wording at either step (F3).
    expect(await kindsOf(jordan)).toEqual(["staff_confirmed:subject"]);
    const item = (await notices(jordan))[0];
    expect(item?.params).toMatchObject({
      actorName: `${sw.admin.firstName} ${sw.admin.lastName}`,
      orgName: sw.org.orgName,
      roleLabel: "Registrar",
      needsMfa: true,
    });
    expect(item?.params).not.toHaveProperty("teamName");
    expect(item?.target).toEqual({ type: "none" });
    // the other admin still gets 002's notice (audience admin)
    expect(await kindsOf(marcus)).toContain("admin_acceptance_confirmed:admin");
    // the activity says so, in the role's words
    const line = orgActivitySentence((await orgActivityItems(sw.admin, sw.org.orgId))[0] as never);
    expect(line).toBe("Jordan Ellis joined as registrar");
  });

  it("a rejected registrar invite gives staff_invite_rejected (subject), not the admin kind", async () => {
    const sw = await staffWorld(w, "oi-rej");
    const jordan = await w.signIn("oi-rej-jordan");
    const inv = await inviteOffice(sw.admin, sw.org.orgId, "registrar", jordan);
    expect(await acceptAs(jordan, inv.token)).toBe("awaiting_confirmation");
    const rej = await sw.admin.post(`/v1/admin/invites/${inv.inviteId}/reject`);
    expect(rej.status, JSON.stringify(rej.body)).toBeLessThan(300);
    expect(await kindsOf(jordan)).toEqual(["staff_invite_rejected:subject"]);
    expect((await notices(jordan))[0]?.params).toMatchObject({
      orgName: sw.org.orgName,
      roleLabel: "Registrar",
    });
  });

  it("an admin's own confirmation notice is unchanged (admin_acceptance_confirmed, subject)", async () => {
    const sw = await staffWorld(w, "oi-adm");
    const marcus = await w.signIn("oi-adm-marcus");
    await addCoAdminWithMfa(sw.admin, sw.org.orgId, marcus);
    const kinds = await kindsOf(marcus);
    expect(kinds).toContain("admin_acceptance_confirmed:subject");
    expect(kinds.filter((k) => k.startsWith("staff_"))).toEqual([]);
  });

  it("[FR-016] the push goes under staff_notices: the invite_org wording is accepted and recorded, the push body is the constant, with no name, org or role", async () => {
    const sw = await staffWorld(w, "oi-push");
    const tom = await w.signIn("oi-push-tom", {
      profile: { firstName: "Tom", lastName: "Becker", phone: "+15125550243" },
    });
    const put = await tom.put(`/v1/push-registrations/${tom.installationId}`, {
      expoPushToken: tom.pushToken,
      platform: "ios",
    });
    expect(put.status, JSON.stringify(put.body)).toBe(204);
    const consent = await tom.post("/v1/consent", {
      installationId: tom.installationId,
      channel: "push",
      purpose: "staff_notices",
      granted: true,
      consentWordingVersion: "push.staff_notices.invite_org.v1",
    });
    expect(consent.status, JSON.stringify(consent.body)).toBe(204);
    expect(
      (
        await w.sql<{ granted: boolean; wording_version: string }>(
          "select granted, wording_version from app.consent_event where adult_id = $1 and purpose = 'staff_notices' order by id",
          [tom.userId],
        )
      ).map((r) => r.wording_version),
    ).toEqual(["push.staff_notices.invite_org.v1"]);
    const inv = await inviteOffice(sw.admin, sw.org.orgId, "treasurer", tom, "Tom Becker");
    expect(await acceptAs(tom, inv.token)).toBe("awaiting_confirmation");
    await w.runDispatcher();
    w.push.clear();
    const conf = await sw.admin.post(`/v1/admin/invites/${inv.inviteId}/confirm`);
    expect(conf.status, JSON.stringify(conf.body)).toBe(200);
    await w.runDispatcher();
    const sent = w.push.messages.filter((m) => m.to === tom.pushToken);
    expect(sent.map((m) => m.body)).toEqual([STAFF_PUSH_BODIES.staff_confirmed]);
    const text = JSON.stringify(sent);
    for (const secret of [sw.org.orgName, "Treasurer", "treasurer", sw.admin.firstName, "Tom"])
      expect(text).not.toContain(secret);
  });

  it("[US1-7] an existing registrar who accepts a registrar invite: lookup and accept say already_admin, the invite closes, one entry, and the line says 'already a registrar'", async () => {
    const sw = await staffWorld(w, "oi-dup");
    const priya = await officeUser(w, sw, "registrar", "oi-dup-p", {
      firstName: "Priya",
      lastName: "Natarajan",
    });
    const again = await inviteOffice(
      sw.admin,
      sw.org.orgId,
      "registrar",
      priya.actor,
      "Priya Natarajan",
    );
    expect(await lookup(priya.actor, again.token)).toEqual({
      state: "already_admin",
      role: { key: "registrar", label: "Registrar", isAdmin: false },
    });
    const acc = await priya.actor.post("/v1/admin-invites/accept", { token: again.token });
    expect(acc.status, JSON.stringify(acc.body)).toBe(200);
    expect(acc.body).toEqual({ state: "already_admin" });
    const first = (await orgActivityItems(sw.admin, sw.org.orgId))[0];
    expect(first?.action).toBe("admin_invite.closed_already_admin");
    const line = orgActivitySentence(first as never);
    expect(line).toMatch(/already a registrar/);
    expect(line).not.toMatch(/admin/);
    // still one registrar membership
    const person = (await staffPageOf(sw.admin, sw.org.orgId)).people.find(
      (p) => p.adultId === priya.actor.userId,
    );
    expect(person?.memberships.filter((m) => m.roleKey === "registrar")).toHaveLength(1);
  });

  it("[FR-006, FR-001] office staff count toward the 100 staff-plus-invites limit, not the 10-admin limit", async () => {
    const sw = await staffWorld(w, "oi-limit");
    const before = await staffPageOf(sw.admin, sw.org.orgId);
    const x = await officeUser(w, sw, "treasurer", "oi-limit-t", {
      firstName: "Tom",
      lastName: "Becker",
    });
    const jordan = await w.signIn("oi-limit-j");
    await inviteOffice(sw.admin, sw.org.orgId, "registrar", jordan);
    const after = await staffPageOf(sw.admin, sw.org.orgId);
    // one membership (Tom) + one pending invite (Jordan)
    expect(after.limits.used).toBe(before.limits.used + 2);
    const detail = await orgDetail(sw.admin, sw.org.orgId);
    expect(detail.limits.used).toBe(1); // the admin list: the one admin
    expect(x.actor.userId).toBeTruthy();
  });
});

describe("[FR-009, R7] GET /v1/me: who receives admin updates, and the staff-notices count", () => {
  it("an office-only person: the Admin tab, no admin updates, one org of staff notices, no Teams tab", async () => {
    const sw = await staffWorld(w, "oi-me1");
    const reg = await officeUser(w, sw, "registrar", "oi-me1-r", {
      firstName: "Priya",
      lastName: "Natarajan",
    });
    expect(await me(reg.actor)).toEqual({
      admin: { orgCount: 1, leagueCount: 0, receivesUpdates: false },
      teams: { count: 0, memberOrgCount: 1 },
    });
  });

  it("an admin receives updates; an admin who is also a registrar still does; an admin only has no staff-notices org", async () => {
    const sw = await staffWorld(w, "oi-me2");
    expect(await me(sw.admin)).toEqual({
      admin: { orgCount: 1, leagueCount: 0, receivesUpdates: true },
      teams: { count: 0, memberOrgCount: 0 },
    });
    const marcus = await w.signIn("oi-me2-marcus");
    await addCoAdminWithMfa(sw.admin, sw.org.orgId, marcus);
    await addOfficeRole(sw, marcus, "registrar");
    expect(await me(marcus)).toEqual({
      admin: { orgCount: 1, leagueCount: 0, receivesUpdates: true },
      teams: { count: 0, memberOrgCount: 1 },
    });
  });

  it("memberOrgCount counts orgs, not memberships: registrar and coach in one org is 1; registrar in two orgs is 2; a coach-only person is 1 and receives no admin updates", async () => {
    const a = await staffWorld(w, "oi-me3a");
    const b = await staffWorld(w, "oi-me3b");
    const priya = await w.signIn("oi-me3-priya", {
      profile: { firstName: "Priya", lastName: "Natarajan", phone: "+15125550244" },
    });
    await addOfficeRole(a, priya, "registrar");
    await addCoachRole(a, priya, a.team[K2N] as string, "assistant");
    expect(await me(priya)).toEqual({
      admin: { orgCount: 1, leagueCount: 0, receivesUpdates: false },
      teams: { count: 1, memberOrgCount: 1 },
    });
    await addOfficeRole(b, priya, "registrar");
    expect((await me(priya)).teams.memberOrgCount).toBe(2);
    const coach = await w.signIn("oi-me3-coach");
    await addCoachRole(a, coach, a.team[K2N] as string, "head");
    expect(await me(coach)).toEqual({
      admin: { orgCount: 0, leagueCount: 0, receivesUpdates: false },
      teams: { count: 1, memberOrgCount: 1 },
    });
  });

  it("a signed-in person with no role has no admin orgs, no updates, no staff orgs", async () => {
    const nobody = await w.signIn("oi-me4-nobody");
    expect(await me(nobody)).toEqual({
      admin: { orgCount: 0, leagueCount: 0, receivesUpdates: false },
      teams: { count: 0, memberOrgCount: 0 },
    });
  });

  it("a removed registrar drops back: the Admin area and the staff-notices org go on the next load", async () => {
    const sw = await staffWorld(w, "oi-me5");
    const reg = await officeUser(w, sw, "registrar", "oi-me5-r", {
      firstName: "Priya",
      lastName: "Natarajan",
    });
    const r = await sw.admin.post(
      `/v1/admin/orgs/${sw.org.orgId}/memberships/${reg.membershipId}/remove-from-staff`,
      {
        expectedAssignmentIds: [],
      },
    );
    expect(r.status, JSON.stringify(r.body)).toBe(204);
    expect(await me(reg.actor)).toEqual({
      admin: { orgCount: 0, leagueCount: 0, receivesUpdates: false },
      teams: { count: 0, memberOrgCount: 0 },
    });
    expectError(await reg.actor.get(`/v1/admin/orgs/${sw.org.orgId}`), 404, "not_found");
  });
});
