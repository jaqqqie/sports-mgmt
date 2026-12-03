import {
  AdminConfirmRequest,
  AdminInviteCreateRequest,
  AdminInviteIdParams,
  buildAdminInviteUrl,
  MembershipParams,
  OrgActivityQuery,
  OrgIdParams,
} from "@sm/contracts";
import { withArticle } from "@sm/domain";
import { Hono } from "hono";
import type { AppEnv } from "../context.js";
import { asCaller } from "../db/as-user.js";
import {
  confirmAdminAcceptance,
  createAdminInvite,
  getAdminAcceptance,
  getAdminDetail,
  getOrgDetail,
  leaveOrg,
  listOrgActivity,
  listOrgs,
  membershipOrgId,
  rejectAdminAcceptance,
  removeAdmin,
  requireAdminMembershipInOrg,
  requireMembershipInOrg,
  resetAdminMfa,
  reshareAdminInvite,
  revokeAdminInvite,
} from "../db/queries/admin.js";
import { requireAdminArea, requirePermission } from "../db/queries/authz.js";
import { decodeCursor } from "../db/queries/cursor.js";
import { hashToken, newInviteToken } from "../db/queries/invites.js";
import type { AppDeps } from "../deps.js";
import { ApiProblem, parseJson, parseWith } from "../middleware/errors.js";
import { INVITE_CREATE_RULES, rateLimit } from "../middleware/rate-limit.js";

/**
 * contracts/api.md "The gate". Order of refusals: the permission not held in the org -> 404, held but its second
 * step is stale -> 403 `mfa_required`, then the action's own errors. The SELECT routes run `requirePermission`
 * (or `requireAdminArea`) first; the commands repeat the same two checks in the database
 * (`app.require_permission`), which is what the write routes rely on. Raw invite tokens exist here only to build
 * the response of create/reshare.
 */
