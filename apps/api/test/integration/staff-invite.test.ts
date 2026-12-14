// areas: staff, admin
/**
 * [US1, FR-013, FR-014, FR-011, FR-012, FR-022] Inviting staff: create (201) and replay (200), the share message,
 * lookup/accept/confirm, the head slot, an archived team, already on the team, limits, retired roles. Tests-first:
 * migrations 36-46 and routes/staff.ts do not exist yet. Contract: contracts/api.md "Invites" and "Errors".
 * World: the spec's Fall 2027 (staffWorld), Dana's role played by the MFA-checked admin.
 */
import { randomUUID } from "node:crypto";
import {
  AdminAcceptance,
  AdminInviteCreateResponse,
  AdminInviteLookupResponse,
  AdminReshareResponse,
  OrgDetail,
  RolesResponse,
} from "@sm/contracts";
import { orgActivitySentence } from "@sm/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor, World } from "./_harness.js";
import {
  acceptAs,
  assignStaff,
  coachUser,
  defineTestRole,
  expectError,
  inviteCoach,
  orgActivityItems,
  orgAuditCount,
  parsed,
  staffPageOf,
  staffWorld,
  teamStaffOf,
  tokenFromAdminInviteUrl,
} from "./_util.js";
import { createWorld } from "./setup.js";

let w: World;
beforeAll(async () => {
  // The 100-invite case sends many requests as one adult; keep the limiter in play but out of the way.
  // Invite create is 20 a day: move the clock a day per limiter check.
  const DAY_MS = 24 * 60 * 60 * 1000;
  let t = Date.now();
  w = await createWorld({ limiterNow: () => (t += DAY_MS) });
});
afterAll(async () => {
  await w.close();
});

const lookup = async (a: Actor, token: string) =>
  parsed(await a.post("/v1/admin-invites/lookup", { token }), 200, AdminInviteLookupResponse);
const T34W = "3rd–4th White";
const T34N = "3rd–4th Navy";
const T34G = "3rd–4th Gold";

