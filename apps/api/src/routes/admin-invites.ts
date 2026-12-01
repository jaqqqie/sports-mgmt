import {
  AdminInviteAcceptRequest,
  AdminInviteDeclineRequest,
  AdminInviteLookupRequest,
} from "@sm/contracts";
import { Hono } from "hono";
import type { AppEnv } from "../context.js";
import { asCaller } from "../db/as-user.js";
import { acceptAdminInvite, declineAdminInvite, lookupAdminInvite } from "../db/queries/admin.js";
import { hashToken } from "../db/queries/invites.js";
import type { AppDeps } from "../deps.js";
import { parseJson } from "../middleware/errors.js";
import { INVITE_LOOKUP_RULES, rateLimit } from "../middleware/rate-limit.js";

/**
 * contracts/api.md "Admin invite, invitee side". No admin role or MFA is needed: the invitee is not an admin
 * yet. Token handling is exactly 001's: the raw token lives in the body and in this process only long enough to
 * hash it; the database gets the SHA-256. Nothing here logs a body or a token.
 */
export function adminInviteRoutes(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const limit = rateLimit(deps.limiter, "admin-invite-lookup", INVITE_LOOKUP_RULES);

  app.post("/admin-invites/lookup", limit, async (c) => {
    const { token } = await parseJson(c, AdminInviteLookupRequest);
    return c.json(await asCaller(deps.sql, c, (tx) => lookupAdminInvite(tx, hashToken(token))));
  });

  app.post("/admin-invites/accept", limit, async (c) => {
    const { token } = await parseJson(c, AdminInviteAcceptRequest);
    const state = await asCaller(deps.sql, c, (tx) => acceptAdminInvite(tx, hashToken(token)));
    deps.kickDispatcher();
    return c.json({ state });
  });

  app.post("/admin-invites/decline", limit, async (c) => {
    const { token } = await parseJson(c, AdminInviteDeclineRequest);
    await asCaller(deps.sql, c, (tx) => declineAdminInvite(tx, hashToken(token)));
    deps.kickDispatcher();
    return c.body(null, 204);
  });

  return app;
}
