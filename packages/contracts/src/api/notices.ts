import { z } from "zod";
import { CursorQuery, IsoDateTime, Relationship, Uuid } from "./common.js";
import { MfaMethod } from "./mfa.js";

export const NOTICE_KINDS = [
  "child_updated",
  "invite_sent",
  "invite_revoked",
  "invite_accepted",
  "invite_declined",
  "acceptance_awaiting_confirmation",
  "acceptance_confirmed",
  "acceptance_rejected",
  "guardian_removed",
  "guardian_left",
  "managing_handed_off",
  "possible_duplicate_child",
  "admin_invite_sent",
  "admin_invite_revoked",
  "admin_invite_declined",
  "admin_acceptance_awaiting_confirmation",
  "admin_acceptance_confirmed",
  "admin_acceptance_rejected",
  "admin_joined",
  "admin_removed",
  "admin_left",
  "admin_restored",
  "admin_mfa_enrolled",
  "admin_mfa_reset",
  "admin_mfa_locked_out",
  "org_renamed",
  "league_renamed",
] as const;
export const NoticeKind = z.enum(NOTICE_KINDS);
export type NoticeKind = z.infer<typeof NoticeKind>;

export const NoticeAudience = z.enum(["managing", "guardian", "subject", "admin"]);
export type NoticeAudience = z.infer<typeof NoticeAudience>;

/** Allowed keys only (data-model §3.8). Strict so denied keys never validate. */
export const NoticeParams = z.strictObject({
  actorName: z.string().optional(),
  childFirstName: z.string().optional(),
  subjectName: z.string().optional(),
  relationship: Relationship.optional(),
  changedFields: z.array(z.string()).optional(),
  orgName: z.string().optional(),
  leagueName: z.string().optional(),
  oldName: z.string().optional(),
  newName: z.string().optional(),
  method: MfaMethod.optional(),
  actorKind: z.enum(["adult", "operator"]).optional(),
});
export type NoticeParams = z.infer<typeof NoticeParams>;

export const NoticeTarget = z.discriminatedUnion("type", [
  z.object({ type: z.literal("confirm_acceptance"), inviteId: Uuid }),
  z.object({ type: z.literal("child"), childId: Uuid }),
  z.object({ type: z.literal("admin_org"), organizationId: Uuid }),
  z.object({
    type: z.literal("confirm_admin_acceptance"),
    organizationId: Uuid,
    inviteId: Uuid,
  }),
  z.object({ type: z.literal("none") }),
]);
export type NoticeTarget = z.infer<typeof NoticeTarget>;

export const NoticeItem = z.object({
  id: Uuid,
  kind: NoticeKind,
  audience: NoticeAudience,
  createdAt: IsoDateTime,
  readAt: IsoDateTime.nullable(),
  childId: Uuid.nullable(),
  inviteId: Uuid.nullable(),
  organizationId: Uuid.nullable(),
  adminInviteId: Uuid.nullable(),
  params: NoticeParams,
  target: NoticeTarget,
});
export type NoticeItem = z.infer<typeof NoticeItem>;

export const NoticesQuery = CursorQuery;
export const NoticesResponse = z.object({
  items: z.array(NoticeItem),
  nextCursor: z.string().nullable(),
});
export type NoticesResponse = z.infer<typeof NoticesResponse>;
export const NoticeIdParams = z.object({ noticeId: Uuid });
