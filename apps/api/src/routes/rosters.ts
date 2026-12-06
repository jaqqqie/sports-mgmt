import { AddPlayersRequest, DivisionRosterParams, TeamParams } from "@sm/contracts";
import { Hono } from "hono";
import type { AppEnv } from "../context.js";
import { asCaller } from "../db/as-user.js";
import { permissionsIn, requirePermission } from "../db/queries/authz.js";
import { addPlayersToTeam, divisionOfTeam, getDivisionRoster } from "../db/queries/rosters.js";
import { requireDivisionInSeason, requireSeasonInOrg } from "../db/queries/seasons.js";
import { requireTeamInSeason } from "../db/queries/teams.js";
import type { AppDeps } from "../deps.js";
import { parseJson, parseWith } from "../middleware/errors.js";
import { withRosterConflict } from "./withConflict.js";

/**
 * contracts/api.md (010) "Admin". The gate first (`registrations.read` for the read, `rosters.manage` for the write:
 * not held -> 404, no fresh second step -> 403), then the ids in the path (410), then the command, which repeats the
 * gate and decides every rule under its locks. The dispatcher is kicked after a write: the notices are queued.
 */
export function rosterRoutes(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const base = "/admin/orgs/:orgId/seasons/:seasonId";

  app.get(`${base}/divisions/:divisionId/roster`, async (c) => {
    const { orgId, seasonId, divisionId } = parseWith(DivisionRosterParams, c.req.param());
    return c.json(
      await asCaller(deps.sql, c, async (tx) => {
        await requirePermission(tx, orgId, "registrations.read");
        await requireSeasonInOrg(tx, orgId, seasonId);
        await requireDivisionInSeason(tx, orgId, seasonId, divisionId);
        const mayManage = (await permissionsIn(tx, orgId)).includes("rosters.manage");
        return getDivisionRoster(tx, orgId, seasonId, divisionId, mayManage);
      }),
    );
  });

  app.post(`${base}/teams/:teamId/players`, async (c) => {
    const { orgId, seasonId, teamId } = parseWith(TeamParams, c.req.param());
    const body = await parseJson(c, AddPlayersRequest);
    const out = await withRosterConflict(deps, c, { orgId }, async (tx) => {
      await requirePermission(tx, orgId, "rosters.manage");
      await requireSeasonInOrg(tx, orgId, seasonId);
      await requireTeamInSeason(tx, orgId, seasonId, teamId);
      const result = await addPlayersToTeam(tx, orgId, teamId, body.items);
      const divisionId = await divisionOfTeam(tx, orgId, teamId);
      const roster = await getDivisionRoster(tx, orgId, seasonId, divisionId, true);
      return { ...roster, result };
    });
    deps.kickDispatcher();
    return c.json(out);
  });

  return app;
}
