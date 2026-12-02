/**
 * /v1/admin-invites* (invitee side) and /v1/admin/* (admin side) handlers for the fake API (contracts/api.md, 002).
 * The world part is `world.admin` (see `AdminWorld`); the fake does not model the MFA gate itself: a test
 * makes a route answer 403 `mfa_required` through `api.fail(...)`.
 */
import type {
  AdminAcceptance,
  AdminInviteLookupResponse,
  AdminInviteRow,
  AdminRow,
  OrgActivityItem,
  OrgDetail,
  SeasonDetail,
} from "@sm/contracts";
import type { FakeWorld } from "../_helpers";
import { created, fail, noContent, ok, type RouteTable } from "./engine";
import { DEFAULT_TODAY, seasonsSummary } from "./seasons";

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const MAX = 10;

export interface AdminWorld {
  /** The orgs the caller is an admin of (as the service shows them). `can` and `limits` are recomputed on write. */
  orgs: OrgDetail[];
  /** Full org activity, newest first, by org id (the org page shows `OrgDetail.activity`). */
  activity: Record<string, OrgActivityItem[]>;
  /** `GET /v1/admin/invites/{id}/acceptance`, by invite id. */
  acceptances: Record<string, AdminAcceptance>;
  /** `POST /v1/admin-invites/lookup` by raw token. Unlisted tokens answer `{ state: "invalid" }`. */
  lookups: Record<string, AdminInviteLookupResponse>;
  /** What `POST /v1/admin-invites/accept` answers for a token that is `valid` (default `awaiting_confirmation`). */
  acceptAnswer?: "admin" | "awaiting_confirmation";
  /** 004: each org's seasons (with their divisions) by org id (`fake-api/seasons.ts`). Absent: `OrgDetail.seasons` is the fixture's. */
  seasons?: Record<string, SeasonDetail[]>;
  /** 004: the orgs' "today" as `YYYY-MM-DD` (default "2027-08-10"); status and "ended" follow it. */
  today?: string;
}

export const emptyAdminWorld = (): AdminWorld => ({
  orgs: [],
  activity: {},
  acceptances: {},
  lookups: {},
});

/**
 * `limits`, `can` and `seasons` as the service computes them. `seasons` comes from the world's seasons when the
 * world has any (`AdminWorld.seasons`), else the fixture's own summary stays.
 */
export function recomputeOrg(org: OrgDetail, world?: AdminWorld): OrgDetail {
  const used = org.admins.length + org.openInvites.length;
  return {
    ...org,
    limits: { maxAdminsAndInvites: MAX, used },
    can: { invite: used < MAX, leave: org.admins.length > 1 },
    seasons: world?.seasons
      ? seasonsSummary(world.seasons[org.id] ?? [], world.today ?? DEFAULT_TODAY)
      : org.seasons,
  };
}

const adminWorld = (world: FakeWorld): AdminWorld => {
  world.admin ??= emptyAdminWorld();
  return world.admin;
};

function replaceOrg(world: FakeWorld, next: OrgDetail): OrgDetail {
  const w = adminWorld(world);
  const updated = recomputeOrg(next, w);
  w.orgs = w.orgs.map((o) => (o.id === updated.id ? updated : o));
  return updated;
}

function findInvite(world: FakeWorld, inviteId: string | undefined) {
  for (const org of adminWorld(world).orgs) {
    const invite = org.openInvites.find((i) => i.inviteId === inviteId);
    if (invite) return { org, invite };
  }
  return null;
}