export function adminRoutes(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const { config } = deps;
  const createLimit = rateLimit(deps.limiter, "admin-invite-create", INVITE_CREATE_RULES);

  function share(
    inviterFirstName: string,
    token: string,
    role: { label: string; isAdmin: boolean },
  ) {
    const inviteUrl = buildAdminInviteUrl(token, {
      linksHost: config.linksHost,
      appScheme: config.appScheme,
      form: config.linksForm,
    });
    // No org name: the message is forwarded (contracts/api.md).
    const what = role.isAdmin
      ? "help run an organization"
      : `be ${withArticle(role.label.toLowerCase())}`;
    const shareMessage = `${inviterFirstName} invited you to ${what} on ${config.appDisplayName}. Open this link on your phone: ${inviteUrl}`;
    return { inviteUrl, shareMessage };
  }

  app.get("/admin/orgs", async (c) => {
    const orgs = await asCaller(deps.sql, c, listOrgs);
    return c.json({ orgs });
  });

  app.get("/admin/orgs/:orgId", async (c) => {
    const { orgId } = parseWith(OrgIdParams, c.req.param());
    const detail = await asCaller(deps.sql, c, async (tx) => {
      await requireAdminArea(tx, orgId);
      return getOrgDetail(tx, orgId);
    });
    if (!detail) throw ApiProblem.of("not_found");
    return c.json(detail);
  });

  app.get("/admin/orgs/:orgId/activity", async (c) => {
    const { orgId } = parseWith(OrgIdParams, c.req.param());
    const query = parseWith(OrgActivityQuery, c.req.query());
    const cursor = decodeCursor(query.cursor, /^\d{1,19}$/);
    const page = await asCaller(deps.sql, c, async (tx) => {
      await requirePermission(tx, orgId, "activity.read");
      return listOrgActivity(tx, orgId, query.limit, cursor);
    });
    return c.json(page);
  });

  app.post("/admin/orgs/:orgId/invites", createLimit, async (c) => {
    const { orgId } = parseWith(OrgIdParams, c.req.param());
    const body = await parseJson(c, AdminInviteCreateRequest);
    const token = newInviteToken();
    const created = await asCaller(deps.sql, c, (tx) =>
      createAdminInvite(tx, {
        orgId,
        id: body.id ?? null,
        inviteeName: body.inviteeName,
        contactKind: body.contact.kind,
        contactValue: body.contact.value,
        tokenHash: hashToken(token),
        roleKey: body.roleKey,
        teamId: body.teamId,
        position: body.position,
      }),
    );
    deps.kickDispatcher();
    // A replay (the client's id existed) wrote nothing and made no link: the app reshares (research R10).
    if (created.replayed) {
      return c.json(
        { invite: created.invite, inviteUrl: null, shareMessage: null, replayed: true },
        200,
      );
    }
    return c.json(
      {
        invite: created.invite,
        ...share(created.inviterFirstName, token, created.role),
        replayed: false,
      },
      201,
    );
  });

  app.post("/admin/invites/:inviteId/reshare", createLimit, async (c) => {
    const { inviteId } = parseWith(AdminInviteIdParams, c.req.param());
    const token = newInviteToken();
    const out = await asCaller(deps.sql, c, (tx) =>
      reshareAdminInvite(tx, inviteId, hashToken(token)),
    );
    const { inviteUrl, shareMessage } = share(out.inviterFirstName, token, out.role);
    return c.json({ inviteUrl, shareMessage, expiresAt: out.expiresAt });
  });

  app.post("/admin/invites/:inviteId/revoke", async (c) => {
    const { inviteId } = parseWith(AdminInviteIdParams, c.req.param());
    await asCaller(deps.sql, c, (tx) => revokeAdminInvite(tx, inviteId));
    deps.kickDispatcher();
    return c.body(null, 204);
  });

  app.get("/admin/invites/:inviteId/acceptance", async (c) => {
    const { inviteId } = parseWith(AdminInviteIdParams, c.req.param());
    const out = await asCaller(deps.sql, c, (tx) => getAdminAcceptance(tx, inviteId));
    if (!out) throw ApiProblem.of("not_found");
    return c.json(out);
  });

  app.post("/admin/invites/:inviteId/confirm", async (c) => {
    const { inviteId } = parseWith(AdminInviteIdParams, c.req.param());
    // An empty body is allowed (002's callers send none); `{ position: "assistant" }` is the FR-014 override.
    const raw = await c.req.text();
    let json: unknown = {};
    if (raw.trim() !== "") {
      try {
        json = JSON.parse(raw);
      } catch {
        throw ApiProblem.of("bad_request");
      }
    }
    const { position } = parseWith(AdminConfirmRequest, json);
    const detail = await asCaller(deps.sql, c, async (tx) => {
      const membershipId = await confirmAdminAcceptance(tx, inviteId, position);
      const orgId = await membershipOrgId(tx, membershipId);
      return orgId ? getOrgDetail(tx, orgId) : null;
    });
    deps.kickDispatcher();
    if (!detail) throw ApiProblem.of("not_found");
    return c.json(detail);
  });

  app.post("/admin/invites/:inviteId/reject", async (c) => {
    const { inviteId } = parseWith(AdminInviteIdParams, c.req.param());
    await asCaller(deps.sql, c, (tx) => rejectAdminAcceptance(tx, inviteId));
    deps.kickDispatcher();
    return c.body(null, 204);
  });

  app.get("/admin/orgs/:orgId/admins/:membershipId", async (c) => {
    const { orgId, membershipId } = parseWith(MembershipParams, c.req.param());
    const detail = await asCaller(deps.sql, c, async (tx) => {
      await requirePermission(tx, orgId, "staff.read");
      await requireAdminMembershipInOrg(tx, orgId, membershipId);
      return getAdminDetail(tx, orgId, membershipId);
    });
    if (!detail) throw ApiProblem.of("not_found");
    return c.json(detail);
  });

  app.post("/admin/orgs/:orgId/admins/:membershipId/remove", async (c) => {
    const { orgId, membershipId } = parseWith(MembershipParams, c.req.param());
    await asCaller(deps.sql, c, async (tx) => {
      await requirePermission(tx, orgId, "staff.manage");
      await requireMembershipInOrg(tx, orgId, membershipId);
      await removeAdmin(tx, membershipId); // SM015 (yourself) is checked before SM018 (last admin)
    });
    deps.kickDispatcher();
    return c.body(null, 204);
  });

  app.post("/admin/orgs/:orgId/admins/:membershipId/reset-mfa", async (c) => {
    const { orgId, membershipId } = parseWith(MembershipParams, c.req.param());
    const reset = await asCaller(deps.sql, c, async (tx) => {
      await requirePermission(tx, orgId, "admin_mfa.manage");
      await requireMembershipInOrg(tx, orgId, membershipId);
      return resetAdminMfa(tx, membershipId);
    });
    deps.kickDispatcher();
    // After the commit: the database already refuses the factor everywhere (data-model §5.1 clause 2). If gotrue's
    // delete fails, the stale factor is removed at the target's next enrolment (research R7).
    if (reset) {
      try {
        await deps.authAdmin.deleteFactor(reset.adultId, reset.authFactorId);
      } catch {
        deps.logger.warn({ upstream: "gotrue" }, "factor delete after reset failed");
      }
    }
    return c.body(null, 204);
  });

  app.post("/admin/orgs/:orgId/leave", async (c) => {
    const { orgId } = parseWith(OrgIdParams, c.req.param());
    await asCaller(deps.sql, c, (tx) => leaveOrg(tx, orgId));
    deps.kickDispatcher();
    return c.body(null, 204);
  });

  return app;
}
