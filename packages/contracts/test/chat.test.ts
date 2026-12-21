import { describe, expect, it } from "vitest";
import {
  CHAT_EMOJIS,
  CHAT_LIVE_CLOSE,
  CHAT_TEXT_MAX,
  ChatBadge,
  ChatLiveClientMessage,
  ChatLiveServerMessage,
  ChatPost,
  ChatPostsQuery,
  ChatReportSender,
  chatLength,
  EditChatPostRequest,
  normalizeChatText,
  ReportChatPostRequest,
  SendChatPostRequest,
} from "../src/api/chat.js";
import { NOTICE_KINDS, NoticeTarget } from "../src/api/notices.js";
import {
  ADMIN_PUSH_CONSENT_WORDING_VERSION,
  CHAT_PUSH_WORDINGS,
  PUSH_CONSENT_WORDING_VERSION,
  PutPushRegistrationRequest,
  RecordConsentRequest,
  SCHEDULE_PUSH_WORDINGS,
  STAFF_INVITE_ORG_PUSH_CONSENT_WORDING_VERSION,
  STAFF_INVITE_PUSH_CONSENT_WORDING_VERSION,
  STAFF_PUSH_CONSENT_WORDING_VERSION,
} from "../src/api/push-registrations.js";
import {
  API_ERROR_CODES,
  ApiErrorSchema,
  HTTP_STATUS_BY_ERROR_CODE,
  isSmCode,
  SM_CODES,
  SM_MAPPING,
} from "../src/errors.js";
import { PUSH_BODY, PushData, PushMessage, pushBodyFor } from "../src/push.js";

// 012 (specs/012-team-chat T003; contracts/api.md "New file packages/contracts/src/api/chat.ts", "Changed schemas", "Errors"; research R22).
// Tags: FR-006 text rule, FR-008/FR-010/FR-011 (ChatPost never carries history), FR-017 consent wordings, FR-024 push body, SC-004.

const id = "3f1c2a4e-5b6d-4e8f-9a0b-1c2d3e4f5a6b";
const id2 = "7a9b8c7d-6e5f-4a3b-8c2d-1e0f9a8b7c6d";
const cursor = "eyJ2IjoxLCJzIjoiNDIifQ"; // base64url of {"v":1,"s":"42"}

const post = {
  id,
  cursor,
  version: 1,
  sender: { adultId: id2, name: "Luis Ortega", place: "team_staff", tag: "Head coach" },
  at: "2027-09-02T21:12:00.000Z",
  localDate: "2027-09-02",
  localTime: "16:12",
  text: "Thursday's practice moves to Field 4",
  removed: false,
  edited: false,
  quote: null,
  mentions: [],
  reactions: [{ emoji: "thumbs_up", count: 2, mine: true }],
  editableUntil: "2027-09-02T21:27:00.000Z",
  can: { edit: true, remove: true, report: false, react: true },
  reportedByMe: false,
  event: null,
};

/**
 * The eight cases shared with pgTAP 095 (research R22; the same table, the same escapes, is in
 * supabase/tests/pending-012/095_chat_invariants.sql). Leading and trailing blank or whitespace-only lines go; inner text is kept.
 */
const NORMALIZE_CASES: ReadonlyArray<readonly [string, string, string | null]> = [
  [
    "leading and trailing blank lines",
    "\n\nThursday's practice moves\n\n",
    "Thursday's practice moves",
  ],
  ["whitespace-only lines at both ends", " \t\n  \nHello\n \t \n  ", "Hello"],
  ["inner blank lines kept", "First\n\n\nSecond", "First\n\n\nSecond"],
  ["first-line indent and trailing spaces kept", "  indented\nline  ", "  indented\nline  "],
  ["all blank", " \n\t\n  ", null],
  ["empty", "", null],
  ["a single newline", "\n", null],
  ["emoji kept, blank lines around dropped", "\n🙂 ok\n🙂\n\n", "🙂 ok\n🙂"],
];

describe("normalizeChatText: the eight shared cases [FR-006, R22]", () => {
  it.each(NORMALIZE_CASES)("%s", (_name, input, expected) => {
    expect(normalizeChatText(input)).toBe(expected);
  });
  it("has exactly eight cases (pgTAP 095 runs the same table)", () => {
    expect(NORMALIZE_CASES).toHaveLength(8);
  });
});

