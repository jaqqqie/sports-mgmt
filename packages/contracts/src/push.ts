import { z } from "zod";
import type { NoticeKind } from "./api/notices.js";

/** Constant body: no interpolation of any value (FR-024). Every non-staff kind. */
export const PUSH_BODY = "You have a new update.";

/** Staff kinds (006) get their own constant body: still no name, org, team or position (ADR 0008). */
export const STAFF_PUSH_BODIES = {
  staff_confirmed: "You've joined a club's staff. Open the app to see it.",
  staff_assigned: "You've been added to a team. Open the app to see it.",
  staff_position_changed: "Your place on a team changed. Open the app to see it.",
  staff_unassigned: "You've been taken off a team. Open the app to see it.",
  staff_removed: "Your staff role changed. Open the app to see it.",
  staff_invite_rejected: "An invite you accepted wasn't confirmed. Open the app to see it.",
  staff_role_removed: "Your staff role changed. Open the app to see it.",
  staff_schedule_event_added: "A team event was added. Open the app to see it.",
  staff_schedule_event_changed: "A team event was changed. Open the app to see it.",
  staff_schedule_event_cancelled: "A team event was cancelled. Open the app to see it.",
  staff_schedule_event_removed: "A team event was removed. Open the app to see it.",
} as const;
export const PUSH_BODIES = [PUSH_BODY, ...Object.values(STAFF_PUSH_BODIES)] as const;

/** A staff kind gets its body; every other kind gets `PUSH_BODY`. */
export function pushBodyFor(kind: NoticeKind): (typeof PUSH_BODIES)[number] {
  return kind in STAFF_PUSH_BODIES
    ? STAFF_PUSH_BODIES[kind as keyof typeof STAFF_PUSH_BODIES]
    : PUSH_BODY;
}

/** What the phone receives in `data` for a notice. Exactly `{ v: 1, noticeId }`. */
export const NoticePushData = z.strictObject({
  v: z.literal(1),
  noticeId: z.uuid(),
});
export type NoticePushData = z.infer<typeof NoticePushData>;

/** 012: what the phone receives for a chat post. Exactly `{ v: 1, chatPostId }`. */
export const ChatPushData = z.strictObject({
  v: z.literal(1),
  chatPostId: z.uuid(),
});
export type ChatPushData = z.infer<typeof ChatPushData>;

export const PushData = z.union([NoticePushData, ChatPushData]);
export type PushData = z.infer<typeof PushData>;

/**
 * Message sent to the Expo push API. Strict: any extra key (subtitle, badge, names,
 * dates of birth, ...) fails validation. `title` is the constant app display name,
 * supplied by the caller from configuration.
 */
export const PushMessage = z.strictObject({
  to: z.string().min(1),
  title: z.string().min(1),
  body: z.enum(PUSH_BODIES),
  data: PushData,
  sound: z.literal("default"),
  priority: z.literal("high"),
  ttl: z.literal(604800),
  channelId: z.literal("notices"),
  /** 011: set on an urgent notice (iOS Time Sensitive). */
  interruptionLevel: z.literal("time-sensitive").optional(),
});
export type PushMessage = z.infer<typeof PushMessage>;
