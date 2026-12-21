/**
 * Runner plans for the 008b flows (league admin). The operator's side is done through the harness, as the CLI does it:
 * `ops.create_league`, `ops.create_org`, `ops.create_league_admin_invite` (`league:invite-admin`). Written and validated
 * statically; not run (simulator runs are paused; release blocker 24).
 */

import { assert, type Plan } from "./plans.ts";

const HCYFL = "Hill Country Youth Football and Cheer";
const CTYFL = "Central Texas Youth Football League";
const MEMBERS = [
  "Boerne Youth Chargers",
  "Comfort Youth Bobcats",
  "Fredericksburg Youth Football",
  "Kerrville Youth Football",
];

/**
 * The spec's example world: HCYFL with four members, CTYFL with one, Wimberley standalone. Returns the id of HCYFL and of
 * its first member (the Chargers, `c.s.orgId`).
 */
async function world(c: Parameters<Plan["seed"]>[0]): Promise<string> {
  const hcyfl = await c.h.createLeague(HCYFL);
  c.s.leagueId = hcyfl;
  const ids: string[] = [];
  for (const name of MEMBERS) ids.push(await c.h.createOrg(hcyfl, name));
  c.s.orgId = ids[0] as string;
  const ctyfl = await c.h.createLeague(CTYFL);
  await c.h.createOrg(ctyfl, "Round Rock Youth Football");
  await c.h.createOrg(null, "Wimberley Youth Football");
  return hcyfl;
}

export const PLANS_008B: Record<string, Plan> = {
  // SC-001, counted on the phone: one operator command, one link; on the phone sign-in, Accept, second-step setup, nothing else.
  "admin-008b-us1-league-admin": {
    seed: async (c) => {
      const hcyfl = await world(c);
      c.env.EMAIL = c.h.email("carla");
      // A second, open invite (Glenn Hartley): the League admins card shows it as "Invite pending".
      await c.h.leagueAdminInvite(hcyfl, "Glenn Hartley", c.h.email("glenn"));
      const inv = await c.h.leagueAdminInvite(hcyfl, "Carla Mendez", c.env.EMAIL);
      c.env.INVITE_URL = inv.url;
    },
    checks: [
      async (c) => {
        const carla = await c.h.adultByEmail(c.env.EMAIL as string);
        assert(carla !== undefined, "Carla signed up on the phone");
        assert(
          (await c.h.leagueMemberships(c.s.leagueId, carla)) === 1,
          "Carla is a league admin of HCYFL, once",
        );
        const org = await c.h.sql<{ n: string }>(
          "select count(*)::text as n from app.membership where adult_id = $1",
          [carla],
        );
        assert(org[0]?.n === "0", "being a league admin gave her no role in any organization");
        const invites = await c.h.sql<{ status: string }>(
          "select status::text from app.league_invite where league_id = $1 and invitee_name = 'Carla Mendez'",
          [c.s.leagueId],
        );
        assert(
          invites.length === 1 && invites[0]?.status === "confirmed",
          "her invite was accepted, and is used up",
        );
      },
    ],
  },
  // US2: the Chargers' first admin (Dana, on the phone, EMAIL) is made a league admin of HCYFL too.
  "admin-008b-us2-dual-role": {
    seed: async (c) => {
      const hcyfl = await world(c);
      const dana = await c.h.firstAdmin(
        c.s.orgId,
        c.h.email("dana"),
        { first: "Dana", last: "Whitfield" },
        { mfa: false, rpId: c.linksHost },
      );
      c.s.hal = dana;
      c.env.EMAIL = dana.email;
      const inv = await c.h.leagueAdminInvite(hcyfl, "Dana Whitfield", dana.email);
      const accepted = await c.h.acceptAdminInvite(dana, c.h.adminTokenOf(inv.url));
      assert(accepted.state === "admin", `Dana's league invite answered ${accepted.state}`);
    },
    checks: [
      async (c) => {
        const dana = c.s.hal.userId;
        assert((await c.h.leagueMemberships(c.s.leagueId, dana)) === 1, "Dana is a league admin");
        const orgs = await c.h.sql<{ organization_id: string }>(
          "select organization_id from app.membership where adult_id = $1 and status = 'active'",
          [dana],
        );
        assert(
          orgs.length === 1 && orgs[0]?.organization_id === c.s.orgId,
          "Dana is an admin of the Chargers only: the league role added no organization role",
        );
      },
    ],
  },
};
