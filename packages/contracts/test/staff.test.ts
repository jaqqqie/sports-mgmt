import { describe, expect, it } from "vitest";
import {
  CoachTeamDetail,
  CoachTeamParams,
  MyTeamsResponse,
  PERMISSION_KEYS,
  PermissionKey,
  PersonParams,
  RemoveFromStaffRequest,
  RemovePersonFromStaffRequest,
  RoleDefinition,
  RolesResponse,
  StaffAssignmentParams,
  StaffAssignRequest,
  StaffMember,
  StaffPage,
  StaffPositionRequest,
  StaffQuery,
  StaffSummary,
  StepDownRequest,
  TeamStaffEntry,
} from "../src/index.js";

const u = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const at = "2026-12-02T10:00:00.000Z";

const coach = {
  key: "coach",
  label: "Coach",
  pluralLabel: "Coaches",
  description: "Coaches a team",
  needsMfa: false,
  scope: "team",
  invitable: true,
  isAdmin: false,
  positions: { head: "Head coach", assistant: "Assistant" },
  sortOrder: 20,
  retired: false,
  permissions: ["own_teams.read"],
};
const season = {
  id: u(40),
  name: "Fall 2027",
  status: "current",
  startDate: "2027-08-03",
  endDate: "2027-11-14",
};
const assignment = {
  assignmentId: u(50),
  teamId: u(43),
  teamName: "3rd–4th Navy",
  divisionId: u(41),
  roleKey: "coach",
  position: "head",
  version: 1,
};

describe("permissions [data-model §3.1]", () => {
  it("PERMISSION_KEYS are the 25 keys, in data-model order", () => {
    expect(PERMISSION_KEYS).toEqual([
      "season_setup.read",
      "season_setup.manage",
      "staff.read",
      "staff.manage",
      "activity.read",
      "admin_mfa.manage",
      "own_teams.read",
      "league.read",
      "league_admins.read",
      "league_activity.read",
      "registrations.read",
      "registrations.manage",
      "rosters.manage",
      "own_team_rosters.read",
      "schedules.read",
      "schedules.manage",
      "own_team_schedules.read",
      "own_team_practices.manage",
      "team_chats.read",
      "team_chats.moderate",
      "chat_reports.manage",
      "own_team_chat.participate",
      "own_team_chat.moderate",
      "fees.read",
      "fees.manage",
    ]);
    expect(PermissionKey.safeParse("staff.manage").success).toBe(true);
    expect(PermissionKey.safeParse("staff.delete").success).toBe(false);
  });
});

describe("roles", () => {
  it("a role round-trips; a role without positions has null", () => {
    expect(RoleDefinition.parse(coach)).toEqual(coach);
    const manager = { ...coach, key: "team_manager", positions: null, retired: true };
    expect(RolesResponse.parse({ roles: [coach, manager] }).roles).toHaveLength(2);
    expect(RoleDefinition.safeParse({ ...coach, scope: "league" }).success).toBe(false);
    expect(RoleDefinition.safeParse({ ...coach, permissions: ["x"] }).success).toBe(false);
    expect(RoleDefinition.safeParse({ ...coach, isAdmin: undefined }).success).toBe(false);
  });
});

describe("team staff entries", () => {
  const member = {
    kind: "member",
    assignmentId: u(50),
    adultId: u(51),
    firstName: "Luis",
    lastName: "Ortega",
    roleKey: "coach",
    position: "head",
    version: 1,
    updatedAt: at,
    updatedBy: null,
    isMe: false,
  };
  const invite = {
    kind: "invite",
    inviteId: u(52),
    inviteeName: "Ashley Moore",
    roleKey: "coach",
    position: null,
    status: "awaiting_confirmation",
    expiresAt: at,
  };
  it("member and invite round-trip", () => {
    expect(TeamStaffEntry.parse(member)).toEqual(member);
    expect(TeamStaffEntry.parse(invite)).toEqual(invite);
    expect(TeamStaffEntry.safeParse({ ...member, kind: "other" }).success).toBe(false);
    expect(TeamStaffEntry.safeParse({ ...member, version: 0 }).success).toBe(false);
    expect(TeamStaffEntry.safeParse({ ...invite, status: "confirmed" }).success).toBe(false);
  });
  it("never carries contact values", () => {
    const r = TeamStaffEntry.parse({ ...invite, contact: { kind: "email", value: "a@b.co" } });
    expect(JSON.stringify(r)).not.toContain("a@b.co");
  });
});

