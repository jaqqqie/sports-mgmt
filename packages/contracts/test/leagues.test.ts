/**
 * 008b league admin (specs/008b-league-admin T009, contracts/api.md "New file api/leagues.ts" and "Changed schemas").
 * Kept in its own file so the 007/008a pins in api.test.ts and staff.test.ts stay green until T006 lands; T006 then edits those pins
 * (PERMISSION_KEYS 7 -> 10, the exact `MeResponse` / `MfaStatus` objects) to the values asserted here and may fold this file back in.
 */
import { describe, expect, it } from "vitest";
import {
  AdminInviteAcceptResponse,
  AdminInviteLookupResponse,
  LEAGUE_AUDIT_ACTIONS,
  LeagueActivityItem,
  LeagueActivityQuery,
  LeagueActivityResponse,
  LeagueAdminRow,
  LeagueAuditAction,
  LeagueDetail,
  LeagueIdParams,
  LeagueInviteRow,
  LeagueMember,
  LeagueSummary,
  LeaguesResponse,
  MeResponse,
  MfaStatus,
  ORG_AUDIT_ACTIONS,
  PERMISSION_KEYS,
  PermissionKey,
  RoleDefinition,
} from "../src/index.js";

const u = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const at = "2026-12-04T10:00:00.000Z";

const item = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: "41",
  at,
  actor: { kind: "operator" },
  action: "league_invite.created",
  subject: { name: "Carla Mendez" },
  org: null,
  changes: [],
  method: null,
  role: { label: "League admin" },
  ...over,
});

describe("[FR-017] league permissions are appended to PERMISSION_KEYS in database order", () => {
  it("the 7 existing keys keep their place; the three league keys follow in data-model §1 order", () => {
    expect(PERMISSION_KEYS.slice(0, 7)).toEqual([
      "season_setup.read",
      "season_setup.manage",
      "staff.read",
      "staff.manage",
      "activity.read",
      "admin_mfa.manage",
      "own_teams.read",
    ]);
    expect(PERMISSION_KEYS.slice(7, 10)).toEqual([
      "league.read",
      "league_admins.read",
      "league_activity.read",
    ]);
    // 009 appends the two registration keys after these, 010 the two roster keys.
    expect(PERMISSION_KEYS).toHaveLength(25);
    expect(PermissionKey.safeParse("league_activity.read").success).toBe(true);
    expect(PermissionKey.safeParse("league.manage").success).toBe(false);
  });
  it("RoleScope stays org | team: a league role does not parse as a RoleDefinition", () => {
    const base = {
      key: "x",
      label: "X",
      pluralLabel: "Xs",
      description: "d",
      needsMfa: true,
      scope: "org",
      invitable: true,
      isAdmin: false,
      positions: null,
      sortOrder: 1,
      retired: false,
      permissions: [],
    };
    expect(RoleDefinition.safeParse(base).success).toBe(true);
    expect(RoleDefinition.safeParse({ ...base, scope: "league" }).success).toBe(false);
  });
});

describe("[contracts/api.md] LeagueIdParams, LeagueSummary, LeaguesResponse", () => {
  it("the league id is a uuid", () => {
    expect(LeagueIdParams.safeParse({ leagueId: u(1) }).success).toBe(true);
    expect(LeagueIdParams.safeParse({ leagueId: "nope" }).success).toBe(false);
  });
  it("a summary has the league's own count and at least one role label (labels, never keys)", () => {
    const s = {
      id: u(1),
      name: "Hill Country Youth Football and Cheer",
      memberOrgCount: 4,
      roleLabels: ["League admin"],
    };
    expect(LeagueSummary.parse(s)).toEqual(s);
    expect(LeagueSummary.safeParse({ ...s, memberOrgCount: 0 }).success).toBe(true);
    expect(LeagueSummary.safeParse({ ...s, memberOrgCount: -1 }).success).toBe(false);
    expect(LeagueSummary.safeParse({ ...s, memberOrgCount: 1.5 }).success).toBe(false);
    expect(LeagueSummary.safeParse({ ...s, roleLabels: [] }).success).toBe(false);
    const { memberOrgCount: _drop, ...noCount } = s;
    expect(LeagueSummary.safeParse(noCount).success).toBe(false);
  });
  it("{leagues: []} is the answer for someone with no league area", () => {
    expect(LeaguesResponse.parse({ leagues: [] })).toEqual({ leagues: [] });
    expect(LeaguesResponse.safeParse({}).success).toBe(false);
  });
});

