// areas: staff, notices
/**
 * [FR-025, Q2, D19, Principle VII, ADR 0009] The coach concerned is told in the Activity tab, and by push under the
 * separate `staff_notices` consent. Table-driven over the six kinds: the notice (kind, audience subject, params,
 * read-time target) and the push (constant body per kind from STAFF_PUSH_BODIES, data { v: 1, noticeId }, never a name,
 * org or team). Both wording versions are accepted (D19); a wrong one is 422. Tests-first: migrations 36-46 and
 * routes/staff.ts do not exist yet. Contract: contracts/api.md "Notices, push and consent".
 */
import {
  NoticesResponse,
  PushMessage,
  STAFF_INVITE_PUSH_CONSENT_WORDING_VERSION,
  STAFF_PUSH_BODIES,
  STAFF_PUSH_CONSENT_WORDING_VERSION,
} from "@sm/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor, World } from "./_harness.js";
import {
  acceptAs,
  addCoAdminWithMfa,
  assignStaff,
  expectError,
  inviteCoach,
  parsed,
  registerAdminPhone,
  staffPageOf,
  staffWorld,
  teamStaffOf,
  teamStaffUrl,
} from "./_util.js";
import { createWorld } from "./setup.js";

/** 012: a message's data is a notice's or a chat post's; these tests read notices only. */
function noticeIdOf(m: { data: object }): string | undefined {
  return "noticeId" in m.data ? (m.data.noticeId as string) : undefined;
}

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

type SW = Awaited<ReturnType<typeof staffWorld>>;

/** This phone's registration, then the staff consent (`wording` picks the D19 ask that was answered). */
async function registerStaffPhone(
  a: Actor,
  granted = true,
  wording = STAFF_PUSH_CONSENT_WORDING_VERSION,
) {
  const put = await a.put(`/v1/push-registrations/${a.installationId}`, {
    expoPushToken: a.pushToken,
    platform: "ios",
  });
  expect(put.status, JSON.stringify(put.body)).toBe(204);
  const c = await a.post("/v1/consent", {
    installationId: a.installationId,
    channel: "push",
    purpose: "staff_notices",
    granted,
    consentWordingVersion: wording,
  });
  expect(c.status, JSON.stringify(c.body)).toBe(204);
}

interface Joined {
  coach: Actor;
  assignmentId: string;
  membershipId: string;
  inviteId: string;
}
/** Invite, accept, confirm, with the coach's phone registered first when asked (so the confirmation push is seen). */
async function join(
  sw: SW,
  team: string,
  position: "head" | "assistant",
  first: string,
  last: string,
  phone: false | { wording: string; granted?: boolean } = false,
): Promise<Joined> {
  const coach = await w.signIn(`sn-${first.toLowerCase()}`, {
    profile: {
      firstName: first,
      lastName: last,
      phone: `+1512555${Math.floor(1000 + Math.random() * 9000)}`,
    },
  });
  if (phone)
    await registerStaffPhone(
      coach,
      phone.granted ?? true,
      phone.wording as typeof STAFF_PUSH_CONSENT_WORDING_VERSION,
    );
  const inv = await inviteCoach(sw.admin, sw.org.orgId, team, coach, { position });
  await acceptAs(coach, inv.token);
  await w.runDispatcher();
  w.push.clear();
  const conf = await sw.admin.post(`/v1/admin/invites/${inv.inviteId}/confirm`);
  expect(conf.status, JSON.stringify(conf.body)).toBe(200);
  const entry = (await teamStaffOf(sw.admin, sw.org.orgId, sw.seasonId, team)).find(
    (e) => e.kind === "member" && e.adultId === coach.userId,
  ) as { assignmentId: string };
  const person = (await staffPageOf(sw.admin, sw.org.orgId)).people.find(
    (p) => p.adultId === coach.userId,
  );
  return {
    coach,
    assignmentId: entry.assignmentId,
    membershipId: person?.memberships.find((m) => m.roleKey === "coach")?.membershipId as string,
    inviteId: inv.inviteId,
  };
}