export function installAdmin(t: RouteTable): void {
  let counter = 0;
  const mint = () => {
    counter += 1;
    return `https://links.example.invalid/a#t=${`fakeAdminToken${counter}`.padEnd(43, "x")}`;
  };
  const shareMessage = (world: FakeWorld, url: string) =>
    `${world.me.profile?.firstName ?? "Someone"} invited you to help run an organization on Sports Mgmt. Open this link on your phone: ${url}`;

  // --- invitee side ---
  t.route("POST", "/v1/admin-invites/lookup", ({ world, body }) => {
    const token = (body as { token?: string } | undefined)?.token ?? "";
    return ok(adminWorld(world).lookups[token] ?? { state: "invalid" });
  });

  t.route("POST", "/v1/admin-invites/accept", ({ world, body }) => {
    const token = (body as { token?: string } | undefined)?.token ?? "";
    const w = adminWorld(world);
    const found = w.lookups[token];
    if (found?.state === "valid") {
      return ok({
        state: w.acceptAnswer ?? (found.needsConfirmation ? "awaiting_confirmation" : "admin"),
      });
    }
    if (found?.state === "already_admin") return ok({ state: "already_admin" });
    if (found?.state === "own_invite") return fail(409, "cannot_accept_own_invite");
    return fail(410, "invite_invalid");
  });

  t.route("POST", "/v1/admin-invites/decline", ({ world, body }) => {
    const token = (body as { token?: string } | undefined)?.token ?? "";
    return adminWorld(world).lookups[token]?.state === "valid"
      ? noContent()
      : fail(410, "invite_invalid");
  });

  // --- admin side ---
  t.route("GET", "/v1/admin/orgs", ({ world }) =>
    ok({
      orgs: [...adminWorld(world).orgs]
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((o) => ({ id: o.id, name: o.name, league: o.league })),
    }),
  );

  t.route("GET", "/v1/admin/orgs/:orgId", ({ world, params }) => {
    const w = adminWorld(world);
    const org = w.orgs.find((o) => o.id === params.orgId);
    return org ? ok(recomputeOrg(org, w)) : fail(404, "not_found");
  });

  t.route("GET", "/v1/admin/orgs/:orgId/activity", ({ world, params, query }) => {
    const w = adminWorld(world);
    if (!w.orgs.some((o) => o.id === params.orgId)) return fail(404, "not_found");
    const all = w.activity[params.orgId as string] ?? [];
    const limit = Number(query.get("limit") ?? 20);
    const start = Number(query.get("cursor") ?? 0);
    const items = all.slice(start, start + limit);
    const next = start + limit;
    return ok({ items, nextCursor: next < all.length ? String(next) : null });
  });

  t.route("POST", "/v1/admin/orgs/:orgId/invites", ({ world, params, body }) => {
    const org = adminWorld(world).orgs.find((o) => o.id === params.orgId);
    if (!org) return fail(404, "not_found");
    if (org.admins.length + org.openInvites.length >= MAX) return fail(409, "admin_limit");
    const req = body as { inviteeName: string };
    const invite: AdminInviteRow = {
      inviteId: `ad${String(counter + 1).padStart(6, "0")}-0000-4000-8000-0000000000aa`,
      inviteeName: req.inviteeName,
      status: "pending",
      expiresAt: new Date(Date.now() + WEEK_MS).toISOString(),
      inviterName:
        `${world.me.profile?.firstName ?? ""} ${world.me.profile?.lastName ?? ""}`.trim(),
    };
    const url = mint();
    replaceOrg(world, { ...org, openInvites: [...org.openInvites, invite] });
    return created({ invite, inviteUrl: url, shareMessage: shareMessage(world, url) });
  });

  t.route("POST", "/v1/admin/invites/:inviteId/reshare", ({ world, params }) => {
    const found = findInvite(world, params.inviteId);
    if (!found) return fail(410, "invite_invalid");
    if (found.invite.status !== "pending") return fail(410, "invite_invalid");
    const url = mint();
    return ok({
      inviteUrl: url,
      shareMessage: shareMessage(world, url),
      expiresAt: new Date(Date.now() + WEEK_MS).toISOString(),
    });
  });

  t.route("POST", "/v1/admin/invites/:inviteId/revoke", ({ world, params }) => {
    const found = findInvite(world, params.inviteId);
    if (!found) return fail(410, "invite_invalid");
    replaceOrg(world, {
      ...found.org,
      openInvites: found.org.openInvites.filter((i) => i.inviteId !== params.inviteId),
    });
    return noContent();
  });

  t.route("GET", "/v1/admin/invites/:inviteId/acceptance", ({ world, params }) => {
    const a = adminWorld(world).acceptances[params.inviteId as string];
    return a ? ok(a) : fail(410, "invite_invalid");
  });

  t.route("POST", "/v1/admin/invites/:inviteId/confirm", ({ world, params }) => {
    const found = findInvite(world, params.inviteId);
    const w = adminWorld(world);
    const acceptance = w.acceptances[params.inviteId as string];
    if (!found || !acceptance) return fail(410, "invite_invalid");
    const { [params.inviteId as string]: _gone, ...rest } = w.acceptances;
    w.acceptances = rest;
    const row: AdminRow = {
      membershipId: `a0${String(found.org.admins.length).padStart(6, "0")}-0000-4000-8000-0000000000bb`,
      adultId: `00000000-0000-4000-8000-${String(found.org.admins.length).padStart(12, "7")}`,
      firstName: acceptance.accepter.firstName,
      lastName: acceptance.accepter.lastName,
      isMe: false,
      since: new Date().toISOString(),
      secondStep: "not_set_up",
    };
    return ok(
      replaceOrg(world, {
        ...found.org,
        admins: [...found.org.admins, row],
        openInvites: found.org.openInvites.filter((i) => i.inviteId !== params.inviteId),
      }),
    );
  });

  t.route("POST", "/v1/admin/invites/:inviteId/reject", ({ world, params }) => {
    const found = findInvite(world, params.inviteId);
    const w = adminWorld(world);
    if (!found || !w.acceptances[params.inviteId as string]) return fail(410, "invite_invalid");
    const { [params.inviteId as string]: _gone, ...rest } = w.acceptances;
    w.acceptances = rest;
    replaceOrg(world, {
      ...found.org,
      openInvites: found.org.openInvites.filter((i) => i.inviteId !== params.inviteId),
    });
    return noContent();
  });

  t.route("GET", "/v1/admin/orgs/:orgId/admins/:membershipId", ({ world, params }) => {
    const org = adminWorld(world).orgs.find((o) => o.id === params.orgId);
    const row = org?.admins.find((a) => a.membershipId === params.membershipId);
    if (!org || !row) return fail(404, "not_found");
    return ok({
      ...row,
      can: {
        remove: !row.isMe,
        resetSecondStep: !row.isMe && row.secondStep === "set_up",
        leave: row.isMe && org.admins.length > 1,
      },
    });
  });

  t.route("POST", "/v1/admin/orgs/:orgId/admins/:membershipId/remove", ({ world, params }) => {
    const org = adminWorld(world).orgs.find((o) => o.id === params.orgId);
    const row = org?.admins.find((a) => a.membershipId === params.membershipId);
    if (!org || !row) return fail(404, "not_found");
    if (row.isMe) return fail(409, "not_eligible_target");
    if (org.admins.length <= 1) return fail(409, "last_admin");
    replaceOrg(world, { ...org, admins: org.admins.filter((a) => a !== row) });
    return noContent();
  });

  t.route("POST", "/v1/admin/orgs/:orgId/admins/:membershipId/reset-mfa", ({ world, params }) => {
    const org = adminWorld(world).orgs.find((o) => o.id === params.orgId);
    const row = org?.admins.find((a) => a.membershipId === params.membershipId);
    if (!org || !row) return fail(404, "not_found");
    replaceOrg(world, {
      ...org,
      admins: org.admins.map((a) => (a === row ? { ...a, secondStep: "not_set_up" as const } : a)),
    });
    return noContent();
  });

  t.route("POST", "/v1/admin/orgs/:orgId/leave", ({ world, params }) => {
    const w = adminWorld(world);
    const org = w.orgs.find((o) => o.id === params.orgId);
    if (!org) return fail(404, "not_found");
    if (org.admins.length <= 1) return fail(409, "last_admin");
    w.orgs = w.orgs.filter((o) => o.id !== org.id);
    world.me = { ...world.me, admin: { orgCount: w.orgs.length } };
    return noContent();
  });
}