describe("[FR-015] member, admin and invite rows carry names and dates only", () => {
  it("LeagueMember is {id, name}; extra fields are dropped, never passed on", () => {
    expect(LeagueMember.parse({ id: u(2), name: "Boerne Youth Chargers" })).toEqual({
      id: u(2),
      name: "Boerne Youth Chargers",
    });
    expect(
      LeagueMember.parse({ id: u(2), name: "Boerne Youth Chargers", seasons: 3, teams: ["x"] }),
    ).toEqual({ id: u(2), name: "Boerne Youth Chargers" });
  });
  it("LeagueAdminRow has no contact and no second-step status", () => {
    const row = {
      membershipId: u(3),
      firstName: "Carla",
      lastName: "Mendez",
      isMe: true,
      since: at,
      roleLabel: "League admin",
    };
    expect(LeagueAdminRow.parse(row)).toEqual(row);
    const parsed = LeagueAdminRow.parse({
      ...row,
      email: "c@example.test",
      secondStep: "set_up",
      adultId: u(9),
    });
    expect(Object.keys(parsed).sort()).toEqual(Object.keys(row).sort());
    expect(LeagueAdminRow.safeParse({ ...row, since: "yesterday" }).success).toBe(false);
  });
  it("LeagueInviteRow carries the invitee's name and two dates, no contact", () => {
    const row = {
      inviteId: u(4),
      inviteeName: "Glenn Hartley",
      createdAt: at,
      expiresAt: "2026-12-11T10:00:00.000Z",
    };
    expect(LeagueInviteRow.parse(row)).toEqual(row);
    expect(
      Object.keys(LeagueInviteRow.parse({ ...row, contact: "g@example.test" })).sort(),
    ).toEqual(Object.keys(row).sort());
  });
});

