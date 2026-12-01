import { z } from "zod";

/** Constant body: no interpolation of any value (FR-024). */
export const PUSH_BODY = "You have a new update.";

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
  body: z.literal(PUSH_BODY),
  data: PushData,
  sound: z.literal("default"),
  priority: z.literal("high"),
  ttl: z.literal(604800),
  channelId: z.literal("notices"),
});
export type PushMessage = z.infer<typeof PushMessage>;