describe("[US1-1] GET /v1/roles: step 1 reads role definitions, not the app", () => {
  it("lists Admin and Coach with the labels and descriptions of board I2, ordered by sortOrder", async () => {
    const { admin } = await staffWorld(w, "si-roles");
    const { roles } = parsed(await admin.get("/v1/roles"), 200, RolesResponse);
    const adminRole = roles.find((r) => r.key === "org_admin");
    const coach = roles.find((r) => r.key === "coach");
    expect(adminRole).toMatchObject({
      label: "Admin",
      pluralLabel: "Admins",
      description: "Everything: seasons, teams, people and settings. Needs the Face ID step.",
      needsMfa: true,
      scope: "org",
      invitable: true,
      isAdmin: true,
      positions: null,
      retired: false,
    });
    expect(adminRole?.permissions).toEqual([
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
    expect(coach).toMatchObject({
      label: "Coach",
      pluralLabel: "Coaches",
      description:
        "Sees only the teams they coach, each player's name, grade and age, and the team's schedule. Head coaches also set practices. Play counts come later.",
      needsMfa: false,
      scope: "team",
      invitable: true,
      isAdmin: false,
      positions: { head: "Head coach", assistant: "Assistant" },
      retired: false,
      permissions: [
        "own_teams.read",
        "own_team_rosters.read",
        "own_team_schedules.read",
        "own_team_chat.participate",
      ],
    });
    const order = roles.map((r) => r.sortOrder);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(roles.findIndex((r) => r.key === "org_admin")).toBeLessThan(
      roles.findIndex((r) => r.key === "coach"),
    );
  });

  it("is open to any signed-in adult with a profile (no org gate)", async () => {
    const olga = await w.signIn("si-roles-outsider");
    expect((await olga.get("/v1/roles")).status).toBe(200);
  });
});

describe("[US1-5, FR-013, FR-022] create: 201, a replay is 200 with no link, then Share again", () => {
  it("creates a head-coach invite: share message without the org name, pending on the team page and the Staff page", async () => {
    const sw = await staffWorld(w, "si-create");
    const team = sw.team[T34W] as string;
    const id = randomUUID();
    const res = await sw.admin.post(`/v1/admin/orgs/${sw.org.orgId}/invites`, {
      id,
      inviteeName: "Ashley Moore",
      contact: { kind: "phone", value: "+15125550142" },
      roleKey: "coach",
      teamId: team,
      position: "head",
    });
    const out = parsed(res, 201, AdminInviteCreateResponse);
    expect(out.replayed).toBe(false);
    expect(out.invite).toMatchObject({
      inviteId: id,
      inviteeName: "Ashley Moore",
      status: "pending",
      roleKey: "coach",
      team: { id: team, name: T34W, seasonId: sw.seasonId },
      position: "head",
    });
    // contracts "Share message": other roles read "... to be a coach on <app>", no org name (as 002)
    expect(out.shareMessage).toContain(`${sw.admin.firstName} invited you to be a coach on`);
    expect(out.shareMessage).not.toContain(sw.org.orgName);
    expect(out.shareMessage?.endsWith(out.inviteUrl as string)).toBe(true);
    tokenFromAdminInviteUrl(out.inviteUrl as string);

    const entries = await teamStaffOf(sw.admin, sw.org.orgId, sw.seasonId, team);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      kind: "invite",
      inviteId: id,
      inviteeName: "Ashley Moore",
      roleKey: "coach",
      position: "head",
      status: "pending",
    });
    const page = await staffPageOf(sw.admin, sw.org.orgId);
    expect(page.invites.map((i) => i.inviteId)).toEqual([id]);
    expect(page.invites[0]?.team?.name).toBe(T34W);
    expect(page.people.map((p) => p.adultId)).toEqual([sw.admin.userId]); // nobody has joined yet
    // 002 FR-024: contact values stay on the confirm screen only
    expect(JSON.stringify([page, entries])).not.toContain("+15125550142");
  });

  it("a replay of the same id is 200, replayed, no link or message, and writes nothing more; Share again then gives a new link", async () => {
    const sw = await staffWorld(w, "si-replay");
    const team = sw.team["5th Navy"] as string;
    const id = randomUUID();
    const body = {
      id,
      inviteeName: "Replay Person",
      contact: { kind: "email", value: "replay.person@example.test" },
      roleKey: "coach",
      teamId: team,
      position: "assistant",
    };
    const first = parsed(
      await sw.admin.post(`/v1/admin/orgs/${sw.org.orgId}/invites`, body),
      201,
      AdminInviteCreateResponse,
    );
    const audits = await orgAuditCount(w, sw.org.orgId, "admin_invite.created");
    const again = parsed(
      await sw.admin.post(`/v1/admin/orgs/${sw.org.orgId}/invites`, body),
      200,
      AdminInviteCreateResponse,
    );
    expect(again).toMatchObject({ replayed: true, inviteUrl: null, shareMessage: null });
    expect(again.invite.inviteId).toBe(id);
    expect(await orgAuditCount(w, sw.org.orgId, "admin_invite.created")).toBe(audits);
    expect((await teamStaffOf(sw.admin, sw.org.orgId, sw.seasonId, team)).length).toBe(1);
    const re = parsed(
      await sw.admin.post(`/v1/admin/invites/${id}/reshare`),
      200,
      AdminReshareResponse,
    );
    expect(tokenFromAdminInviteUrl(re.inviteUrl)).not.toBe(
      tokenFromAdminInviteUrl(first.inviteUrl as string),
    );
  });

  it("an id that is another org's invite is not a replay and creates nothing (422)", async () => {
    const a = await staffWorld(w, "si-id-a");
    const b = await staffWorld(w, "si-id-b");
    const inv = await inviteCoach(a.admin, a.org.orgId, a.team["5th Navy"] as string, a.admin);
    const res = await b.admin.post(`/v1/admin/orgs/${b.org.orgId}/invites`, {
      id: inv.inviteId,
      inviteeName: "Id Thief",
      contact: { kind: "email", value: "idthief@example.test" },
      roleKey: "coach",
      teamId: b.team["5th Navy"],
      position: "assistant",
    });
    expectError(res, 422, "validation_failed");
    expect((await staffPageOf(b.admin, b.org.orgId)).invites).toEqual([]);
  });
});

