/**
 * Runner plans for the 007 flows (office staff: registrar and treasurer). Same cast as 006 (plans-006.ts): Ida (harness)
 * seeds and acts through the admin API; Hal (EMAIL, a co-admin) is on the phone as the
 * admin, except in the read-only flow, where the registrar is on the phone as EMAIL. The new people of the spec's examples are
 * harness adults with a profile: Priya Natarajan, Tom Becker and Jordan Ellis. Office staff are made the way the app makes
 * them: an invite with a role, the invitee accepts. The harness names the role keys because it speaks to
 * the API; nothing in the app does. These flows are written and validated statically; they are not run (simulator runs are
 * paused, release blocker 18).
 */
import type { Persona } from "./harness.ts";
import { assert, type Ctx, type Plan } from "./plans.ts";
import { staffWorld } from "./plans-006.ts";

const REGISTRAR = "registrar";

const NAMES = {
  priya: { first: "Priya", last: "Natarajan" },
  tom: { first: "Tom", last: "Becker" },
  jordan: { first: "Jordan", last: "Ellis" },
} as const;
type Who = keyof typeof NAMES;

/** A harness adult with a profile and no role, kept in `c.s.people[who]`. */
async function person(c: Ctx, who: Who): Promise<Persona> {
  const p = await c.h.adult(c.h.email(who), NAMES[who]);
  c.s.people[who] = p;
  return p;
}

const roles = async (c: Ctx, who: Who): Promise<string> => {
  const p = c.s.people[who] as Persona;
  const page = await c.h.staffPage(c.s.ida, c.s.orgId);
  const row = page.people.find((x) => x.adultId === p.userId);
  return (row?.memberships.map((m) => m.roleKey) ?? []).sort().join();
};

export const PLANS_007: Record<string, Plan> = {
  "admin-staff-007-us1-invite-registrar": {
    seed: async (c) => {
      await staffWorld(c);
      const jordan = await person(c, "jordan");
      c.env.EMAIL2 = jordan.email;
    },
    checks: [
      async (c) => {
        const jordan = c.s.people.jordan as Persona;
        assert((await roles(c, "jordan")) === REGISTRAR, "Jordan is an active registrar");
        const page = await c.h.staffPage(c.s.ida, c.s.orgId);
        assert(
          !page.invites.some((i) => i.inviteeName === "Jordan Ellis"),
          "the invite is closed once accepted",
        );
        const me = await jordan.get<{
          admin: { orgCount: number; receivesUpdates: boolean };
          teams: { count: number; memberOrgCount: number };
        }>("/v1/me");
        assert(
          me.body.admin.orgCount === 1 &&
            me.body.admin.receivesUpdates === false &&
            me.body.teams.count === 0 &&
            me.body.teams.memberOrgCount === 1,
          "Jordan has the Admin tab, no admin updates, no teams, and staff notices for one org",
        );
      },
    ],
  },
};