describe("chatLength counts code points as Postgres does [FR-006]", () => {
  it("counts an emoji as one", () => {
    expect(chatLength("🙂")).toBe(1);
    expect(chatLength("a🙂b")).toBe(3);
    expect(chatLength("🙂".repeat(CHAT_TEXT_MAX))).toBe(1000);
  });
});

describe("SendChatPostRequest [FR-006, FR-007]", () => {
  const base = { postId: id, text: "Hello", quotePostId: null, mentionAdultIds: [] };
  it("accepts a normal post and stores the normalized text", () => {
    const r = SendChatPostRequest.safeParse({ ...base, text: "\n\nHello\n\n" });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.text).toBe("Hello");
  });
  it("text:required for empty and all-blank text", () => {
    for (const text of ["", " \n\t\n "]) {
      const r = SendChatPostRequest.safeParse({ ...base, text });
      expect(r.success).toBe(false);
      if (!r.success) {
        expect(r.error.issues.map((i) => i.message)).toContain("required");
        expect(r.error.issues[0]?.path).toEqual(["text"]);
      }
    }
  });
  it("1,000 characters pass and 1,001 are too_long, counting an emoji as one", () => {
    expect(SendChatPostRequest.safeParse({ ...base, text: "a".repeat(1000) }).success).toBe(true);
    expect(SendChatPostRequest.safeParse({ ...base, text: "🙂".repeat(1000) }).success).toBe(true);
    for (const text of ["a".repeat(1001), "🙂".repeat(1001)]) {
      const r = SendChatPostRequest.safeParse({ ...base, text });
      expect(r.success).toBe(false);
      if (!r.success) expect(r.error.issues.map((i) => i.message)).toContain("too_long");
    }
  });
  it("the limit applies after normalizing (1,000 characters plus blank lines is fine)", () => {
    expect(
      SendChatPostRequest.safeParse({ ...base, text: `\n\n${"a".repeat(1000)}\n\n` }).success,
    ).toBe(true);
  });
  it("postId and quotePostId are required (null, not absent); mentions are capped at 20", () => {
    expect(
      SendChatPostRequest.safeParse({ text: "Hi", quotePostId: null, mentionAdultIds: [] }).success,
    ).toBe(false);
    expect(
      SendChatPostRequest.safeParse({ postId: id, text: "Hi", mentionAdultIds: [] }).success,
    ).toBe(false);
    expect(
      SendChatPostRequest.safeParse({
        ...base,
        mentionAdultIds: Array.from({ length: 20 }, () => id2),
      }).success,
    ).toBe(true);
    expect(
      SendChatPostRequest.safeParse({
        ...base,
        mentionAdultIds: Array.from({ length: 21 }, () => id2),
      }).success,
    ).toBe(false);
    expect(SendChatPostRequest.safeParse({ ...base, postId: "nope" }).success).toBe(false);
  });
  it("EditChatPostRequest uses the same text rule and needs expectedVersion >= 1", () => {
    expect(
      EditChatPostRequest.safeParse({ expectedVersion: 1, text: "\nHi\n", mentionAdultIds: [] })
        .success,
    ).toBe(true);
    expect(
      EditChatPostRequest.safeParse({ expectedVersion: 0, text: "Hi", mentionAdultIds: [] })
        .success,
    ).toBe(false);
    expect(
      EditChatPostRequest.safeParse({ expectedVersion: 1, text: "  ", mentionAdultIds: [] })
        .success,
    ).toBe(false);
  });
  it("ReportChatPostRequest: note trimmed, 500 at most, nullable but present", () => {
    expect(ReportChatPostRequest.safeParse({ reportId: id, note: null }).success).toBe(true);
    expect(ReportChatPostRequest.safeParse({ reportId: id, note: "a".repeat(500) }).success).toBe(
      true,
    );
    expect(ReportChatPostRequest.safeParse({ reportId: id, note: "a".repeat(501) }).success).toBe(
      false,
    );
    expect(ReportChatPostRequest.safeParse({ reportId: id }).success).toBe(false);
  });
});