describe("[contracts] create: shape errors are 422, a missing team is 410 with fields.teamId", () => {
  it("coach without a team or a position, an unknown role, an admin invite with a team or position: all 422", async () => {
    const sw = await staffWorld(w, "si-shape");
    const team = sw.team["6th Navy"] as string;
    const base = {
      inviteeName: "Shape Test",
      contact: { kind: "email", value: "shape.test@example.test" },
    };
    const post = (extra: object) =>
      sw.admin.post(`/v1/admin/orgs/${sw.org.orgId}/invites`, { ...base, ...extra });
    expectError(await post({ roleKey: "coach", position: "head" }), 422, "validation_failed");
    expectError(await post({ roleKey: "coach", teamId: team }), 422, "validation_failed");
    expectError(
      await post({ roleKey: "no_such_role", teamId: team, position: "head" }),
      422,
      "validation_failed",
    );
    expectError(await post({ teamId: team }), 422, "validation_failed"); // absent role = admin, an org role
    expectError(await post({ roleKey: "org_admin", position: "head" }), 422, "validation_failed");
  });

  it("an unknown team and another org's team are 410 gone with fields.teamId, and nothing is created", async () => {
    const a = await staffWorld(w, "si-gone-a");
    const b = await staffWorld(w, "si-gone-b");
    for (const teamId of [randomUUID(), b.team["5th Navy"] as string]) {
      const res = await a.admin.post(`/v1/admin/orgs/${a.org.orgId}/invites`, {
        id: randomUUID(),
        inviteeName: "Gone Team",
        contact: { kind: "email", value: "gone.team@example.test" },
        roleKey: "coach",
        teamId,
        position: "assistant",
      });
      expectError(res, 410, "gone");
      expect((res.body as { error: { fields?: unknown } }).error.fields).toEqual({
        teamId: "gone",
      });
    }
    expect((await staffPageOf(a.admin, a.org.orgId)).invites).toEqual([]);
  });
});

describe("[US1-4, FR-011] the head slot and the team limit count pending invites", () => {
  it("a pending head invite blocks a second head invite (409 position_taken); an assistant invite is fine", async () => {
    const sw = await staffWorld(w, "si-head");
    const team = sw.team[T34W] as string;
    const x = await w.signIn("si-head-x");
    await inviteCoach(sw.admin, sw.org.orgId, team, x, { position: "head" });
    expectError(
      await sw.admin.post(`/v1/admin/orgs/${sw.org.orgId}/invites`, {
        id: randomUUID(),
        inviteeName: "Second Head",
        contact: { kind: "email", value: "second.head@example.test" },
        roleKey: "coach",
        teamId: team,
        position: "head",
      }),
      409,
      "position_taken",
    );
    await inviteCoach(sw.admin, sw.org.orgId, team, x, { position: "assistant" });
  });

  it("an active head blocks a head invite too", async () => {
    const sw = await staffWorld(w, "si-head2");
    const team = sw.team[T34N] as string;
    const luis = await coachUser(w, sw.admin, sw, team, "head", "si-luis", {
      firstName: "Luis",
      lastName: "Ortega",
    });
    expectError(
      await sw.admin.post(`/v1/admin/orgs/${sw.org.orgId}/invites`, {
        id: randomUUID(),
        inviteeName: "Another Head",
        contact: { kind: "email", value: "another.head@example.test" },
        roleKey: "coach",
        teamId: team,
        position: "head",
      }),
      409,
      "position_taken",
    );
    const entries = await teamStaffOf(sw.admin, sw.org.orgId, sw.seasonId, team);
    expect(entries[0]).toMatchObject({
      kind: "member",
      adultId: luis.coach.userId,
      position: "head",
      firstName: "Luis",
      lastName: "Ortega",
    });
  });

  it("[FR-011] six in the role on a team, pending invites included: the 7th invite and an assignment are 409 team_staff_limit; revoking one frees a place", async () => {
    const sw = await staffWorld(w, "si-limit");
    const team = sw.team[T34G] as string;
    const x = await w.signIn("si-limit-x");
    await inviteCoach(sw.admin, sw.org.orgId, team, x, { position: "head" });
    for (let i = 0; i < 5; i++)
      await inviteCoach(sw.admin, sw.org.orgId, team, x, {
        position: "assistant",
        name: `Limit ${i}`,
      });
    expectError(
      await sw.admin.post(`/v1/admin/orgs/${sw.org.orgId}/invites`, {
        id: randomUUID(),
        inviteeName: "Seventh",
        contact: { kind: "email", value: "seventh@example.test" },
        roleKey: "coach",
        teamId: team,
        position: "assistant",
      }),
      409,
      "team_staff_limit",
    );
    const other = await coachUser(
      w,
      sw.admin,
      sw,
      sw.team["5th Gold"] as string,
      "head",
      "si-limit-c",
    );
    const assign = () =>
      sw.admin.post(`/v1/admin/orgs/${sw.org.orgId}/seasons/${sw.seasonId}/teams/${team}/staff`, {
        id: randomUUID(),
        adultId: other.coach.userId,
        roleKey: "coach",
        position: "assistant",
      });
    expectError(await assign(), 409, "team_staff_limit");
    const page = await staffPageOf(sw.admin, sw.org.orgId);
    const one = page.invites.find((i) => i.position === "assistant" && i.team?.id === team);
    expect((await sw.admin.post(`/v1/admin/invites/${one?.inviteId}/revoke`)).status).toBe(204);
    await assignStaff(sw.admin, sw.org.orgId, sw.seasonId, team, other.coach.userId, "assistant");
  });
});

