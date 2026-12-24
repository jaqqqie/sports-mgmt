import { z } from "zod";
import { Approval } from "./approval.js";
import { AdminInviteRow, CursorQuery, IsoDate, IsoDateTime, Name, Uuid } from "./common.js";
import { InviteContact, TokenRequest } from "./invites.js";
import { MfaMethod } from "./mfa-history.js";
import { CancelReason, EventKind } from "./schedules.js";
import { DivisionBasis, SeasonsSummary } from "./seasons.js";
import { PermissionKey, StaffInviteRow, StaffSummary, TeamPosition } from "./staff.js";

// --- Invitee side (no admin role needed) ---

export const AdminInviteLookupRequest = TokenRequest;
export type AdminInviteLookupRequest = z.infer<typeof AdminInviteLookupRequest>;
export const AdminInviteAcceptRequest = TokenRequest;
export const AdminInviteDeclineRequest = TokenRequest;

export const AdminInviter = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("operator") }),
  z.object({ kind: z.literal("adult"), firstName: z.string() }),
]);
export type AdminInviter = z.infer<typeof AdminInviter>;

export const AdminInviteLookupResponse = z.discriminatedUnion("state", [
  z.object({
    state: z.literal("valid"),
    inviteId: Uuid,
    inviter: AdminInviter,
    orgName: z.string(),
    leagueName: z.string().nullable(),
    /** 006: `isAdmin` drives the "heads-up" prompt (D19). */
    role: z.object({
      key: z.string(),
      label: z.string(),
      /** 007: the role definition's description (data), shown on the accept screen. */
      description: z.string(),
      isAdmin: z.boolean(),
      scope: z.enum(["org", "team"]),
    }),
    team: z
      .object({ name: z.string(), seasonName: z.string(), positionLabel: z.string().nullable() })
      .nullable(),
  }),
  z.object({ state: z.literal("invalid") }),
  /** 007: `role` names what they already hold; absent keeps the admin wording. */
  z.object({
    state: z.literal("already_admin"),
    role: z.object({ key: z.string(), label: z.string(), isAdmin: z.boolean() }).optional(),
  }),
  z.object({ state: z.literal("own_invite") }),
  z.object({ state: z.literal("already_on_team") }),
  /** 008b: a league invite. */
  z.object({
    state: z.literal("valid_league"),
    inviteId: Uuid,
    inviter: AdminInviter,
    leagueName: z.string(),
    role: z.object({ label: z.string(), description: z.string() }),
  }),
  z.object({
    state: z.literal("already_league_admin"),
    role: z.object({ label: z.string() }).optional(),
  }),
  /** 025, org and league invites alike. */
  z.object({ state: z.literal("no_email") }),
  z.object({ state: z.literal("wrong_address"), maskedEmail: z.string().min(1) }),
]);
export type AdminInviteLookupResponse = z.infer<typeof AdminInviteLookupResponse>;

export const AdminInviteAcceptResponse = z.discriminatedUnion("state", [
  /** An admin role (org or league): the app opens Manage, whose gate sets up the second step. */
  z.object({ state: z.literal("admin") }),
  /** Any other role. `teamId` is set only when the person can open that team now. */
  z.object({
    state: z.literal("staff"),
    teamId: Uuid.nullable(),
    position: TeamPosition.nullable(),
    positionLabel: z.string().nullable(),
    /** The invite was for head; the head place was taken, so they joined as assistant (FR-010). */
    headTaken: z.boolean(),
    /** A team role whose team or season was archived: on staff with no team (FR-010). */
    noTeam: z.boolean(),
  }),
  z.object({ state: z.literal("already_admin") }),
  z.object({ state: z.literal("already_on_team") }),
  z.object({ state: z.literal("already_league_admin") }),
]);
export type AdminInviteAcceptResponse = z.infer<typeof AdminInviteAcceptResponse>;

// --- Admin side ---

export const OrgIdParams = z.object({ orgId: Uuid });
export const AdminInviteIdParams = z.object({ inviteId: Uuid });
export const MembershipParams = z.object({ orgId: Uuid, membershipId: Uuid });

export const OrgSummary = z.object({
  id: Uuid,
  name: z.string(),
  league: z.object({ id: Uuid, name: z.string() }).nullable(),
  /** 006: usable now, in `PERMISSION_KEYS` order. */
  permissions: z.array(PermissionKey),
});
export type OrgSummary = z.infer<typeof OrgSummary>;

export const OrgsResponse = z.object({ orgs: z.array(OrgSummary) });
export type OrgsResponse = z.infer<typeof OrgsResponse>;

export const AdminRow = z.object({
  membershipId: Uuid,
  adultId: Uuid,
  firstName: z.string(),
  lastName: z.string(),
  isMe: z.boolean(),
  since: IsoDateTime,
});
export type AdminRow = z.infer<typeof AdminRow>;