describe("ChatPost is strict [FR-009, FR-011, FR-030, SC-004]", () => {
  it("accepts the exact shape", () => {
    expect(ChatPost.safeParse(post).success).toBe(true);
  });
  it.each(["removedBy", "earlierText", "reporters", "removedText", "history"])(
    "refuses an extra key %s",
    (key) => {
      expect(ChatPost.safeParse({ ...post, [key]: "x" }).success).toBe(false);
    },
  );
  it("refuses an extra key inside sender, can and a reaction", () => {
    expect(
      ChatPost.safeParse({ ...post, sender: { ...post.sender, email: "a@b.c" } }).success,
    ).toBe(false);
    expect(ChatPost.safeParse({ ...post, can: { ...post.can, ban: true } }).success).toBe(false);
    expect(
      ChatPost.safeParse({
        ...post,
        reactions: [{ emoji: "heart", count: 1, mine: false, who: [id] }],
      }).success,
    ).toBe(false);
  });
  it("a removed post may carry null text; a reaction needs count >= 1 and one of the six emojis", () => {
    expect(
      ChatPost.safeParse({ ...post, text: null, removed: true, reactions: [], editableUntil: null })
        .success,
    ).toBe(true);
    expect(
      ChatPost.safeParse({ ...post, reactions: [{ emoji: "heart", count: 0, mine: false }] })
        .success,
    ).toBe(false);
    expect(
      ChatPost.safeParse({ ...post, reactions: [{ emoji: "👍", count: 1, mine: false }] }).success,
    ).toBe(false);
    expect(CHAT_EMOJIS).toEqual(["thumbs_up", "heart", "laugh", "wow", "sad", "pray"]);
  });
  it("sender.place is one of the three places", () => {
    for (const place of ["team_staff", "org_moderator", "family"]) {
      expect(ChatPost.safeParse({ ...post, sender: { ...post.sender, place } }).success).toBe(true);
    }
    expect(
      ChatPost.safeParse({ ...post, sender: { ...post.sender, place: "admin" } }).success,
    ).toBe(false);
  });
});

describe("ChatBadge caps unread at 100 [US1-1]", () => {
  it("accepts 0..100 and refuses 101", () => {
    expect(ChatBadge.safeParse({ showTab: true, unread: 100, mention: false }).success).toBe(true);
    expect(ChatBadge.safeParse({ showTab: true, unread: 101, mention: false }).success).toBe(false);
  });
});

describe("ChatPostsQuery: at most one of before, after, around, anchor", () => {
  it("accepts none or exactly one", () => {
    expect(ChatPostsQuery.safeParse({}).success).toBe(true);
    expect(ChatPostsQuery.safeParse({ anchor: "unread" }).success).toBe(true);
    expect(ChatPostsQuery.safeParse({ anchor: "latest", limit: "50" }).success).toBe(true);
    expect(ChatPostsQuery.safeParse({ before: cursor }).success).toBe(true);
    expect(ChatPostsQuery.safeParse({ around: id }).success).toBe(true);
  });
  it("refuses two with one_of", () => {
    for (const q of [
      { before: cursor, after: cursor },
      { before: cursor, anchor: "latest" },
      { around: id, after: cursor },
    ]) {
      const r = ChatPostsQuery.safeParse(q);
      expect(r.success).toBe(false);
      if (!r.success) expect(r.error.issues.map((i) => i.message)).toContain("one_of");
    }
  });
  it("limit is 1..100 and a cursor is 8..64 url-safe characters", () => {
    expect(ChatPostsQuery.safeParse({ limit: "100" }).success).toBe(true);
    expect(ChatPostsQuery.safeParse({ limit: "101" }).success).toBe(false);
    expect(ChatPostsQuery.safeParse({ limit: "0" }).success).toBe(false);
    expect(ChatPostsQuery.safeParse({ before: "short" }).success).toBe(false);
    expect(ChatPostsQuery.safeParse({ before: "not a cursor!!" }).success).toBe(false);
  });
});

