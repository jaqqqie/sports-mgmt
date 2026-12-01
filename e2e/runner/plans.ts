/**
 * Per-flow seeds and checks for the runner (T035): what the `# RUNNER:` comments in e2e/flows/*.yaml ask the
 * harness to do. Seeds run before the first segment and put `EMAIL`, `EMAIL2`, `INVITE_URL` in `c.env`.
 * `checks` run, in order, at the comments that say "via the API" / "with the admin API". Personas are
 * `@example.test`; nothing here prints an address, a token or a code.
 */
import { spawnSync } from "node:child_process";
import type { Harness, Persona } from "./harness.ts";
import type { Mailpit } from "./mailpit.ts";

export interface Ctx {
  h: Harness;
  mail: Mailpit;
  udid: string;
  scheme: string;
  linksHost: string;
  env: Record<string, string>;
  /** Filled by the seed of the flow that uses it. */
  s: State;
  variant?: string | undefined;
  pasteboard: () => string;
  /** Raw text of the simulator's pasteboard captured by the runner's last pbpaste step, by name (002). */
  copied: Record<string, string>;
  /** Dismiss the system Face ID sheet's Cancel button (the runner drives Maestro for it). */
  cancelFaceId: () => Promise<void>;
}

export interface State {
  alice: Persona;
  bob: Persona;
  child: { id: string };
  invite: { inviteId: string; url: string };
  // 002 (org admin with MFA)
  orgId: string;
  hal: Persona;
  ida: Persona;
  adminInvite: { inviteId: string; token: string };
}

export interface Plan {
  enroll?: boolean;
  variants?: string[];
  seed: (c: Ctx) => Promise<void>;
  checks?: ((c: Ctx) => Promise<void>)[];
  biometric?: (c: Ctx, kind: "match" | "nomatch") => Promise<void>;
}

const ALICE = { first: "Alice", last: "Rivera" };
const BOB = { first: "Bob", last: "Rivera" };
const CARLA = { first: "Carla", last: "Mendes" };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function assert(cond: unknown, what: string): asserts cond {
  if (!cond) throw new Error(`check failed: ${what}`);
}

async function alice(c: Ctx, key = "EMAIL", opts: { child?: boolean } = {}): Promise<Persona> {
  const a = await c.h.adult(c.h.email("alice"), ALICE);
  c.env[key] = a.email;
  c.s.alice = a;
  if (opts.child !== false) c.s.child = await c.h.createChild(a);
  return a;
}
async function bob(c: Ctx, key: string): Promise<Persona> {
  const b = await c.h.adult(c.h.email("bob"), BOB);
  c.env[key] = b.email;
  c.s.bob = b;
  await c.h.addGuardian(c.s.alice, c.s.child.id, b);
  return b;
}
const fresh = (c: Ctx, key = "EMAIL") => {
  c.env[key] = c.h.email("fresh");
};
async function pendingInvite(c: Ctx): Promise<void> {
  const inv = await c.h.invite(c.s.alice, c.s.child.id);
  c.s.invite = inv;
  c.env.INVITE_URL = inv.url;
}
const carla = (c: Ctx) => c.h.existing(c.env.EMAIL as string, CARLA);
const inviteStatus = async (c: Ctx) =>
  (
    await c.h.sql<{ status: string; close_reason: string | null }>(
      "select status::text, close_reason from app.guardian_invite where id = $1",
      [c.s.invite.inviteId],
    )
  )[0];
async function noticeKinds(p: Persona): Promise<string[]> {
  const r = await p.get<{ items: { kind: string }[] }>("/v1/notices?limit=50");
  assert(r.status === 200, "notices list");
  return r.body.items.map((i) => i.kind);
}

function notify(udid: string, name: string): void {
  spawnSync("xcrun", ["simctl", "spawn", udid, "notifyutil", "-p", name], { stdio: "ignore" });
}