describe("[FR-012] 100 staff memberships plus open staff invites; admins are limited separately", () => {
  it("the 101st staff invite is 409 staff_limit; an admin invite still works; the Staff page says so", async () => {
    const sw = await staffWorld(w, "si-100");
    // An org-scoped, non-admin role holding nothing: its invites need no team, so only the staff limit applies.
    // (The plan seeds 100 rows through SQL; the public API reaches the same state without knowing the columns.)
    const roleKey = await defineTestRole(w, {
      scope: "org",
      permissions: [],
      label: "Volunteer",
      pluralLabel: "Volunteers",
    });
    const post = (n: number) =>
      sw.admin.post(`/v1/admin/orgs/${sw.org.orgId}/invites`, {
        id: randomUUID(),
        inviteeName: `Volunteer ${n}`,
        contact: { kind: "email", value: `vol${n}.${randomUUID().slice(0, 8)}@example.test` },
        roleKey,
      });
    for (let n = 0; n < 100; n += 10) {
      const batch = await Promise.all(Array.from({ length: 10 }, (_, i) => post(n + i)));
      for (const r of batch) expect(r.status, JSON.stringify(r.body)).toBe(201);
    }
    expectError(await post(100), 409, "staff_limit");
    const page = await staffPageOf(sw.admin, sw.org.orgId);
    expect(page.limits).toMatchObject({ maxStaffAndInvites: 100, used: 100, maxPerTeam: 6 });
    expect(page.can.invite).toBe(false);
    const adminInvite = await sw.admin.post(`/v1/admin/orgs/${sw.org.orgId}/invites`, {
      inviteeName: "Still Fine",
      contact: { kind: "email", value: "still.fine@example.test" },
    });
    expect(adminInvite.status, JSON.stringify(adminInvite.body)).toBe(201);
  }, 120_000);
});