describe("live socket messages are strict per branch [ADR 0018, R2]", () => {
  it("client: watch, unwatch, typing", () => {
    expect(ChatLiveClientMessage.safeParse({ t: "watch", teamId: id, viewerId: id2 }).success).toBe(
      true,
    );
    expect(ChatLiveClientMessage.safeParse({ t: "unwatch" }).success).toBe(true);
    expect(ChatLiveClientMessage.safeParse({ t: "typing" }).success).toBe(true);
  });
  it("client: an extra key, a missing key and an unknown tag are refused", () => {
    expect(ChatLiveClientMessage.safeParse({ t: "watch", teamId: id }).success).toBe(false);
    expect(
      ChatLiveClientMessage.safeParse({ t: "watch", teamId: id, viewerId: id2, text: "hi" })
        .success,
    ).toBe(false);
    expect(ChatLiveClientMessage.safeParse({ t: "typing", teamId: id }).success).toBe(false);
    expect(ChatLiveClientMessage.safeParse({ t: "unwatch", extra: 1 }).success).toBe(false);
    expect(ChatLiveClientMessage.safeParse({ t: "send", text: "hi" }).success).toBe(false);
  });
  it("server: ready, watching, denied, changed, typing carry ids and event names only", () => {
    expect(ChatLiveServerMessage.safeParse({ t: "ready" }).success).toBe(true);
    expect(
      ChatLiveServerMessage.safeParse({ t: "watching", teamId: id, canPost: true }).success,
    ).toBe(true);
    expect(ChatLiveServerMessage.safeParse({ t: "denied", teamId: id }).success).toBe(true);
    expect(ChatLiveServerMessage.safeParse({ t: "changed", teamId: id }).success).toBe(true);
    expect(ChatLiveServerMessage.safeParse({ t: "typing", teamId: id, adultId: id2 }).success).toBe(
      true,
    );
  });
  it("server: no text, name or count may ride along", () => {
    expect(ChatLiveServerMessage.safeParse({ t: "changed", teamId: id, text: "hi" }).success).toBe(
      false,
    );
    expect(ChatLiveServerMessage.safeParse({ t: "changed", teamId: id, count: 3 }).success).toBe(
      false,
    );
    expect(
      ChatLiveServerMessage.safeParse({ t: "typing", teamId: id, adultId: id2, name: "Luis" })
        .success,
    ).toBe(false);
    expect(ChatLiveServerMessage.safeParse({ t: "watching", teamId: id }).success).toBe(false);
    expect(ChatLiveServerMessage.safeParse({ t: "ready", extra: 1 }).success).toBe(false);
  });
  it("close codes", () => {
    expect(CHAT_LIVE_CLOSE).toEqual({ reauth: 4001, protocol: 4008 });
  });
});

describe("PushData is a union of two strict shapes [FR-024, contracts 'Changed schemas']", () => {
  it("accepts {v:1, noticeId} and {v:1, chatPostId}", () => {
    expect(PushData.safeParse({ v: 1, noticeId: id }).success).toBe(true);
    expect(PushData.safeParse({ v: 1, chatPostId: id }).success).toBe(true);
  });
  it("refuses {v:1, noticeId, chatPostId}, an extra key, a missing id and another version", () => {
    expect(PushData.safeParse({ v: 1, noticeId: id, chatPostId: id2 }).success).toBe(false);
    expect(PushData.safeParse({ v: 1, chatPostId: id, text: "hi" }).success).toBe(false);
    expect(PushData.safeParse({ v: 1, chatPostId: id, teamId: id2 }).success).toBe(false);
    expect(PushData.safeParse({ v: 1 }).success).toBe(false);
    expect(PushData.safeParse({ v: 2, chatPostId: id }).success).toBe(false);
    expect(PushData.safeParse({ v: 1, chatPostId: "nope" }).success).toBe(false);
  });
  it("PushMessage takes the chat data and keeps the constant body", () => {
    const msg = {
      to: "ExponentPushToken[abc]",
      title: "App",
      body: PUSH_BODY,
      data: { v: 1, chatPostId: id },
      sound: "default",
      priority: "high",
      ttl: 604800,
      channelId: "notices",
    };
    expect(PushMessage.safeParse(msg).success).toBe(true);
    expect(
      PushMessage.safeParse({ ...msg, data: { v: 1, noticeId: id, chatPostId: id } }).success,
    ).toBe(false);
    expect(PushMessage.safeParse({ ...msg, body: "New message from Luis" }).success).toBe(false);
  });
  it("pushBodyFor of the four chat notice kinds is PUSH_BODY (L1)", () => {
    for (const k of [
      "admin_chat_post_reported",
      "chat_report_closed",
      "staff_chat_report_closed",
      "admin_chat_report_closed",
    ] as const) {
      expect(pushBodyFor(k)).toBe(PUSH_BODY);
    }
  });
});

