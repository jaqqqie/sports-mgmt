import { DIVISION_BASES } from "@sm/domain";
import { z } from "zod";
import { AdminInviteRow, ChangedBy, IsoDate, IsoDateTime, SeasonStatus, Uuid } from "./common.js";
import { CoachRoster } from "./rosters.js";

/**
 * Roles, permissions, staff and the coach's own views (006, contracts/api.md). This file imports only
 * `common.ts` (never `seasons.ts` or `admin.ts`, which import it), so the modules don't form a cycle.
 */

export const PERMISSION_KEYS = [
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
] as const;
/** Same members and order as `app.permission_key`; pinned by test. */
export const PermissionKey = z.enum(PERMISSION_KEYS);
export type PermissionKey = z.infer<typeof PermissionKey>;

export const TeamPosition = z.enum(["head", "assistant"]);
export type TeamPosition = z.infer<typeof TeamPosition>;
export const RoleScope = z.enum(["org", "team"]);
export type RoleScope = z.infer<typeof RoleScope>;

export const RoleDefinition = z.object({
  /** Opaque to the app (R13): never compared to a literal. */
  key: z.string(),
  label: z.string(),
  pluralLabel: z.string(),
  description: z.string(),
  needsMfa: z.boolean(),
  scope: RoleScope,
  invitable: z.boolean(),
  /** Holds `staff.manage` (research R4). */
  isAdmin: z.boolean(),
  /** "Head coach" / "Assistant"; null for a role without positions. */
  positions: z.object({ head: z.string(), assistant: z.string() }).nullable(),
  sortOrder: z.number().int(),
  retired: z.boolean(),
  permissions: z.array(PermissionKey),
});
export type RoleDefinition = z.infer<typeof RoleDefinition>;
/** `sortOrder`, then key; retired roles included. */
export const RolesResponse = z.object({ roles: z.array(RoleDefinition) });
export type RolesResponse = z.infer<typeof RolesResponse>;

export const TeamStaffEntry = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("member"),
    assignmentId: Uuid,
    adultId: Uuid,
    firstName: z.string(),
    lastName: z.string(),
    roleKey: z.string(),
    position: TeamPosition.nullable(),
    version: z.number().int().min(1),
    updatedAt: IsoDateTime,
    updatedBy: ChangedBy.nullable(),
    isMe: z.boolean(),
  }),
  z.object({
    kind: z.literal("invite"),
    inviteId: Uuid,
    inviteeName: z.string(),
    roleKey: z.string(),
    position: TeamPosition.nullable(),
    status: z.enum(["pending", "awaiting_confirmation"]),
    expiresAt: IsoDateTime,
  }),
]);
export type TeamStaffEntry = z.infer<typeof TeamStaffEntry>;

// --- Staff page, person page and the org page row ---

export const StaffQuery = z.object({ seasonId: Uuid.optional() });
export type StaffQuery = z.infer<typeof StaffQuery>;

export const StaffSeason = z.object({
  id: Uuid,
  name: z.string(),
  status: SeasonStatus,
  startDate: IsoDate,
  endDate: IsoDate,
});
export type StaffSeason = z.infer<typeof StaffSeason>;

export const StaffAssignment = z.object({
  assignmentId: Uuid,
  teamId: Uuid,
  teamName: z.string(),
  divisionId: Uuid,
  roleKey: z.string(),
  position: TeamPosition.nullable(),
  version: z.number().int().min(1),
});
export type StaffAssignment = z.infer<typeof StaffAssignment>;

export const StaffPerson = z.object({
  adultId: Uuid,
  firstName: z.string(),
  lastName: z.string(),
  isMe: z.boolean(),
  /** Active only; admin roles included. */
  memberships: z.array(z.object({ membershipId: Uuid, roleKey: z.string() })),
  /** This season's active, non-archived teams only. */
  assignments: z.array(StaffAssignment),
});
export type StaffPerson = z.infer<typeof StaffPerson>;

export const StaffInviteRow = AdminInviteRow.extend({
  roleKey: z.string(),
  team: z.object({ id: Uuid, name: z.string(), seasonId: Uuid }).nullable(),
  position: TeamPosition.nullable(),
});
export type StaffInviteRow = z.infer<typeof StaffInviteRow>;

export const StaffPage = z.object({
  /** Non-archived, start descending. */
  seasons: z.array(StaffSeason),
  /** The chosen one (FR-015), or the query's; null when there are no seasons. */
  seasonId: Uuid.nullable(),
  /** Every adult with an active membership (admins included), by first then last name. */
  people: z.array(StaffPerson),
  /** Open invites of non-admin roles, every season. */
  invites: z.array(StaffInviteRow),
  limits: z.object({
    maxStaffAndInvites: z.number().int(),
    used: z.number().int(),
    maxPerTeam: z.number().int(),
  }),
  /** staff.manage && used < 100 (admin invites are limited separately). */
  can: z.object({ invite: z.boolean() }),
});
export type StaffPage = z.infer<typeof StaffPage>;

