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
  LeagueDetail,
  OrgActivityItem,
  OrgDetail,
  SeasonDetail,
  StaffInviteRow,
  StaffPerson,
  TeamStaffEntry,
} from "@sm/contracts";
import { STAFF_LIMITS, withArticle } from "@sm/domain";
import type { FakeWorld } from "../_helpers";
import { created, fail, noContent, ok, type RouteTable } from "./engine";
import { DEFAULT_TODAY, findTeam, listOf, seasonsSummary } from "./seasons";
import { isAdminRole, roleOf, sortStaff, staffOf } from "./staff";

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const MAX = 10;

/** 006: an org's staff as the Staff page lists them (`fake-api/staff.ts`). */
export type StaffWorldMembership = StaffPerson["memberships"][number] & {
  /** 007: shown on the staff member page only to a caller who holds `admin_mfa.manage` (default null). */
  secondStep?: "set_up" | "not_set_up" | null;
};
export type StaffWorldPerson = Omit<StaffPerson, "memberships"> & {
  memberships: StaffWorldMembership[];
};
export interface StaffWorld {
  people: StaffWorldPerson[];
  /** Open invites of non-admin roles. */
  invites: StaffInviteRow[];
}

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
  /** 008b: the leagues the caller administers (`fake-api/leagues.ts`). Absent: none. */
  leagues?: LeagueDetail[];
  /** 006: each org's staff by org id (`GET …/staff`, `GET …/people/{id}`, the staff invites). Absent: none. */
  staff?: Record<string, StaffWorld>;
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