describe("[US1-6, US1-7, FR-014] lookup, accept, confirm", () => {
  it("lookup shows the inviter, role, team, position and MFA need; accept waits; confirm makes the coach", async () => {
    const sw = await staffWorld(w, "si-flow");
    const team = sw.team[T34W] as string;
    const ashley = await w.signIn("si-flow-ashley", {
      profile: { firstName: "Ashley", lastName: "Moore", phone: "+15125550177" },
    });
    const inv = await inviteCoach(sw.admin, sw.org.orgId, team, ashley, {
      position: "head",
      name: "Ashley Moore",
    });
    expect(await lookup(ashley, inv.token)).toMatchObject({
      state: "valid",
      inviteId: inv.inviteId,
      inviter: { kind: "adult", firstName: sw.admin.firstName },
      orgName: sw.org.orgName,
      leagueName: sw.org.leagueName,
      needsConfirmation: true,
      role: { key: "coach", label: "Coach", needsMfa: false, isAdmin: false },
      team: { name: T34W, seasonName: "Fall 2027", positionLabel: "Head coach" },
    });
    expect(await acceptAs(ashley, inv.token)).toBe("awaiting_confirmation");
    expect(
      (await teamStaffOf(sw.admin, sw.org.orgId, sw.seasonId, team))[0],
      "still an invite until confirmed",
    ).toMatchObject({ kind: "invite", status: "awaiting_confirmation" });

    const acc = parsed(
      await sw.admin.get(`/v1/admin/invites/${inv.inviteId}/acceptance`),
      200,
      AdminAcceptance,
    );
    expect(acc).toMatchObject({
      role: { key: "coach", label: "Coach" },
      team: { id: team, name: T34W, seasonName: "Fall 2027", usable: true },
      position: { key: "head", label: "Head coach", available: true, currentHeadName: null },
    });

    const detail = parsed(
      await sw.admin.post(`/v1/admin/invites/${inv.inviteId}/confirm`),
      200,
      OrgDetail,
    );
    // F4: the Admins card and the open invites are admin roles only
    expect(detail.admins.map((a) => a.adultId)).toEqual([sw.admin.userId]);
    expect(detail.openInvites).toEqual([]);
    const entries = await teamStaffOf(sw.admin, sw.org.orgId, sw.seasonId, team);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      kind: "member",
      adultId: ashley.userId,
      firstName: "Ashley",
      lastName: "Moore",
      roleKey: "coach",
      position: "head",
      version: 1,
    });
    const page = await staffPageOf(sw.admin, sw.org.orgId);
    const person = page.people.find((p) => p.adultId === ashley.userId);
    expect(person?.memberships.map((m) => m.roleKey)).toEqual(["coach"]);
    expect(person?.assignments[0]).toMatchObject({
      teamId: team,
      teamName: T34W,
      position: "head",
    });
    expect(page.invites).toEqual([]);
    const me = (
      await ashley.get<{ teams: { count: number }; admin: { orgCount: number } }>("/v1/me")
    ).body;
    expect(me.teams.count).toBe(1);
    expect(me.admin.orgCount).toBe(0); // a coach has no Admin tab
    const items = await orgActivityItems(sw.admin, sw.org.orgId);
    expect(orgActivitySentence(items[0] as never)).toBe(
      `Ashley Moore joined as head coach of ${T34W} (Fall 2027)`,
    );
    // the world's own first-admin invite (created, accepted_direct) sits below these three
    expect(
      items
        .filter((i) => i.action.startsWith("admin_invite."))
        .map((i) => i.action)
        .slice(0, 3),
    ).toEqual(["admin_invite.confirmed", "admin_invite.accepted", "admin_invite.created"]);
  });

  it("[FR-014] the head slot filled meanwhile: confirm is 409 position_taken, the screen names the head, and {position:'assistant'} confirms as assistant", async () => {
    const sw = await staffWorld(w, "si-taken");
    const team = sw.team[T34N] as string;
    const ashley = await w.signIn("si-taken-ashley");
    const bea = await coachUser(
      w,
      sw.admin,
      sw,
      sw.team["5th Navy"] as string,
      "assistant",
      "si-taken-bea",
      {
        firstName: "Bea",
        lastName: "Hart",
      },
    );
    const inv = await inviteCoach(sw.admin, sw.org.orgId, team, ashley, { position: "head" });
    // Accepting a head invite is itself a status change the one-head trigger checks (data-model 6.5), so accept first.
    // An acceptance past its window no longer holds the slot ("effective status"): moving it out and back around the
    // assignment makes "a head was added meanwhile" reachable through the public API.
    expect(await acceptAs(ashley, inv.token)).toBe("awaiting_confirmation");
    await w.sql(
      "update app.admin_invite set acceptance_expires_at = now() - interval '1 minute' where id = $1",
      [inv.inviteId],
    );
    await assignStaff(sw.admin, sw.org.orgId, sw.seasonId, team, bea.coach.userId, "head");
    await w.sql(
      "update app.admin_invite set acceptance_expires_at = now() + interval '1 day' where id = $1",
      [inv.inviteId],
    );

    const acc = parsed(
      await sw.admin.get(`/v1/admin/invites/${inv.inviteId}/acceptance`),
      200,
      AdminAcceptance,
    );
    expect(acc.position).toMatchObject({
      key: "head",
      available: false,
      currentHeadName: `${bea.coach.firstName} ${bea.coach.lastName}`,
    });
    expectError(
      await sw.admin.post(`/v1/admin/invites/${inv.inviteId}/confirm`),
      409,
      "position_taken",
    );
    expect(
      (await sw.admin.post(`/v1/admin/invites/${inv.inviteId}/confirm`, { position: "assistant" }))
        .status,
    ).toBe(200);
    const after = await teamStaffOf(sw.admin, sw.org.orgId, sw.seasonId, team);
    expect(after.map((e) => (e.kind === "member" ? e.position : "invite"))).toEqual([
      "head",
      "assistant",
    ]);
    expect(after[1]).toMatchObject({ adultId: ashley.userId });
  });

  it("[Edge archived team] confirming an invite to an archived team adds the coach with no team", async () => {
    const sw = await staffWorld(w, "si-archived");
    const team = sw.team[T34W] as string;
    const ashley = await w.signIn("si-arch-ashley", {
      profile: { firstName: "Ashley", lastName: "Moore", phone: "+15125550188" },
    });
    const inv = await inviteCoach(sw.admin, sw.org.orgId, team, ashley, {
      position: "head",
      name: "Ashley Moore",
    });
    expect(
      (
        await sw.admin.post(
          `/v1/admin/orgs/${sw.org.orgId}/seasons/${sw.seasonId}/teams/${team}/archive`,
          { expectedVersion: 1 },
        )
      ).status,
    ).toBe(200);
    expect(await acceptAs(ashley, inv.token)).toBe("awaiting_confirmation");
    const acc = parsed(
      await sw.admin.get(`/v1/admin/invites/${inv.inviteId}/acceptance`),
      200,
      AdminAcceptance,
    );
    expect(acc.team).toMatchObject({ id: team, usable: false });
    expect((await sw.admin.post(`/v1/admin/invites/${inv.inviteId}/confirm`)).status).toBe(200);
    const person = (await staffPageOf(sw.admin, sw.org.orgId)).people.find(
      (p) => p.adultId === ashley.userId,
    );
    expect(person?.memberships.map((m) => m.roleKey)).toEqual(["coach"]);
    expect(person?.assignments).toEqual([]);
    const me = (await ashley.get<{ teams: { count: number; memberOrgCount: number } }>("/v1/me"))
      .body;
    expect(me.teams).toEqual({ count: 0, memberOrgCount: 1 });
    const item = (await orgActivityItems(sw.admin, sw.org.orgId))[0];
    expect(item?.staff?.noTeam).toBe(true);
    expect(orgActivitySentence(item as never)).toBe("Ashley Moore joined as a coach");
  });

  it("[Edge] an existing coach accepting a second invite gets the assignment on their existing membership, not a second membership", async () => {
    const sw = await staffWorld(w, "si-reuse");
    const ray = await coachUser(w, sw.admin, sw, sw.team[T34G] as string, "head", "si-ray", {
      firstName: "Ray",
      lastName: "Dawson",
    });
    const inv = await inviteCoach(
      sw.admin,
      sw.org.orgId,
      sw.team["5th Navy"] as string,
      ray.coach,
      {
        position: "head",
      },
    );
    expect(await acceptAs(ray.coach, inv.token)).toBe("awaiting_confirmation");
    expect((await sw.admin.post(`/v1/admin/invites/${inv.inviteId}/confirm`)).status).toBe(200);
    const person = (await staffPageOf(sw.admin, sw.org.orgId)).people.find(
      (p) => p.adultId === ray.coach.userId,
    );
    expect(person?.memberships.filter((m) => m.roleKey === "coach")).toHaveLength(1);
    expect(person?.memberships[0]?.membershipId).toBe(ray.membershipId);
    expect(person?.assignments.map((a) => a.teamName).sort()).toEqual([T34G, "5th Navy"]);
  });

  it("[Edge] someone already on the team who opens an invite to it: lookup and accept say already_on_team, the invite closes, one entry and one activity line", async () => {
    const sw = await staffWorld(w, "si-already");
    const team = sw.team[T34N] as string;
    const luis = await coachUser(w, sw.admin, sw, team, "head", "si-al-luis", {
      firstName: "Luis",
      lastName: "Ortega",
    });
    const inv = await inviteCoach(sw.admin, sw.org.orgId, team, luis.coach, {
      position: "assistant",
      name: "Ashley Moore",
    });
    // the sentence names who opened the link (Luis), not the name the invite was written for
    expect(await lookup(luis.coach, inv.token)).toEqual({ state: "already_on_team" });
    const res = await luis.coach.post("/v1/admin-invites/accept", { token: inv.token });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toEqual({ state: "already_on_team" });
    expect(await orgAuditCount(w, sw.org.orgId, "admin_invite.closed_already_on_team")).toBe(1);
    expect((await staffPageOf(sw.admin, sw.org.orgId)).invites).toEqual([]);
    const item = (await orgActivityItems(sw.admin, sw.org.orgId))[0];
    expect(item?.action).toBe("admin_invite.closed_already_on_team");
    expect(orgActivitySentence(item as never)).toBe(
      `Luis Ortega opened a coach invite for ${T34N} and was already on the team`,
    );
    expect((await teamStaffOf(sw.admin, sw.org.orgId, sw.seasonId, team)).length).toBe(1);
  });

  it("[US1-8, 002 lifecycle] revoke ends the link, decline is 204, reject makes no coach", async () => {
    const sw = await staffWorld(w, "si-life");
    const team = sw.team["6th Navy"] as string;
    const p1 = await w.signIn("si-life-1");
    const p2 = await w.signIn("si-life-2");
    const p3 = await w.signIn("si-life-3");
    const revoked = await inviteCoach(sw.admin, sw.org.orgId, team, p1);
    expect((await sw.admin.post(`/v1/admin/invites/${revoked.inviteId}/revoke`)).status).toBe(204);
    expect(await lookup(p1, revoked.token)).toEqual({ state: "invalid" });
    const declined = await inviteCoach(sw.admin, sw.org.orgId, team, p2);
    expect((await p2.post("/v1/admin-invites/decline", { token: declined.token })).status).toBe(
      204,
    );
    const rejected = await inviteCoach(sw.admin, sw.org.orgId, team, p3);
    await acceptAs(p3, rejected.token);
    expect((await sw.admin.post(`/v1/admin/invites/${rejected.inviteId}/reject`)).status).toBe(204);
    const page = await staffPageOf(sw.admin, sw.org.orgId);
    expect(page.invites).toEqual([]);
    expect(page.people.map((p) => p.adultId)).toEqual([sw.admin.userId]);
    expect((await p3.get<{ teams: { count: number } }>("/v1/me")).body.teams.count).toBe(0);
    expect(await orgAuditCount(w, sw.org.orgId, "admin_invite.rejected")).toBe(1);
  });
});