describe("[FR-012, data-model §4] LEAGUE_AUDIT_ACTIONS and LeagueActivityItem", () => {
  it("lists exactly the eleven actions of contracts/api.md, in that order", () => {
    expect(LEAGUE_AUDIT_ACTIONS).toEqual([
      "league.created",
      "league.renamed",
      "org.created",
      "org.league_changed",
      "league_invite.created",
      "league_invite.accepted",
      "league_invite.declined",
      "league_invite.revoked",
      "admin.mfa_enrolled",
      "admin.mfa_reset",
      "admin.mfa_locked_out",
    ]);
    expect(LeagueAuditAction.safeParse("league_invite.closed_already_admin").success).toBe(false);
    expect(LeagueAuditAction.safeParse("season.created").success).toBe(false);
  });
  it("the org audit list gains no league invite action", () => {
    for (const a of ORG_AUDIT_ACTIONS) expect(a.startsWith("league_invite.")).toBe(false);
  });
  it("an invite line, a rename, a move, an MFA line and an elsewhere actor all parse", () => {
    for (const i of [
      item(),
      item({
        action: "league_invite.accepted",
        actor: { kind: "adult", name: "Carla Mendez", isMe: true },
      }),
      item({
        action: "league.renamed",
        subject: null,
        role: null,
        changes: [{ field: "name", before: "Old", after: "New" }],
      }),
      item({
        action: "org.league_changed",
        subject: null,
        role: null,
        org: { name: "Kerrville Youth Football" },
        changes: [{ field: "league", before: "Hill Country", after: "Central Texas" }],
      }),
      item({
        action: "org.created",
        subject: null,
        role: null,
        org: { name: "Kerrville Youth Football" },
        changes: [{ field: "league", before: null, after: "Hill Country" }],
      }),
      item({
        action: "admin.mfa_enrolled",
        role: null,
        method: "passkey",
        actor: { kind: "adult", name: "A B", isMe: false },
      }),
      item({ action: "admin.mfa_reset", role: null, method: "operator" }),
      item({
        action: "admin.mfa_reset",
        role: null,
        method: "co_admin",
        actor: { kind: "elsewhere" },
      }),
      item({ action: "admin.mfa_locked_out", role: null, actor: { kind: "system" } }),
    ])
      expect(LeagueActivityItem.safeParse(i).success, JSON.stringify(i)).toBe(true);
  });
  it("is closed: an unknown action, change field, method or actor kind is refused", () => {
    expect(
      LeagueActivityItem.safeParse(item({ action: "league_invite.closed_already_admin" })).success,
    ).toBe(false);
    expect(
      LeagueActivityItem.safeParse(
        item({ changes: [{ field: "season", before: null, after: "x" }] }),
      ).success,
    ).toBe(false);
    expect(LeagueActivityItem.safeParse(item({ method: "sms" })).success).toBe(false);
    expect(LeagueActivityItem.safeParse(item({ actor: { kind: "guardian" } })).success).toBe(false);
    expect(LeagueActivityItem.safeParse(item({ at: "yesterday" })).success).toBe(false);
  });
  it("every field of contracts/api.md is required (org, role and subject are nullable, not optional)", () => {
    for (const key of [
      "id",
      "at",
      "actor",
      "action",
      "subject",
      "org",
      "changes",
      "method",
      "role",
    ]) {
      const { [key]: _gone, ...rest } = item();
      expect(LeagueActivityItem.safeParse(rest).success, key).toBe(false);
    }
  });
  it("an item carries no organization id, adult id or invite id (R4a): extra fields are dropped", () => {
    const parsed = LeagueActivityItem.parse(
      item({ organizationIds: [u(1)], actorAdultId: u(2), inviteId: u(3), orgId: u(4) }),
    );
    expect(Object.keys(parsed).sort()).toEqual(
      ["action", "actor", "at", "changes", "id", "method", "org", "role", "subject"].sort(),
    );
  });
  it("the response pages with a cursor (nextCursor is a string or null)", () => {
    expect(
      LeagueActivityResponse.parse({ items: [item()], nextCursor: null }).nextCursor,
    ).toBeNull();
    expect(LeagueActivityResponse.parse({ items: [], nextCursor: "abc" }).nextCursor).toBe("abc");
    expect(LeagueActivityResponse.safeParse({ items: [item()] }).success).toBe(false);
  });
  it("the query is the org activity's: optional cursor, a limit defaulting to 30 and capped at 50", () => {
    expect(LeagueActivityQuery.parse({})).toEqual({ limit: 30 });
    expect(LeagueActivityQuery.parse({ limit: "5", cursor: "c" })).toEqual({
      limit: 5,
      cursor: "c",
    });
    expect(LeagueActivityQuery.safeParse({ limit: 51 }).success).toBe(false);
    expect(LeagueActivityQuery.safeParse({ limit: 0 }).success).toBe(false);
  });
});

describe("[FR-010, FR-015] LeagueDetail", () => {
  const detail = {
    id: u(1),
    name: "Hill Country Youth Football and Cheer",
    memberOrgCount: 4,
    members: [
      { id: u(2), name: "Boerne Youth Chargers" },
      { id: u(3), name: "Comfort Youth Bobcats" },
    ],
    admins: [
      {
        membershipId: u(5),
        firstName: "Carla",
        lastName: "Mendez",
        isMe: true,
        since: at,
        roleLabel: "League admin",
      },
    ],
    openInvites: [
      {
        inviteId: u(6),
        inviteeName: "Glenn Hartley",
        createdAt: at,
        expiresAt: "2026-12-11T10:00:00.000Z",
      },
    ],
    activity: [item()],
    permissions: ["league.read", "league_admins.read", "league_activity.read"],
  };
  it("round-trips with all three permissions", () => {
    expect(LeagueDetail.parse(detail)).toEqual(detail);
  });
  it("without league_admins.read and league_activity.read the admins, invites and activity are empty lists, which parse", () => {
    const narrow = {
      ...detail,
      admins: [],
      openInvites: [],
      activity: [],
      permissions: ["league.read"],
    };
    expect(LeagueDetail.parse(narrow)).toEqual(narrow);
  });
  it("permissions accept league keys only as PermissionKey values", () => {
    expect(LeagueDetail.safeParse({ ...detail, permissions: ["league.manage"] }).success).toBe(
      false,
    );
  });
  it("the page has no season, team, staff or count of anything inside an org (FR-015, Counts)", () => {
    const parsed = LeagueDetail.parse({
      ...detail,
      seasons: [1],
      teams: [2],
      playerCount: 9,
      staff: [3],
    });
    expect(Object.keys(parsed).sort()).toEqual(
      [
        "activity",
        "admins",
        "id",
        "memberOrgCount",
        "members",
        "name",
        "openInvites",
        "permissions",
      ].sort(),
    );
  });
  it("memberOrgCount is a non-negative integer", () => {
    expect(LeagueDetail.safeParse({ ...detail, memberOrgCount: -1 }).success).toBe(false);
  });
});

