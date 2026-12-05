import {
  DivisionParams,
  TeamCreateRequest,
  TeamParams,
  TeamUpdateRequest,
  VersionRequest,
} from "@sm/contracts";
import { Hono } from "hono";
import type { AppEnv } from "../context.js";
import { asCaller } from "../db/as-user.js";
import { requirePermission } from "../db/queries/authz.js";
import {
  requireDivisionInSeason,
  requireSeasonInOrg,
  seasonDetailOrGone,
} from "../db/queries/seasons.js";
import {
  addTeam,
  archiveTeam,
  deleteTeam,
  requireTeamInSeason,
  restoreTeam,
  updateTeam,
} from "../db/queries/teams.js";
import type { AppDeps } from "../deps.js";
import { linksOf } from "../links/config.js";
import { parseJson, parseWith } from "../middleware/errors.js";
import { withConflict } from "./withConflict.js";

/**
 * contracts/api.md (005) "Teams". Same order as the season routes: the `season_setup.manage` gate, then the ids in the path (410), then
 * the command, which repeats the gate and decides every rule (the move target included) under the org lock.
 * Every body is the whole `SeasonDetail`.
 */
export function teamsRoutes(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const base = "/admin/orgs/:orgId/seasons/:seasonId";

  app.post(`${base}/divisions/:divisionId/teams`, async (c) => {
    const { orgId, seasonId, divisionId } = parseWith(DivisionParams, c.req.param());
    const body = await parseJson(c, TeamCreateRequest);
    const out = await asCaller(deps.sql, c, async (tx) => {
      await requirePermission(tx, orgId, "season_setup.manage");
      await requireSeasonInOrg(tx, orgId, seasonId);
      await requireDivisionInSeason(tx, orgId, seasonId, divisionId);
      const { replayed } = await addTeam(tx, orgId, divisionId, body);
      return { replayed, detail: await seasonDetailOrGone(tx, orgId, seasonId, linksOf(deps)) };
    });
    return c.json(out.detail, out.replayed ? 200 : 201);
  });

  app.patch(`${base}/teams/:teamId`, async (c) => {
    const { orgId, seasonId, teamId } = parseWith(TeamParams, c.req.param());
    const { expectedVersion, ...patch } = await parseJson(c, TeamUpdateRequest);
    const detail = await withConflict(
      deps,
      c,
      { orgId, seasonId },
      { kind: "team", id: teamId },
      async (tx) => {
        await requirePermission(tx, orgId, "season_setup.manage");
        await requireSeasonInOrg(tx, orgId, seasonId);
        await requireTeamInSeason(tx, orgId, seasonId, teamId);
        await updateTeam(tx, orgId, teamId, expectedVersion, patch);
        return seasonDetailOrGone(tx, orgId, seasonId, linksOf(deps));
      },
    );
    return c.json(detail);
  });

  for (const [action, run] of [
    ["archive", archiveTeam],
    ["restore", restoreTeam],
    ["delete", deleteTeam],
  ] as const) {
    app.post(`${base}/teams/:teamId/${action}`, async (c) => {
      const { orgId, seasonId, teamId } = parseWith(TeamParams, c.req.param());
      const { expectedVersion } = await parseJson(c, VersionRequest);
      const detail = await withConflict(
        deps,
        c,
        { orgId, seasonId },
        { kind: "team", id: teamId },
        async (tx) => {
          await requirePermission(tx, orgId, "season_setup.manage");
          await requireSeasonInOrg(tx, orgId, seasonId);
          await requireTeamInSeason(tx, orgId, seasonId, teamId);
          await run(tx, orgId, teamId, expectedVersion);
          return seasonDetailOrGone(tx, orgId, seasonId, linksOf(deps));
        },
      );
      return c.json(detail);
    });
  }

  return app;
}
