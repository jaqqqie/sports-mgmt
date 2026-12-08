/**
 * [contracts "Push", ADR 0008 amended, L1, FR-019] `buildPushMessage` takes a `subject`: a notice (as before) or a chat post. A chat post's message is
 * `data: { v: 1, chatPostId }` with the constant body and no `interruptionLevel`; nothing else about the post or the team can reach it. New file:
 * `push-message.test.ts` runs unexcluded at stage 4 (011 analysis F3) and gets only its pin edit (the input's new shape).
 */
import {
  NOTICE_KINDS,
  PUSH_BODY,
  PushMessage,
  pushBodyFor,
  STAFF_PUSH_BODIES,
} from "@sm/contracts";
import { describe, expect, it } from "vitest";
import { buildPushMessage } from "../../src/push/build-message.js";

const POST = "3f1c2a4e-5b6d-4e8f-9a0b-1c2d3e4f5a6b";
const NOTICE = "9d3b2a7c-0000-4000-8000-000000000001";
const TOKEN = "ExponentPushToken[abcDEF123_-xyz]";
const chat = (extra: Record<string, unknown> = {}) =>
  buildPushMessage({
    to: TOKEN,
    title: "Sports",
    subject: { kind: "chat", chatPostId: POST },
    ...extra,
  } as never);

describe("[L1] a chat post's message", () => {
  it("is exactly the contract message: the constant body, { v: 1, chatPostId }, no interruptionLevel", () => {
    const m = chat();
    expect(m).toEqual({
      to: TOKEN,
      title: "Sports",
      body: PUSH_BODY,
      data: { v: 1, chatPostId: POST },
      sound: "default",
      priority: "high",
      ttl: 604800,
      channelId: "notices",
    });
    expect(m).not.toHaveProperty("interruptionLevel");
    expect(PushMessage.safeParse(m).success).toBe(true);
    expect(Object.keys(m.data).sort()).toEqual(["chatPostId", "v"]);
  });

  it("has the same envelope as a notice's message; only the data differs", () => {
    const n = buildPushMessage({
      to: TOKEN,
      title: "Sports",
      subject: { kind: "notice", noticeId: NOTICE, noticeKind: "child_updated" },
    });
    expect({ ...chat(), data: n.data }).toEqual(n);
    expect(n.data).toEqual({ v: 1, noticeId: NOTICE });
  });

  it("ignores everything else the caller passes (no text, name, team or time can get in), and an urgent flag never makes it time-sensitive", () => {
    const m = chat({
      text: "Practice moves to 6, Luis Ortega",
      teamName: "3rd–4th Navy",
      senderName: "Luis Ortega",
      urgent: true,
      interruptionLevel: "time-sensitive",
    });
    expect(m).toEqual(chat());
    expect(JSON.stringify(m)).not.toMatch(/Practice|Luis|Navy/);
  });

  it("refuses a post id that is not a uuid, an empty token and an empty title", () => {
    expect(() =>
      buildPushMessage({
        to: TOKEN,
        title: "Sports",
        subject: { kind: "chat", chatPostId: "nope" },
      }),
    ).toThrow();
    expect(() =>
      buildPushMessage({ to: "", title: "Sports", subject: { kind: "chat", chatPostId: POST } }),
    ).toThrow();
    expect(() =>
      buildPushMessage({ to: TOKEN, title: "", subject: { kind: "chat", chatPostId: POST } }),
    ).toThrow();
  });

  it("the contract's data is strict per branch: both ids at once is not a PushMessage", () => {
    const both = { ...chat(), data: { v: 1, chatPostId: POST, noticeId: NOTICE } };
    expect(PushMessage.safeParse(both).success).toBe(false);
    expect(PushMessage.safeParse({ ...chat(), data: { v: 1 } }).success).toBe(false);
  });
});

describe("[unchanged] a notice's message through the new input", () => {
  it("an urgent notice is time-sensitive, a non-urgent one has no such key, staff kinds get their own body, every other kind the constant", () => {
    const urgent = buildPushMessage({
      to: TOKEN,
      title: "Sports",
      subject: {
        kind: "notice",
        noticeId: NOTICE,
        noticeKind: "schedule_event_cancelled",
        urgent: true,
      },
    });
    expect(urgent.interruptionLevel).toBe("time-sensitive");
    const calm = buildPushMessage({
      to: TOKEN,
      title: "Sports",
      subject: {
        kind: "notice",
        noticeId: NOTICE,
        noticeKind: "schedule_event_changed",
        urgent: false,
      },
    });
    expect(calm).not.toHaveProperty("interruptionLevel");
    const staff = buildPushMessage({
      to: TOKEN,
      title: "Sports",
      subject: { kind: "notice", noticeId: NOTICE, noticeKind: "staff_schedule_event_changed" },
    });
    expect(staff.body).toBe(STAFF_PUSH_BODIES.staff_schedule_event_changed);
    for (const kind of NOTICE_KINDS) {
      const m = buildPushMessage({
        to: TOKEN,
        title: "Sports",
        subject: { kind: "notice", noticeId: NOTICE, noticeKind: kind },
      });
      expect(m.body, kind).toBe(pushBodyFor(kind));
    }
  });

  it("the four chat notice kinds use the constant body (a staff_chat_report_closed is not in STAFF_PUSH_BODIES)", () => {
    for (const kind of [
      "admin_chat_post_reported",
      "chat_report_closed",
      "staff_chat_report_closed",
      "admin_chat_report_closed",
    ] as const) {
      expect(pushBodyFor(kind), kind).toBe(PUSH_BODY);
      const m = buildPushMessage({
        to: TOKEN,
        title: "Sports",
        subject: { kind: "notice", noticeId: NOTICE, noticeKind: kind },
      });
      expect(m.body).toBe(PUSH_BODY);
      expect(m.data).toEqual({ v: 1, noticeId: NOTICE });
    }
  });
});