describe("staff page, person page and summary", () => {
  const person = {
    adultId: u(51),
    firstName: "Luis",
    lastName: "Ortega",
    isMe: false,
    memberships: [{ membershipId: u(60), roleKey: "coach" }],
    assignments: [assignment],
  };
  const row = {
    inviteId: u(52),
    inviteeName: "Ashley Moore",
    status: "pending",
    expiresAt: at,
    inviterName: "Dana Whitfield",
    roleKey: "coach",
    team: { id: u(43), name: "3rd–4th Navy", seasonId: u(40) },
    position: "assistant",
  };
  it("StaffPage round-trips with and without a season", () => {
    const page = {
      seasons: [season],
      seasonId: u(40),
      people: [person],
      invites: [row],
      limits: { maxStaffAndInvites: 100, used: 2, maxPerTeam: 6 },
      can: { invite: true },
    };
    expect(StaffPage.parse(page)).toEqual(page);
    const none = { ...page, seasons: [], seasonId: null, people: [], invites: [] };
    expect(StaffPage.parse(none)).toEqual(none);
    expect(StaffPage.safeParse({ ...page, can: {} }).success).toBe(false);
  });
  it("StaffQuery season is optional and a uuid", () => {
    expect(StaffQuery.parse({})).toEqual({});
    expect(StaffQuery.safeParse({ seasonId: "x" }).success).toBe(false);
  });
  it("StaffMember", () => {
    const m = {
      adultId: u(51),
      firstName: "Luis",
      lastName: "Ortega",
      isMe: true,
      memberships: [{ membershipId: u(60), roleKey: "coach", since: at, secondStep: null }],
      seasons: [{ season, assignments: [assignment] }],
      can: { removeFromStaff: true, removeRole: false, resetSecondStep: false },
    };
    expect(StaffMember.parse(m)).toEqual(m);
    const office = {
      ...m,
      memberships: [
        { membershipId: u(60), roleKey: "registrar", since: at, secondStep: "set_up" },
        { membershipId: u(61), roleKey: "treasurer", since: at, secondStep: "not_set_up" },
      ],
      can: { removeFromStaff: true, removeRole: true, resetSecondStep: true },
    };
    expect(StaffMember.parse(office)).toEqual(office);
    const bad = { ...m, memberships: [{ ...m.memberships[0], secondStep: "maybe" }] };
    expect(StaffMember.safeParse(bad).success).toBe(false);
    expect(
      StaffMember.safeParse({
        ...m,
        memberships: [{ membershipId: u(60), roleKey: "coach", since: at }],
      }).success,
    ).toBe(false);
    expect(StaffMember.safeParse({ ...m, can: { removeFromStaff: true } }).success).toBe(false);
  });
  it("RemovePersonFromStaffRequest: 1-20 memberships, up to 200 assignments", () => {
    const ok = { expectedMembershipIds: [u(60)], expectedAssignmentIds: [] };
    expect(RemovePersonFromStaffRequest.parse(ok)).toEqual(ok);
    expect(
      RemovePersonFromStaffRequest.safeParse({ ...ok, expectedMembershipIds: [] }).success,
    ).toBe(false);
    expect(
      RemovePersonFromStaffRequest.safeParse({
        ...ok,
        expectedMembershipIds: Array.from({ length: 21 }, (_, i) => u(i + 1)),
      }).success,
    ).toBe(false);
    expect(RemovePersonFromStaffRequest.safeParse({ expectedMembershipIds: [u(60)] }).success).toBe(
      false,
    );
  });
  it("StaffSummary: counts and nulls", () => {
    const s = {
      seasonId: null,
      seasonName: null,
      roleKey: null,
      count: 0,
      teamsWithout: 0,
      teamCount: 0,
    };
    expect(StaffSummary.parse(s)).toEqual(s);
    expect(StaffSummary.safeParse({ ...s, count: -1 }).success).toBe(false);
  });
});

