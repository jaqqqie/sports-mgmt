// areas: admin, notices
/**
 * SC-006: every FR-019 event produces exactly one audit entry, a notice to every intended recipient (and no one
 * else), and exactly one fake push per notice for each recipient phone, with no names or ids in the push. Table-driven
 * over data-model §3.11. Tests-first: routes and the 002 migrations do not exist yet.
 *
 * Scene: org O with three checked admins a (first admin, operator invite), b and d (co-admins), and an outsider c with a
 * profile. Every phone is registered with the ADMIN consent. "label:kind:audience" is what each person's Activity list
 * gains. Recipient rule (data-model §3.11): "admins" are the active admins excluding the actor; MFA events go to the
 * admins of the subject's orgs plus the subject; a notice to the person it concerns has audience `subject`.
 */
import { NoticesResponse, PushMessage } from "@sm/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor, World } from "./_harness.js";
import {
  addCoAdmin,
  addCoAdminWithMfa,
  createOrg,
  enrollMfa,
  inviteCoAdmin,
  type MfaSetup,
  operatorInvite,
  orgAuditCount,
  parsed,
  registerAdminPhone,
  setUpFirstAdmin,
  wrongMfaAnswer,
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

interface Scene {
  org: Awaited<ReturnType<typeof createOrg>>;
  a: Actor;
  b: Actor;
  d: Actor;
  c: Actor;
  aMfa: MfaSetup;
  bMfa: MfaSetup;
  dMfa: MfaSetup;
  bMembership: string;
}

async function scene(tag: string, opts: { bare?: boolean | undefined } = {}): Promise<Scene> {
  const org = await createOrg(w);
  const [a, b, d, c] = await Promise.all(
    ["a", "b", "d", "c"].map((k) => w.signIn(`ev-${k}-${tag}`)),
  );
  const s = { org, a, b, d, c } as Scene;
  if (!opts.bare) {
    s.aMfa = await setUpFirstAdmin(w, a as Actor, org.orgId);
    const bAdded = await addCoAdminWithMfa(a as Actor, org.orgId, b as Actor);
    s.bMfa = bAdded.mfa;
    s.bMembership = bAdded.membershipId;
    s.dMfa = (await addCoAdminWithMfa(a as Actor, org.orgId, d as Actor)).mfa;
  }
  for (const who of [a, b, d, c] as Actor[]) await registerAdminPhone(who);
  return s;
}

async function noticeMap(who: Actor): Promise<Map<string, string>> {
  const items = parsed(
    await who.get("/v1/notices", { query: { limit: 50 } }),
    200,
    NoticesResponse,
  ).items;
  return new Map(items.map((i) => [i.id, `${i.kind}:${i.audience}`]));
}
const ops = (text: string, params: unknown[]) => w.sql(text, params);

type Event = {
  name: string;
  /** setup that must NOT count towards the event (runs before the snapshot) */
  prepare?: (s: Scene) => Promise<unknown>;
  run: (s: Scene, prep: unknown) => Promise<unknown>;
  /** the only new audit entry visible to the org's admins */
  audit: string;
  /** label:kind:audience for the people (a, b, c, d) */
  notices: string[];
  bare?: boolean;
};

const pending = async (s: Scene) => inviteCoAdmin(s.a, s.org.orgId, s.c, "Cee Invitee");
const accepted = async (s: Scene) => {
  const inv = await pending(s);
  await s.c.post("/v1/admin-invites/accept", { token: inv.token });
  return inv;
};
type Inv = Awaited<ReturnType<typeof pending>>;

const EVENTS: Event[] = [
  {
    name: "co-admin invite sent",
    run: async (s) =>
      void (await inviteCoAdmin(s.a, s.org.orgId, { email: "newbie@example.test" })),
    audit: "admin_invite.created",
    notices: ["b:admin_invite_sent:admin", "d:admin_invite_sent:admin"],
  },
  {
    name: "invite link reissued (share again)",
    prepare: pending,
    run: async (s, p) => void (await s.a.post(`/v1/admin/invites/${(p as Inv).inviteId}/reshare`)),
    audit: "admin_invite.link_reissued",
    notices: [],
  },
  {
    name: "invite revoked",
    prepare: pending,
    run: async (s, p) => void (await s.a.post(`/v1/admin/invites/${(p as Inv).inviteId}/revoke`)),
    audit: "admin_invite.revoked",
    notices: ["b:admin_invite_revoked:admin", "d:admin_invite_revoked:admin"],
  },
  {
    name: "invite accepted (waiting for confirmation)",
    prepare: pending,
    run: async (s, p) =>
      void (await s.c.post("/v1/admin-invites/accept", { token: (p as Inv).token })),
    audit: "admin_invite.accepted",
    notices: [
      "a:admin_acceptance_awaiting_confirmation:admin",
      "b:admin_acceptance_awaiting_confirmation:admin",
      "d:admin_acceptance_awaiting_confirmation:admin",
      "c:admin_acceptance_awaiting_confirmation:subject",
    ],
  },
  {
    name: "invite declined",
    prepare: pending,
    run: async (s, p) =>
      void (await s.c.post("/v1/admin-invites/decline", { token: (p as Inv).token })),
    audit: "admin_invite.declined",
    notices: [
      "a:admin_invite_declined:admin",
      "b:admin_invite_declined:admin",
      "d:admin_invite_declined:admin",
    ],
  },
  {
    name: "acceptance confirmed",
    prepare: accepted,
    run: async (s, p) => void (await s.a.post(`/v1/admin/invites/${(p as Inv).inviteId}/confirm`)),
    audit: "admin_invite.confirmed",
    notices: [
      "c:admin_acceptance_confirmed:subject",
      "b:admin_acceptance_confirmed:admin",
      "d:admin_acceptance_confirmed:admin",
    ],
  },
  {
    name: "acceptance rejected",
    prepare: accepted,
    run: async (s, p) => void (await s.a.post(`/v1/admin/invites/${(p as Inv).inviteId}/reject`)),
    audit: "admin_invite.rejected",
    notices: [
      "c:admin_acceptance_rejected:subject",
      "b:admin_acceptance_rejected:admin",
      "d:admin_acceptance_rejected:admin",
    ],
  },
  {
    name: "first admin accepts the operator's invite (bare org)",
    bare: true,
    prepare: async (s) => operatorInvite(w, s.org.orgId, { email: s.c.email }),
    run: async (s, p) =>
      void (await s.c.post("/v1/admin-invites/accept", { token: (p as { token: string }).token })),
    audit: "admin_invite.accepted_direct",
    notices: ["c:admin_joined:subject"],
  },
  {
    name: "operator creates a first-admin invite (bare org): nobody to tell",
    bare: true,
    run: async (s) => void (await operatorInvite(w, s.org.orgId, { email: s.c.email })),
    audit: "admin_invite.created",
    notices: [],
  },
  {
    name: "admin removed by a co-admin",
    run: async (s) =>
      void (await s.a.post(`/v1/admin/orgs/${s.org.orgId}/admins/${s.bMembership}/remove`)),
    audit: "admin.removed",
    notices: ["b:admin_removed:subject", "d:admin_removed:admin"],
  },
  {
    name: "admin leaves",
    run: async (s) => void (await s.b.post(`/v1/admin/orgs/${s.org.orgId}/leave`)),
    audit: "admin.left",
    notices: ["a:admin_left:admin", "d:admin_left:admin"],
  },
  {
    name: "second step set up (a new co-admin enrols)",
    prepare: async (s) => void (await addCoAdmin(s.a, s.org.orgId, s.c)),
    run: async (s) => void (await enrollMfa(s.c, "passkey")),
    audit: "admin.mfa_enrolled",
    notices: [
      "a:admin_mfa_enrolled:admin",
      "b:admin_mfa_enrolled:admin",
      "d:admin_mfa_enrolled:admin",
      "c:admin_mfa_enrolled:subject",
    ],
  },
  {
    name: "second step reset by a co-admin (not told to the actor)",
    run: async (s) =>
      void (await s.a.post(`/v1/admin/orgs/${s.org.orgId}/admins/${s.bMembership}/reset-mfa`)),
    audit: "admin.mfa_reset",
    notices: ["d:admin_mfa_reset:admin", "b:admin_mfa_reset:subject"],
  },
  {
    name: "MFA lockout (5th wrong try)",
    prepare: async (s) => w.secondSession(s.d),
    run: async (_s, p) => {
      for (let i = 0; i < 5; i++) await wrongMfaAnswer(p as Actor);
    },
    audit: "admin.mfa_locked_out",
    notices: [
      "a:admin_mfa_locked_out:admin",
      "b:admin_mfa_locked_out:admin",
      "d:admin_mfa_locked_out:subject",
    ],
  },
  {
    name: "operator renames the org",
    run: async (s) =>
      void (await ops("select ops.rename_org($1::uuid, $2)", [
        s.org.orgId,
        `Renamed${Math.random().toString(36).slice(2, 6)}`,
      ])),
    audit: "org.renamed",
    notices: ["a:org_renamed:admin", "b:org_renamed:admin", "d:org_renamed:admin"],
  },
  {
    name: "operator renames the league",
    run: async (s) =>
      void (await ops("select ops.rename_league($1::uuid, $2)", [
        s.org.leagueId,
        `Lg${Math.random().toString(36).slice(2, 6)}`,
      ])),
    audit: "league.renamed",
    notices: ["a:league_renamed:admin", "b:league_renamed:admin", "d:league_renamed:admin"],
  },
  {
    name: "operator removes an admin",
    run: async (s) => void (await ops("select ops.remove_admin($1::uuid)", [s.bMembership])),
    audit: "admin.removed",
    notices: ["b:admin_removed:subject", "a:admin_removed:admin", "d:admin_removed:admin"],
  },
  {
    name: "operator restores an admin",
    prepare: async (s) => void (await ops("select ops.remove_admin($1::uuid)", [s.bMembership])),
    run: async (s) => void (await ops("select ops.restore_admin($1::uuid)", [s.bMembership])),
    audit: "admin.restored",
    notices: ["b:admin_restored:subject", "a:admin_restored:admin", "d:admin_restored:admin"],
  },
  {
    name: "operator resets a second step",
    run: async (s) => void (await ops("select * from ops.reset_mfa($1::uuid)", [s.b.userId])),
    audit: "admin.mfa_reset",
    notices: ["a:admin_mfa_reset:admin", "d:admin_mfa_reset:admin", "b:admin_mfa_reset:subject"],
  },
];

describe("[SC-006] each FR-019 event: one audit entry, the intended notices, one push per notice and phone", () => {
  it.each(EVENTS.map((e) => [e.name, e] as const))("%s", async (_name, ev) => {
    const s = await scene(Math.random().toString(36).slice(2, 7), { bare: ev.bare });
    const prep = ev.prepare ? await ev.prepare(s) : undefined;
    const people: Record<string, Actor> = { a: s.a, b: s.b, c: s.c, d: s.d };
    await w.runDispatcher(); // drain whatever the setup queued
    const before = Object.fromEntries(
      await Promise.all(
        Object.entries(people).map(async ([k, v]) => [k, await noticeMap(v)] as const),
      ),
    );
    const auditBefore = await orgAuditCount(w, s.org.orgId);
    w.push.clear();

    await ev.run(s, prep);
    await w.runDispatcher();

    expect((await orgAuditCount(w, s.org.orgId)) - auditBefore, "exactly one audit entry").toBe(1);
    const last = await w.sql<{ action: string }>(
      "select action from audit.entry where organization_ids @> array[$1::uuid] order by id desc limit 1",
      [s.org.orgId],
    );
    expect(last[0]?.action).toBe(ev.audit);

    const got: string[] = [];
    const fresh: Record<string, string[]> = {};
    for (const [label, who] of Object.entries(people)) {
      fresh[label] = [];
      // a reset ends the adult's sessions: they read their notices after signing in again (the push still went to
      // the phone registered before, which is what `people` keeps)
      const alive = await w.sql("select 1 from auth.sessions where id = $1", [who.sessionId]);
      const reader = alive.length > 0 ? who : await w.secondSession(who);
      for (const [id, what] of await noticeMap(reader))
        if (!before[label]?.has(id)) {
          got.push(`${label}:${what}`);
          fresh[label]?.push(id);
        }
    }
    expect(got.sort()).toEqual([...ev.notices].sort());

    // pushes: one per notice per registered phone, to that person's phone only, carrying nothing personal
    const expectedIds = Object.values(fresh).flat().sort();
    const sentIds = w.push.messages.map((m) => noticeIdOf(PushMessage.parse(m))).sort();
    expect(sentIds).toEqual(expectedIds);
    for (const [label, ids] of Object.entries(fresh))
      for (const id of ids)
        expect(w.push.messages.filter((m) => noticeIdOf(m) === id).map((m) => m.to)).toEqual([
          people[label]?.pushToken,
        ]);
    const text = JSON.stringify(w.push.messages);
    for (const secret of [
      s.org.orgName,
      s.org.leagueName,
      ...Object.values(people).flatMap((p) => [p.firstName, p.lastName, p.email, p.phone]),
      "admin_",
      "org_renamed",
    ])
      expect(text, secret).not.toContain(secret);
  });
});

describe("[FR-021, SC-006] league and organization creation are audited by the operator, and notify nobody", () => {
  it("one league.created and one org.created entry with the operator as actor, no notice", async () => {
    const org = await createOrg(w);
    const lg = await w.sql<{ actor_kind: string; actor_display_name: string; after: unknown }>(
      "select actor_kind, actor_display_name, after from audit.entry where action = 'league.created' and league_id = $1",
      [org.leagueId],
    );
    expect(lg).toHaveLength(1);
    expect(lg[0]).toMatchObject({ actor_kind: "operator", actor_display_name: "Sports app team" });
    expect(JSON.stringify(lg[0]?.after)).toContain(org.leagueName);
    const og = await w.sql<{ actor_kind: string; after: unknown }>(
      "select actor_kind, after from audit.entry where action = 'org.created' and organization_ids @> array[$1::uuid]",
      [org.orgId],
    );
    expect(og).toHaveLength(1);
    expect(og[0]?.actor_kind).toBe("operator");
    expect(JSON.stringify(og[0]?.after)).toContain(org.orgName);
    expect(
      await w.sql("select 1 from app.notice where organization_id = $1", [org.orgId]),
    ).toHaveLength(0);
  });

  it("an admin sees who set up their org: the 'org.created' entry has the operator as actor in the activity list", async () => {
    const org = await createOrg(w);
    const a = await w.signIn("ev-created");
    await setUpFirstAdmin(w, a, org.orgId);
    const items = (
      await a.get<{ items: { action: string; actor: { kind: string } }[] }>(
        `/v1/admin/orgs/${org.orgId}/activity`,
      )
    ).body.items;
    expect(items.find((i) => i.action === "org.created")?.actor).toEqual({ kind: "operator" });
  });
});

describe("[SC-006] the person an event concerns is told even if they are not an admin (outsider invitee)", () => {
  it("c, who is not an admin, gets the accepted and rejected notices as subject", async () => {
    const s = await scene("subj");
    const inv = await accepted(s);
    await s.a.post(`/v1/admin/invites/${inv.inviteId}/reject`);
    const kinds = [...(await noticeMap(s.c)).values()].sort();
    expect(kinds).toEqual([
      "admin_acceptance_awaiting_confirmation:subject",
      "admin_acceptance_rejected:subject",
    ]);
  });
});