export const StaffMember = z.object({
  adultId: Uuid,
  firstName: z.string(),
  lastName: z.string(),
  isMe: z.boolean(),
  memberships: z.array(
    z.object({
      membershipId: Uuid,
      roleKey: z.string(),
      since: IsoDateTime,
      /** 007: null unless the role needs MFA and the caller holds admin_mfa.manage in the org. */
      secondStep: z.enum(["set_up", "not_set_up"]).nullable(),
    }),
  ),
  /** Non-archived seasons where they have an active assignment. */
  seasons: z.array(z.object({ season: StaffSeason, assignments: z.array(StaffAssignment) })),
  can: z.object({
    /** staff.manage && at least one non-admin membership (006). */
    removeFromStaff: z.boolean(),
    /** 007: staff.manage && at least two non-admin memberships: each role card shows Remove as <role>. */
    removeRole: z.boolean(),
    /** 007: admin_mfa.manage && not me && some membership's secondStep === "set_up". */
    resetSecondStep: z.boolean(),
  }),
});
export type StaffMember = z.infer<typeof StaffMember>;

/** `OrgDetail.staff`; null without staff.read + season_setup.read. */
export const StaffSummary = z.object({
  seasonId: Uuid.nullable(),
  seasonName: z.string().nullable(),
  /** The first non-retired team-scoped role by sortOrder. */
  roleKey: z.string().nullable(),
  /** Active memberships in that role plus its open invites (all seasons; SI-6). */
  count: z.number().int().min(0),
  /** Active teams of the season with no active member and no open invite in that role. */
  teamsWithout: z.number().int().min(0),
  teamCount: z.number().int().min(0),
});
export type StaffSummary = z.infer<typeof StaffSummary>;

// --- Staff routes ---

export const StaffAssignRequest = z.object({
  /** Made when the picker opens; reused on retry. */
  id: Uuid,
  adultId: Uuid,
  roleKey: z.string(),
  /** Null for roles without positions. */
  position: TeamPosition.nullable(),
});
export type StaffAssignRequest = z.infer<typeof StaffAssignRequest>;

export const StaffPositionRequest = z.object({
  expectedVersion: z.number().int().min(1),
  position: TeamPosition,
  /** The head the sheet showed (null: none); only read for "head". */
  expectedHeadAssignmentId: Uuid.nullable(),
});
export type StaffPositionRequest = z.infer<typeof StaffPositionRequest>;

export const RemoveFromStaffRequest = z.object({
  /** The teams the confirmation named (may be empty). */
  expectedAssignmentIds: z.array(Uuid),
});
export type RemoveFromStaffRequest = z.infer<typeof RemoveFromStaffRequest>;

/** 007: remove a person from staff (all their non-admin roles); the ids are what the confirmation named. */
export const RemovePersonFromStaffRequest = z.object({
  expectedMembershipIds: z.array(Uuid).min(1).max(20),
  expectedAssignmentIds: z.array(Uuid).max(200),
});
export type RemovePersonFromStaffRequest = z.infer<typeof RemovePersonFromStaffRequest>;

/** `TeamParams` plus the assignment (spelled out: `seasons.ts` imports this file). */
export const StaffAssignmentParams = z.object({
  orgId: Uuid,
  seasonId: Uuid,
  teamId: Uuid,
  assignmentId: Uuid,
});
export const PersonParams = z.object({ orgId: Uuid, adultId: Uuid });

// --- Coach routes ---

export const CoachSeason = z.object({
  id: Uuid,
  name: z.string(),
  status: SeasonStatus,
  startDate: IsoDate,
  endDate: IsoDate,
});
export type CoachSeason = z.infer<typeof CoachSeason>;

export const MyTeamRow = z.object({
  teamId: Uuid,
  teamName: z.string(),
  role: z.object({ key: z.string(), label: z.string() }),
  position: z.object({ key: TeamPosition, label: z.string() }).nullable(),
  /** The team's other active staff, by first then last name. */
  others: z.array(z.object({ name: z.string() })),
});
export type MyTeamRow = z.infer<typeof MyTeamRow>;

export const MyTeamsResponse = z.object({
  /** Org name order; an org with no teams has `seasons: []`. */
  orgs: z.array(
    z.object({
      org: z.object({ id: Uuid, name: z.string() }),
      /** Start ascending. */
      seasons: z.array(z.object({ season: CoachSeason, teams: z.array(MyTeamRow) })),
    }),
  ),
});
export type MyTeamsResponse = z.infer<typeof MyTeamsResponse>;

export const CoachTeamDetail = z.object({
  org: z.object({ id: Uuid, name: z.string() }),
  leagueName: z.string().nullable(),
  team: z.object({ id: Uuid, name: z.string() }),
  division: z.object({
    name: z.string(),
    basis: z.enum(DIVISION_BASES),
    rangeFrom: z.number().int(),
    rangeTo: z.number().int(),
    weightLimitLb: z.number().int().nullable(),
  }),
  season: CoachSeason.extend({ ageAsOf: IsoDate }),
  /** Head first, then by name; FR-009: names and positions only. */
  staff: z.array(
    z.object({
      name: z.string(),
      /** `pluralLabel` titles the card group for this role (SC-005: no app literal). */
      role: z.object({ key: z.string(), label: z.string(), pluralLabel: z.string() }),
      position: z.object({ key: TeamPosition, label: z.string() }).nullable(),
      isMe: z.boolean(),
    }),
  ),
  /** Org contacts: names only. */
  admins: z.array(z.object({ name: z.string() })),
  me: z.object({ assignmentId: Uuid, version: z.number().int().min(1) }),
  /** 010: null when the caller holds no `own_team_rosters.read` on this team. */
  roster: CoachRoster.nullable(),
});
export type CoachTeamDetail = z.infer<typeof CoachTeamDetail>;

export const StepDownRequest = z.object({
  assignmentId: Uuid,
  expectedVersion: z.number().int().min(1),
});
export type StepDownRequest = z.infer<typeof StepDownRequest>;
export const CoachTeamParams = z.object({ teamId: Uuid });
