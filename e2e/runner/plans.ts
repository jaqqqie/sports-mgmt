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
  /** Dismiss the system Face ID sheet's Cancel button (the runner drives Maestro for it). */
  cancelFaceId: () => Promise<void>;
}

export interface State {
  alice: Persona;
  bob: Persona;
  child: { id: string };
  invite: { inviteId: string; url: string };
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
