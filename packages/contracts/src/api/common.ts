import { RELATIONSHIPS } from "@sm/domain";
import { z } from "zod";

/** The FR-015 list lives in `@sm/domain` (one owner); the wire enum is built from it. */
export { RELATIONSHIPS };
export const Relationship = z.enum(RELATIONSHIPS);
export type Relationship = z.infer<typeof Relationship>;

export const Name = z.string().trim().min(1).max(100);
export const PhoneE164 = z.string().regex(/^\+[1-9]\d{7,14}$/);
export const IsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const IsoDateTime = z.iso.datetime();
export const Uuid = z.uuid();

export const GuardianRole = z.enum(["managing", "guardian"]);
export type GuardianRole = z.infer<typeof GuardianRole>;

export const INVITE_STATUSES = [
  "pending",
  "awaiting_confirmation",
  "confirmed",
  "rejected",
  "declined",
  "revoked",
  "expired",
] as const;
export const InviteStatus = z.enum(INVITE_STATUSES);
export type InviteStatus = z.infer<typeof InviteStatus>;

export const OpenInviteStatus = z.enum(["pending", "awaiting_confirmation"]);

export const CursorQuery = z.object({
  cursor: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(30),
});
export type CursorQuery = z.infer<typeof CursorQuery>;

export const IdParam = (key: string) => z.object({ [key]: Uuid });

// Shapes shared by seasons.ts, admin.ts and staff.ts, kept here so those files don't import each other in a cycle (006).
export const SeasonStatus = z.enum(["upcoming", "current", "ended"]);
export type SeasonStatus = z.infer<typeof SeasonStatus>;

export const ChangedBy = z.object({ name: z.string(), isMe: z.boolean() });
export type ChangedBy = z.infer<typeof ChangedBy>;

export const AdminInviteRow = z.object({
  inviteId: Uuid,
  inviteeName: z.string(),
  status: z.enum(["pending", "awaiting_confirmation"]),
  expiresAt: IsoDateTime,
  /** "Sports app team" for the operator. */
  inviterName: z.string(),
});
export type AdminInviteRow = z.infer<typeof AdminInviteRow>;
