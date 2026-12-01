import { Hono } from "hono";
import type { AppEnv } from "../context.js";
import type { AppDeps } from "../deps.js";

/** `GET /healthz` (contracts/api.md Health): no auth, and no query other than `select 1`. */
export function healthRoutes(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  app.get("/healthz", async (c) => {
    try {
      await deps.sql`select 1`;
      return c.json({ ok: true, db: "ok" });
    } catch {
      return c.json({ ok: false, db: "down" }, 503);
    }
  });
  return app;
}
