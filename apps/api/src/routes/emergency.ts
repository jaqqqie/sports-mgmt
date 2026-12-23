import { RecordOpeningsRequest } from "@sm/contracts";
import { Hono } from "hono";
import type { AppEnv } from "../context.js";
import { asCaller } from "../db/as-user.js";
import { recordEmergencyOpenings, takeEmergencyDetails } from "../db/queries/emergency.js";
import type { AppDeps } from "../deps.js";
import { parseJson } from "../middleware/errors.js";
import { EMERGENCY_RULES, rateLimit } from "../middleware/rate-limit.js";

/** 048 (ADR 0030): a coach's emergency details and the openings their phone reports. POSTs, as both write the audit. */
export function emergencyRoutes(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  // two buckets: reporting openings must not use up the downloads
  const detailsLimit = rateLimit(deps.limiter, "emergency-details", EMERGENCY_RULES);
  const openingsLimit = rateLimit(deps.limiter, "emergency-openings", EMERGENCY_RULES);

  app.post("/emergency/details", detailsLimit, async (c) =>
    c.json(await asCaller(deps.sql, c, takeEmergencyDetails)),
  );

  app.post("/emergency/openings", openingsLimit, async (c) => {
    const { openings } = await parseJson(c, RecordOpeningsRequest);
    const done = await asCaller(deps.sql, c, (tx) => recordEmergencyOpenings(tx, openings));
    return c.json({ done });
  });

  return app;
}
