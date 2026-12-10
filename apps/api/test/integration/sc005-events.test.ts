// areas: kids, guardian-invites, guardians, notices
/**
 * T060 SC-005: every FR-024 event produces exactly one audit entry, a notice to every intended recipient (and no one else),
 * and exactly one fake push per notice for each recipient phone. Table-driven over data-model §3.13.
 * Tests-first: `./setup.js` and the routes do not exist yet.
 *
 * Reading of §3.13 used here (flagged in the stage-4 report): `invite_accepted` goes to the active guardians other than the
 * managing guardian (who gets `acceptance_awaiting_confirmation`) and other than the actor.
 */
import {
  CreateInviteResponse,
  NoticesResponse,
  PUSH_CONSENT_WORDING_VERSION,
  PushMessage,
} from "@sm/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor, World } from "./_harness.js";
import { parsed, tokenFromInviteUrl, yearsAgo } from "./_util.js";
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

type Cast = { a: Actor; b: Actor; c: Actor; childId: string; gshipB: string; gshipA: string };

/** a = managing, b = guardian, c = outsider with a profile. Every phone is registered with consent. */
async function scene(tag: string): Promise<Cast> {
  const a = await w.signIn(`sc-a-${tag}`);
  const b = await w.signIn(`sc-b-${tag}`);
  const c = await w.signIn(`sc-c-${tag}`);
  const child = await w.createChild(a, { firstName: "Kit" });
  await w.addGuardian(child.id, a, b, "father");
  for (const who of [a, b, c]) {
    const res = await who.put(`/v1/push-registrations/${who.installationId}`, {
      expoPushToken: who.pushToken,
      platform: "ios",
      consentWordingVersion: PUSH_CONSENT_WORDING_VERSION,
    });
    expect(res.status).toBe(204);
  }
  const d = (
    await a.get<{ guardians: { guardianshipId: string; adultId: string }[] }>(
      `/v1/children/${child.id}`,
    )
  ).body;
  return {
    a,
    b,
    c,
    childId: child.id,
    gshipA: d.guardians.find((g) => g.adultId === a.userId)?.guardianshipId as string,
    gshipB: d.guardians.find((g) => g.adultId === b.userId)?.guardianshipId as string,
  };
}
const invitePayload = (c: Actor) => ({
  inviteeName: "Invitee",
  relationship: "grandparent",
  contact: { kind: "email", value: c.email },
});
async function makeInvite(s: Cast) {
  const out = parsed(
    await s.a.post(`/v1/children/${s.childId}/invites`, invitePayload(s.c)),
    201,
    CreateInviteResponse,
  );
  return { inviteId: out.invite.inviteId, token: tokenFromInviteUrl(out.inviteUrl) };
}
async function noticeIds(who: Actor): Promise<Map<string, { kind: string; audience: string }>> {
  const items = parsed(
    await who.get("/v1/notices", { query: { limit: 50 } }),
    200,
    NoticesResponse,
  ).items;
  return new Map(items.map((i) => [i.id, { kind: i.kind, audience: i.audience }]));
}
async function auditCount(childId: string): Promise<number> {
  return (
    (
      await w.sql<{ n: number }>("select count(*)::int as n from audit.entry where child_id = $1", [
        childId,
      ])
    )[0] as { n: number }
  ).n;
}

type Event = {
  name: string;
  /** setup that must NOT count towards the event (runs before the snapshot) */
  prepare?: (s: Cast) => Promise<unknown>;
  /** the event itself */
  run: (s: Cast, prep: unknown) => Promise<void>;
  audit: string;
  /** label:kind:audience */
  notices: string[];
};

const EVENTS: Event[] = [
  {
    name: "child details edited",
    run: async (s) => void (await s.b.patch(`/v1/children/${s.childId}`, { firstName: "Kitty" })),
    audit: "child.updated",
    notices: ["a:child_updated:guardian"],
  },
  {
    name: "invite sent",
    run: async (s) => void (await makeInvite(s)),
    audit: "invite.created",
    notices: ["b:invite_sent:guardian"],
  },
  {
    name: "invite revoked",
    prepare: (s) => makeInvite(s),
    run: async (s, p) =>
      void (await s.a.post(`/v1/invites/${(p as { inviteId: string }).inviteId}/revoke`)),
    audit: "invite.revoked",
    notices: ["b:invite_revoked:guardian"],
  },
  {
    name: "invite accepted (acceptance waiting for confirmation)",
    prepare: (s) => makeInvite(s),
    run: async (s, p) =>
      void (await s.c.post("/v1/invites/accept", { token: (p as { token: string }).token })),
    audit: "invite.accepted",
    notices: [
      "a:acceptance_awaiting_confirmation:managing",
      "c:acceptance_awaiting_confirmation:subject",
      "b:invite_accepted:guardian",
    ],
  },
  {
    name: "invite declined",
    prepare: (s) => makeInvite(s),
    run: async (s, p) =>
      void (await s.c.post("/v1/invites/decline", { token: (p as { token: string }).token })),
    audit: "invite.declined",
    notices: ["a:invite_declined:guardian", "b:invite_declined:guardian"],
  },
  {
    name: "acceptance confirmed",
    prepare: async (s) => {
      const i = await makeInvite(s);
      await s.c.post("/v1/invites/accept", { token: i.token });
      return i;
    },
    run: async (s, p) =>
      void (await s.a.post(`/v1/invites/${(p as { inviteId: string }).inviteId}/confirm`)),
    audit: "invite.confirmed",
    notices: ["c:acceptance_confirmed:subject", "b:acceptance_confirmed:guardian"],
  },
  {
    name: "acceptance rejected",
    prepare: async (s) => {
      const i = await makeInvite(s);
      await s.c.post("/v1/invites/accept", { token: i.token });
      return i;
    },
    run: async (s, p) =>
      void (await s.a.post(`/v1/invites/${(p as { inviteId: string }).inviteId}/reject`)),
    audit: "invite.rejected",
    notices: ["c:acceptance_rejected:subject", "b:acceptance_rejected:guardian"],
  },
  {
    name: "guardian removed",
    prepare: async (s) => {
      await w.addGuardian(s.childId, s.a, s.c, "mother");
    },
    run: async (s) =>
      void (await s.a.post(`/v1/children/${s.childId}/guardians/${s.gshipB}/remove`)),
    audit: "guardian.removed",
    notices: ["b:guardian_removed:subject", "c:guardian_removed:guardian"],
  },
  {
    name: "guardian left",
    run: async (s) => void (await s.b.post(`/v1/children/${s.childId}/leave`)),
    audit: "guardian.left",
    notices: ["a:guardian_left:guardian"],
  },
  {
    name: "managing role handed off",
    prepare: async (s) => {
      await w.addGuardian(s.childId, s.a, s.c, "mother");
    },
    run: async (s) =>
      void (await s.a.post(`/v1/children/${s.childId}/hand-off`, { toGuardianshipId: s.gshipB })),
    audit: "guardian.managing_handed_off",
    notices: ["b:managing_handed_off:subject", "c:managing_handed_off:guardian"],
  },
];

