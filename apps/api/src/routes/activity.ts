import { ActivityQuery, ChildIdParams } from "@sm/contracts";
import { Hono } from "hono";
import type { AppEnv } from "../context.js";
import { asCaller } from "../db/as-user.js";
import { listActivity } from "../db/queries/activity.js";
import { isActiveGuardian } from "../db/queries/children.js";
import { decodeCursor } from "../db/queries/cursor.js";
import type { AppDeps } from "../deps.js";
import { ApiProblem, parseWith } from "../middleware/errors.js";

/** `GET /v1/children/:childId/activity` (contracts/api.md, FR-027). */
export function activityRoutes(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.get("/children/:childId/activity", async (c) => {
    const { childId } = parseWith(ChildIdParams, c.req.param());
    const query = parseWith(ActivityQuery, c.req.query());
    const cursor = decodeCursor(query.cursor, /^\d{1,19}$/);
    const page = await asCaller(deps.sql, c, async (tx) => {
      // RLS filters the entries; an empty list would not tell "no access" from "no activity", so 404 explicitly.
      if (!(await isActiveGuardian(tx, childId))) return null;
      return listActivity(tx, childId, query.limit, cursor);
    });
    if (!page) throw ApiProblem.of("not_found");
    return c.json(page);
  });

  return app;
}
