import {
  AcceptRequest,
  buildInviteUrl,
  ChildIdParams,
  CreateInviteRequest,
  DeclineRequest,
  InviteIdParams,
  LookupRequest,
} from "@sm/contracts";
import { Hono } from "hono";
import type { AppEnv } from "../context.js";
import { asCaller } from "../db/as-user.js";
import {
  acceptInvite,
  createInvite,
  declineInvite,
  hashToken,
  lookupInvite,
  newInviteToken,
  reshareInvite,
  revokeInvite,
} from "../db/queries/invites.js";
import type { AppDeps } from "../deps.js";
import { parseJson, parseWith } from "../middleware/errors.js";
import { INVITE_CREATE_RULES, INVITE_LOOKUP_RULES, rateLimit } from "../middleware/rate-limit.js";

/**
 * contracts/api.md "Invites". The raw token exists in this process only long enough to build the response
 * of create/reshare; the database gets its SHA-256. Nothing here logs a body, a token or a link.
 */
export function invitesRoutes(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const { config } = deps;

  const lookupLimit = rateLimit(deps.limiter, "invite-lookup", INVITE_LOOKUP_RULES);
  const createLimit = rateLimit(deps.limiter, "invite-create", INVITE_CREATE_RULES);

  function share(inviterFirstName: string, token: string) {
    const inviteUrl = buildInviteUrl(token, {
      linksHost: config.linksHost,
      appScheme: config.appScheme,
      form: config.linksForm,
    });
    const shareMessage = `${inviterFirstName} invited you to be a guardian on ${config.appDisplayName}. Open this link on your phone and sign in with the email address the invite is for: ${inviteUrl}`;
    return { inviteUrl, shareMessage };
  }

  app.post("/children/:childId/invites", createLimit, async (c) => {
    const { childId } = parseWith(ChildIdParams, c.req.param());
    const body = await parseJson(c, CreateInviteRequest);
    const token = newInviteToken();
    const created = await asCaller(deps.sql, c, (tx) =>
      createInvite(tx, {
        childId,
        inviteeName: body.inviteeName,
        relationship: body.relationship,
        contactKind: body.contact.kind,
        contactValue: body.contact.value,
        tokenHash: hashToken(token),
      }),
    );
    deps.kickDispatcher();
    return c.json(
      {
        invite: {
          inviteId: created.inviteId,
          inviteeName: created.inviteeName,
          relationship: created.relationship,
          status: "pending" as const,
          expiresAt: created.expiresAt,
        },
        ...share(created.inviterFirstName, token),
      },
      201,
    );
  });

  app.post("/invites/lookup", lookupLimit, async (c) => {
    const { token } = await parseJson(c, LookupRequest);
    return c.json(await asCaller(deps.sql, c, (tx) => lookupInvite(tx, hashToken(token))));
  });

  app.post("/invites/accept", lookupLimit, async (c) => {
    const { token } = await parseJson(c, AcceptRequest);
    const out = await asCaller(deps.sql, c, (tx) => acceptInvite(tx, hashToken(token)));
    deps.kickDispatcher();
    return c.json(out);
  });

  app.post("/invites/decline", lookupLimit, async (c) => {
    const { token } = await parseJson(c, DeclineRequest);
    await asCaller(deps.sql, c, (tx) => declineInvite(tx, hashToken(token)));
    deps.kickDispatcher();
    return c.body(null, 204);
  });

  app.post("/invites/:inviteId/reshare", createLimit, async (c) => {
    const { inviteId } = parseWith(InviteIdParams, c.req.param());
    const token = newInviteToken();
    const out = await asCaller(deps.sql, c, (tx) => reshareInvite(tx, inviteId, hashToken(token)));
    return c.json({ ...share(out.inviterFirstName, token), expiresAt: out.expiresAt });
  });

  app.post("/invites/:inviteId/revoke", async (c) => {
    const { inviteId } = parseWith(InviteIdParams, c.req.param());
    await asCaller(deps.sql, c, (tx) => revokeInvite(tx, inviteId));
    deps.kickDispatcher();
    return c.body(null, 204);
  });

  return app;
}
