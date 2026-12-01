import { PUSH_BODY, PushMessage } from "@sm/contracts";

/**
 * The ONLY place a push message is built (contracts/push.md, ADR 0008, FR-024).
 * Nothing but the token, the notice id and the constant title is read from the input: no other value can
 * reach the message, and the strict schema is checked before every send. Throws on an invalid input.
 */
export function buildPushMessage(input: {
  to: string;
  noticeId: string;
  title: string;
}): PushMessage {
  return PushMessage.parse({
    to: input.to,
    title: input.title,
    body: PUSH_BODY,
    data: { v: 1, noticeId: input.noticeId },
    sound: "default",
    priority: "high",
    ttl: 604800,
    channelId: "notices",
  });
}
