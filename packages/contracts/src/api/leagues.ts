import { z } from "zod";
import { OrgActivityActor } from "./admin.js";
import { Approval } from "./approval.js";
import { CursorQuery, IsoDateTime, Uuid } from "./common.js";
import { MfaMethod } from "./mfa-history.js";
import { PermissionKey } from "./staff.js";

// 008b league admin (specs/008b-league-admin/contracts/api.md).

export const LeagueIdParams = z.object({ leagueId: Uuid });

export const LeagueSummary = z.object({
  id: Uuid,
  name: z.string(),
  /** Current member orgs; the league's own fact (spec "Counts"). */
  memberOrgCount: z.number().int().min(0),
  /** Labels of the league roles I hold here, in role sort order. Never keys. */
  roleLabels: z.array(z.string()).min(1),
});
export type LeagueSummary = z.infer<typeof LeagueSummary>;
export const LeaguesResponse = z.object({ leagues: z.array(LeagueSummary) });
export type LeaguesResponse = z.infer<typeof LeaguesResponse>;

export const LeagueMember = z.object({
  id: Uuid,
  name: z.string(),
  /**
   * 051: whether a club made in the app has an admin yet. Null once it has had one, and for a club we made. The API
   * always sends it.
   */
  admin: z
    .object({ state: z.enum(["none", "invited"]), inviteeName: z.string().nullable() })
    .nullable()
    .optional(),
});
export type LeagueMember = z.infer<typeof LeagueMember>;

export const LeagueAdminRow = z.object({
  membershipId: Uuid,
  firstName: z.string(),
  lastName: z.string(),
  isMe: z.boolean(),
  since: IsoDateTime,
  roleLabel: z.string(),
});
export type LeagueAdminRow = z.infer<typeof LeagueAdminRow>;

export const LeagueInviteRow = z.object({
  inviteId: Uuid,
  inviteeName: z.string(),
  createdAt: IsoDateTime,
  expiresAt: IsoDateTime,
});
export type LeagueInviteRow = z.infer<typeof LeagueInviteRow>;

/** Every audit action a league's activity shows (data-model §4). */
export const LEAGUE_AUDIT_ACTIONS = [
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
  "league.listing_changed",
  "league.sent_again",
  "league.approved",
  "league.declined",
] as const;
export const LeagueAuditAction = z.enum(LEAGUE_AUDIT_ACTIONS);
export type LeagueAuditAction = z.infer<typeof LeagueAuditAction>;

export const LeagueActivityItem = z.object({
  id: z.string(),
  at: IsoDateTime,
  actor: OrgActivityActor,
  action: LeagueAuditAction,
  subject: z.object({ name: z.string() }).nullable(),
  /** org.created / org.league_changed only: the org's name from the entry. */
  org: z.object({ name: z.string() }).nullable(),
  /**
   * league.renamed: field "name"; org.league_changed and org.created: field "league" (league names or null).
   * league.listing_changed: "visibility" ("public" | "private") and "town" ("City, ST" or null), changed ones only.
   */
  changes: z.array(
    z.object({
      field: z.enum(["name", "league", "visibility", "town"]),
      before: z.string().nullable(),
      after: z.string().nullable(),
    }),
  ),
  method: MfaMethod.nullable(),
  /** league_invite.* only: the role snapshot's label. */
  role: z.object({ label: z.string() }).nullable(),
});
export type LeagueActivityItem = z.infer<typeof LeagueActivityItem>;

export const LeagueDetail = z.object({
  id: Uuid,
  name: z.string(),
  memberOrgCount: z.number().int().min(0),
  /** Every current member org, by name then id. */
  members: z.array(LeagueMember),
  /** [] without league_admins.read. */
  admins: z.array(LeagueAdminRow),
  /** [] without league_admins.read; effective-pending only, oldest first. */
  openInvites: z.array(LeagueInviteRow),
  /** The five newest; [] without league_activity.read. */
  activity: z.array(LeagueActivityItem),
  /** Usable now, league area only, in PERMISSION_KEYS order. Cards show by these. */
  permissions: z.array(PermissionKey),
  /** 051: our check of the league. The API always sends it. */
  approval: Approval.optional(),
});
export type LeagueDetail = z.infer<typeof LeagueDetail>;

export const LeagueActivityQuery = CursorQuery;
export const LeagueActivityResponse = z.object({
  items: z.array(LeagueActivityItem),
  nextCursor: z.string().nullable(),
});
export type LeagueActivityResponse = z.infer<typeof LeagueActivityResponse>;
