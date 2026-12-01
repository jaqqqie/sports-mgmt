import { ChildIdParams, HandOffRequest, RemoveGuardianParams } from "@sm/contracts";
import { Hono } from "hono";
import type { AppEnv } from "../context.js";
import { asCaller } from "../db/as-user.js";
import { getChildDetail, isActiveGuardian } from "../db/queries/children.js";
import {
  guardianshipChildId,
  handOffManaging,
  leaveChild,
  removeGuardian,
} from "../db/queries/guardians.js";
import type { AppDeps } from "../deps.js";
import { ApiProblem, parseJson, parseWith } from "../middleware/errors.js";

/**
 * contracts/api.md "Guardians". The commands check managing / eligibility themselves (SM002, SM004, SM005,
 * SM015). `isActiveGuardian` only picks 404 (no access, existence not revealed) over 403.
 */
export function guardiansRoutes(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.post("/children/:childId/guardians/:guardianshipId/remove", async (c) => {
    const { childId, guardianshipId } = parseWith(RemoveGuardianParams, c.req.param());
    await asCaller(deps.sql, c, async (tx) => {
      if (!(await isActiveGuardian(tx, childId))) throw ApiProblem.of("not_found");
      const owner = await guardianshipChildId(tx, guardianshipId);
      if (owner !== null && owner !== childId) throw ApiProblem.of("not_found");
      await removeGuardian(tx, guardianshipId);
    });
    deps.kickDispatcher();
    return c.body(null, 204);
  });

  app.post("/children/:childId/leave", async (c) => {
    const { childId } = parseWith(ChildIdParams, c.req.param());
    await asCaller(deps.sql, c, (tx) => leaveChild(tx, childId));
    deps.kickDispatcher();
    return c.body(null, 204);
  });

  app.post("/children/:childId/hand-off", async (c) => {
    const { childId } = parseWith(ChildIdParams, c.req.param());
    const { toGuardianshipId } = await parseJson(c, HandOffRequest);
    const child = await asCaller(deps.sql, c, async (tx) => {
      await handOffManaging(tx, childId, toGuardianshipId);
      return getChildDetail(tx, childId);
    });
    deps.kickDispatcher();
    if (!child) throw ApiProblem.of("not_found");
    return c.json(child);
  });

  return app;
}
