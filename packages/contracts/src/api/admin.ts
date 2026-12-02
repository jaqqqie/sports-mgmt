import { z } from "zod";
import { CursorQuery, IsoDateTime, Name, Uuid } from "./common.js";
import { InviteContact, TokenRequest } from "./invites.js";
import { MfaMethod } from "./mfa.js";
import { DivisionBasis, SeasonsSummary } from "./seasons.js";

// --- Invitee side (no admin role or MFA needed) ---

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
    leagueName: z.string(),
    needsConfirmation: z.boolean(),
  }),
  z.object({ state: z.literal("invalid") }),
  z.object({ state: z.literal("already_admin") }),
  z.object({ state: z.literal("own_invite") }),
]);
export type AdminInviteLookupResponse = z.infer<typeof AdminInviteLookupResponse>;

export const AdminInviteAcceptResponse = z.object({
  state: z.enum(["admin", "awaiting_confirmation", "already_admin"]),
});
export type AdminInviteAcceptResponse = z.infer<typeof AdminInviteAcceptResponse>;

// --- Admin side ---

export const OrgIdParams = z.object({ orgId: Uuid });
export const AdminInviteIdParams = z.object({ inviteId: Uuid });
export const MembershipParams = z.object({ orgId: Uuid, membershipId: Uuid });

export const OrgSummary = z.object({
  id: Uuid,
  name: z.string(),
  league: z.object({ id: Uuid, name: z.string() }),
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
  secondStep: z.enum(["set_up", "not_set_up"]),
});
export type AdminRow = z.infer<typeof AdminRow>;

export const AdminInviteRow = z.object({
  inviteId: Uuid,
  inviteeName: z.string(),
  status: z.enum(["pending", "awaiting_confirmation"]),
  expiresAt: IsoDateTime,
  /** "Sports app team" for the operator. */
  inviterName: z.string(),
});
export type AdminInviteRow = z.infer<typeof AdminInviteRow>;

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
] as const;
export const OrgAuditAction = z.enum(ORG_AUDIT_ACTIONS);
export type OrgAuditAction = z.infer<typeof OrgAuditAction>;

export const OrgActivityActor = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("adult"), name: z.string(), isMe: z.boolean() }),
  z.object({ kind: z.literal("operator") }),
  z.object({ kind: z.literal("system") }),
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
  "division",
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
});
export type OrgActivityItem = z.infer<typeof OrgActivityItem>;

export const OrgDetail = z.object({
  id: Uuid,
  name: z.string(),
  league: z.object({ id: Uuid, name: z.string() }),
  admins: z.array(AdminRow),
  openInvites: z.array(AdminInviteRow),
  limits: z.object({ maxAdminsAndInvites: z.number().int(), used: z.number().int() }),
  activity: z.array(OrgActivityItem),
  can: z.object({ invite: z.boolean(), leave: z.boolean() }),
  seasons: SeasonsSummary,
});
export type OrgDetail = z.infer<typeof OrgDetail>;

export const OrgActivityQuery = CursorQuery;
export const OrgActivityResponse = z.object({
  items: z.array(OrgActivityItem),
  nextCursor: z.string().nullable(),
});
export type OrgActivityResponse = z.infer<typeof OrgActivityResponse>;

export const AdminInviteCreateRequest = z.object({
  inviteeName: Name,
  contact: InviteContact,
});
export type AdminInviteCreateRequest = z.infer<typeof AdminInviteCreateRequest>;

export const AdminInviteCreateResponse = z.object({
  invite: AdminInviteRow,
  inviteUrl: z.url(),
  shareMessage: z.string(),
});
export type AdminInviteCreateResponse = z.infer<typeof AdminInviteCreateResponse>;

export const AdminReshareResponse = z.object({
  inviteUrl: z.url(),
  shareMessage: z.string(),
  expiresAt: IsoDateTime,
});
export type AdminReshareResponse = z.infer<typeof AdminReshareResponse>;

export const AdminAcceptance = z.object({
  inviteId: Uuid,
  organization: z.object({ id: Uuid, name: z.string() }),
  inviteeName: z.string(),
  intendedContact: z.object({ kind: z.enum(["email", "phone"]), value: z.string() }),
  accepter: z.object({ firstName: z.string(), lastName: z.string(), email: z.string() }),
  acceptedAt: IsoDateTime,
  expiresAt: IsoDateTime,
});
export type AdminAcceptance = z.infer<typeof AdminAcceptance>;

export const AdminDetail = AdminRow.extend({
  can: z.object({ remove: z.boolean(), resetSecondStep: z.boolean(), leave: z.boolean() }),
});
export type AdminDetail = z.infer<typeof AdminDetail>;
