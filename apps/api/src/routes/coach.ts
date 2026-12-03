import { CoachTeamParams, StepDownRequest } from "@sm/contracts";
import { Hono } from "hono";
import type { AppEnv } from "../context.js";
import { asCaller } from "../db/as-user.js";
import { myTeam, myTeams, stepDown } from "../db/queries/coach.js";
import type { AppDeps } from "../deps.js";
import { parseJson, parseWith } from "../middleware/errors.js";

/**
 * contracts/api.md "Coach routes". Profile gate only: the database functions return just the caller's own rows,
 * so anyone else's team is a `404`, the same as an unknown id. No admin permission is involved (SC-004).
 */
export function coachRoutes(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.get("/teams", async (c) => c.json(await asCaller(deps.sql, c, myTeams)));

  app.get("/teams/:teamId", async (c) => {
    const { teamId } = parseWith(CoachTeamParams, c.req.param());
    return c.json(await asCaller(deps.sql, c, (tx) => myTeam(tx, teamId)));
  });

  // A stale version is a plain `409 edit_conflict` with no page: the app refetches (contracts/api.md).
  app.post("/teams/:teamId/step-down", async (c) => {
    const { teamId } = parseWith(CoachTeamParams, c.req.param());
    const { assignmentId, expectedVersion } = await parseJson(c, StepDownRequest);
    return c.json(
      await asCaller(deps.sql, c, async (tx) => {
        await stepDown(tx, teamId, assignmentId, expectedVersion);
        return myTeams(tx);
      }),
    );
  });

  return app;
}
