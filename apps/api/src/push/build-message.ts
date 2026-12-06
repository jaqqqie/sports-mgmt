import { type NoticeKind, PushMessage, pushBodyFor } from "@sm/contracts";

/**
 * The ONLY place a push message is built (contracts/push.md, ADR 0008, FR-024).
 * Nothing but the token, the notice id, the notice kind and the constant title is read from the input: the kind only
 * picks one of the fixed bodies (`pushBodyFor`), so no name, org, team or position can reach the message, and the
 * strict schema is checked before every send. Throws on an invalid input.
 */
export function buildPushMessage(input: {
  to: string;
  noticeId: string;
  title: string;
  kind: NoticeKind;
  /** 011: an urgent notice is sent as iOS Time Sensitive; the key is absent otherwise (006's message unchanged). */
  urgent?: boolean | undefined;
}): PushMessage {
  return PushMessage.parse({
    to: input.to,
    title: input.title,
    body: pushBodyFor(input.kind),
    data: { v: 1, noticeId: input.noticeId },
    sound: "default",
    priority: "high",
    ttl: 604800,
    channelId: "notices",
    ...(input.urgent === true ? { interruptionLevel: "time-sensitive" as const } : {}),
  });
}
