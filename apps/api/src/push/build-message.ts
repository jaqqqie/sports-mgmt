import { type NoticeKind, PUSH_BODY, PushMessage, pushBodyFor } from "@sm/contracts";

/**
 * The ONLY place a push message is built (contracts/push.md, ADR 0008, FR-024).
 * Nothing but the token, the notice id or chat post id, the notice kind and the constant title is read from the input: the kind only
 * picks one of the fixed bodies (`pushBodyFor`), so no name, org, team or position can reach the message, and the
 * strict schema is checked before every send. Throws on an invalid input.
 */
export function buildPushMessage(input: {
  to: string;
  title: string;
  subject:
    | {
        kind: "notice";
        noticeId: string;
        noticeKind: NoticeKind;
        /** 011: an urgent notice is sent as iOS Time Sensitive; the key is absent otherwise (006's message unchanged). */
        urgent?: boolean | undefined;
      }
    | { kind: "chat"; chatPostId: string };
}): PushMessage {
  const { subject } = input;
  const envelope = {
    to: input.to,
    title: input.title,
    sound: "default",
    priority: "high",
    ttl: 604800,
    channelId: "notices",
  } as const;
  if (subject.kind === "chat") {
    // 012: the constant body and the post id only; never the text, the sender or the team (ADR 0008, FR-019).
    return PushMessage.parse({
      ...envelope,
      body: PUSH_BODY,
      data: { v: 1, chatPostId: subject.chatPostId },
    });
  }
  return PushMessage.parse({
    ...envelope,
    body: pushBodyFor(subject.noticeKind),
    data: { v: 1, noticeId: subject.noticeId },
    ...(subject.urgent === true ? { interruptionLevel: "time-sensitive" as const } : {}),
  });
}
