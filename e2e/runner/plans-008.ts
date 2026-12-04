/**
 * Runner plans for the 008 flows (league layer). The standalone org is made the way the operator makes it: `org:create` with
 * no league, then its first-admin invite. Written and validated statically; not run (simulator runs are paused, release blocker 18).
 */

import { assert, type Plan } from "./plans.ts";
import { wizardDates } from "./plans-004.ts";

const HAL = { first: "Hal", last: "Admin" };

export const PLANS_008: Record<string, Plan> = {
  "admin-008-standalone-org": {
    seed: async (c) => {
      c.s.orgId = await c.h.createOrg(null, "Wimberley Youth Football");
      c.env.EMAIL = c.h.email("hal");
      const inv = await c.h.operatorInvite(c.s.orgId, `${HAL.first} ${HAL.last}`, c.env.EMAIL);
      c.env.INVITE_URL = inv.url;
      // The new season's dates, from the runner's UTC day: the start lands 20+ days on, so it is future in any org time zone.
      wizardDates(c, new Date().toISOString().slice(0, 10));
    },
    checks: [
      async (c) => {
        const org = await c.h.sql<{ league_id: string | null }>(
          "select league_id from app.organization where id = $1",
          [c.s.orgId],
        );
        assert(org.length === 1 && org[0]?.league_id === null, "the org has no league");
        const seasons = await c.h.sql<{ name: string }>(
          "select name from app.season where organization_id = $1",
          [c.s.orgId],
        );
        assert(
          seasons.length === 1 && seasons[0]?.name === "Fall 2027",
          "Hal created one season, Fall 2027",
        );
      },
    ],
  },
};
