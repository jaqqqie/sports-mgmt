import {
  AddLeagueClubRequest,
  LeagueActivityQuery,
  LeagueIdParams,
  NameRequest,
  StartRequest,
} from "@sm/contracts";
import { Hono } from "hono";
import type { AppEnv } from "../context.js";
import { asCaller } from "../db/as-user.js";
import { addLeagueClub, renameWaiting, sendAgain, startLeague } from "../db/queries/approval.js";
import { requireLeaguePermission } from "../db/queries/authz.js";
import { decodeCursor } from "../db/queries/cursor.js";
import { getLeagueDetail, listLeagueActivity, listLeagues } from "../db/queries/leagues.js";
import type { AppDeps } from "../deps.js";
import { ApiProblem, parseJson, parseWith } from "../middleware/errors.js";

/**
 * contracts/api.md (008b). Same order of refusals as the org routes: the permission not held in the league -> 404
 * `not_found`. The writes (051: start a league,
 * add a club, correct the name, send again) leave every check to their command.
 */
export function leagueRoutes(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.get("/admin/leagues", async (c) => {
    const leagues = await asCaller(deps.sql, c, listLeagues);
    return c.json({ leagues });
  });

  app.post("/admin/leagues", async (c) => {
    const { id, name } = await parseJson(c, StartRequest);
    const replayed = await asCaller(deps.sql, c, (tx) => startLeague(tx, id, name));
    return c.json({ id }, replayed ? 200 : 201);
  });

  app.post("/admin/leagues/:leagueId/clubs", async (c) => {
    const { leagueId } = parseWith(LeagueIdParams, c.req.param());
    const club = await parseJson(c, AddLeagueClubRequest);
    const replayed = await asCaller(deps.sql, c, (tx) => addLeagueClub(tx, leagueId, club));
    return c.json({ id: club.id }, replayed ? 200 : 201);
  });

  app.patch("/admin/leagues/:leagueId", async (c) => {
    const { leagueId } = parseWith(LeagueIdParams, c.req.param());
    const { name } = await parseJson(c, NameRequest);
    await asCaller(deps.sql, c, (tx) => renameWaiting(tx, "league", leagueId, name));
    return c.body(null, 204);
  });

  app.post("/admin/leagues/:leagueId/send-again", async (c) => {
    const { leagueId } = parseWith(LeagueIdParams, c.req.param());
    const { name } = await parseJson(c, NameRequest);
    await asCaller(deps.sql, c, (tx) => sendAgain(tx, "league", leagueId, name));
    return c.body(null, 204);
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
