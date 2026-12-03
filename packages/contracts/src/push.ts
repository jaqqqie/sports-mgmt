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
} as const;
export const PUSH_BODIES = [PUSH_BODY, ...Object.values(STAFF_PUSH_BODIES)] as const;

/** A staff kind gets its body; every other kind gets `PUSH_BODY`. */
export function pushBodyFor(kind: NoticeKind): (typeof PUSH_BODIES)[number] {
  return kind in STAFF_PUSH_BODIES
    ? STAFF_PUSH_BODIES[kind as keyof typeof STAFF_PUSH_BODIES]
    : PUSH_BODY;
}

/** What the phone receives in `data`. Exactly `{ v: 1, noticeId }`. */
export const PushData = z.strictObject({
  v: z.literal(1),
  noticeId: z.uuid(),
});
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
});
export type PushMessage = z.infer<typeof PushMessage>;