// `AdminInviteRow` lives in common.ts (shared with staff.ts).

/** data-model §3.11: every audit action an org's admins can see. */
export const ORG_AUDIT_ACTIONS = [
  "league.created",
  "league.renamed",
  "org.created",
  "org.renamed",
  "admin_invite.created",
  "admin_invite.link_reissued",
  "admin_invite.revoked",
  "admin_invite.declined",
  "admin_invite.accepted",
  "admin_invite.accepted_direct",
  "admin_invite.closed_already_admin",
  "admin_invite.confirmed",
  "admin_invite.rejected",
  "admin.removed",
  "admin.left",
  "admin.restored",
  "admin.mfa_enrolled",
  "admin.mfa_reset",
  "admin.mfa_locked_out",
  "season.created",
  "season.updated",
  "season.archived",
  "season.restored",
  "season.deleted",
  "division.added",
  "division.updated",
  "division.removed",
  "team.added",
  "team.updated",
  "team.archived",
  "team.restored",
  "team.deleted",
  "admin_invite.closed_already_on_team",
  "staff.assigned",
  "staff.position_changed",
  "staff.unassigned",
  "staff.stepped_down",
  "staff.removed",
  "staff.role_removed",
  "org.league_changed",
  "registration_window.opened",
  "registration_window.closed",
  "registration_window.close_date_changed",
  "registration.created",
  "registration.withdrawn",
  "registration.placed",
  "registration.moved",
  "registration.removed",
  "registration.team_put_on",
  "registration.team_moved",
  "registration.team_taken_off",
  "team_event.added",
  "team_event.changed",
  "team_event.cancelled",
  "team_event.deleted",
  "fee.amount_changed",
  "fee.stripe_connected",
  "fee.marked_paid",
  "fee.mark_undone",
  "fee.card_paid",
  "fee.card_refunded",
  "org.listing_changed",
  "season.questions_changed",
  "registration.private_opened",
  "registration.address_hidden",
  "registration.address_shown",
  "registration.emergency_sent",
  "registration.emergency_opened",
  "season.waivers_changed",
  "registration.waivers_signed",
  "registration.waiver_opened",
  "registration.waitlist_joined",
  "registration.waitlist_left",
  "registration.waitlist_offered",
  "registration.waitlist_offer_taken_back",
  "registration.waitlist_removed",
  "season.waitlist_changed",
  // 051
  "org.sent_again",
  "org.approved",
  "org.declined",
] as const;
export const OrgAuditAction = z.enum(ORG_AUDIT_ACTIONS);
export type OrgAuditAction = z.infer<typeof OrgAuditAction>;

export const OrgActivityActor = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("adult"), name: z.string(), isMe: z.boolean() }),
  z.object({ kind: z.literal("operator") }),
  z.object({ kind: z.literal("system") }),
  /** 007: an admin who never belonged to this org (a cross-org MFA reset); their name stays in their own org. */
  z.object({ kind: z.literal("elsewhere") }),
]);
export type OrgActivityActor = z.infer<typeof OrgActivityActor>;

export const ActivityChangeField = z.enum([
  "name",
  "sport",
  "startDate",
  "endDate",
  "ageAsOf",
  "range",
  "weightLimitLb",
  "placeLimit",
  "division",
  "league",
  /** 046 listing changes: "public" or "private", and "City, ST". */
  "visibility",
  "town",
]);
export type ActivityChangeField = z.infer<typeof ActivityChangeField>;
export const ActivityRange = z.object({
  basis: DivisionBasis,
  from: z.number().int(),
  to: z.number().int(),
});
export const ActivityChangeValue = z.union([z.string(), z.number().int(), ActivityRange]);
export type ActivityChangeValue = z.infer<typeof ActivityChangeValue>;