describe("staff requests and params", () => {
  it("assign, position, remove-from-staff", () => {
    const a = { id: u(1), adultId: u(2), roleKey: "coach", position: "head" };
    expect(StaffAssignRequest.parse(a)).toEqual(a);
    expect(StaffAssignRequest.parse({ ...a, position: null }).position).toBeNull();
    expect(StaffAssignRequest.safeParse({ ...a, position: undefined }).success).toBe(false);
    const p = { expectedVersion: 2, position: "head", expectedHeadAssignmentId: null };
    expect(StaffPositionRequest.parse(p)).toEqual(p);
    expect(StaffPositionRequest.safeParse({ ...p, expectedVersion: 0 }).success).toBe(false);
    expect(RemoveFromStaffRequest.parse({ expectedAssignmentIds: [] })).toEqual({
      expectedAssignmentIds: [],
    });
    expect(RemoveFromStaffRequest.safeParse({ expectedAssignmentIds: ["x"] }).success).toBe(false);
  });
  it("params", () => {
    expect(
      StaffAssignmentParams.safeParse({
        orgId: u(1),
        seasonId: u(2),
        teamId: u(3),
        assignmentId: u(4),
      }).success,
    ).toBe(true);
    expect(PersonParams.safeParse({ orgId: u(1), adultId: u(2) }).success).toBe(true);
    expect(PersonParams.safeParse({ orgId: u(1) }).success).toBe(false);
    expect(CoachTeamParams.safeParse({ teamId: u(1) }).success).toBe(true);
  });
});

describe("coach views", () => {
  const lbl = { key: "head", label: "Head coach" };
  it("MyTeamsResponse: an org with no teams has no seasons", () => {
    const r = {
      orgs: [
        {
          org: { id: u(20), name: "Chargers" },
          seasons: [
            {
              season: {
                id: u(40),
                name: "Fall 2027",
                status: "current",
                startDate: "2027-08-03",
                endDate: "2027-11-14",
              },
              teams: [
                {
                  teamId: u(43),
                  teamName: "3rd–4th Navy",
                  role: { key: "coach", label: "Coach" },
                  position: lbl,
                  others: [{ name: "Kendra Price" }],
                },
              ],
            },
          ],
        },
        { org: { id: u(21), name: "Bolts" }, seasons: [] },
      ],
    };
    expect(MyTeamsResponse.parse(r)).toEqual(r);
  });
  it("CoachTeamDetail: names only for others (no ids)", () => {
    const d = {
      org: { id: u(20), name: "Chargers" },
      leagueName: "HCYFL",
      team: { id: u(43), name: "3rd–4th Navy" },
      division: { name: "3rd–4th", basis: "grade", rangeFrom: 3, rangeTo: 4, weightLimitLb: null },
      season: {
        id: u(40),
        name: "Fall 2027",
        status: "current",
        startDate: "2027-08-03",
        endDate: "2027-11-14",
        ageAsOf: "2027-09-01",
      },
      staff: [
        {
          name: "Luis Ortega",
          role: { key: "coach", label: "Coach", pluralLabel: "Coaches" },
          position: lbl,
          isMe: true,
        },
      ],
      admins: [{ name: "Dana Whitfield" }],
      me: { assignmentId: u(50), version: 3 },
      roster: { players: [{ firstName: "Ella", lastName: "Brooks", grade: "2", ageOnAsOf: 8 }] },
    };
    expect(CoachTeamDetail.parse(d)).toEqual(d);
    const leaked = CoachTeamDetail.parse({
      ...d,
      staff: [{ ...d.staff[0], adultId: u(9), email: "x@y.co" }],
      admins: [{ name: "Dana", adultId: u(8) }],
    });
    expect(JSON.stringify(leaked)).not.toMatch(/adultId|email/);
  });
  it("StepDownRequest", () => {
    expect(StepDownRequest.parse({ assignmentId: u(50), expectedVersion: 3 })).toEqual({
      assignmentId: u(50),
      expectedVersion: 3,
    });
    expect(StepDownRequest.safeParse({ assignmentId: u(50), expectedVersion: 0 }).success).toBe(
      false,
    );
  });
});
