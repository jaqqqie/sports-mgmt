import { ChildEventParams, ChildTeamParams, TeamScheduleQuery } from "@sm/contracts";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../context.js";
import { asCaller } from "../db/as-user.js";
import {
  childSchedules,
  childTeamSchedule,
  eventDetail,
  requireChildOnTeam,
  requireMyActiveChild,
} from "../db/queries/schedules.js";
import type { AppDeps } from "../deps.js";
import { parseWith } from "../middleware/errors.js";

/**
 * contracts/api.md (011) "Guardian". Profile gate only. The child must be mine and active, and registered on the team
 * (read under RLS), else 404 whichever part is wrong; then the reads, which never return who changed anything and
 * show a guardian no `can`, `audience` or History (FR-009, FR-010).
 */
export function childScheduleRoutes(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.get("/children/:childId/schedules", async (c) => {
    const { childId } = parseWith(
      z.object({ childId: ChildTeamParams.shape.childId }),
      c.req.param(),
    );
    return c.json(
      await asCaller(deps.sql, c, async (tx) => {
        await requireMyActiveChild(tx, childId);
        return childSchedules(tx, childId);
      }),
    );
  });

  app.get("/children/:childId/teams/:teamId/schedule", async (c) => {
    const { childId, teamId } = parseWith(ChildTeamParams, c.req.param());
    const q = parseWith(TeamScheduleQuery, c.req.query());
    return c.json(
      await asCaller(deps.sql, c, async (tx) => {
        await requireChildOnTeam(tx, childId, teamId);
        return childTeamSchedule(tx, childId, teamId, q.past === "true");
      }),
    );
  });

  app.get("/children/:childId/teams/:teamId/events/:eventId", async (c) => {
    const { childId, teamId, eventId } = parseWith(ChildEventParams, c.req.param());
    return c.json(
      await asCaller(deps.sql, c, async (tx) => {
        await requireChildOnTeam(tx, childId, teamId);
        return eventDetail(tx, teamId, eventId, { as: "child" });
      }),
    );
  });

  return app;
}
