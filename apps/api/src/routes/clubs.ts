import { ClubSearchRequest, LeagueIdParams, OrgIdParams, SaveListingRequest } from "@sm/contracts";
import { Hono } from "hono";
import type { AppEnv } from "../context.js";
import { asCaller } from "../db/as-user.js";
import { requireLeaguePermission, requirePermission } from "../db/queries/authz.js";
import {
  findClubs,
  lastLeagueListingChange,
  lastOrgListingChange,
  leagueListing,
  orgListing,
  publicClub,
  publicLeague,
  setLeagueListing,
  setOrgListing,
} from "../db/queries/clubs.js";
import type { AppDeps } from "../deps.js";
import { parseJson, parseWith } from "../middleware/errors.js";
import { CLUB_SEARCH_RULES, rateLimit } from "../middleware/rate-limit.js";
import { withListingConflict } from "./withConflict.js";

/**
 * 046 find a club. Parent reads: any adult with a profile; private and unknown are the same 404. The listing routes:
 * the permission not held in the path's club or league -> 404. The search words travel in the body, so no log has them.
 */
export function clubRoutes(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const searchLimit = rateLimit(deps.limiter, "club-search", CLUB_SEARCH_RULES);

  app.post("/clubs/search", searchLimit, async (c) => {
    const { query } = await parseJson(c, ClubSearchRequest);
    return c.json(await asCaller(deps.sql, c, (tx) => findClubs(tx, query)));
  });

  app.get("/clubs/orgs/:orgId", async (c) => {
    const { orgId } = parseWith(OrgIdParams, c.req.param());
    return c.json(await asCaller(deps.sql, c, (tx) => publicClub(tx, orgId)));
  });

  app.get("/clubs/leagues/:leagueId", async (c) => {
    const { leagueId } = parseWith(LeagueIdParams, c.req.param());
    return c.json(await asCaller(deps.sql, c, (tx) => publicLeague(tx, leagueId)));
  });

  app.get("/admin/orgs/:orgId/listing", async (c) => {
    const { orgId } = parseWith(OrgIdParams, c.req.param());
    const listing = await asCaller(deps.sql, c, async (tx) => {
      await requirePermission(tx, orgId, "listing.manage");
      return orgListing(tx, orgId);
    });
    return c.json(listing);
  });

  app.put("/admin/orgs/:orgId/listing", async (c) => {
    const { orgId } = parseWith(OrgIdParams, c.req.param());
    const body = await parseJson(c, SaveListingRequest);
    const listing = await withListingConflict(
      deps,
      c,
      async (tx) => {
        await requirePermission(tx, orgId, "listing.manage");
        await setOrgListing(tx, orgId, body);
        return orgListing(tx, orgId);
      },
      async (tx) => {
        await requirePermission(tx, orgId, "listing.manage");
        return lastOrgListingChange(tx, orgId);
      },
    );
    return c.json(listing);
  });

  app.get("/admin/leagues/:leagueId/listing", async (c) => {
    const { leagueId } = parseWith(LeagueIdParams, c.req.param());
    const listing = await asCaller(deps.sql, c, async (tx) => {
      await requireLeaguePermission(tx, leagueId, "league_listing.manage");
      return leagueListing(tx, leagueId);
    });
    return c.json(listing);
  });

  app.put("/admin/leagues/:leagueId/listing", async (c) => {
    const { leagueId } = parseWith(LeagueIdParams, c.req.param());
    const body = await parseJson(c, SaveListingRequest);
    const listing = await withListingConflict(
      deps,
      c,
      async (tx) => {
        await requireLeaguePermission(tx, leagueId, "league_listing.manage");
        await setLeagueListing(tx, leagueId, body);
        return leagueListing(tx, leagueId);
      },
      async (tx) => {
        await requireLeaguePermission(tx, leagueId, "league_listing.manage");
        return lastLeagueListingChange(tx, leagueId);
      },
    );
    return c.json(listing);
  });

  return app;
}