describe("the four chat notice kinds and the chat_report target", () => {
  it("are appended in order after the schedule kinds", () => {
    expect(NOTICE_KINDS.slice(-4)).toEqual([
      "admin_chat_post_reported",
      "chat_report_closed",
      "staff_chat_report_closed",
      "admin_chat_report_closed",
    ]);
  });
  it("NoticeTarget accepts chat_report with organizationId and reportId only", () => {
    expect(
      NoticeTarget.safeParse({ type: "chat_report", organizationId: id, reportId: id2 }).success,
    ).toBe(true);
    expect(NoticeTarget.safeParse({ type: "chat_report", organizationId: id }).success).toBe(false);
  });
});

describe("SM051..SM053 [contracts 'Errors']", () => {
  it("are the last three codes, all 409", () => {
    expect(SM_CODES.slice(-9, -6)).toEqual(["SM051", "SM052", "SM053"]);
    expect(isSmCode("SM053")).toBe(true);
    expect(isSmCode("SM060")).toBe(false);
    expect(SM_MAPPING.SM051).toEqual({
      name: "chat_post_removed",
      code: "chat_post_removed",
      status: 409,
    });
    expect(SM_MAPPING.SM052).toEqual({
      name: "chat_edit_window_closed",
      code: "chat_edit_window_closed",
      status: 409,
    });
    expect(SM_MAPPING.SM053).toEqual({
      name: "chat_already_reported",
      code: "chat_already_reported",
      status: 409,
    });
  });
  it("API_ERROR_CODES and the status table know the three codes", () => {
    for (const c of [
      "chat_post_removed",
      "chat_edit_window_closed",
      "chat_already_reported",
    ] as const) {
      expect(API_ERROR_CODES).toContain(c);
      expect(HTTP_STATUS_BY_ERROR_CODE[c]).toBe(409);
    }
  });
});