const biometric: Plan["biometric"] = async (c, kind) => {
  await sleep(2000); // the sheet is up ~1.5 s after the app asks (research S2)
  if (kind === "match") {
    notify(c.udid, "com.apple.BiometricKit_Sim.pearl.match");
    await sleep(1500);
    return;
  }
  notify(c.udid, "com.apple.BiometricKit_Sim.pearl.nomatch");
  await sleep(1500);
  await c.cancelFaceId();
};

// ---------- 002: org admin with MFA ----------

const HAL = { first: "Hal", last: "Admin" };
const IDA = { first: "Ida", last: "Admin" };
const OLGA = { first: "Olga", last: "Plain" };
const adminLink = (token: string) => `sportsmgmt://a#t=${token}`;

/** League HCYFL and org Chargers (the operator's `league:create` and `org:create`). */
async function org(c: Ctx): Promise<void> {
  const league = await c.h.createLeague("HCYFL");
  c.s.orgId = await c.h.createOrg(league, "Chargers");
}
/** Hal (EMAIL) is the org's only admin, by the operator's first-admin invite, with no second step yet. */
async function halSolo(c: Ctx): Promise<Persona> {
  await org(c);
  const hal = await c.h.firstAdmin(c.s.orgId, c.h.email("hal"), HAL, {
    mfa: false,
    rpId: c.linksHost,
  });
  c.env.EMAIL = hal.email;
  c.s.hal = hal;
  return hal;
}
/** Ida (EMAIL2, second step set up) is the first admin; Hal (EMAIL) joined as co-admin and has no second step yet. */
async function duo(c: Ctx): Promise<void> {
  await org(c);
  const ida = await c.h.firstAdmin(c.s.orgId, c.h.email("ida"), IDA, { rpId: c.linksHost });
  const hal = await c.h.adult(c.h.email("hal"), HAL);
  await c.h.addCoAdmin(c.s.orgId, ida, hal);
  c.env.EMAIL = hal.email;
  c.env.EMAIL2 = ida.email;
  c.s.hal = hal;
  c.s.ida = ida;
}
/** Hal solo plus Ida (EMAIL2) as an adult with a profile and no role: the invitee the harness accepts for. */
async function halSoloAndPlainIda(c: Ctx): Promise<void> {
  await halSolo(c);
  const ida = await c.h.adult(c.h.email("ida"), IDA);
  c.env.EMAIL2 = ida.email;
  c.s.ida = ida;
}
const halId = (c: Ctx) => c.h.adultByEmail(c.env.EMAIL as string);
const adminToken = (c: Ctx) => c.h.adminTokenOf(c.copied.ADMIN_INVITE_URL as string);
async function status(p: Persona, path: string): Promise<number> {
  return (await p.get(path)).status;
}

const membershipStatuses = async (c: Ctx, p: Persona) =>
  (
    await c.h.sql<{ status: string; ended_by_kind: string | null }>(
      "select status::text, ended_by_kind::text from app.membership where organization_id = $1 and adult_id = $2 order by started_at",
      [c.s.orgId, p.userId],
    )
  ).map((r) => r.status);
const lookupState = async (p: Persona, token: string) =>
  (await p.post<{ state: string }>("/v1/admin-invites/lookup", { token })).body.state;
async function inviteByIda(c: Ctx, name: string, email: string) {
  const r = await c.s.ida.post<{ invite: { inviteId: string }; inviteUrl: string }>(
    `/v1/admin/orgs/${c.s.orgId}/invites`,
    { inviteeName: name, contact: { kind: "email", value: email } },
  );
  assert(r.status === 201, `Ida invites ${name} (answered ${r.status})`);
  return { inviteId: r.body.invite.inviteId, token: c.h.adminTokenOf(r.body.inviteUrl) };
}