describe("[SC-005] each FR-024 event: one audit entry, the intended notices, one push per notice and phone", () => {
  it.each(EVENTS.map((e) => [e.name, e] as const))("%s", async (_name, ev) => {
    const s = await scene(
      ev.name.replace(/\W+/g, "").slice(0, 8).toLowerCase() +
        Math.random().toString(36).slice(2, 6),
    );
    const prep = ev.prepare ? await ev.prepare(s) : undefined;
    const who: Record<string, Actor> = { a: s.a, b: s.b, c: s.c };
    await w.runDispatcher(); // drain whatever the setup queued
    const beforeNotices = Object.fromEntries(
      await Promise.all(
        Object.entries(who).map(async ([k, v]) => [k, await noticeIds(v)] as const),
      ),
    );
    const beforeAudit = await auditCount(s.childId);
    w.push.clear();

    await ev.run(s, prep);
    await w.runDispatcher();

    expect((await auditCount(s.childId)) - beforeAudit, "exactly one audit entry").toBe(1);
    const last = await w.sql<{ action: string }>(
      "select action from audit.entry where child_id = $1 order by id desc limit 1",
      [s.childId],
    );
    expect(last[0]?.action).toBe(ev.audit);

    const got: string[] = [];
    const newIds: Record<string, string[]> = {};
    for (const [label, actor] of Object.entries(who)) {
      const after = await noticeIds(actor);
      newIds[label] = [];
      for (const [id, n] of after) {
        if (!beforeNotices[label]?.has(id)) {
          got.push(`${label}:${n.kind}:${n.audience}`);
          newIds[label]?.push(id);
        }
      }
    }
    expect(got.sort()).toEqual([...ev.notices].sort());

    // pushes: one message per notice per registered phone, no more, and nothing personal in them
    const expectedIds = Object.values(newIds).flat().sort();
    // Only this world's phones: every world's dispatcher claims any queued row in the shared DB, so a file running
    // beside this one can hand this world's fake sender a push for its own adults (seen in 012's full run).
    const mine = new Set([s.a.pushToken, s.b.pushToken, s.c.pushToken]);
    const sentIds = w.push.messages
      .filter((m) => mine.has(m.to))
      .map((m) => noticeIdOf(PushMessage.parse(m)))
      .sort();
    expect(sentIds).toEqual(expectedIds);
    const tokenOf: Record<string, string> = {
      a: s.a.pushToken,
      b: s.b.pushToken,
      c: s.c.pushToken,
    };
    for (const [label, ids] of Object.entries(newIds)) {
      for (const id of ids)
        expect(w.push.messages.filter((m) => noticeIdOf(m) === id).map((m) => m.to)).toEqual([
          tokenOf[label],
        ]);
    }
    for (const m of w.push.messages) expect(JSON.stringify(m)).not.toMatch(/Kit|example\.test|@/);
  });
});

describe("[SC-005] profile creation is audited and notifies nobody", () => {
  it("one adult.profile_created entry, no notices, no push", async () => {
    const x = await w.signIn("sc-profile", { profile: false });
    w.push.clear();
    const res = await x.post("/v1/me/profile", {
      firstName: "New",
      lastName: "Parent",
      phone: "+14155550166",
      isAdult: true,
      ageAttestationVersion: "age18.v1",
    });
    expect(res.status).toBe(201);
    await w.runDispatcher();
    const n = await w.sql<{ n: number }>(
      "select count(*)::int as n from audit.entry where action = 'adult.profile_created' and actor_adult_id = $1",
      [x.userId],
    );
    expect(n[0]?.n).toBe(1);
    expect(parsed(await x.get("/v1/notices"), 200, NoticesResponse).items).toEqual([]);
    expect(w.push.messages).toEqual([]);
  });

  it("an edit by the only guardian notifies nobody", async () => {
    const solo = await w.signIn("sc-solo");
    const child = await w.createChild(solo);
    w.push.clear();
    await solo.patch(`/v1/children/${child.id}`, { firstName: "Solo", dateOfBirth: yearsAgo(6) });
    await w.runDispatcher();
    expect(parsed(await solo.get("/v1/notices"), 200, NoticesResponse).items).toEqual([]);
    expect(w.push.messages).toEqual([]);
  });
});
