import {
  AdminInviteAcceptRequest,
  type AdminInviteAcceptResponse,
  AdminInviteDeclineRequest,
  AdminInviteLookupRequest,
} from "@sm/contracts";
import { Hono } from "hono";
import type { AppEnv } from "../context.js";
import { asCaller } from "../db/as-user.js";
import {
  acceptAdminInvite,
  canOpenTeam,
  declineAdminInvite,
  lookupAdminInvite,
} from "../db/queries/admin.js";
import { hashToken } from "../db/queries/invites.js";
import {
  acceptLeagueInvite,
  declineLeagueInvite,
  inviteTarget,
  lookupLeagueInvite,
} from "../db/queries/leagues.js";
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
    const hash = hashToken(token);
    return c.json(
      await asCaller(deps.sql, c, async (tx) =>
        (await inviteTarget(tx, hash)) === "league"
          ? lookupLeagueInvite(tx, hash)
          : lookupAdminInvite(tx, hash),
      ),
    );
  });

  app.post("/admin-invites/accept", limit, async (c) => {
    const { token } = await parseJson(c, AdminInviteAcceptRequest);
    const hash = hashToken(token);
    const out = await asCaller(deps.sql, c, async (tx): Promise<AdminInviteAcceptResponse> => {
      if ((await inviteTarget(tx, hash)) === "league") {
        return { state: await acceptLeagueInvite(tx, hash) };
      }
      const accepted = await acceptAdminInvite(tx, hash);
      // The place exists, but this person's role may not open the team page now (contracts/api.md section 3).
      if (
        accepted.state === "staff" &&
        accepted.teamId &&
        !(await canOpenTeam(tx, accepted.teamId))
      ) {
        return { ...accepted, teamId: null };
      }
      return accepted;
    });
    deps.kickDispatcher();
    return c.json(out);
  });

  app.post("/admin-invites/decline", limit, async (c) => {
    const { token } = await parseJson(c, AdminInviteDeclineRequest);
    const hash = hashToken(token);
    await asCaller(deps.sql, c, async (tx) =>
      (await inviteTarget(tx, hash)) === "league"
        ? declineLeagueInvite(tx, hash)
        : declineAdminInvite(tx, hash),
    );
    deps.kickDispatcher();
    return c.body(null, 204);
  });

  return app;
}
