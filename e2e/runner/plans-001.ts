/** Runner plans for the 001 flows (family profiles) and the a11y/iPad smoke flows. Shared helpers: plans.ts. */
import type { Persona } from "./harness.ts";
import {
  alice,
  assert,
  biometric,
  bob,
  CARLA,
  type Ctx,
  fresh,
  noticeKinds,
  type Plan,
  pendingInvite,
} from "./plans.ts";

/**
 * The accepter of an invite: an adult with a profile (the phone signs in with a session link, so no profile screen).
 */
async function accepter(c: Ctx): Promise<Persona> {
  const p = await c.h.adult(c.h.email("carla"), CARLA);
  c.env.EMAIL = p.email;
  c.s.carla = p;
  return p;
}

export const PLANS_001: Record<string, Plan> = {
  "us1-01-signin-code": { enroll: true, seed: async (c) => fresh(c) },
  "us1-02-magic-link": { seed: async (c) => fresh(c) },
  "us1-03-biometric-lock": { enroll: true, seed: async (c) => fresh(c), biometric },
  "us1-04-biometric-fallback": {
    enroll: true,
    seed: async (c) => void (await alice(c)),
    biometric,
  },
  "us1-05-add-child": { seed: async (c) => void (await alice(c, "EMAIL", { child: false })) },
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

  "us2-02-link-signed-out": {
    seed: async (c) => {
      await alice(c, "EMAIL2");
      fresh(c);
      await pendingInvite(c, c.env.EMAIL as string);
    },
  },
  "us2-03-accept-confirm": {
    seed: async (c) => {
      await alice(c, "EMAIL2");
      await accepter(c);
      await pendingInvite(c, c.env.EMAIL as string);
    },
    checks: [
      async (c) => {
        const r = await c.s.carla.get(`/v1/children/${c.s.child.id}`);
        assert(r.status === 404, `Carla has no access before she accepts (got ${r.status})`);
      },
      async (c) => {
        const p = c.s.carla;
        const r = await p.get<{ can: Record<string, boolean> }>(`/v1/children/${c.s.child.id}`);
        assert(r.status === 200, "Carla has access as soon as she accepts (025)");
        assert(
          !r.body.can.invite && !r.body.can.removeGuardians && !r.body.can.handOff,
          "Carla is not managing",
        );
      },
    ],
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

  "edge-code-back": { seed: async (c) => fresh(c) },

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
