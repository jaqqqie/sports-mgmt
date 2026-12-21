/** Runner plans for the 001 flows (family profiles) and the a11y/iPad smoke flows. Shared helpers: plans.ts. */
import type { Persona } from "./harness.ts";
import {
  ALICE,
  alice,
  assert,
  BOB,
  biometric,
  bob,
  CARLA,
  type Ctx,
  fresh,
  inviteStatus,
  noticeKinds,
  type Plan,
  pendingInvite,
} from "./plans.ts";

/**
 * The accepter of us2-03…06: an adult with a profile (the phone signs in with a session link, so no profile screen).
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
  "us2-04-reject": {
    seed: async (c) => {
      await alice(c, "EMAIL2");
      await accepter(c);
      await pendingInvite(c, c.env.EMAIL as string);
    },
    checks: [
      async (c) => {
        // 025: there is no reject step; this flow awaits its phone repair (release blocker 39). Until then the
        // plan only checks the state before Carla acts: the invite is open and she has no access.
        assert((await inviteStatus(c))?.status === "pending", "invite is still open");
        assert(
          (await c.s.carla.get(`/v1/children/${c.s.child.id}`)).status === 404,
          "Carla has no access",
        );
      },
    ],
  },
  "us2-05-decline": {
    seed: async (c) => {
      await alice(c, "EMAIL2");
      await accepter(c);
      await pendingInvite(c, c.env.EMAIL as string);
    },
    checks: [
      async (c) => {
        assert((await inviteStatus(c))?.status === "declined", "invite is declined");
        assert(
          (await noticeKinds(c.s.alice)).includes("invite_declined"),
          "Alice has an invite_declined notice",
        );
        assert(
          (await c.s.carla.get(`/v1/children/${c.s.child.id}`)).status === 404,
          "Carla has no access",
        );
      },
    ],
  },
  "us2-06-invalid-link": {
    variants: ["revoked", "declined", "confirmed", "expired"],
    seed: async (c) => {
      await alice(c, "EMAIL2");
      // the closing person is Dan, who signs in with the invited address; the phone's Carla opens the dead link
      const dan = c.h.email("dan");
      await pendingInvite(c, dan);
      const token = c.h.tokenOf(c.s.invite.url);
      switch (c.variant) {
        case "revoked":
          assert(
            (await c.s.alice.post(`/v1/invites/${c.s.invite.inviteId}/revoke`)).status === 204,
            "revoke",
          );
          break;
        case "declined": {
          const d = await c.h.adult(dan, { first: "Dan", last: "Ortiz" });
          assert((await d.post("/v1/invites/decline", { token })).status === 204, "decline");
          break;
        }
        case "confirmed": {
          const d = await c.h.adult(dan, { first: "Dan", last: "Ortiz" });
          assert((await d.post("/v1/invites/accept", { token })).status === 200, "accept");
          break;
        }
        case "expired":
          await c.h.expireInvite(c.s.invite.inviteId);
          break;
      }
      await accepter(c);
    },
    checks: [
      async (c) => {
        const r = await c.s.carla.get<{ children: unknown[] }>("/v1/children");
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
      await pendingInvite(c, c.env.EMAIL as string);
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
    // would make the phone's own code request for this address get a 429 for 60 s (spike S1a).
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