describe("[FR-007, FR-008] me.admin.leagueCount and MfaStatus.adminLeagueCount", () => {
  const me = {
    authUserId: u(1),
    email: "a@b.co",
    profile: null,
    admin: { orgCount: 0, leagueCount: 1, receivesUpdates: false },
    teams: { count: 0, memberOrgCount: 0 },
  };
  it("MeResponse.admin carries leagueCount beside orgCount", () => {
    expect(MeResponse.parse(me)).toEqual(me);
    const { leagueCount: _gone, ...noLeague } = me.admin;
    expect(MeResponse.safeParse({ ...me, admin: noLeague }).success).toBe(false);
    expect(MeResponse.safeParse({ ...me, admin: { ...me.admin, leagueCount: -1 } }).success).toBe(
      false,
    );
  });
  const status = {
    adminOrgCount: 0,
    adminLeagueCount: 2,
    factor: null,
    check: { fresh: false, expiresAt: null },
    lockedUntil: null,
  };
  it("MfaStatus carries adminLeagueCount; the check stays fresh-or-not as before", () => {
    expect(MfaStatus.parse(status)).toEqual(status);
    const { adminLeagueCount: _gone, ...old } = status;
    expect(MfaStatus.safeParse(old).success).toBe(false);
    expect(MfaStatus.safeParse({ ...status, check: { fresh: false, expiresAt: at } }).success).toBe(
      false,
    );
  });
});

describe("[FR-005, FR-006] the invite lookup and accept responses gain league states", () => {
  it("valid_league: inviter, league name, and the role's label, description and second-step need", () => {
    const v = {
      state: "valid_league",
      inviteId: u(7),
      inviter: { kind: "operator" },
      leagueName: "Hill Country Youth Football and Cheer",
      role: { label: "League admin", description: "Runs the league's page.", needsMfa: true },
    };
    expect(AdminInviteLookupResponse.parse(v)).toEqual(v);
    expect(
      AdminInviteLookupResponse.safeParse({ ...v, inviter: { kind: "adult", firstName: "Dana" } })
        .success,
    ).toBe(true);
    const { leagueName: _drop, ...noName } = v;
    expect(AdminInviteLookupResponse.safeParse(noName).success).toBe(false);
    expect(AdminInviteLookupResponse.safeParse({ ...v, role: { label: "x" } }).success).toBe(false);
  });
  it("already_league_admin: an optional role label; nothing else", () => {
    expect(AdminInviteLookupResponse.parse({ state: "already_league_admin" })).toEqual({
      state: "already_league_admin",
    });
    const named = { state: "already_league_admin", role: { label: "League admin" } };
    expect(AdminInviteLookupResponse.parse(named)).toEqual(named);
  });
  it("the org states are unchanged", () => {
    expect(AdminInviteLookupResponse.parse({ state: "invalid" })).toEqual({ state: "invalid" });
    expect(AdminInviteLookupResponse.safeParse({ state: "valid_org" }).success).toBe(false);
  });
  it("accept answers already_league_admin; a league accept that succeeds answers admin", () => {
    expect(AdminInviteAcceptResponse.parse({ state: "already_league_admin" })).toEqual({
      state: "already_league_admin",
    });
    expect(AdminInviteAcceptResponse.parse({ state: "admin" })).toEqual({ state: "admin" });
    expect(AdminInviteAcceptResponse.safeParse({ state: "awaiting_confirmation" }).success).toBe(
      false,
    );
    expect(AdminInviteAcceptResponse.safeParse({ state: "league_admin" }).success).toBe(false);
  });
});
