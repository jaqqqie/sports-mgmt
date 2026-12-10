// areas: staff, admin
/**
 * [SC-006, FR-020, FR-021] Every staff change produces exactly one audit entry and one line in the org's activity,
 * worded as in contracts/api.md "Org activity" (the spec's FR-021 examples, with the full actor name). Invite events
 * notify the other admins (002 FR-019); staff events notify NO admin and push nothing to an admin phone (FR-021: the
 * coach concerned is told, not the admins; that is staff-notices.test.ts). Role definitions are audited with the
 * operator as actor and appear in no org's activity. Tests-first: migrations 36-46 and routes/staff.ts do not exist yet.
 *
 * Scene per event: a MFA-checked org with admins `a` (the actor) and `b` (the reader; the activity is read as `b` so the
 * actor's full name appears, as `a` it reads "You"), both with a push-registered phone and the admin-notices consent.
 */
import { orgActivitySentence } from "@sm/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor, World } from "./_harness.js";
import {
  acceptAs,
  addCoAdminWithMfa,
  assignStaff,
  coachUser,
  defineTestRole,
  inviteCoach,
  noticeKinds,
  orgActivityItems,
  orgAuditCount,
  registerAdminPhone,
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
const T34W = "3rd–4th White";

interface Scene {
  orgId: string;
  seasonId: string;
  team: Record<string, string>;
  a: Actor;
  b: Actor;
  sw: Awaited<ReturnType<typeof staffWorld>>;
}
async function scene(tag: string): Promise<Scene> {
  const sw = await staffWorld(w, `ev6-${tag}`);
  const b = await w.signIn(`ev6-b-${tag}`);
  await addCoAdminWithMfa(sw.admin, sw.org.orgId, b);
  await registerAdminPhone(sw.admin);
  await registerAdminPhone(b);
  return { orgId: sw.org.orgId, seasonId: sw.seasonId, team: sw.team, a: sw.admin, b, sw };
}

interface Event {
  name: string;
  /** setup that must not count towards the event (runs before the counts are taken) */
  prepare: (s: Scene) => Promise<Record<string, unknown>>;
  /** the single action under test */
  // biome-ignore lint/suspicious/noExplicitAny: each event's prepare returns its own ids
  run: (s: Scene, p: Record<string, any>) => Promise<void>;
  action: string;
  /** sentence for the reader's view; `who` is the full name of admin `a` */
  sentence: (who: string) => string;
  /** invite events: the admin notice the reader `b` gets; staff events: none (admins are not notified) */
  adminNotice?: string;
  /** the invitee acts, so both admins are told (002 FR-019: everyone but the actor) */
  byInvitee?: boolean;
}

const ashley = (s: Scene) =>
  w.signIn(`ev6-ashley-${s.orgId.slice(0, 4)}`, {
    profile: { firstName: "Ashley", lastName: "Moore", phone: "+15125550142" },
  });
const pendingInvite = async (s: Scene, accept = false) => {
  const who = await ashley(s);
  const inv = await inviteCoach(s.a, s.orgId, s.team[T34W] as string, who, {
    position: "head",
    name: "Ashley Moore",
  });
  if (accept) await acceptAs(who, inv.token);
  return { who, inv };
};
const staffed = async (s: Scene) => {
  const navy = s.team[T34N] as string;
  const luis = await coachUser(w, s.a, s.sw, navy, "head", "ev6-luis", {
    firstName: "Luis",
    lastName: "Ortega",
  });
  const kendra = await coachUser(w, s.a, s.sw, navy, "assistant", "ev6-kendra", {
    firstName: "Kendra",
    lastName: "Price",
  });
  const ray = await coachUser(w, s.a, s.sw, s.team[T34G] as string, "head", "ev6-ray", {
    firstName: "Ray",
    lastName: "Dawson",
  });
  return { luis, kendra, ray, navy };
};

const EVENTS: Event[] = [
  {
    name: "invite created",
    prepare: async (s) => ({ who: await ashley(s) }),
    run: async (s, p) =>
      void (await inviteCoach(s.a, s.orgId, s.team[T34W] as string, p.who, {
        position: "head",
        name: "Ashley Moore",
      })),
    action: "admin_invite.created",
    sentence: (who) => `${who} invited Ashley Moore to be head coach of ${T34W} (Fall 2027)`,
    adminNotice: "admin_invite_sent:admin",
  },
  {
    name: "invite accepted",
    prepare: async (s) => pendingInvite(s),
    run: async (_s, p) => void (await acceptAs(p.who, p.inv.token)),
    action: "admin_invite.accepted",
    sentence: () =>
      `Ashley Moore accepted the invite to be head coach of ${T34W} (Fall 2027) and is waiting for confirmation`,
    adminNotice: "admin_acceptance_awaiting_confirmation:admin",
    byInvitee: true,
  },
  {
    name: "invite confirmed",
    prepare: async (s) => pendingInvite(s, true),
    run: async (s, p) => {
      const r = await s.a.post(`/v1/admin/invites/${p.inv.inviteId}/confirm`);
      expect(r.status, JSON.stringify(r.body)).toBe(200);
    },
    action: "admin_invite.confirmed",
    sentence: () => `Ashley Moore joined as head coach of ${T34W} (Fall 2027)`,
    adminNotice: "admin_acceptance_confirmed:admin",
  },
  {
    name: "invite rejected",
    prepare: async (s) => pendingInvite(s, true),
    run: async (s, p) => void (await s.a.post(`/v1/admin/invites/${p.inv.inviteId}/reject`)),
    action: "admin_invite.rejected",
    sentence: (who) => `${who} declined to add Ashley Moore as head coach of ${T34W} (Fall 2027)`,
    adminNotice: "admin_acceptance_rejected:admin",
  },
  {
    name: "invite revoked",
    prepare: async (s) => pendingInvite(s),
    run: async (s, p) => void (await s.a.post(`/v1/admin/invites/${p.inv.inviteId}/revoke`)),
    action: "admin_invite.revoked",
    sentence: (who) => `${who} cancelled the coach invite for Ashley Moore`,
    adminNotice: "admin_invite_revoked:admin",
  },
  {
    name: "invite declined",
    prepare: async (s) => pendingInvite(s),
    run: async (_s, p) =>
      void (await p.who.post("/v1/admin-invites/decline", { token: p.inv.token })),
    action: "admin_invite.declined",
    sentence: () => "Ashley Moore declined a coach invite",
    adminNotice: "admin_invite_declined:admin",
    byInvitee: true,
  },
  {
    name: "invite link shared again",
    prepare: async (s) => pendingInvite(s),
    run: async (s, p) => void (await s.a.post(`/v1/admin/invites/${p.inv.inviteId}/reshare`)),
    action: "admin_invite.link_reissued",
    sentence: (who) => `${who} shared a coach invite link again`,
  },
  {
    name: "assigned to a team",
    prepare: staffed,
    run: async (s, p) =>
      void (await assignStaff(
        s.a,
        s.orgId,
        s.seasonId,
        s.team["5th Navy"] as string,
        p.ray.coach.userId,
        "head",
      )),
    action: "staff.assigned",
    sentence: (who) => `${who} added Ray Dawson as head coach of 5th Navy (Fall 2027)`,
  },
  {
    name: "position changed (a swap is ONE entry)",
    prepare: staffed,
    run: async (s, p) => {
      const r = await s.a.post(
        `${teamStaffUrl(s.orgId, s.seasonId, p.navy)}/${p.kendra.assignmentId}/position`,
        {
          expectedVersion: 1,
          position: "head",
          expectedHeadAssignmentId: p.luis.assignmentId,
        },
      );
      expect(r.status, JSON.stringify(r.body)).toBe(200);
    },
    action: "staff.position_changed",
    sentence: (who) =>
      `${who} made Kendra Price head coach of ${T34N} (Fall 2027); Luis Ortega is now an assistant`,
  },
  {
    name: "removed from a team",
    prepare: staffed,
    run: async (s, p) => {
      const r = await s.a.post(
        `${teamStaffUrl(s.orgId, s.seasonId, p.navy)}/${p.kendra.assignmentId}/remove`,
        { expectedVersion: 1 },
      );
      expect(r.status, JSON.stringify(r.body)).toBe(200);
    },
    action: "staff.unassigned",
    sentence: (who) => `${who} removed Kendra Price from ${T34N} (Fall 2027)`,
  },
  {
    name: "stepped down",
    prepare: staffed,
    run: async (_s, p) => {
      const r = await p.luis.coach.post(`/v1/teams/${p.navy}/step-down`, {
        assignmentId: p.luis.assignmentId,
        expectedVersion: 1,
      });
      expect(r.status, JSON.stringify(r.body)).toBe(200);
    },
    action: "staff.stepped_down",
    sentence: () => `Luis Ortega stepped down from ${T34N} (Fall 2027)`,
  },
  {
    name: "removed from staff",
    prepare: async (s) => {
      const p = await staffed(s);
      await assignStaff(
        s.a,
        s.orgId,
        s.seasonId,
        s.team["5th Navy"] as string,
        p.ray.coach.userId,
        "head",
      );
      return p;
    },
    run: async (s, p) => {
      const nav = await s.a.get<{ seasons: { assignments: { assignmentId: string }[] }[] }>(
        `/v1/admin/orgs/${s.orgId}/people/${p.ray.coach.userId}`,
      );
      const ids = nav.body.seasons.flatMap((x) => x.assignments.map((y) => y.assignmentId));
      expect(ids).toHaveLength(2);
      const r = await s.a.post(
        `/v1/admin/orgs/${s.orgId}/memberships/${p.ray.membershipId}/remove-from-staff`,
        { expectedAssignmentIds: ids },
      );
      expect(r.status, JSON.stringify(r.body)).toBe(204);
    },
    action: "staff.removed",
    sentence: (who) => `${who} removed Ray Dawson from staff (was coach of ${T34G} and 5th Navy)`,
  },
];

describe("[SC-006, FR-020, FR-021] one audit entry and one activity line per change", () => {
  it.each(EVENTS.map((e) => [e.name, e] as const))(
    "%s",
    async (_name, ev) => {
      const s = await scene(
        ev.name
          .replace(/[^a-z]/gi, "")
          .slice(0, 8)
          .toLowerCase(),
      );
      const p = await ev.prepare(s);
      await w.runDispatcher();
      w.push.clear();
      const who = `${s.a.firstName} ${s.a.lastName}`;
      const before = {
        all: await orgAuditCount(w, s.orgId),
        kind: await orgAuditCount(w, s.orgId, ev.action),
        a: await noticeKinds(s.a),
        b: await noticeKinds(s.b),
        lines: (await orgActivityItems(s.b, s.orgId)).filter((i) => i.action === ev.action).length,
      };
      await ev.run(s, p);
      await w.runDispatcher();

      expect(await orgAuditCount(w, s.orgId), "exactly one audit entry").toBe(before.all + 1);
      expect(await orgAuditCount(w, s.orgId, ev.action)).toBe(before.kind + 1);
      const items = await orgActivityItems(s.b, s.orgId);
      expect(items.filter((i) => i.action === ev.action)).toHaveLength(before.lines + 1);
      expect(items[0]?.action).toBe(ev.action);
      expect(orgActivitySentence(items[0] as never)).toBe(ev.sentence(who));

      const newB = (await noticeKinds(s.b)).slice(
        0,
        (await noticeKinds(s.b)).length - before.b.length,
      );
      const newA = (await noticeKinds(s.a)).slice(
        0,
        (await noticeKinds(s.a)).length - before.a.length,
      );
      if (ev.adminNotice !== undefined) {
        expect(newB, "the other admin is told (002 FR-019)").toContain(ev.adminNotice);
        expect(
          newA.filter((k) => k === ev.adminNotice),
          ev.byInvitee ? "the inviting admin is told" : "the actor is not told of their own action",
        ).toEqual(ev.byInvitee ? [ev.adminNotice] : []);
      } else {
        expect(newB, "staff events do not notify admins").toEqual([]);
        expect(newA).toEqual([]);
        const adminTokens = [s.a.pushToken, s.b.pushToken];
        expect(w.push.messages.filter((m) => adminTokens.includes(m.to))).toEqual([]);
      }
    },
    60_000,
  );
});

describe("[FR-020, FR-005] role definitions: audited with the operator as actor, in no org's activity", () => {
  it("define, change and retire each write one entry; no org's audit count or activity moves", async () => {
    const s = await scene("roles");
    const org = await orgAuditCount(w, s.orgId);
    const activity = (await orgActivityItems(s.b, s.orgId)).length;
    const roleKey = await defineTestRole(w);
    await defineTestRole(w, { key: roleKey, label: "Team lead", pluralLabel: "Team leads" });
    await w.sql("select ops.retire_role($1)", [roleKey]);
    const rows = await w.sql<{ action: string; actor_kind: string; org: unknown }>(
      "select action, actor_kind::text, organization_ids as org from audit.entry where after->>'key' = $1 or before->>'key' = $1 order by id",
      [roleKey],
    );
    expect(rows.map((r) => r.action)).toEqual(["role.defined", "role.changed", "role.retired"]);
    expect(rows.every((r) => r.actor_kind === "operator" && r.org === null)).toBe(true);
    expect(await orgAuditCount(w, s.orgId)).toBe(org);
    expect((await orgActivityItems(s.b, s.orgId)).length).toBe(activity);
  });
});