const PLANS: Record<string, Plan> = {
  "us1-01-signin-code": { enroll: true, seed: async (c) => fresh(c) },
  "us1-02-magic-link": { seed: async (c) => fresh(c) },
  "us1-03-biometric-lock": { enroll: true, seed: async (c) => fresh(c), biometric },
  "us1-04-biometric-fallback": {
    enroll: true,
    seed: async (c) => void (await alice(c)),
    biometric,
  },
  "us1-05-add-child": { seed: async (c) => void (await alice(c, "EMAIL", { child: false })) },
  "us1-06-dob-invalid": { seed: async (c) => void (await alice(c, "EMAIL", { child: false })) },
  "us1-07-age-gate": {
    seed: async (c) => fresh(c),
    checks: [
      async (c) => {
        const email = c.env.EMAIL as string;
        assert(!(await c.h.authUserExists(email)), "no auth user for the under-18 address");
        assert(!(await c.h.adultRowExists(email)), "no adult row for the under-18 address");
      },
    ],
  },

  "us2-01-invite-share": {
    seed: async (c) => {
      await alice(c);
      // The share message names the inviter but never the child (contracts/api.md, FR-017): checked on a
      // separate family so the screen under test keeps its own state.
      const other = await c.h.adult(c.h.email("other"), ALICE);
      const kid = await c.h.createChild(other, { first: "Zebulon", last: "Quimby" });
      const r = await other.post<{ shareMessage: string }>(`/v1/children/${kid.id}/invites`, {
        inviteeName: "Someone",
        relationship: "other",
        contact: { kind: "email", value: "someone.invited@example.test" },
      });
      assert(r.status === 201, "share-message invite");
      assert(!String(r.body.shareMessage).includes("Zebulon"), "share message holds no child name");
    },
  },
  "us2-02-link-signed-out": {
    seed: async (c) => {
      await alice(c, "EMAIL2");
      await pendingInvite(c);
      fresh(c);
    },
  },
  "us2-03-accept-confirm": {
    seed: async (c) => {
      await alice(c, "EMAIL2");
      await pendingInvite(c);
      fresh(c);
    },
    checks: [
      async (c) => {
        const r = await (await carla(c)).get(`/v1/children/${c.s.child.id}`);
        assert(r.status === 404, "Carla has no access before confirmation");
      },
      async (c) => {
        const p = await carla(c);
        const r = await p.get<{ can: Record<string, boolean> }>(`/v1/children/${c.s.child.id}`);
        assert(r.status === 200, "Carla has access after confirmation");
        assert(
          !r.body.can.invite && !r.body.can.removeGuardians && !r.body.can.handOff,
          "Carla is not managing",
        );
      },
    ],
  },
  "us2-04-reject": {
    seed: async (c) => {
      await alice(c, "EMAIL2");
      await pendingInvite(c);
      fresh(c);
    },
    checks: [
      async (c) => {
        assert((await inviteStatus(c))?.status === "rejected", "invite is rejected");
        const p = await carla(c);
        assert((await p.get(`/v1/children/${c.s.child.id}`)).status === 404, "Carla has no access");
        assert(
          (await noticeKinds(p)).includes("acceptance_rejected"),
          "Carla's notice says it was not confirmed",
        );
      },
    ],
  },
  "us2-05-decline": {
    seed: async (c) => {
      await alice(c, "EMAIL2");
      await pendingInvite(c);
      fresh(c);
    },
    checks: [
      async (c) => {
        assert((await inviteStatus(c))?.status === "declined", "invite is declined");
        assert(
          (await noticeKinds(c.s.alice)).includes("invite_declined"),
          "Alice has an invite_declined notice",
        );
        assert(
          (await (await carla(c)).get(`/v1/children/${c.s.child.id}`)).status === 404,
          "Carla has no access",
        );
      },
    ],
  },
  "us2-06-invalid-link": {
    variants: ["revoked", "declined", "confirmed", "expired"],
    seed: async (c) => {
      await alice(c, "EMAIL2");
      await pendingInvite(c);
      const token = c.h.tokenOf(c.s.invite.url);
      switch (c.variant) {
        case "revoked":
          assert(
            (await c.s.alice.post(`/v1/invites/${c.s.invite.inviteId}/revoke`)).status === 204,
            "revoke",
          );
          break;
        case "declined": {
          const d = await c.h.adult(c.h.email("dan"), { first: "Dan", last: "Ortiz" });
          assert((await d.post("/v1/invites/decline", { token })).status === 204, "decline");
          break;
        }
        case "confirmed": {
          const d = await c.h.adult(c.h.email("dan"), { first: "Dan", last: "Ortiz" });
          assert((await d.post("/v1/invites/accept", { token })).status === 200, "accept");
          assert(
            (await c.s.alice.post(`/v1/invites/${c.s.invite.inviteId}/confirm`)).status === 200,
            "confirm",
          );
          break;
        }
        case "expired":
          await c.h.expireInvite(c.s.invite.inviteId);
          break;
      }
      fresh(c);
    },
    checks: [
      async (c) => {
        const r = await (await carla(c)).get<{ children: unknown[] }>("/v1/children");
        assert(
          r.status === 200 && r.body.children.length === 0,
          "Carla has no access to any child",
        );
      },
    ],
  },
  "us2-07-revoke": {
    seed: async (c) => void (await alice(c)),
    checks: [
      async (c) => {
        const rows = await c.h.sql<{ status: string }>(
          "select status::text from app.guardian_invite i join app.child ch on ch.id = i.child_id where ch.id = $1",
          [c.s.child.id],
        );
        assert(rows.length === 1 && rows[0]?.status === "revoked", "the invite is revoked");
      },
    ],
  },
  "us2-08-share-again": { seed: async (c) => void (await alice(c)) },
  "us2-09-coedit": {
    seed: async (c) => {
      await alice(c);
      await bob(c, "EMAIL2");
    },
  },
  "us2-10-non-managing": {
    seed: async (c) => {
      await alice(c, "ALICE_EMAIL");
      await bob(c, "EMAIL");
    },
  },

  "us3-01-remove": {
    seed: async (c) => {
      await alice(c);
      await bob(c, "EMAIL2");
    },
    checks: [
      async (c) => {
        assert(
          (await c.s.bob.get(`/v1/children/${c.s.child.id}`)).status === 404,
          "Bob's GET of the child is 404",
        );
        assert(
          (await noticeKinds(c.s.bob)).includes("guardian_removed"),
          "Bob has a guardian_removed notice",
        );
      },
    ],
  },
  "us3-02-removed-view": {
    seed: async (c) => {
      await alice(c, "EMAIL2");
      await bob(c, "EMAIL");
    },
    checks: [
      async (c) => {
        const d = await c.s.alice.get<{ guardians: { guardianshipId: string; isMe: boolean }[] }>(
          `/v1/children/${c.s.child.id}`,
        );
        const target = d.body.guardians.find((g) => !g.isMe);
        assert(target, "Bob's guardianship");
        const r = await c.s.alice.post(
          `/v1/children/${c.s.child.id}/guardians/${target.guardianshipId}/remove`,
        );
        assert(r.status === 204, "Alice removes Bob");
      },
    ],
  },
  "us3-03-handoff": {
    seed: async (c) => {
      await alice(c);
      await bob(c, "EMAIL2");
    },
    checks: [
      async (c) => {
        assert(
          (await noticeKinds(c.s.bob)).includes("managing_handed_off"),
          "Bob has managing_handed_off",
        );
      },
    ],
  },
  "us3-04-leave": {
    seed: async (c) => {
      await alice(c, "ALICE_EMAIL");
      await bob(c, "EMAIL");
    },
    checks: [
      async (c) => {
        assert(
          (await noticeKinds(c.s.alice)).includes("guardian_left"),
          "Alice has a guardian_left notice",
        );
        assert(
          (await c.s.bob.get(`/v1/children/${c.s.child.id}`)).status === 404,
          "Bob's GET of the child is 404",
        );
      },
    ],
  },
  "us3-05-managing-leave": {
    seed: async (c) => {
      await alice(c);
      await bob(c, "BOB_EMAIL");
    },
  },

  "edge-already-guardian": {
    seed: async (c) => {
      await alice(c, "ALICE_EMAIL");
      await bob(c, "EMAIL");
      await pendingInvite(c);
    },
    checks: [
      async (c) => {
        const s = await inviteStatus(c);
        assert(
          s?.status === "revoked" && s.close_reason === "already_guardian",
          "the invite is closed as already_guardian",
        );
        assert(
          (await c.s.bob.get(`/v1/children/${c.s.child.id}`)).status === 200,
          "Bob is still a guardian",
        );
      },
    ],
  },
  "edge-code-back": { seed: async (c) => fresh(c) },
  "edge-limit": {
    seed: async (c) => {
      await alice(c);
      for (const n of ["g1", "g2"]) {
        const g = await c.h.adult(c.h.email(n), BOB);
        await c.h.addGuardian(c.s.alice, c.s.child.id, g);
      }
      for (let i = 0; i < 5; i++)
        await c.h.invite(c.s.alice, c.s.child.id, { name: `Invitee ${i}` });
      const d = await c.s.alice.get<{ limits: { used: number } }>(`/v1/children/${c.s.child.id}`);
      assert(d.body.limits.used === 8, "8 guardians and invites in use");
    },
  },
  "edge-signout-everywhere": {
    // The persona's own session (from the admin API) is the "old phone": a second link for the same address
    // would be refused for 60 s, and it would block the phone's own code request too.
    seed: async (c) => {
      const a = await alice(c);
      assert((await a.get("/v1/children")).status === 200, "old phone's session works");
    },
    checks: [
      async (c) => {
        const r = await c.s.alice.get("/v1/children");
        assert(r.status === 401, "the old phone's session is dead");
      },
    ],
  },

  "nav-01-activity-child-back": {
    seed: async (c) => {
      await alice(c);
      const b = await bob(c, "BOB_EMAIL");
      for (let i = 0; i < 15; i++) {
        const r = await b.call("PATCH", `/v1/children/${c.s.child.id}`, {
          preferredName: `Nick${i}`,
        });
        assert(r.status === 200, "Bob edits the child");
      }
    },
  },
  "nav-04-tab-switch-keeps-stack": {
    seed: async (c) => {
      await alice(c);
      const b = await bob(c, "BOB_EMAIL");
      for (let i = 0; i < 15; i++) {
        const r = await b.call("PATCH", `/v1/children/${c.s.child.id}`, {
          preferredName: `Nick${i}`,
        });
        assert(r.status === 200, "Bob edits the child");
      }
    },
  },
  "nav-02-notice-back": {
    seed: async (c) => {
      await alice(c, "EMAIL2");
      await bob(c, "EMAIL");
      const d = await c.s.alice.get<{ guardians: { guardianshipId: string; isMe: boolean }[] }>(
        `/v1/children/${c.s.child.id}`,
      );
      const target = d.body.guardians.find((g) => !g.isMe);
      assert(target, "Bob's guardianship");
      const r = await c.s.alice.post(
        `/v1/children/${c.s.child.id}/guardians/${target.guardianshipId}/remove`,
      );
      assert(r.status === 204, "Alice removes Bob");
    },
  },
  "nav-03-child-back-to-kids": {
    // Sam is created first and the extras sort after him (first names Zed..), so Sam is at the top of the list
    // under either created-order or name-order sorting; the extras make the list scroll on every phone.
    seed: async (c) => {
      await alice(c);
      for (let i = 0; i < 12; i++)
        await c.h.createChild(c.s.alice, {
          first: `Zed${String.fromCharCode(97 + i)}`,
          last: "Rivera",
        });
    },
  },

  // ---------- 002: org admin with MFA (specs/002-org-admin-mfa/plan.md §Maestro e2e) ----------

  "admin-us1-01-first-admin-passkey": {
    seed: async (c) => {
      await org(c);
      c.env.EMAIL = c.h.email("hal");
      const inv = await c.h.operatorInvite(c.s.orgId, "Hal Admin", c.env.EMAIL);
      c.env.INVITE_URL = inv.url;
    },
    checks: [
      async (c) => {
        const id = await halId(c);
        assert(id, "Hal has an adult row");
        const m = await c.h.sql(
          "select 1 from app.membership where organization_id = $1 and adult_id = $2 and status = 'active'",
          [c.s.orgId, id],
        );
        assert(m.length === 1, "Hal is an active admin as soon as he accepts (US1-2)");
        const f = await c.h.sql("select 1 from app.mfa_factor where adult_id = $1", [id]);
        assert(f.length === 0, "no second step yet");
      },
      async (c) => {
        const id = (await halId(c)) as string;
        const f = await c.h.sql<{ kind: string; status: string }>(
          "select kind::text, status::text from app.mfa_factor where adult_id = $1",
          [id],
        );
        assert(
          f.length === 1 && f[0]?.kind === "passkey" && f[0].status === "active",
          "one active passkey",
        );
      },
    ],
  },
  "admin-us1-02-totp-fallback": {
    seed: async (c) => void (await halSolo(c)),
    checks: [
      async (c) => {
        const f = await c.h.factorsOf(c.s.hal);
        assert(
          f.length === 1 && f[0]?.kind === "totp" && f[0].status === "active",
          "one active totp factor",
        );
      },
    ],
  },
  "admin-us1-03-mfa-check": { seed: async (c) => void (await halSolo(c)) },
  "admin-us1-04-guardian-unaffected": {
    seed: async (c) => {
      await halSolo(c);
      await c.h.createChild(c.s.hal);
      const olga = await c.h.adult(c.h.email("olga"), OLGA);
      c.env.EMAIL2 = olga.email;
    },
  },
  "admin-us1-05-gate-before-admin": {
    seed: async (c) => void (await halSolo(c)),
    checks: [
      async (c) => {
        const o = c.s.orgId;
        assert(
          (await status(c.s.hal, "/v1/admin/orgs")) === 403,
          "org list refused without a check",
        );
        assert((await status(c.s.hal, `/v1/admin/orgs/${o}`)) === 403, "org page refused");
        const inv = await c.s.hal.post(`/v1/admin/orgs/${o}/invites`, {
          inviteeName: "Nobody",
          contact: { kind: "email", value: "nobody@example.test" },
        });
        assert(inv.status === 403, "invite refused");
        assert((await c.h.factorsOf(c.s.hal)).length === 0, "no factor row");
      },
      async (c) => {
        assert((await c.h.factorsOf(c.s.hal)).length === 0, "nothing was saved");
      },
    ],
  },

  "admin-us2-01-invite-coadmin": {
    seed: async (c) => void (await halSolo(c)),
    checks: [
      async (c) => {
        const r = await c.h.sql<{
          status: string;
          inviter_kind: string;
          invited_by_adult_id: string;
        }>(
          "select status::text, inviter_kind::text, invited_by_adult_id from app.admin_invite where organization_id = $1 and invitee_name = 'Ida Admin'",
          [c.s.orgId],
        );
        assert(r.length === 1 && r[0]?.status === "pending", "one pending invite for Ida Admin");
        assert(
          r[0]?.inviter_kind === "adult" && r[0].invited_by_adult_id === c.s.hal.userId,
          "created by Hal",
        );
      },
    ],
  },
  "admin-us2-02-accept-confirm": {
    seed: async (c) => void (await halSoloAndPlainIda(c)),
    checks: [
      async (c) => {
        const state = await c.h.acceptAdminInvite(c.s.ida, adminToken(c));
        assert(state === "awaiting_confirmation", "Ida waits for confirmation");
        assert((await membershipStatuses(c, c.s.ida)).length === 0, "Ida holds no membership yet");
      },
      async (c) => {
        assert(
          (await membershipStatuses(c, c.s.ida)).join() === "active",
          "Ida is an active admin after the confirmation",
        );
        assert((await c.h.factorsOf(c.s.ida)).length === 0, "Ida has no second step yet");
      },
    ],
  },
  "admin-us2-03-revoke-reshare": {
    seed: async (c) => void (await halSoloAndPlainIda(c)),
    checks: [
      async (c) => {
        assert(
          (await lookupState(c.s.ida, adminToken(c))) === "invalid",
          "the first link is invalid after Share again",
        );
      },
      async (c) => {
        const r = await c.h.sql<{ status: string }>(
          // Hal's own first-admin invite is confirmed; Ida's co-admin invite is the other row.
          "select status::text from app.admin_invite where organization_id = $1 and status <> 'confirmed'",
          [c.s.orgId],
        );
        assert(r.length === 1 && r[0]?.status === "revoked", "the invite is revoked");
        assert(
          (await lookupState(c.s.ida, adminToken(c))) === "invalid",
          "the first link stays invalid",
        );
      },
    ],
  },
  "admin-us2-04-invalid-link": {
    variants: ["revoked", "declined", "accepted", "expired"],
    seed: async (c) => {
      await org(c);
      c.s.ida = await c.h.firstAdmin(c.s.orgId, c.h.email("ida"), IDA, { rpId: c.linksHost });
      fresh(c);
      const inv = await inviteByIda(c, "Carla Mendes", c.env.EMAIL as string);
      c.s.adminInvite = inv;
      c.env.INVITE_URL = adminLink(inv.token);
      switch (c.variant) {
        case "revoked":
          assert(
            (await c.s.ida.post(`/v1/admin/invites/${inv.inviteId}/revoke`)).status === 204,
            "revoke",
          );
          break;
        case "declined": {
          const d = await c.h.adult(c.h.email("dan"), { first: "Dan", last: "Ortiz" });
          assert(
            (await d.post("/v1/admin-invites/decline", { token: inv.token })).status === 204,
            "decline",
          );
          break;
        }
        case "accepted": {
          const d = await c.h.adult(c.h.email("dan"), { first: "Dan", last: "Ortiz" });
          assert(
            (await c.h.acceptAdminInvite(d, inv.token)) === "awaiting_confirmation",
            "accept by someone else",
          );
          break;
        }
        case "expired":
          await c.h.expireAdminInvite(inv.inviteId);
          break;
      }
    },
    checks: [
      async (c) => {
        const id = await halId(c);
        assert(id, "Carla has an adult row");
        const m = await c.h.sql("select 1 from app.membership where adult_id = $1", [id]);
        assert(m.length === 0, "Carla holds no membership");
        const p = await c.h.existing(c.env.EMAIL as string, CARLA);
        const me = await p.get<{ admin: { orgCount: number } }>("/v1/me");
        assert(me.body.admin.orgCount === 0, "Carla has no Admin tab");
      },
    ],
  },
  "admin-us2-05-remove": {
    seed: async (c) => void (await duo(c)),
    checks: [
      async (c) => {
        assert((await membershipStatuses(c, c.s.ida)).join() === "removed", "Ida is removed");
        assert((await membershipStatuses(c, c.s.hal)).join() === "active", "Hal is still an admin");
        // No longer an active admin of the org: its page is 404 and her org list is empty (api.md: 404 before 403).
        assert(
          (await status(c.s.ida, `/v1/admin/orgs/${c.s.orgId}`)) === 404,
          "Ida is refused at once",
        );
        const orgs = await c.s.ida.get<{ orgs: unknown[] }>("/v1/admin/orgs");
        assert(orgs.status === 200 && orgs.body.orgs.length === 0, "Ida has no orgs");
        assert(
          (await noticeKinds(c.s.ida)).includes("admin_removed"),
          "Ida has an admin_removed notice",
        );
      },
    ],
  },
  "admin-us2-06-leave": {
    seed: async (c) => void (await duo(c)),
    checks: [
      async (c) => {
        assert((await membershipStatuses(c, c.s.hal)).join() === "left", "Hal has left");
        assert((await membershipStatuses(c, c.s.ida)).join() === "active", "Ida is still an admin");
        assert((await noticeKinds(c.s.ida)).includes("admin_left"), "Ida has an admin_left notice");
      },
    ],
  },
  "admin-us2-07-last-admin": {
    seed: async (c) => void (await halSolo(c)),
    checks: [
      async (c) => {
        assert(
          (await membershipStatuses(c, c.s.hal)).join() === "active",
          "Hal is still the admin",
        );
        assert((await c.h.activeAdminCount(c.s.orgId)) === 1, "the org still has its one admin");
      },
    ],
  },

  "admin-us3-02-coadmin-reset": {
    seed: async (c) => void (await duo(c)),
    checks: [
      async (c) => {
        const f = await c.h.factorsOf(c.s.ida);
        assert(
          f[0]?.status === "removed" && f[0].removed_reason === "co_admin_reset",
          "Ida's factor is removed by a co-admin reset",
        );
        // A reset ends every session Ida had (security review F1): her old one is refused outright.
        assert((await status(c.s.ida, "/v1/mfa")) === 401, "Ida's old session has ended");
        const ida = await c.h.existing(c.s.ida.email, IDA);
        const m = await ida.get<{ factor: unknown }>("/v1/mfa");
        assert(m.status === 200 && m.body.factor === null, "Ida has no factor");
        assert((await status(ida, "/v1/admin/orgs")) === 403, "Ida's admin reads are refused");
        assert((await membershipStatuses(c, c.s.ida)).join() === "active", "Ida is still an admin");
      },
    ],
  },
  "admin-us3-03-lockout": {
    seed: async (c) => void (await duo(c)),
    checks: [
      async (c) => {
        assert(
          (await noticeKinds(c.s.ida)).includes("admin_mfa_locked_out"),
          "Ida has an admin_mfa_locked_out notice",
        );
      },
    ],
  },

  "admin-nav-01-notice-to-confirm": {
    enroll: true,
    biometric,
    seed: async (c) => void (await halSoloAndPlainIda(c)),
    checks: [
      async (c) => {
        const state = await c.h.acceptAdminInvite(c.s.ida, adminToken(c));
        assert(state === "awaiting_confirmation", "Ida waits for confirmation");
      },
    ],
  },
  "admin-nav-02-removed-while-open": {
    seed: async (c) => void (await duo(c)),
    checks: [
      async (c) => {
        const m = await c.h.membershipId(c.s.orgId, c.s.hal);
        const r = await c.s.ida.post(`/v1/admin/orgs/${c.s.orgId}/admins/${m}/remove`);
        assert(r.status === 204, `Ida removes Hal (answered ${r.status})`);
      },
    ],
  },

  "admin-edge-limit": {
    seed: async (c) => {
      await duo(c);
      for (let i = 0; i < 8; i++)
        await inviteByIda(c, `Invitee ${i}`, `limit${i}.invited@example.test`);
      const d = await c.s.ida.get<{ limits: { used: number } }>(`/v1/admin/orgs/${c.s.orgId}`);
      assert(d.body.limits.used === 10, "10 admins and invites in use");
    },
  },
  "admin-edge-already-admin": {
    seed: async (c) => {
      await duo(c);
      const inv = await inviteByIda(c, "Hal Admin", c.env.EMAIL as string);
      c.env.INVITE_URL = adminLink(inv.token);
    },
    checks: [
      async (c) => {
        assert(
          (await membershipStatuses(c, c.s.hal)).join() === "active",
          "Hal has one active membership",
        );
        assert((await membershipStatuses(c, c.s.ida)).join() === "active", "Ida is still an admin");
      },
    ],
  },
  "a11y-02-admin-tour": { seed: async (c) => void (await duo(c)) },

  // Accessibility smoke and iPad smoke: one family each, no checks.
  "a11y-01-tour": {
    seed: async (c) => {
      await alice(c);
      await bob(c, "EMAIL2");
    },
  },
  "ipad-01-smoke": {
    seed: async (c) => {
      await alice(c);
      await bob(c, "EMAIL2");
    },
  },
};

export function planFor(base: string): Plan {
  const p = PLANS[base];
  if (!p) throw new Error(`no runner plan for flow ${base}`);
  return p;
}