describe("[FR-006, US5-3] a retired role", () => {
  it("cannot be invited (409 role_retired); its pending invite cannot be accepted but can be revoked; confirming an accepted one is 409 role_retired, reject still works", async () => {
    const sw = await staffWorld(w, "si-retired");
    const team = sw.team["5th Gold"] as string;
    const roleKey = await defineTestRole(w);
    const a = await w.signIn("si-ret-a");
    const b = await w.signIn("si-ret-b");
    const c = await w.signIn("si-ret-c");
    // a role without positions: the body carries no position
    const send = (who: Actor) =>
      sw.admin.post(`/v1/admin/orgs/${sw.org.orgId}/invites`, {
        id: randomUUID(),
        inviteeName: "Manager Person",
        contact: { kind: "email", value: who.email },
        roleKey,
        teamId: team,
      });
    const pending = parsed(await send(a), 201, AdminInviteCreateResponse);
    const awaiting = parsed(await send(b), 201, AdminInviteCreateResponse);
    await acceptAs(b, tokenFromAdminInviteUrl(awaiting.inviteUrl as string));
    await w.sql("select ops.retire_role($1)", [roleKey]);
    expectError(await send(c), 409, "role_retired");
    expectError(
      await a.post("/v1/admin-invites/accept", {
        token: tokenFromAdminInviteUrl(pending.inviteUrl as string),
      }),
      410,
      "invite_invalid",
    );
    expectError(
      await sw.admin.post(`/v1/admin/invites/${awaiting.invite.inviteId}/confirm`),
      409,
      "role_retired",
    );
    expect(
      (await sw.admin.post(`/v1/admin/invites/${awaiting.invite.inviteId}/reject`)).status,
    ).toBe(204);
    expect(
      (await sw.admin.post(`/v1/admin/invites/${pending.invite.inviteId}/revoke`)).status,
    ).toBe(204);
  });
});

describe("[Edge] deleting a team with a pending coach invite is refused until it is revoked", () => {
  it("409 team_has_staff with staffCount 1; revoke, then delete works", async () => {
    const sw = await staffWorld(w, "si-delete");
    const team = sw.team["K–2nd Gold"] as string;
    const x = await w.signIn("si-del-x");
    const inv = await inviteCoach(sw.admin, sw.org.orgId, team, x);
    const url = `/v1/admin/orgs/${sw.org.orgId}/seasons/${sw.seasonId}/teams/${team}/delete`;
    const res = await sw.admin.post(url, { expectedVersion: 1 });
    expectError(res, 409, "team_has_staff");
    expect((res.body as { error: { staffCount: number } }).error.staffCount).toBe(1);
    expect((await sw.admin.post(`/v1/admin/invites/${inv.inviteId}/revoke`)).status).toBe(204);
    expect((await sw.admin.post(url, { expectedVersion: 1 })).status).toBe(200);
  });
});