describe("consent constants and requests [FR-017, contracts 'Changed schemas', research R6]", () => {
  it("the versions", () => {
    expect(PUSH_CONSENT_WORDING_VERSION).toBe("push.guardian_notices.v2");
    expect(ADMIN_PUSH_CONSENT_WORDING_VERSION).toBe("push.admin_notices.v3");
    expect(STAFF_PUSH_CONSENT_WORDING_VERSION).toBe("push.staff_notices.v3");
    expect(STAFF_INVITE_PUSH_CONSENT_WORDING_VERSION).toBe("push.staff_notices.invite.v3");
    expect(STAFF_INVITE_ORG_PUSH_CONSENT_WORDING_VERSION).toBe("push.staff_notices.invite_org.v2");
  });
  it("SCHEDULE_PUSH_WORDINGS lists the four versions (v3 widens v2)", () => {
    expect([...SCHEDULE_PUSH_WORDINGS]).toEqual([
      "push.staff_notices.v2",
      "push.staff_notices.invite.v2",
      "push.staff_notices.v3",
      "push.staff_notices.invite.v3",
    ]);
  });
  // A literal copy of app.chat_push_wordings (data-model §3.1). The DB lane's pgTAP (098) reads the SQL function; both must equal this.
  it("CHAT_PUSH_WORDINGS equals a literal copy of app.chat_push_wordings", () => {
    expect(CHAT_PUSH_WORDINGS).toEqual({
      guardian_notices: ["push.guardian_notices.v2"],
      staff_notices: ["push.staff_notices.v3", "push.staff_notices.invite.v3"],
      admin_notices: ["push.admin_notices.v2", "push.admin_notices.v3"],
    });
  });
  const inst = id;
  it("guardian 'no' takes v2 only", () => {
    const g = {
      installationId: inst,
      channel: "push",
      purpose: "guardian_notices",
      granted: false,
    };
    expect(
      RecordConsentRequest.safeParse({ ...g, consentWordingVersion: "push.guardian_notices.v2" })
        .success,
    ).toBe(true);
    expect(
      RecordConsentRequest.safeParse({ ...g, consentWordingVersion: "push.guardian_notices.v1" })
        .success,
    ).toBe(false);
  });
  it("admin takes v3 (026) and, from older builds, v2, with yes or no; v1 is refused", () => {
    const a = { installationId: inst, channel: "push", purpose: "admin_notices" };
    expect(
      RecordConsentRequest.safeParse({
        ...a,
        granted: true,
        consentWordingVersion: "push.admin_notices.v3",
      }).success,
    ).toBe(true);
    expect(
      RecordConsentRequest.safeParse({
        ...a,
        granted: false,
        consentWordingVersion: "push.admin_notices.v3",
      }).success,
    ).toBe(true);
    expect(
      RecordConsentRequest.safeParse({
        ...a,
        granted: true,
        consentWordingVersion: "push.admin_notices.v1",
      }).success,
    ).toBe(false);
    expect(
      RecordConsentRequest.safeParse({
        ...a,
        granted: true,
        consentWordingVersion: "push.admin_notices.v2",
      }).success,
    ).toBe(true);
  });
  it("staff takes v3, invite.v3 or invite_org.v2 and refuses v1, v2, invite.v2 and invite_org.v1", () => {
    const s = { installationId: inst, channel: "push", purpose: "staff_notices", granted: true };
    for (const v of [
      "push.staff_notices.v3",
      "push.staff_notices.invite.v3",
      "push.staff_notices.invite_org.v2",
    ]) {
      expect(RecordConsentRequest.safeParse({ ...s, consentWordingVersion: v }).success).toBe(true);
    }
    for (const v of [
      "push.staff_notices.v1",
      "push.staff_notices.v2",
      "push.staff_notices.invite.v1",
      "push.staff_notices.invite.v2",
      "push.staff_notices.invite_org.v1",
    ]) {
      expect(RecordConsentRequest.safeParse({ ...s, consentWordingVersion: v }).success).toBe(
        false,
      );
    }
  });
  it("PutPushRegistrationRequest takes guardian v2 and refuses v1", () => {
    const p = { expoPushToken: "ExponentPushToken[abc]", platform: "ios" };
    expect(
      PutPushRegistrationRequest.safeParse({
        ...p,
        consentWordingVersion: "push.guardian_notices.v2",
      }).success,
    ).toBe(true);
    expect(
      PutPushRegistrationRequest.safeParse({
        ...p,
        consentWordingVersion: "push.guardian_notices.v1",
      }).success,
    ).toBe(false);
    expect(PutPushRegistrationRequest.safeParse(p).success).toBe(true);
  });
});

describe("T095, T115 shared changes", () => {
  it("typing_stop is a strict client message; the server typing message may say typing:false", () => {
    expect(ChatLiveClientMessage.safeParse({ t: "typing_stop" }).success).toBe(true);
    expect(ChatLiveClientMessage.safeParse({ t: "typing_stop", teamId: id }).success).toBe(false);
    const stopped = { t: "typing", teamId: id, adultId: id2, typing: false };
    expect(ChatLiveServerMessage.safeParse(stopped).success).toBe(true);
    expect(ChatLiveServerMessage.safeParse({ ...stopped, typing: "no" }).success).toBe(false);
  });

  it("the report sender has name, place and tag only: no adultId", () => {
    const ok = { name: "Luis Ortega", place: "team_staff", tag: "Head coach" };
    expect(ChatReportSender.safeParse(ok).success).toBe(true);
    expect(ChatReportSender.safeParse({ ...ok, adultId: id2 }).success).toBe(false);
  });

  it("a chat edit_conflict carries changedAt: null", () => {
    const body = (changedAt: string | null) => ({
      error: {
        code: "edit_conflict",
        message: "x",
        conflict: { changedBy: null, changedAt },
      },
    });
    expect(ApiErrorSchema.safeParse(body(null)).success).toBe(true);
    expect(ApiErrorSchema.safeParse(body("2027-01-01T00:00:00.000Z")).success).toBe(true);
  });
});