const notices = async (a: Actor) =>
  parsed(await a.get("/v1/notices", { query: { limit: 50 } }), 200, NoticesResponse).items;
const latest = async (a: Actor, kind: string) => (await notices(a)).find((n) => n.kind === kind);
const sentTo = (a: Actor) => w.push.messages.filter((m) => m.to === a.pushToken);
const adminName = (sw: SW) => `${sw.admin.firstName} ${sw.admin.lastName}`;

interface Case {
  name: string;
  kind: keyof typeof STAFF_PUSH_BODIES;
  /** builds the scene, does the event, returns the coach who must be told */
  run: (sw: SW) => Promise<{ coach: Actor; params: object; target: object; pushed?: boolean }>;
}
const WORD = STAFF_PUSH_CONSENT_WORDING_VERSION;
const CASES: Case[] = [
  {
    name: "confirmed (staff_confirmed, with a team)",
    kind: "staff_confirmed",
    run: async (sw) => {
      const team = sw.team[T34W] as string;
      const j = await join(sw, team, "head", "Ashley", "Moore", { wording: WORD });
      return {
        coach: j.coach,
        params: {
          actorName: adminName(sw),
          orgName: sw.org.orgName,
          roleLabel: "Coach",
          teamName: T34W,
          seasonName: "Fall 2027",
          positionLabel: "Head coach",
        },
        target: { type: "my_team", teamId: team },
      };
    },
  },
  {
    name: "added to a team (staff_assigned)",
    kind: "staff_assigned",
    run: async (sw) => {
      const ray = await join(sw, sw.team[T34G] as string, "head", "Ray", "Dawson", {
        wording: WORD,
      });
      await assignStaff(
        sw.admin,
        sw.org.orgId,
        sw.seasonId,
        sw.team["5th Navy"] as string,
        ray.coach.userId,
        "head",
      );
      return {
        coach: ray.coach,
        params: {
          actorName: adminName(sw),
          roleLabel: "Coach",
          teamName: "5th Navy",
          seasonName: "Fall 2027",
          positionLabel: "Head coach",
        },
        target: { type: "my_team", teamId: sw.team["5th Navy"] },
      };
    },
  },
  {
    name: "position changed (staff_position_changed; the demoted head is told too)",
    kind: "staff_position_changed",
    run: async (sw) => {
      const navy = sw.team[T34N] as string;
      const luis = await join(sw, navy, "head", "Luis", "Ortega", { wording: WORD });
      const kendra = await join(sw, navy, "assistant", "Kendra", "Price", { wording: WORD });
      const r = await sw.admin.post(
        `${teamStaffUrl(sw.org.orgId, sw.seasonId, navy)}/${kendra.assignmentId}/position`,
        {
          expectedVersion: 1,
          position: "head",
          expectedHeadAssignmentId: luis.assignmentId,
        },
      );
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      await w.runDispatcher();
      // the swapped-out head: one notice with their NEW position, and a push
      const demoted = await latest(luis.coach, "staff_position_changed");
      expect(demoted?.params).toMatchObject({
        positionLabel: "Assistant",
        teamName: T34N,
        roleLabel: "Coach",
      });
      expect(demoted?.target).toEqual({ type: "my_team", teamId: navy });
      expect(sentTo(luis.coach).map((m) => m.body)).toEqual([
        STAFF_PUSH_BODIES.staff_position_changed,
      ]);
      return {
        coach: kendra.coach,
        params: {
          actorName: adminName(sw),
          roleLabel: "Coach",
          teamName: T34N,
          seasonName: "Fall 2027",
          positionLabel: "Head coach",
        },
        target: { type: "my_team", teamId: navy },
      };
    },
  },
  {
    name: "removed from one of two teams (staff_unassigned; target is the Teams tab)",
    kind: "staff_unassigned",
    run: async (sw) => {
      const navy = sw.team[T34N] as string;
      const kendra = await join(sw, navy, "assistant", "Kendra", "Price", { wording: WORD });
      await assignStaff(
        sw.admin,
        sw.org.orgId,
        sw.seasonId,
        sw.team[T34G] as string,
        kendra.coach.userId,
        "assistant",
      );
      const r = await sw.admin.post(
        `${teamStaffUrl(sw.org.orgId, sw.seasonId, navy)}/${kendra.assignmentId}/remove`,
        { expectedVersion: 1 },
      );
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      return {
        coach: kendra.coach,
        params: {
          actorName: adminName(sw),
          orgName: sw.org.orgName,
          roleLabel: "Coach",
          teamName: T34N,
          seasonName: "Fall 2027",
        },
        target: { type: "my_teams" },
      };
    },
  },
  {
    name: "removed from staff (staff_removed; no target)",
    kind: "staff_removed",
    run: async (sw) => {
      const ray = await join(sw, sw.team[T34G] as string, "head", "Ray", "Dawson", {
        wording: WORD,
      });
      const r = await sw.admin.post(
        `/v1/admin/orgs/${sw.org.orgId}/memberships/${ray.membershipId}/remove-from-staff`,
        {
          expectedAssignmentIds: [ray.assignmentId],
        },
      );
      expect(r.status, JSON.stringify(r.body)).toBe(204);
      return {
        coach: ray.coach,
        params: { actorName: adminName(sw), orgName: sw.org.orgName, roleLabel: "Coach" },
        target: { type: "none" },
      };
    },
  },
  {
    name: "invite rejected (staff_invite_rejected; asked with the invite wording, D19)",
    kind: "staff_invite_rejected",
    run: async (sw) => {
      const coach = await w.signIn("sn-reject", {
        profile: { firstName: "Ashley", lastName: "Moore", phone: "+15125550199" },
      });
      await registerStaffPhone(coach, true, STAFF_INVITE_PUSH_CONSENT_WORDING_VERSION);
      const inv = await inviteCoach(sw.admin, sw.org.orgId, sw.team[T34W] as string, coach, {
        position: "head",
      });
      await acceptAs(coach, inv.token);
      await w.runDispatcher();
      w.push.clear();
      expect((await sw.admin.post(`/v1/admin/invites/${inv.inviteId}/reject`)).status).toBe(204);
      return {
        coach,
        params: { orgName: sw.org.orgName, roleLabel: "Coach" },
        target: { type: "none" },
      };
    },
  },
];

