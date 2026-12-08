import { ChatReportParams, CloseChatReportRequest } from "@sm/contracts";
import { Hono } from "hono";
import type { AppEnv } from "../context.js";
import { asCaller } from "../db/as-user.js";
import { requirePermission } from "../db/queries/authz.js";
import { chatReportDetail, closeChatReport } from "../db/queries/chat.js";
import type { AppDeps } from "../deps.js";
import { ApiProblem, parseJson, parseWith } from "../middleware/errors.js";

/**
 * contracts/api.md (012) "Reports (admin)". Gate: `chat_reports.manage` (404 when not held, 403 when not fresh). Every case with no
 * row is 410: the report or team was deleted, the report is another org's, or the caller sent the reported post (FR-030).
 */
export function chatReportRoutes(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.get("/admin/orgs/:orgId/chat-reports/:reportId", async (c) => {
    const { orgId, reportId } = parseWith(ChatReportParams, c.req.param());
    return c.json(
      await asCaller(deps.sql, c, async (tx) => {
        await requirePermission(tx, orgId, "chat_reports.manage");
        const detail = await chatReportDetail(tx, orgId, reportId);
        if (!detail) throw ApiProblem.of("gone");
        return detail;
      }),
    );
  });

  app.post("/admin/orgs/:orgId/chat-reports/:reportId/close", async (c) => {
    const { orgId, reportId } = parseWith(ChatReportParams, c.req.param());
    const body = await parseJson(c, CloseChatReportRequest);
    // SM022 -> plain 409 edit_conflict (the page refetches), SM023 -> 410, by the error mapping.
    const version = await asCaller(deps.sql, c, async (tx) => {
      await requirePermission(tx, orgId, "chat_reports.manage");
      return closeChatReport(tx, orgId, reportId, body.expectedVersion);
    });
    deps.kickDispatcher();
    return c.json({ version });
  });

  return app;
}
