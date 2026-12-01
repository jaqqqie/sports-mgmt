import { NoticeIdParams, NoticesQuery } from "@sm/contracts";
import { Hono } from "hono";
import type { AppEnv } from "../context.js";
import { asCaller } from "../db/as-user.js";
import { decodeCursor } from "../db/queries/cursor.js";
import { getNotice, listNotices, markNoticeRead } from "../db/queries/notices.js";
import type { AppDeps } from "../deps.js";
import { ApiProblem, parseWith } from "../middleware/errors.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** contracts/api.md "Notices (Activity tab)": own notices only (RLS by recipient), `target` computed at read time. */
export function noticesRoutes(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.get("/notices", async (c) => {
    const query = parseWith(NoticesQuery, c.req.query());
    const cursor = decodeCursor(query.cursor, UUID);
    return c.json(await asCaller(deps.sql, c, (tx) => listNotices(tx, query.limit, cursor)));
  });

  app.get("/notices/:noticeId", async (c) => {
    const { noticeId } = parseWith(NoticeIdParams, c.req.param());
    const item = await asCaller(deps.sql, c, (tx) => getNotice(tx, noticeId));
    if (!item) throw ApiProblem.of("not_found");
    return c.json(item);
  });

  app.post("/notices/:noticeId/read", async (c) => {
    const { noticeId } = parseWith(NoticeIdParams, c.req.param());
    await asCaller(deps.sql, c, (tx) => markNoticeRead(tx, noticeId));
    return c.body(null, 204);
  });

  return app;
}