describe("[FR-025] each event: the notice in Activity and one constant-text push", () => {
  it.each(CASES.map((c) => [c.name, c] as const))(
    "%s",
    async (_n, c) => {
      const sw = await staffWorld(w, "sn-case");
      const { coach, params, target } = await c.run(sw);
      await w.runDispatcher();
      const n = await latest(coach, c.kind);
      expect(n, `a ${c.kind} notice`).toBeDefined();
      expect(n?.audience).toBe("subject");
      expect(n?.organizationId).toBe(sw.org.orgId);
      expect(n?.params).toMatchObject(params);
      expect(n?.target).toEqual(target);
      const msgs = sentTo(coach).filter((m) => noticeIdOf(m) === n?.id);
      expect(msgs).toHaveLength(1);
      const msg = PushMessage.parse(msgs[0]);
      expect(msg.body).toBe(STAFF_PUSH_BODIES[c.kind]);
      expect(msg.data).toEqual({ v: 1, noticeId: n?.id });
      const text = JSON.stringify(msg);
      for (const secret of [
        sw.admin.firstName,
        sw.admin.lastName,
        coach.firstName,
        coach.lastName,
        sw.org.orgName,
        T34N,
        T34G,
        T34W,
        "5th Navy",
        "Fall 2027",
      ])
        expect(text, `no "${secret}" in a push`).not.toContain(secret);
    },
    60_000,
  );
});

