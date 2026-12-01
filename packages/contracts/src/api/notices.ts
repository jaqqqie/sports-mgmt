import { z } from "zod";
import { CursorQuery, IsoDateTime, Relationship, Uuid } from "./common.js";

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
] as const;
export const NoticeKind = z.enum(NOTICE_KINDS);
export type NoticeKind = z.infer<typeof NoticeKind>;

export const NoticeAudience = z.enum(["managing", "guardian", "subject"]);
export type NoticeAudience = z.infer<typeof NoticeAudience>;

/** Allowed keys only (data-model §3.8). Strict so denied keys never validate. */
export const NoticeParams = z.strictObject({
  actorName: z.string().optional(),
  childFirstName: z.string().optional(),
  subjectName: z.string().optional(),
  relationship: Relationship.optional(),
  changedFields: z.array(z.string()).optional(),
});
export type NoticeParams = z.infer<typeof NoticeParams>;

export const NoticeTarget = z.discriminatedUnion("type", [
  z.object({ type: z.literal("confirm_acceptance"), inviteId: Uuid }),
  z.object({ type: z.literal("child"), childId: Uuid }),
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
