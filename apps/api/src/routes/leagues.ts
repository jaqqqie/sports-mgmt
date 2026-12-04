import { LeagueActivityQuery, LeagueIdParams } from "@sm/contracts";
import { Hono } from "hono";
import type { AppEnv } from "../context.js";
import { asCaller } from "../db/as-user.js";
import { requireLeaguePermission } from "../db/queries/authz.js";
import { decodeCursor } from "../db/queries/cursor.js";
import { getLeagueDetail, listLeagueActivity, listLeagues } from "../db/queries/leagues.js";
import type { AppDeps } from "../deps.js";
import { ApiProblem, parseWith } from "../middleware/errors.js";

/**
 * contracts/api.md (008b). Same order of refusals as the org routes: the permission not held in the league -> 404
 * `not_found`, held but its second step is stale -> 403 `mfa_required`. Reads only; there are no league writes.
 */
export function leagueRoutes(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.get("/admin/leagues", async (c) => {
    const leagues = await asCaller(deps.sql, c, listLeagues);
    return c.json({ leagues });
  });

  app.get("/admin/leagues/:leagueId", async (c) => {
    const { leagueId } = parseWith(LeagueIdParams, c.req.param());
    const detail = await asCaller(deps.sql, c, async (tx) => {
      await requireLeaguePermission(tx, leagueId, "league.read");
      return getLeagueDetail(tx, leagueId);
    });
    if (!detail) throw ApiProblem.of("not_found");
    return c.json(detail);
  });

  app.get("/admin/leagues/:leagueId/activity", async (c) => {
    const { leagueId } = parseWith(LeagueIdParams, c.req.param());
    const query = parseWith(LeagueActivityQuery, c.req.query());
    const cursor = decodeCursor(query.cursor, /^\d{1,19}$/);
    const page = await asCaller(deps.sql, c, async (tx) => {
      await requireLeaguePermission(tx, leagueId, "league_activity.read");
      return listLeagueActivity(tx, leagueId, query.limit, cursor);
    });
    return c.json(page);
  });

  return app;
}