describe("[FR-025, US3-4] who is NOT told", () => {
  it("stepping down sends nothing to the coach who stepped down, and no admin is notified or pushed", async () => {
    const sw = await staffWorld(w, "sn-step");
    const b = await w.signIn("sn-step-b");
    await addCoAdminWithMfa(sw.admin, sw.org.orgId, b);
    await registerAdminPhone(b);
    const navy = sw.team[T34N] as string;
    const luis = await join(sw, navy, "head", "Luis", "Ortega", { wording: WORD });
    await w.runDispatcher();
    const mine = (await notices(luis.coach)).length;
    const theirs = (await notices(b)).length;
    w.push.clear();
    const r = await luis.coach.post(`/v1/teams/${navy}/step-down`, {
      assignmentId: luis.assignmentId,
      expectedVersion: 1,
    });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    await w.runDispatcher();
    expect((await notices(luis.coach)).length).toBe(mine);
    expect((await notices(b)).length).toBe(theirs);
    expect(w.push.messages).toEqual([]);
  });

  it("[target at read time] an old 'added' notice points at the Teams tab once the coach is off that team, and at nothing once they have no team", async () => {
    const sw = await staffWorld(w, "sn-target");
    const o = sw.org.orgId;
    const ray = await join(sw, sw.team[T34G] as string, "head", "Ray", "Dawson");
    await assignStaff(
      sw.admin,
      o,
      sw.seasonId,
      sw.team["5th Navy"] as string,
      ray.coach.userId,
      "head",
    );
    expect((await latest(ray.coach, "staff_assigned"))?.target).toEqual({
      type: "my_team",
      teamId: sw.team["5th Navy"],
    });
    const five = (
      await teamStaffOf(sw.admin, o, sw.seasonId, sw.team["5th Navy"] as string)
    )[0] as { assignmentId: string };
    await sw.admin.post(
      `${teamStaffUrl(o, sw.seasonId, sw.team["5th Navy"] as string)}/${five.assignmentId}/remove`,
      { expectedVersion: 1 },
    );
    expect((await latest(ray.coach, "staff_assigned"))?.target).toEqual({ type: "my_teams" });
    await sw.admin.post(
      `${teamStaffUrl(o, sw.seasonId, sw.team[T34G] as string)}/${ray.assignmentId}/remove`,
      { expectedVersion: 1 },
    );
    expect((await latest(ray.coach, "staff_assigned"))?.target).toEqual({ type: "none" });
  });
});