/** A staff invite (non-admin role) by id, with the org it belongs to. */
function findStaffInvite(world: FakeWorld, inviteId: string | undefined) {
  const w = adminWorld(world);
  for (const org of w.orgs) {
    const invite = staffOf(w, org.id).invites.find((i) => i.inviteId === inviteId);
    if (invite) return { org, invite };
  }
  return null;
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
    const found = adminWorld(world).lookups[token];
    // A "valid" lookup may omit `role` and `team` (002's shape): the invite is then an admin invite with no team.
    if (found?.state === "valid") {
      const defaults = {
        role: { key: "org_admin", label: "Admin", needsMfa: true, isAdmin: true },
        team: null,
      };
      const merged = Object.assign(defaults, found);
      // 007 added `description` and `scope` to the role; older fixtures omit them (scope follows the team).
      const given: Partial<typeof merged.role> = merged.role;
      const role = { description: "", scope: merged.team ? "team" : "org", ...given };
      return ok({ ...merged, role });
    }
    return ok(found ?? { state: "invalid" });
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
    if (found?.state === "already_on_team") return ok({ state: "already_on_team" });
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
        .map((o) => ({ id: o.id, name: o.name, league: o.league, permissions: o.permissions })),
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
    const w = adminWorld(world);
    const org = w.orgs.find((o) => o.id === params.orgId);
    if (!org) return fail(404, "not_found");
    const req = body as {
      id?: string;
      inviteeName: string;
      roleKey?: string;
      teamId?: string;
      position?: "head" | "assistant";
    };
    const role = req.roleKey ? roleOf(world, req.roleKey) : undefined;
    // A role that isn't an admin role (known from `FakeWorld.roles`) is a staff invite; no role, or an admin role, is 002's.
    if (role && !role.isAdmin) {
      const staff = staffOf(w, org.id);
      const replayed = staff.invites.find((i) => i.inviteId === req.id);
      if (replayed)
        return ok({ invite: replayed, inviteUrl: null, shareMessage: null, replayed: true });
      const used =
        staff.people.reduce(
          (n, p) => n + p.memberships.filter((m) => !isAdminRole(world, m.roleKey)).length,
          0,
        ) + staff.invites.length;
      if (used >= STAFF_LIMITS.maxStaffAndInvites) return fail(409, "staff_limit");
      if (role.retired) return fail(409, "role_retired");
      let team: StaffInviteRow["team"] = null;
      let placed: { staff: TeamStaffEntry[]; set: (s: TeamStaffEntry[]) => void } | null = null;
      if (req.teamId) {
        for (const season of listOf(w, org.id)) {
          const found = findTeam(season, req.teamId);
          if (!found) continue;
          if (season.archived) return fail(409, "season_archived");
          if (found.team.archived) return fail(409, "team_archived");
          team = { id: found.team.id, name: found.team.name, seasonId: season.id };
          placed = {
            staff: found.team.staff ?? [],
            set: (s) => {
              found.team.staff = s;
            },
          };
        }
        if (!team || !placed) return fail(410, "gone", { teamId: "gone" });
        const sameRole = placed.staff.filter((e) => e.roleKey === role.key);
        if (req.position === "head" && sameRole.some((e) => e.position === "head"))
          return fail(409, "position_taken");
        if (sameRole.length >= STAFF_LIMITS.maxPerTeam) return fail(409, "team_staff_limit");
      }
      const invite: StaffInviteRow = {
        inviteId: req.id ?? `ad${String(counter + 1).padStart(6, "0")}-0000-4000-8000-0000000000aa`,
        inviteeName: req.inviteeName,
        status: "pending",
        expiresAt: new Date(Date.now() + WEEK_MS).toISOString(),
        inviterName:
          `${world.me.profile?.firstName ?? ""} ${world.me.profile?.lastName ?? ""}`.trim(),
        roleKey: role.key,
        team,
        position: req.position ?? null,
      };
      staff.invites = [...staff.invites, invite];
      placed?.set(
        sortStaff([
          ...placed.staff,
          {
            kind: "invite",
            inviteId: invite.inviteId,
            inviteeName: invite.inviteeName,
            roleKey: role.key,
            position: invite.position,
            status: "pending",
            expiresAt: invite.expiresAt,
          },
        ]),
      );
      const url = mint();
      return created({
        invite,
        inviteUrl: url,
        shareMessage: `${world.me.profile?.firstName ?? "Someone"} invited you to be ${withArticle(role.label.toLowerCase())} on Sports Mgmt. Open this link on your phone: ${url}`,
        replayed: false,
      });
    }
    const existing = org.openInvites.find((i) => i.inviteId === req.id);
    if (existing) {
      return ok({
        invite: { ...existing, roleKey: req.roleKey ?? "", team: null, position: null },
        inviteUrl: null,
        shareMessage: null,
        replayed: true,
      });
    }
    if (org.admins.length + org.openInvites.length >= MAX) return fail(409, "admin_limit");
    const invite: AdminInviteRow = {
      inviteId: req.id ?? `ad${String(counter + 1).padStart(6, "0")}-0000-4000-8000-0000000000aa`,
      inviteeName: req.inviteeName,
      status: "pending",
      expiresAt: new Date(Date.now() + WEEK_MS).toISOString(),
      inviterName:
        `${world.me.profile?.firstName ?? ""} ${world.me.profile?.lastName ?? ""}`.trim(),
    };
    const url = mint();
    replaceOrg(world, { ...org, openInvites: [...org.openInvites, invite] });
    return created({
      invite: {
        ...invite,
        roleKey: req.roleKey ?? world.roles?.find((r) => r.isAdmin)?.key ?? "",
        team: null,
        position: null,
      },
      inviteUrl: url,
      shareMessage: shareMessage(world, url),
      replayed: false,
    });
  });

  t.route("POST", "/v1/admin/invites/:inviteId/reshare", ({ world, params }) => {
    const staffInvite = findStaffInvite(world, params.inviteId);
    const found = findInvite(world, params.inviteId) ?? staffInvite;
    if (!found) return fail(410, "invite_invalid");
    if (found.invite.status !== "pending") return fail(410, "invite_invalid");
    const url = mint();
    const label = staffInvite ? roleOf(world, staffInvite.invite.roleKey)?.label : undefined;
    return ok({
      inviteUrl: url,
      shareMessage: label
        ? `${world.me.profile?.firstName ?? "Someone"} invited you to be ${withArticle(label.toLowerCase())} on Sports Mgmt. Open this link on your phone: ${url}`
        : shareMessage(world, url),
      expiresAt: new Date(Date.now() + WEEK_MS).toISOString(),
    });
  });

  t.route("POST", "/v1/admin/invites/:inviteId/revoke", ({ world, params }) => {
    const staffInvite = findStaffInvite(world, params.inviteId);
    if (staffInvite) {
      const w = adminWorld(world);
      staffOf(w, staffInvite.org.id).invites = staffOf(w, staffInvite.org.id).invites.filter(
        (i) => i.inviteId !== params.inviteId,
      );
      for (const season of listOf(w, staffInvite.org.id))
        for (const d of season.divisions)
          for (const team of d.teams)
            team.staff =
              team.staff?.filter((e) => !(e.kind === "invite" && e.inviteId === params.inviteId)) ??
              null;
      return noContent();
    }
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
    const w = adminWorld(world);
    const org = w.orgs.find((o) => o.id === params.orgId);
    if (!org) return fail(404, "not_found");
    const row = org.admins.find((a) => a.membershipId === params.membershipId);
    if (row) {
      replaceOrg(world, {
        ...org,
        admins: org.admins.map((a) =>
          a === row ? { ...a, secondStep: "not_set_up" as const } : a,
        ),
      });
      return noContent();
    }
    // 007: any membership of the org whose role needs the second step (a registrar's or treasurer's).
    const held = w.staff?.[org.id]?.people
      .flatMap((p) => p.memberships)
      .find((m) => m.membershipId === params.membershipId);
    const needsStep = world.roles?.find(({ key }) => key === held?.roleKey)?.needsMfa === true;
    if (!held || !needsStep) return fail(404, "not_found");
    held.secondStep = "not_set_up";
    return noContent();
  });

  t.route("POST", "/v1/admin/orgs/:orgId/leave", ({ world, params }) => {
    const w = adminWorld(world);
    const org = w.orgs.find((o) => o.id === params.orgId);
    if (!org) return fail(404, "not_found");
    if (org.admins.length <= 1) return fail(409, "last_admin");
    w.orgs = w.orgs.filter((o) => o.id !== org.id);
    world.me = {
      ...world.me,
      admin: { ...world.me.admin, orgCount: w.orgs.length },
    };
    return noContent();
  });
}