export const OrgActivityItem = z.object({
  id: z.string(),
  at: IsoDateTime,
  actor: OrgActivityActor,
  action: OrgAuditAction,
  subject: z.object({ name: z.string() }).nullable(),
  /** Renames and season/division field changes; no contact values or secrets ever. */
  changes: z.array(
    z.object({
      field: ActivityChangeField,
      before: ActivityChangeValue.nullable().optional(),
      after: ActivityChangeValue.nullable().optional(),
    }),
  ),
  method: MfaMethod.nullable(),
  /** Season, division and team actions. */
  season: z.object({ name: z.string() }).nullable(),
  /** Division actions only. */
  division: z.object({ name: z.string() }).nullable(),
  /** Team actions only. */
  team: z.object({ name: z.string() }).nullable(),
  /** `season.created` by copy only; `teamCount` is 0 when divisions only. */
  copied: z
    .object({
      fromName: z.string(),
      divisionCount: z.number().int(),
      teamCount: z.number().int().min(0),
    })
    .nullable(),
  /** 006: null for actions without a role in the payload (002's invites read as the admin role). */
  staff: z
    .object({
      role: z.object({ key: z.string(), label: z.string() }),
      position: z.object({ key: TeamPosition, label: z.string() }).nullable(),
      swappedWith: z
        .object({
          name: z.string(),
          position: z.object({ key: TeamPosition, label: z.string() }),
        })
        .nullable(),
      /** `staff.removed` only; else `[]`. */
      teams: z.array(z.object({ name: z.string(), roleKey: z.string().optional() })),
      /** 007: the roles a `staff.removed` entry ended, in role order; absent on 006 entries. */
      roles: z
        .array(z.object({ key: z.string(), label: z.string(), scope: z.enum(["org", "team"]) }))
        .optional(),
      /** `admin_invite.confirmed` with the team archived. */
      noTeam: z.boolean(),
      isAdminRole: z.boolean(),
      /** The role has positions (`head_label` non-null); drives wording, never the role's name. */
      hasPositions: z.boolean(),
      /** The role's scope, from role data (never its key): an org-scoped role has no team in any of its sentences. */
      scope: z.enum(["org", "team"]),
    })
    .nullable(),
  /** 009: registration actions; null otherwise. Names come from the audit payload snapshot. */
  registration: z
    .object({
      childName: z.string().nullable(),
      divisionName: z.string().nullable(),
      fromDivisionName: z.string().nullable(),
      closeDate: IsoDate.nullable(),
      /** 010: null on 009 actions. */
      teamName: z.string().nullable(),
      fromTeamName: z.string().nullable(),
      /** 048: when an emergency page was opened; null on every other action. */
      openedAt: IsoDateTime.nullable().optional(),
    })
    .nullable(),
  /** 011: sent on `team_event.*` only; `eventDate` = the first added, or the event's date before the change. */
  schedule: z
    .object({
      teamName: z.string(),
      eventKind: EventKind,
      eventCount: z.number().int().min(1),
      eventDate: IsoDate,
      reason: CancelReason.nullable(),
      reasonText: z.string().nullable(),
    })
    .optional(),
  /** 013: fee actions only. Names come from the audit payload snapshot. */
  fee: z
    .object({
      childName: z.string().nullable(),
      amountCents: z.number().int().nullable(),
      fromAmountCents: z.number().int().nullable(),
      method: z.enum(["cash", "cheque"]).nullable(),
    })
    .optional(),
});
export type OrgActivityItem = z.infer<typeof OrgActivityItem>;

export const OrgDetail = z.object({
  id: Uuid,
  name: z.string(),
  league: z.object({ id: Uuid, name: z.string() }).nullable(),
  admins: z.array(AdminRow),
  openInvites: z.array(AdminInviteRow),
  limits: z.object({ maxAdminsAndInvites: z.number().int(), used: z.number().int() }),
  activity: z.array(OrgActivityItem),
  can: z.object({ invite: z.boolean(), leave: z.boolean() }),
  seasons: SeasonsSummary,
  /** 006: usable now, in `PERMISSION_KEYS` order. The app hides cards by these. */
  permissions: z.array(PermissionKey),
  /** Null without staff.read + season_setup.read. */
  staff: StaffSummary.nullable(),
  /** 051: our check of the club. The API always sends it. */
  approval: Approval.optional(),
});
export type OrgDetail = z.infer<typeof OrgDetail>;

export const OrgActivityQuery = CursorQuery;
export const OrgActivityResponse = z.object({
  items: z.array(OrgActivityItem),
  nextCursor: z.string().nullable(),
});
export type OrgActivityResponse = z.infer<typeof OrgActivityResponse>;

export const AdminInviteCreateRequest = z.object({
  /** Client id; the staff flow always sends it (FR-022, research R10). */
  id: Uuid.optional(),
  inviteeName: Name,
  contact: InviteContact,
  /** Absent: the admin role (002's form and backup card send none). */
  roleKey: z.string().optional(),
  /** Team-scoped roles. */
  teamId: Uuid.optional(),
  /** Roles with positions. */
  position: TeamPosition.optional(),
});
export type AdminInviteCreateRequest = z.infer<typeof AdminInviteCreateRequest>;

export const AdminInviteCreateResponse = z.object({
  invite: StaffInviteRow,
  /** Null on a replay (`replayed: true`); the app then calls reshare. */
  inviteUrl: z.url().nullable(),
  shareMessage: z.string().nullable(),
  replayed: z.boolean(),
});
export type AdminInviteCreateResponse = z.infer<typeof AdminInviteCreateResponse>;

export const AdminReshareResponse = z.object({
  inviteUrl: z.url(),
  shareMessage: z.string(),
  expiresAt: IsoDateTime,
});
export type AdminReshareResponse = z.infer<typeof AdminReshareResponse>;

export const AdminDetail = AdminRow.extend({
  can: z.object({ remove: z.boolean(), leave: z.boolean() }),
});
export type AdminDetail = z.infer<typeof AdminDetail>;