describe("[Principle VII, ADR 0009] the staff_notices consent", () => {
  it("both v3 wording versions are accepted and recorded; v2, v1 and anything else is 422", async () => {
    const a = await w.signIn("sn-consent");
    expect(
      (
        await a.put(`/v1/push-registrations/${a.installationId}`, {
          expoPushToken: a.pushToken,
          platform: "ios",
        })
      ).status,
    ).toBe(204);
    const post = (consentWordingVersion: string, purpose = "staff_notices", granted = true) =>
      a.post("/v1/consent", {
        installationId: a.installationId,
        channel: "push",
        purpose,
        granted,
        consentWordingVersion,
      });
    expect((await post(STAFF_PUSH_CONSENT_WORDING_VERSION)).status).toBe(204);
    expect((await post(STAFF_INVITE_PUSH_CONSENT_WORDING_VERSION)).status).toBe(204);
    expectError(await post("push.staff_notices.v2"), 422, "validation_failed");
    expectError(await post("push.staff_notices.invite.v2"), 422, "validation_failed");
    expectError(await post("push.staff_notices.v1"), 422, "validation_failed");
    expectError(await post("push.staff_notices.invite.v1"), 422, "validation_failed");
    expectError(await post("push.admin_notices.v1"), 422, "validation_failed");
    expectError(
      await post(STAFF_PUSH_CONSENT_WORDING_VERSION, "admin_notices"),
      422,
      "validation_failed",
    );
    const rows = await w.sql<{ granted: boolean; wording_version: string }>(
      "select granted, wording_version from app.consent_event where adult_id = $1 and purpose = 'staff_notices' order by id",
      [a.userId],
    );
    expect(rows).toEqual([
      { granted: true, wording_version: STAFF_PUSH_CONSENT_WORDING_VERSION },
      { granted: true, wording_version: STAFF_INVITE_PUSH_CONSENT_WORDING_VERSION },
    ]);
  });

  it("no send without the consent: the notice appears, the outbox row is skipped_no_consent, nothing reaches the sender", async () => {
    const sw = await staffWorld(w, "sn-noconsent");
    const ray = await join(sw, sw.team[T34G] as string, "head", "Ray", "Dawson");
    // a registered phone that never answered the staff ask
    expect(
      (
        await ray.coach.put(`/v1/push-registrations/${ray.coach.installationId}`, {
          expoPushToken: ray.coach.pushToken,
          platform: "ios",
        })
      ).status,
    ).toBe(204);
    await assignStaff(
      sw.admin,
      sw.org.orgId,
      sw.seasonId,
      sw.team["5th Navy"] as string,
      ray.coach.userId,
      "head",
    );
    await w.runDispatcher();
    const n = await latest(ray.coach, "staff_assigned");
    expect(n).toBeDefined();
    expect(sentTo(ray.coach)).toEqual([]);
    const rows = await w.sql<{ status: string }>(
      "select status::text from app.push_outbox where notice_id = $1",
      [n?.id],
    );
    expect(rows.map((r) => r.status)).toEqual(["skipped_no_consent"]);
  });

  it("a 'no' stops the next send; the notice still appears; a later 'yes' resumes sends", async () => {
    const sw = await staffWorld(w, "sn-optout");
    const o = sw.org.orgId;
    const ray = await join(sw, sw.team[T34G] as string, "head", "Ray", "Dawson", { wording: WORD });
    await registerStaffPhone(ray.coach, false);
    await assignStaff(
      sw.admin,
      o,
      sw.seasonId,
      sw.team["5th Navy"] as string,
      ray.coach.userId,
      "head",
    );
    await w.runDispatcher();
    expect(sentTo(ray.coach)).toEqual([]);
    expect(await latest(ray.coach, "staff_assigned")).toBeDefined();
    await registerStaffPhone(ray.coach, true);
    await assignStaff(
      sw.admin,
      o,
      sw.seasonId,
      sw.team["6th Navy"] as string,
      ray.coach.userId,
      "head",
    );
    await w.runDispatcher();
    expect(sentTo(ray.coach)).toHaveLength(1);
  });

  it("[ADR 0009] admin_notices consent never covers a staff notice: an admin who coaches, with only the admin consent, gets the notice and no push", async () => {
    const sw = await staffWorld(w, "sn-both");
    const marcus = await w.signIn("sn-marcus");
    await addCoAdminWithMfa(sw.admin, sw.org.orgId, marcus);
    await registerAdminPhone(marcus);
    await w.runDispatcher();
    w.push.clear();
    await assignStaff(
      sw.admin,
      sw.org.orgId,
      sw.seasonId,
      sw.team["6th Navy"] as string,
      marcus.userId,
      "head",
    );
    await w.runDispatcher();
    const n = await latest(marcus, "staff_assigned");
    expect(n?.target).toEqual({ type: "my_team", teamId: sw.team["6th Navy"] });
    expect(sentTo(marcus)).toEqual([]);
    const rows = await w.sql<{ status: string }>(
      "select status::text from app.push_outbox where notice_id = $1",
      [n?.id],
    );
    expect(rows.map((r) => r.status)).toEqual(["skipped_no_consent"]);
  });

  it("and the other way round: the staff consent does not cover an admin notice", async () => {
    const sw = await staffWorld(w, "sn-rev");
    const marcus = await w.signIn("sn-rev-m");
    await addCoAdminWithMfa(sw.admin, sw.org.orgId, marcus);
    await registerStaffPhone(marcus, true);
    await w.runDispatcher();
    w.push.clear();
    await inviteCoach(sw.admin, sw.org.orgId, sw.team[T34W] as string, await w.signIn("sn-rev-x"), {
      position: "head",
    });
    await w.runDispatcher();
    expect(sentTo(marcus)).toEqual([]);
  });
});
