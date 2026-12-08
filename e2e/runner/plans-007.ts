/**
 * Runner plans for the 007 flows (office staff: registrar and treasurer). Same cast as 006 (plans-006.ts): Ida (harness,
 * MFA-checked) seeds and acts through the admin API; Hal (EMAIL, a co-admin without a second step) is on the phone as the
 * admin, except in the read-only flow, where the registrar is on the phone as EMAIL. The new people of the spec's examples are
 * harness adults with a profile: Priya Natarajan, Tom Becker and Jordan Ellis. Office staff are made the way the app makes
 * them: an invite with a role, the invitee accepts, an admin confirms. The harness names the role keys because it speaks to
 * the API; nothing in the app does. These flows are written and validated statically; they are not run (simulator runs are
 * paused, release blocker 18).
 */
import type { Persona } from "./harness.ts";
import { assert, type Ctx, type Plan } from "./plans.ts";
import { K2, staffWorld, team } from "./plans-006.ts";

const REGISTRAR = "registrar";
const TREASURER = "treasurer";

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

/** `who` holds `roleKey` (an org-wide office role): Ida invites, `who` accepts, Ida confirms. */
async function office(c: Ctx, who: Who, roleKey: string): Promise<Persona> {
  const p = (c.s.people[who] as Persona | undefined) ?? (await person(c, who));
  const inv = await c.h.inviteStaff(c.s.ida, c.s.orgId, {
    name: `${p.firstName} ${p.lastName}`,
    email: p.email,
    roleKey,
  });
  const state = await c.h.acceptAdminInvite(p, inv.token);
  assert(state === "awaiting_confirmation", `${who} waits for confirmation (${state})`);
  await c.h.confirmStaffInvite(c.s.ida, inv);
  return p;
}

/** The example staff of the 007 spec on top of 006's world: Priya (registrar and assistant on K–2nd Navy), Tom (treasurer). */
async function officeWorld(c: Ctx): Promise<void> {
  await staffWorld(c);
  const priya = await office(c, "priya", REGISTRAR);
  await c.h.addCoach(c.s.orgId, c.s.ida, priya, {
    teamId: team(c, `${K2} Navy`),
    position: "assistant",
  });
  await office(c, "tom", TREASURER);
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
          "the invite is closed once confirmed",
        );
        // Jordan set up the second step on the phone, which ended the harness's session: sign it in again.
        await c.h.reSignIn(jordan);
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
  "office-007-us2-readonly": {
    seed: async (c) => {
      await staffWorld(c);
      const priya = await office(c, "priya", REGISTRAR);
      // The registrar is the person on the phone (EMAIL): no admin is signed in, so no co-admin is needed.
      c.env.EMAIL = priya.email;
    },
    checks: [
      async (c) => {
        const priya = c.s.people.priya as Persona;
        // Priya set up the second step on the phone, which ended the harness's session; the new one has not passed
        // it, so her permissions are read from the database rather than the (second-step-gated) org detail.
        await c.h.reSignIn(priya);
        const perms = await c.h.sql<{ p: string }>(
          `select distinct rp.permission_key::text as p
             from app.membership m join app.role_permission rp on rp.role_key = m.role
            where m.organization_id = $1 and m.adult_id = $2 and m.status = 'active' order by 1`,
          [c.s.orgId, priya.userId],
        );
        assert(
          perms.map((r) => r.p).join() === "season_setup.read",
          `Priya reads season setup only (${perms.map((r) => r.p).join()})`,
        );
        const staff = await priya.get(`/v1/admin/orgs/${c.s.orgId}/staff`);
        assert(staff.status === 404, `the Staff page is not hers (${staff.status})`);
      },
    ],
  },
  "admin-staff-007-us3-office-cards": {
    seed: async (c) => {
      await officeWorld(c);
      const jordan = await person(c, "jordan");
      await c.h.inviteStaff(c.s.ida, c.s.orgId, {
        name: "Jordan Ellis",
        email: jordan.email,
        roleKey: REGISTRAR,
      });
    },
  },
  "admin-staff-007-us4-remove-as": {
    seed: async (c) => {
      await officeWorld(c);
    },
    checks: [
      async (c) => {
        assert(
          (await roles(c, "priya")) === "coach",
          `Priya stays a coach (${await roles(c, "priya")})`,
        );
        const page = await c.h.staffPage(c.s.ida, c.s.orgId);
        const row = page.people.find((x) => x.firstName === "Priya");
        assert(
          row?.assignments.map((a) => `${a.teamName}:${a.position}`).join() ===
            `${K2} Navy:assistant`,
          "Priya is still assistant on K–2nd Navy",
        );
      },
      async (c) => {
        const page = await c.h.staffPage(c.s.ida, c.s.orgId);
        assert(!page.people.some((x) => x.firstName === "Priya"), "Priya is off staff");
        assert(
          page.people.some((x) => x.firstName === "Tom"),
          "Tom is untouched",
        );
      },
    ],
  },
};
