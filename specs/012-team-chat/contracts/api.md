# Contracts: 012, team chat

Every schema below is in `packages/contracts/src` unless a `@sm/domain` file is named. The Contracts+domain lane writes them first, verbatim; the other lanes consume them. Existing codes keep their meaning:
- 404 `not_found`: existence hidden, or no access;
- 403 `mfa_required`: an admin-only reader without a fresh check;
- 409 `edit_conflict`, `season_archived`, `team_archived`;
- 410 `gone`;
- 422 `validation_failed` with `fields`.

## Endpoints

All chat routes are under `/v1/chat` and are role-agnostic. One adult may be a member (family or coach) and an admin at once; the database decides with `authz.can_read_chat`, `authz.can_post_chat` and `app.chat_room_access` (data-model §3.2–3.3). No route takes a "as admin" or "as coach" argument, so no path segment or argument can equal a role key.

The gate for every `{teamId}` route, in this order (new helper `requireChatRoom(tx, teamId)` in `apps/api/src/routes/chat.ts`):
1. `select app.chat_room_access(teamId)`.
   - null → 404;
   - `'needs_check'` → 403 `mfa_required`;
   - `'member'` or `'moderator'` → continue.
2. The route's function. A command's `SM001` → 404, `SM016` → 403.

Routes for one post (`{postId}`) first read the post's room with `app.chat_post_room(postId)` (null → 404), then gate on that room as above.

### Room and posts (new file `apps/api/src/routes/chat.ts`; queries in `apps/api/src/db/queries/chat.ts`)

| Method and path | Body / query | Function(s) under RLS as the caller | Answers |
|---|---|---|---|
| `GET /v1/chat/badge` | | `app.my_chat_badge()` | `ChatBadge` |
| `GET /v1/chat/rooms` | | `app.my_chat_rooms(now())` | `ChatRoomsResponse` |
| `GET /v1/chat/consent-asks` | `?installationId=` | `app.my_chat_consent_asks(installationId)` | `ChatConsentAsks` |
| `GET /v1/chat/rooms/{teamId}` | | `app.chat_room_header(teamId)` | `ChatRoomHeader` |
| `GET /v1/chat/rooms/{teamId}/posts` | `ChatPostsQuery` | `app.chat_posts(…)`, and `app.chat_room_max_rev(teamId)` for the page's `changesCursor` (migration 73; replaces a loop) | `ChatPostsPage` |
| `GET /v1/chat/rooms/{teamId}/changes` | `ChatChangesQuery` | `app.chat_watch(teamId, viewer)` (presence while polling), then `app.chat_changes(…)`; `can_read` false → 404 | `ChatChanges`; posts ordered by `seq` (the database orders by `rev`; the API re-sorts); `next` is the last returned rev when `more` is true |
| `GET /v1/chat/rooms/{teamId}/people` | | `app.chat_room_people(teamId)` | `ChatPeople` |
| `POST /v1/chat/rooms/{teamId}/posts` | `SendChatPostRequest` | `app.send_chat_post(…)`, then `app.chat_post(newId)` in the same transaction; `deps.kickDispatcher()` after commit | 201 `ChatPostResponse`; 200 when `replayed`; 409 `season_archived`, `team_archived`, `chat_post_removed` (quoted post); 403; 404; 422 `fields` |
| `POST /v1/chat/rooms/{teamId}/read` | `MarkChatReadRequest` | `app.mark_chat_read(teamId, seq)` | 204 |
| `PUT /v1/chat/rooms/{teamId}/mute` | `SetChatMuteRequest` | `app.set_chat_mute(…)` | 204 |
| `PATCH /v1/chat/posts/{postId}` | `EditChatPostRequest` | `app.edit_chat_post(…)`, then `app.chat_post(postId)`; kick | `ChatPostResponse` (`replayed: false`); 409 `edit_conflict` (`withChatConflict`), `chat_post_removed`, `chat_edit_window_closed`, archived; 404; 422 |
| `POST /v1/chat/posts/{postId}/remove` | `RemoveChatPostRequest` | `app.remove_chat_post(postId, reportId)`, then `app.chat_post(postId)` | `ChatPostResponse`; 409 archived; 403; 404; 422 |
| `PUT /v1/chat/posts/{postId}/reactions/{emoji}` | | `app.set_chat_reaction(postId, emoji, true)`, then `app.chat_post(postId)` | `ChatPostResponse`; 409 `chat_post_removed`, archived; 404 |
| `DELETE /v1/chat/posts/{postId}/reactions/{emoji}` | | `…(postId, emoji, false)` | as PUT |
| `GET /v1/chat/posts/{postId}/reactions` | | `app.chat_post_reactors(postId)` | `ChatReactors` |
| `POST /v1/chat/posts/{postId}/report` | `ReportChatPostRequest` | `app.report_chat_post(…)`; kick | 201 `ReportChatPostResponse`; 200 `replayed`; 409 `chat_already_reported`, `chat_post_removed`; 404; 422 (`postId: own`, `note: too_long`) |
| `GET /v1/chat/posts/{postId}/room` | | `app.chat_post_room(postId)`: non-null when `chat_room_access` is `member`, `moderator` **or `needs_check`**. This route alone skips the 403 step of the gate: it returns only the team id, to someone who holds the room's permission | `ChatPostRoom` (the push resolver); 404 |
| `GET /v1/chat/live` | WebSocket upgrade, `Authorization: Bearer` | see "Live socket" | 101; 401 before the upgrade (existing `auth` middleware) |

`{emoji}` is a `ChatEmoji` key (`thumbs_up` …), never the glyph.

### Reports (admin; new file `apps/api/src/routes/chat-reports.ts`)

Gate: `requirePermission(tx, orgId, 'chat_reports.manage')`: 404 when not held, 403 `mfa_required` when not fresh.

| Method and path | Body | Function | Answers |
|---|---|---|---|
| `GET /v1/admin/orgs/{orgId}/chat-reports/{reportId}` | | `app.chat_report_detail(orgId, reportId)` (the sender's id is no longer read) | `ChatReportDetail` (`post.sender` has no `adultId`); 410 `gone` when no row: the report or team was deleted, the report belongs to another org, or the caller sent the reported post (FR-030); every zero-row case answers 410, never 404 |
| `POST /v1/admin/orgs/{orgId}/chat-reports/{reportId}/close` | `CloseChatReportRequest` | `app.close_chat_report(…)`; kick | `ChatReportVersion`; 409 `edit_conflict` (no `changedBy`: the page refetches); 410 |

"Remove message" on the report page calls `POST /v1/chat/posts/{postId}/remove` with `{ reportId }`.

### Notices (changed, `apps/api/src/db/queries/notices.ts`)

- A new first branch in `toItem`, before the schedule branch, for `CHAT_REPORT_KINDS` = the four chat kinds:
  - `admin_chat_post_reported`: `{ type: "chat_report", organizationId, reportId }` when `n.chat_report_id` is not null and `n.organization_id in (select authz.my_org_ids_holding('chat_reports.manage'))` (no MFA needed to compute a target, as 006's admin targets); else `none`;
  - the three closed kinds: always `none`.
- `columns` gains `n.chat_report_id` and the boolean `chat_report_holder`.

### Consent (changed)

- `POST /v1/consent` (`RecordConsentRequest`):
  - guardian `no` takes `push.guardian_notices.v2`;
  - admin takes `push.admin_notices.v2`;
  - staff takes `push.staff_notices.v3`, `push.staff_notices.invite.v3` or `push.staff_notices.invite_org.v1`.
- `PUT /v1/push-registrations/{installationId}` (`PutPushRegistrationRequest.consentWordingVersion`): `push.guardian_notices.v2`.
- The database still accepts the old versions (history and tests); only the API stops sending them (as 011 F20). An integration test that needs an adult on an old version inserts it through SQL.
- `DELETE /v1/push-registrations/{installationId}?optOut=true` is unchanged on the wire; `app.unregister_push` now records v2.

### Push (changed)

- `app.dispatch_claim` returns `chat_post_id` (and `notice_id` null for chat rows).
- `buildPushMessage` takes a `subject`:
  - `{ kind: "notice", noticeId, noticeKind, urgent }`, as before, or
  - `{ kind: "chat", chatPostId }`, giving `body: PUSH_BODY`, `data: { v: 1, chatPostId }`, no `interruptionLevel`.

## New file `packages/contracts/src/api/chat.ts` (exported from `api/index.ts`)

```ts
import { z } from "zod";
import { IsoDate, IsoDateTime, Uuid } from "./common.js";
import { TimeOfDay } from "./schedules.js";

export const CHAT_TEXT_MAX = 1000; // spec FR-006
export const CHAT_COUNTER_FROM = 900; // spec US1-5 ("87 left")
export const CHAT_NOTE_MAX = 500; // spec FR-030
export const CHAT_EDIT_WINDOW_MINUTES = 15; // spec FR-008; the server's clock decides
export const CHAT_MENTIONS_MAX = 20; // research R14; configured, not measured
export const CHAT_PAGE = 50; // research R25; not measured
export const CHAT_UNREAD_CAP = 100; // shown as "99+" (spec US1-1)
export const CHAT_FALLBACK_REFETCH_MS = 5_000; // research R3; not measured
export const CHAT_TYPING_SEND_EVERY_MS = 2_000; // research R1; not measured
export const CHAT_TYPING_SHOW_MS = 5_000; // spec US3-3 "about 5 seconds"
export const CHAT_LIVE_MESSAGE_MAX_BYTES = 1_024; // research R2

/** The six reactions, in display order (spec US2, FR-012). Keys on the wire and in paths; glyphs only on screen. */
export const CHAT_EMOJIS = ["thumbs_up", "heart", "laugh", "wow", "sad", "pray"] as const;
export const ChatEmoji = z.enum(CHAT_EMOJIS);
export type ChatEmoji = z.infer<typeof ChatEmoji>;
export const CHAT_EMOJI_GLYPH: Record<ChatEmoji, string> = {
  thumbs_up: "👍",
  heart: "❤️",
  laugh: "😂",
  wow: "😮",
  sad: "😢",
  pray: "🙏",
};

/** The sender's place in the room when they posted (FR-023). `family` shows "Parent"; the others show `tag`. */
export const ChatPlace = z.enum(["team_staff", "org_moderator", "family"]);
export type ChatPlace = z.infer<typeof ChatPlace>;

/** Opaque keyset cursor: base64url of {"v":1,"s":"<seq>"} (posts) or {"v":1,"r":"<rev>"} (changes). Research R11. */
export const ChatCursor = z.string().regex(/^[A-Za-z0-9_-]{8,64}$/);

/**
 * The text rule (research R22): drop leading and trailing lines that are empty or only whitespace; keep the rest as typed.
 * Returns null when nothing is left. The database applies the same rule (app.chat_normalize_text) and is the authority;
 * a shared case table pins both (contracts test + pgTAP 095).
 */
export function normalizeChatText(text: string): string | null {
  const out = text.replace(/^([ \t\r\f\v]*\n)+/, "").replace(/(\n[ \t\r\f\v]*)+$/, "");
  return out.trim() === "" ? null : out;
}
/** Characters as Postgres counts them (code points), for the counter and Send. */
export const chatLength = (text: string): number => [...text].length;

const ChatText = z
  .string()
  .transform((s, ctx) => {
    const n = normalizeChatText(s);
    if (n === null) {
      ctx.addIssue({ code: "custom", message: "required" });
      return z.NEVER;
    }
    if (chatLength(n) > CHAT_TEXT_MAX) {
      ctx.addIssue({ code: "custom", message: "too_long" });
      return z.NEVER;
    }
    return n;
  });

export const ChatSender = z.strictObject({
  adultId: Uuid,
  /** Live from the profile (spec Edge Cases: a later name change shows on old posts). */
  name: z.string(),
  place: ChatPlace,
  /** Role data at send time ("Head coach", "Coach", "Admin"); null for family ("Parent"). */
  tag: z.string().nullable(),
});
export type ChatSender = z.infer<typeof ChatSender>;

export const ChatQuote = z.strictObject({
  postId: Uuid,
  cursor: ChatCursor,
  senderName: z.string(),
  /** The quoted post's CURRENT text (US2-2: an edited post shows its current text); null when removed. */
  text: z.string().nullable(),
  removed: z.boolean(),
});

export const ChatMention = z.strictObject({
  adultId: Uuid,
  /** The current name (FR-013). */
  name: z.string(),
  /** The name as it was typed ("Luis Ortega"); the app finds "@" + snapshot in the text. */
  snapshot: z.string(),
  /** False once they can't read the room: then shown as plain text (spec Edge Cases). */
  inRoom: z.boolean(),
});

export const ChatReactionCount = z.strictObject({
  emoji: ChatEmoji,
  count: z.number().int().min(1),
  mine: z.boolean(),
});

/**
 * One post as the caller sees it (data-model §3.5 columns P). strictObject: a key beyond these (who removed it, earlier
 * text, reporters) fails the API's own test parse.
 */
export const ChatPost = z.strictObject({
  id: Uuid,
  /** Its place in the room: send as `before`/`after`, and as `through` to mark read. */
  cursor: ChatCursor,
  version: z.number().int().min(1),
  sender: ChatSender,
  /** Server instant, for the 5-minute grouping (US1-4). */
  at: IsoDateTime,
  /** Org-local (ADR 0013): "4:12 PM", day separators. */
  localDate: IsoDate,
  localTime: TimeOfDay,
  /** Null when removed ("Message removed"). */
  text: z.string().nullable(),
  removed: z.boolean(),
  edited: z.boolean(),
  quote: ChatQuote.nullable(),
  mentions: z.array(ChatMention),
  reactions: z.array(ChatReactionCount),
  /** Mine, not removed, within 15 minutes by the server clock; null otherwise. The app hides Edit once it passes. */
  editableUntil: IsoDateTime.nullable(),
  can: z.strictObject({
    edit: z.boolean(),
    remove: z.boolean(),
    report: z.boolean(),
    react: z.boolean(),
  }),
  reportedByMe: z.boolean(),
});
export type ChatPost = z.infer<typeof ChatPost>;

export const ChatBadge = z.object({
  /** In a room, or an org admin who can read rooms (US1-1). */
  showTab: z.boolean(),
  /**
   * 0..100; 100 is shown "99+". Unread posts of unmuted rooms, plus unread posts that mention me in muted rooms (US1-10).
   * Archived rooms never count. Posts from before I joined a room never count (FR-015, gate Q6).
   */
  unread: z.number().int().min(0).max(CHAT_UNREAD_CAP),
  /** An unread post mentions me in any non-archived room, muted or not. */
  mention: z.boolean(),
});
export type ChatBadge = z.infer<typeof ChatBadge>;

export const ChatRoomRow = z.object({
  teamId: Uuid,
  teamName: z.string(),
  seasonName: z.string(),
  orgName: z.string(),
  archived: z.boolean(),
  muted: z.boolean(),
  /** An admin's posted-in room without a fresh second-step check (research R18). */
  needsCheck: z.boolean(),
  /** The room's org's today (ADR 0013), for "Yesterday" and "Sat". */
  today: IsoDate,
  unread: z.number().int().min(0).max(CHAT_UNREAD_CAP),
  mention: z.boolean(),
  lastPost: z
    .object({
      senderName: z.string(),
      removed: z.boolean(),
      /** First line, at most 80 characters; null when removed. */
      preview: z.string().nullable(),
      at: IsoDateTime,
      localDate: IsoDate,
      localTime: TimeOfDay,
    })
    .nullable(),
});
export type ChatRoomRow = z.infer<typeof ChatRoomRow>;
export const ChatRoomsResponse = z.object({
  /** Most recent post first (US1-2). */
  active: z.array(ChatRoomRow),
  /** Under "Archived" (US5-5). */
  archived: z.array(ChatRoomRow),
});

export const ChatConsentPurpose = z.enum(["guardian_notices", "staff_notices", "admin_notices"]);
export const ChatConsentAsksQuery = z.object({ installationId: Uuid });
export const ChatConsentAsks = z.object({
  /** Asked in this order on the Chat tab, each with its chat-naming wording (FR-017, research R7). */
  asks: z.array(ChatConsentPurpose),
});

export const ChatRoomHeader = z.object({
  team: z.object({ id: Uuid, name: z.string(), archived: z.boolean() }),
  season: z.object({ id: Uuid, name: z.string(), archived: z.boolean() }),
  org: z.object({ id: Uuid, name: z.string() }),
  today: IsoDate,
  /** "moderator": reading as an admin who isn't a member: the banner (US4-2). */
  access: z.enum(["member", "moderator"]),
  /** The place and tag my next post gets. */
  me: z.object({ place: ChatPlace, tag: z.string().nullable() }),
  /** Season or team archived: the composer is replaced (US5-5). */
  readOnly: z.boolean(),
  can: z.object({ post: z.boolean(), moderate: z.boolean(), mute: z.boolean() }),
  muted: z.boolean(),
  adminPosted: z.boolean(),
  /** The "New messages" divider; null when nothing is unread. Never before the time I joined the room (gate Q6). */
  firstUnread: ChatCursor.nullable(),
  /** The admin team page's Team chat row (US4-1). */
  lastPost: z.object({ at: IsoDateTime, localDate: IsoDate, localTime: TimeOfDay }).nullable(),
  /** Room info's "Families: 9" (M2). */
  familyCount: z.number().int().min(0),
});
export type ChatRoomHeader = z.infer<typeof ChatRoomHeader>;

/** Exactly one of before, after, around, anchor. Default anchor=unread. */
export const ChatPostsQuery = z
  .object({
    before: ChatCursor.optional(),
    after: ChatCursor.optional(),
    around: Uuid.optional(),
    anchor: z.enum(["unread", "latest"]).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
  })
  .refine((q) => [q.before, q.after, q.around, q.anchor].filter((v) => v !== undefined).length <= 1, "one_of");
export const ChatPostsPage = z.object({
  /** Oldest first. */
  posts: z.array(ChatPost),
  /** Pass as `before` for older posts; null at the room's first post. */
  olderCursor: ChatCursor.nullable(),
  /** Pass as `after` for newer posts; null when the page holds the newest. */
  newerCursor: ChatCursor.nullable(),
  /** Pass as `since` to /changes; taken in the same transaction as the page. */
  changesCursor: ChatCursor,
});
export type ChatPostsPage = z.infer<typeof ChatPostsPage>;

export const ChatChangesQuery = z.object({
  since: ChatCursor,
  /** The room screen's viewer id: refreshes presence while polling (research R5). */
  viewer: Uuid,
});
export const ChatChanges = z.object({
  /** Posts new or changed (edited, removed, reacted) since `since`, by change order. Replace by id; append new ones. */
  posts: z.array(ChatPost),
  next: ChatCursor,
  /** True when more than 200 changed: call again with `next`. */
  more: z.boolean(),
});

export const ChatPerson = z.object({
  adultId: Uuid,
  name: z.string(),
  place: ChatPlace,
  tag: z.string().nullable(),
});
export const ChatPeople = z.object({
  /** By position (head first), then name. */
  coaches: z.array(ChatPerson),
  /** Admins who have posted and aren't members (FR-003). */
  admins: z.array(ChatPerson),
  /** For the @ picker and typing names only; room info shows `families.length` as a count (M2, FR-026). */
  families: z.array(ChatPerson),
});

export const SendChatPostRequest = z.object({
  /** Made when Send is first tapped; reused on retry (ADR 0014, FR-007). */
  postId: Uuid,
  text: ChatText,
  quotePostId: Uuid.nullable(),
  /** Each must be in the room and appear as "@" + their name in the text (research R14). */
  mentionAdultIds: z.array(Uuid).max(CHAT_MENTIONS_MAX),
});
export const ChatPostResponse = z.object({ post: ChatPost, replayed: z.boolean() });
export const EditChatPostRequest = z.object({
  expectedVersion: z.number().int().min(1),
  text: ChatText,
  mentionAdultIds: z.array(Uuid).max(CHAT_MENTIONS_MAX),
});
export const RemoveChatPostRequest = z.object({ reportId: Uuid.optional() });
export const MarkChatReadRequest = z.object({ through: ChatCursor });
export const SetChatMuteRequest = z.object({ muted: z.boolean() });

export const ChatReactors = z.object({
  emojis: z.array(
    z.object({
      emoji: ChatEmoji,
      people: z.array(z.object({ adultId: Uuid, name: z.string(), place: ChatPlace, tag: z.string().nullable() })),
    }),
  ),
});

export const ReportChatPostRequest = z.object({
  reportId: Uuid,
  note: z.string().trim().max(CHAT_NOTE_MAX).nullable(),
});
export const ReportChatPostResponse = z.object({ reportId: Uuid, replayed: z.boolean() });

export const ChatPostRoom = z.object({ teamId: Uuid });

export const ChatReportDetail = z.object({
  report: z.object({
    id: Uuid,
    version: z.number().int().min(1),
    at: IsoDateTime,
    localDate: IsoDate,
    localTime: TimeOfDay,
    note: z.string().nullable(),
    reporter: z.object({ name: z.string(), place: ChatPlace, tag: z.string().nullable() }),
    closed: z.object({ byName: z.string().nullable(), localDate: IsoDate, localTime: TimeOfDay }).nullable(),
  }),
  team: z.object({ id: Uuid, name: z.string(), seasonName: z.string(), archived: z.boolean() }),
  post: z.object({
    id: Uuid,
    cursor: ChatCursor,
    /** No `adultId` (FR-030 keeps the reported sender out of the admin's hands). */
    sender: ChatReportSender,
    at: IsoDateTime,
    localDate: IsoDate,
    localTime: TimeOfDay,
    removed: z.boolean(),
    /** Null when removed. */
    currentText: z.string().nullable(),
    /** The text as it was when removed (FR-011; this read only). */
    removedText: z.string().nullable(),
    /** Texts replaced by edits, oldest first (US6-4). */
    earlierTexts: z.array(z.object({ text: z.string(), localDate: IsoDate, localTime: TimeOfDay })),
  }),
  can: z.object({ remove: z.boolean(), close: z.boolean() }),
});
export type ChatReportDetail = z.infer<typeof ChatReportDetail>;
/** As built: `ChatReportSender = ChatSender.omit({ adultId: true })`. */
export const CloseChatReportRequest = z.object({ expectedVersion: z.number().int().min(1) });
export const ChatReportVersion = z.object({ version: z.number().int().min(1) });

export const ChatRoomParams = z.object({ teamId: Uuid });
export const ChatPostParams = z.object({ postId: Uuid });
export const ChatReactionParams = z.object({ postId: Uuid, emoji: ChatEmoji });
export const ChatReportParams = z.object({ orgId: Uuid, reportId: Uuid });

// ---- Live socket (research R1, R2; ADR 0018). Ids and event names only: never text, names or counts. ----
export const ChatLiveClientMessage = z.discriminatedUnion("t", [
  /** One room per socket; a second watch replaces the first. */
  z.strictObject({ t: z.literal("watch"), teamId: Uuid, viewerId: Uuid }),
  z.strictObject({ t: z.literal("unwatch") }),
  /** At most one per CHAT_TYPING_SEND_EVERY_MS while the composer changes. */
  z.strictObject({ t: z.literal("typing") }),
  /** The composer emptied or lost focus: the others' typing line clears at once (US3-3). Added at stage 7. */
  z.strictObject({ t: z.literal("typing_stop") }),
]);
export type ChatLiveClientMessage = z.infer<typeof ChatLiveClientMessage>;
export const ChatLiveServerMessage = z.discriminatedUnion("t", [
  z.strictObject({ t: z.literal("ready") }),
  z.strictObject({ t: z.literal("watching"), teamId: Uuid, canPost: z.boolean() }),
  /** Not readable (any more): the app refetches the header, which answers 404 → lost access. */
  z.strictObject({ t: z.literal("denied"), teamId: Uuid }),
  /** Something in the room changed: call /changes. */
  z.strictObject({ t: z.literal("changed"), teamId: Uuid }),
  /** The app maps adultId to a name through /people (RLS); unknown ids are ignored. */
  z.strictObject({
    t: z.literal("typing"),
    teamId: Uuid,
    adultId: Uuid,
    /** Absent or true: typing now. false: stopped (typing_stop, unwatch or close); the app clears that line. */
    typing: z.boolean().optional(),
  }),
]);
export type ChatLiveServerMessage = z.infer<typeof ChatLiveServerMessage>;
export const CHAT_LIVE_CLOSE = {
  /** Token expired or session ended: reconnect with a fresh token. */
  reauth: 4001,
  /** Unknown, malformed or oversized message, or more than 10 watch/unwatch messages in 10 s. */
  protocol: 4008,
} as const;
```

## Changed schemas

| Schema (file) | Change |
|---|---|
| `PERMISSION_KEYS` (`api/staff.ts`) | append `team_chats.read`, `team_chats.moderate`, `chat_reports.manage`, `own_team_chat.participate`, `own_team_chat.moderate` (pinned to `app.permission_key` order) |
| `NOTICE_KINDS` (`api/notices.ts`) | append `admin_chat_post_reported`, `chat_report_closed`, `staff_chat_report_closed`, `admin_chat_report_closed` |
| `NoticeParams` | **unchanged** (`orgName`, `teamName` exist) |
| `NoticeTarget` (`api/notices.ts`) | + `z.object({ type: z.literal("chat_report"), organizationId: Uuid, reportId: Uuid })` |
| `PushData` (`push.ts`) | becomes `z.union([NoticePushData, ChatPushData])` with `NoticePushData = z.strictObject({ v: z.literal(1), noticeId: z.uuid() })` (today's shape, renamed) and `ChatPushData = z.strictObject({ v: z.literal(1), chatPostId: z.uuid() })`. `PushMessage.data: PushData` (still strict per branch) |
| `PUSH_BODIES` / `STAFF_PUSH_BODIES` | **unchanged**: the four chat notice kinds and chat posts use `PUSH_BODY` (L1). A unit test asserts `pushBodyFor("staff_chat_report_closed") === PUSH_BODY` |
| `push-registrations.ts` | `PUSH_CONSENT_WORDING_VERSION = "push.guardian_notices.v2"`; `ADMIN_PUSH_CONSENT_WORDING_VERSION = "push.admin_notices.v2"`; `STAFF_PUSH_CONSENT_WORDING_VERSION = "push.staff_notices.v3"`; `STAFF_INVITE_PUSH_CONSENT_WORDING_VERSION = "push.staff_notices.invite.v3"`; `STAFF_INVITE_ORG_PUSH_CONSENT_WORDING_VERSION` unchanged (plan gate Q4); `SCHEDULE_PUSH_WORDINGS = ["push.staff_notices.v2", "push.staff_notices.invite.v2", "push.staff_notices.v3", "push.staff_notices.invite.v3"] as const`; new `CHAT_PUSH_WORDINGS = { guardian_notices: ["push.guardian_notices.v2"], staff_notices: ["push.staff_notices.v3", "push.staff_notices.invite.v3"], admin_notices: ["push.admin_notices.v2"] } as const` (the same lists as `app.chat_push_wordings`; a contracts test pins equality with a literal copy of the SQL) |
| `SM_CODES`, `SM_MAPPING` (`errors.ts`) | + `SM051 chat_post_removed` 409, `SM052 chat_edit_window_closed` 409, `SM053 chat_already_reported` 409 |
| `API_ERROR_CODES`, `HTTP_STATUS_BY_ERROR_CODE` | + the three codes (409) |
| `ERROR_MESSAGES`, `mapDbError` (`apps/api/src/db/errors.ts`) | messages below; `SM009` details matching `^(postId\|text\|quotePostId\|mentions\|reportId\|note\|through\|around):([a-z_]+)$` → 422 `fields: { <field>: <reason> }` |
| `VerifiedClaims` (`apps/api/src/auth/verify-jwt.ts`) | + `exp: number` (seconds; jose already checked it), for the socket's 4001 at expiry |
| `AppDeps` (`apps/api/src/deps.ts`) | + `chatLive: ChatLive` (below) |
| `Config` (`apps/api/src/config.ts`) | + `databaseListenUrl: string` from `DATABASE_LISTEN_URL` (optional; defaults to `DATABASE_URL`; must be a session connection when hosted, ADR 0018) |

### Errors

| SQLSTATE | API code | HTTP | Raised by |
|---|---|---|---|
| `SM051` | `chat_post_removed` | 409 | edit, react, report, quote of a removed post |
| `SM052` | `chat_edit_window_closed` | 409 | edit after 15 minutes |
| `SM053` | `chat_already_reported` | 409 | a second report of a post by the same adult |
| `SM022` (detail = post id) | `edit_conflict` | 409 | edit; `withChatConflict` adds `conflict: { changedBy: null, changedAt: null }` (only the sender edits, so it was always them; no name is needed, and no column holds the last edit time, so `changedAt` is null). The error envelope's `conflict.changedAt` is nullable for this |
| `SM026` / `SM030` | `season_archived` / `team_archived` | 409 | send, edit, remove, react |
| `SM001` | `not_found` | 404 | no access; another's post to edit; remove without the right |
| `SM016` | `mfa_required` | 403 | admin paths without a fresh check |
| `SM023` | `gone` | 410 | report or team deleted (report routes) |
| `SM009 field:reason` | `validation_failed` | 422 | `postId:taken`, `text:required`, `text:too_long`, `quotePostId:invalid`, `mentions:invalid`, `mentions:too_many` (more than 20 mentions; the API maps its zod check to `fields.mentions = "too_many"`; likewise `fields.text = "required" | "too_long"`, `fields.note = "too_long"`), `reportId:taken`, `reportId:invalid`, `postId:own`, `note:too_long`, `through:invalid`, `around:invalid` |

`ERROR_MESSAGES`: `chat_post_removed: "This message was removed."`, `chat_edit_window_closed: "This message can't be edited any more."`, `chat_already_reported: "You've already reported this message."`.

## Live socket (`GET /v1/chat/live`; ADR 0018)

**Files**: `apps/api/src/live/chat-live.ts` (sessions), `apps/api/src/live/listener.ts` (LISTEN), `apps/api/src/routes/chat-live.ts` (the upgrade route), `apps/api/src/index.ts` (`new WebSocketServer({ noServer: true })` passed to `serve({ fetch, port, websocket: { server } })`; `listener.start()`/`stop()` beside the dispatcher).

**Interface** (in `apps/api/src/live/chat-live.ts`; API-B owns it, API-A never imports it):

```ts
import type { WSContext } from "hono/ws";
import type { VerifiedClaims } from "../auth/verify-jwt.js";

/** One process's live sessions. Fed by the LISTEN connection; ids only in and out (ADR 0018). */
export interface ChatLive {
  /** Called by the upgrade route's onOpen. Returns the session's handlers for onMessage/onClose. */
  open(ws: WSContext, claims: VerifiedClaims, requestId: string): ChatLiveSession;
  /** A NOTIFY payload from channel `sm_chat` (listener.ts). Unparseable payloads are dropped. */
  onNotify(payload: string): void;
  /** Closes every socket with 1001 and clears timers. */
  stop(): Promise<void>;
  /** Tests: sessions open now. */
  size(): number;
}
export interface ChatLiveSession {
  onMessage(raw: string): Promise<void>;
  onClose(): Promise<void>;
}
export interface ChatLiveOptions {
  sql: import("../db/pool.js").Sql;
  log: import("pino").Logger;
  /** Default 15_000 (research R1); tests pass a small value. */
  revalidateMs?: number;
  /** Default 250 (coalescing of "changed"). */
  coalesceMs?: number;
  now?: () => number;
}
export function createChatLive(opts: ChatLiveOptions): ChatLive;
```

Behaviour:
- **Open.** Send `{ t: "ready" }`. Schedule a close with 4001 at `claims.exp * 1000`.
- **watch.** Validate with zod; a raw message over 1 KiB (`maxPayload`), unparseable or unknown closes with 4008; so do more than 10 watch or unwatch messages per 10 s (token bucket). Run `asUser(sql, { claims, requestId }, tx => tx\`select * from app.chat_watch(${teamId}, ${viewerId})\`)`.
  - `can_read` true: register the session under `teamId` and send `watching`.
  - false: send `denied`.
  - `SM001` from `require_actor` (session ended) or an auth failure: close 4001.
- **Re-check.** Every `revalidateMs`, verify access for the watched room **without renewing presence** (as built: presence in `chat_viewer` is renewed only by the client's `watch` and by `/changes`, so a socket left open on a stalled phone stops suppressing pushes). False → `denied` and unregister; session gone → close 4001.
- **Keep-alive.** A ping every 20 s; no pong by the next ping → `terminate()` and the session finishes as on close.
- **Per adult.** At most 5 open sockets; a sixth open closes the oldest with 1008.
- **typing.** Ignored unless watching and `canPost`. At most 5 per 10 s per session; more are dropped. Run `asUser … select app.chat_typing(${teamId})`; it notifies.
- **typing_stop** (stage 7). Ignored unless watching. Tells the other watchers `{ t: "typing", teamId, adultId, typing: false }` so the line clears at once; `unwatch` and close do the same.
- **unwatch and close.** Unregister, then `asUser … select app.chat_unwatch(${viewerId})` (best effort; presence also expires).
- **onNotify.** Parse `{k: "changed", teamId}` or `{k: "typing", teamId, adultId}`.
  - `changed`: to each session watching `teamId`, send `{ t: "changed", teamId }`, at most one per `coalesceMs` per session (trailing edge).
  - `typing`: send `{ t: "typing", teamId, adultId }` (with `typing: false` for a stop) to sessions watching `teamId` whose adult isn't `adultId`.
- **Logs.** `{ event: "chat_live_open" | "chat_live_close", code }` and per-minute counts. Never ids of people, team ids or payloads.

`listener.ts`: `sql.listen("sm_chat", (p) => live.onNotify(p))` on a dedicated postgres.js instance built from `config.databaseListenUrl` (`max: 1`). A failed or dropped LISTEN connection is retried with backoff from 1 s up to 30 s (`isListening()` reports the state); while not listening the server withholds `watching`, so the client keeps its 5 s polling. On reconnect it calls `live.onNotify('{"k":"resync"}')`, which sends `changed` to every watching session (catch-up, since NOTIFYs during the gap are lost).

## The path of each new key to the screen (feature skill stage 2 step 5)

- **`ChatBadge`**:
  - Server: `app.my_chat_badge` → `chat.ts` `chatBadge` → `GET /v1/chat/badge`.
  - App: `features/chat/useChatBadge.ts` (key `["chat", "badge"]`; refetch on app focus, on Chat-tab focus, on a push received in the foreground, and after a room's read mark) → `(tabs)/_layout.tsx`: `href: null` unless `showTab`, `tabBarBadge` = `unread === 0 ? undefined : unread >= 100 ? "99+" : String(unread)`, `tabBarBadgeAccessibilityLabel`. "@" is shown on the room rows, not the tab.
  - Fakes: `test/fake-api/chat.ts`.
- **`ChatRoomsResponse`**: `app.my_chat_rooms` → `chatRooms` → key `["chat", "rooms"]` → `features/chat/ChatListScreen.tsx` (`(tabs)/chat/index.tsx`) → `ChatRoomRowView.tsx`. Time labels come from `@sm/domain` `chatListTime(localDate, localTime, today)` ("4:12 PM", "Yesterday", "Sat", "Aug 28"). `needsCheck` rows open the room, which shows `ChatMfaNeeded`.
- **`ChatConsentAsks`**: `app.my_chat_consent_asks` → `GET /v1/chat/consent-asks?installationId=` → `features/chat/ChatConsentGate.tsx` (key `["chat", "consent-asks", installationId]`; skipped when `!isPushAvailable()`). For each purpose in order it shows:
  - `guardian_notices`: `GuardianChatPrompt` (yes → `enablePush()`, no → `recordPushDeclined()`, both now on v2). Its text is the **one exported constant** `GUARDIAN_NOTICES_PROMPT` in `apps/mobile/src/push/consentWording.ts`, owned by Mobile-B and also used by the onboarding ask. Mobile-A imports it and never copies the text;
  - `staff_notices`: `StaffNotificationsPrompt variant="teams"` (v3);
  - `admin_notices`: `AdminNotificationsPrompt` (v2).

  Then it refetches.
- **`ChatRoomHeader`**: `app.chat_room_header` → key `["chat", "room", teamId]` → `features/chat/RoomScreen.tsx` (banner when `access === "moderator"`, read-only bar when `readOnly`, header title `team.name`, room info), `features/chat/RoomInfoSheet.tsx` (`familyCount`, Mute switch from `can.mute`/`muted`), and `features/staff/TeamPage.tsx` → `features/chat/TeamChatRow.tsx` (`lastPost` labelled with `chatListTime`; a 404 hides the row).
- **`ChatPostsPage` / `ChatChanges` / `ChatPost`**: `app.chat_posts` and `app.chat_changes` (with `app.chat_post_rows`, the one source) → `chat.ts` `toChatPost` (cursor = `encodeChatCursor({ s: seq })`) → `features/chat/useRoomPosts.ts`. That hook holds one contiguous window, merges `changes` by id, appends posts newer than the window's newest only when `newerCursor === null`, and otherwise shows "New messages ↓" → `PostList.tsx` (a `FlatList`, oldest at top) → `PostRow.tsx`.
  - `PostRow` uses `@sm/domain` `groupPosts` (same sender, under 5 minutes, nothing between), `daySeparator(localDate, today)`, `chatTagLabel(sender)`, `initials(name)`, `textSegments(text, mentions)` (mentions and links) and `postA11yLabel`.
  - `ChatPost.can.*` drives `PostMenuSheet.tsx`. `reactions` drive `ReactionChips.tsx`. `quote` drives `QuoteBlock.tsx`, which jumps with `?around=`.
- **`ChatPeople`**: `app.chat_room_people` → key `["chat", "room", teamId, "people"]` → `RoomInfoSheet` (coaches by name and tag, admins by name, families as `families.length`), `MentionPicker.tsx` (coaches, admins, then families, filtered as typed), and `TypingLine.tsx` (adultId → name).
- **Send / edit / remove / react / report**: `chatApi.ts` →
  - `Composer.tsx`: `postId` from `newId()` when Send is first tapped, kept on the pending item until it is acknowledged;
  - `"Sending…"` and `"Not sent. Tap to retry."` are local states of a pending post;
  - the edit mode;
  - `RemoveConfirm.tsx`, `ReportSheet.tsx`.

  The `ChatPostResponse.post` replaces the post in the window, and the room header and badge keys are invalidated.
- **`ChatReactors`**: `app.chat_post_reactors` → `ReactorsSheet.tsx`.
- **`ChatPostRoom`**: `app.chat_post_room` → `(tabs)/chat/open/[postId].tsx` (the push resolver). It answers `{ teamId }` for an admin without a fresh check too. The resolver replaces itself with the room, whose header answers 403 `mfa_required` → `ChatMfaNeeded`. 404 is lost access.
- **`ChatPost` after a command**: `app.chat_post(postId)` → `ChatPostResponse.post`.
- **Live**: `ChatLiveServerMessage` → `features/chat/useChatLive.ts`:
  - `changed` refetches `changes`;
  - `typing` adds the adult to a 5 s map for `TypingLine` (announced politely, at most once per change of the sentence);
  - `denied` refetches the header, whose 404 is lost access.
- **`ChatReportDetail`**: `app.chat_report_detail` → `chat-reports.ts` → key `["admin", "orgs", orgId, "chat-reports", reportId]` → `features/chat/ReportPage.tsx` (route `(tabs)/activity/chat-report/[reportId]?orgId=`). `removedText` and `earlierTexts` are shown only here.
- **Notice target `chat_report`**: `notices.ts` (`n.chat_report_id`, `my_org_ids_holding('chat_reports.manage')`) → `NoticeItem.target` → `features/notices/openNotice.ts` → `/(tabs)/activity/chat-report/[reportId]?orgId=`. With `from=push`, `activity/[noticeId].tsx` **replaces** itself with that route.
- **Notice text**: `features/notices/noticeText.ts` `noticeSentence` (four cases, via `@sm/domain` `chatNoticeSentence`).
- **Push `{ v: 1, chatPostId }`**: `dispatch_claim.chat_post_id` → `dispatcher.ts` → `buildPushMessage({ subject: { kind: "chat", chatPostId } })` → `PushMessage` → Expo. On the phone: `push/handlers.ts` `pushTargetFromResponse` → `{ kind: "chat", chatPostId }` → `router.push("/(tabs)/chat/open/[postId]")`. A push received in the foreground also invalidates `["chat"]`.
- **Error codes**: `mapDbError` → `ApiErrorSchema.error.code` → `apps/mobile/src/api/client.ts` `ApiError.code` → `features/chat/errors.ts` (sentences below).

## Routes (mobile; owned by Mobile-A; Mobile-B's `openNotice` and `handlers.ts` use these paths verbatim)

| Route | Presentation | Screen |
|---|---|---|
| `(tabs)/chat/_layout.tsx` | Stack, `unstable_settings = { initialRouteName: "index" }`, `headerBackTitle: "Back"` | |
| `(tabs)/chat/index` | tab root | `ChatConsentGate` → `ChatListScreen` |
| `(tabs)/chat/[teamId]` | push; `?at=<postId>` opens around that post | `RoomScreen` (context `chat`) |
| `(tabs)/chat/open/[postId]` | push, then `router.replace` to `/(tabs)/chat/[teamId]?at=<postId>`; on 404 `dismissTo("/(tabs)/chat")` + announce | `ChatOpenResolver` |
| `(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]/chat` | push | `RoomScreen` (context `admin`) |
| `(tabs)/activity/chat-report/[reportId]` | push; `?orgId=` | `ReportPage` |
| `(tabs)/activity/chat-room/[teamId]` | push; `?at=<postId>` | `RoomScreen` (context `activity`) |

`openNotice` target: `chat_report` → `/(tabs)/activity/chat-report/[reportId]` with `{ reportId, orgId: organizationId }`, after `markOpenedFromActivity(reportId)`.

## Exact-object assertions to update (stage 3 greps them; listed so lanes can claim them)

- `PERMISSION_KEYS` and role pins (grep `"own_team_practices.manage"`, the current last entry): `packages/contracts/test`, API `role-as-data.test.ts`, `staff-invite.test.ts`, `office-*.test.ts`; mobile `staff-invite-step*`, `office-support.ts`.
- `NOTICE_KINDS` lists and exhaustive switches: contracts tests, mobile `noticeText` tests.
- `PushData` / `PushMessage`: `packages/contracts/test/push.test.ts`, API `unit/push-message.test.ts`, `push-dispatcher.test.ts`, mobile `test/push/*`.
- Consent wording versions (research F17): `notifications-prompt`, `admin-notifications-prompt`, `teams-notifications-prompt`, `teams-reask`, `account*`, `admin-accept-invite`, `office-invite-accept` (mobile); `consent`, `admin-consent`, `staff-notices`, `schedules-push`, `office-staff-remove` (API); `api.test.ts`, `schedules.test.ts:437` (contracts); pgTAP `055`, `060`, `061`, `071:147`, `092`.
- `isSmCode("SM051")` false: `packages/contracts/test/errors.test.ts:122` (now true; use `SM054`).
- `010_catalog_guards.sql` counts (authz 26 → 28) and `030`'s plan.
- The tab list: `admin-tabs.test.tsx`, `tabs-teams.test.tsx`, `scroll-and-repress.test.tsx` (a sixth tab between Teams and Activity).
- `VerifiedClaims` whole-object assertions in API unit tests for `verify-jwt` (+ `exp`).

## Wording (app)

Formatting is in `@sm/domain` `chat.ts` (new, pure, no `Intl`):
- `chatListTime(localDate, localTime, today)`: the same day → "4:12 PM"; the day before → "Yesterday"; 2–6 days before → "Sat"; older → "Aug 28"; another year → "Aug 28, 2026";
- `daySeparator(localDate, today)`: "Today", "Yesterday", "Saturday, Sep 4" (with the year when it differs);
- `timeLabel` (011's) for the post time;
- `groupPosts`, `chatTagLabel`, `initials`;
- `textSegments` (mentions, then `https?://` links);
- `typingLine(names)`: one, two, or "3 people are typing…";
- `postA11yLabel`, `reactionA11yLabel`, `chatNoticeSentence`.

Screen strings are in `apps/mobile/src/features/chat/wording.ts`.

| Where | Text |
|---|---|
| Tab | `Chat`; badge count or `99+` (a11y: `Chat, 3 unread`) |
| Chat list | heading `Chat`; row: `<team>`, `<season>`, `<sender>: <preview>…` or `<sender>: Message removed`, time, count; muted mark (a11y `Muted`), grey count; `@`; section `Archived`; empty (admin with no rooms) `No chats yet. Open a team from the Admin tab to read its chat.` |
| Room, empty | `No messages yet. Say hello to the team.` |
| Room | day separators; `New messages` divider; post: initials, `<Name>`, `<tag>` (`Parent` for family), `4:12 PM`, `Edited`; removed: `Message removed`; quote: `<Name>` + first line, or `Message removed` |
| Composer | placeholder `Message`; `Send`; counter `<n> left` from 900, `Too many characters` past 1,000 (user, 2026-12-07); `Sending…`; `Not sent. Tap to retry.`; reply bar `Replying to <Name>` + first line + `×` (a11y `Stop replying`); edit bar `Editing message` + `Cancel` + `Save` |
| Confirmed by the user 2026-12-07 (T096) | guardian ask heading `Get notified about team chat`; report closed by another admin first: `Someone else closed this report. Here is its current state.` (revisit in the reporting slice); report gone: `This report isn't available any more.` |
| Admin banner (US4-2) | `You're not a member of this room. As an admin you can read it, post and remove messages.` |
| Read-only (US5-5) | `This season is archived. The chat is read-only.` (archived team: `This team is archived. The chat is read-only.`) |
| Long-press menu | the six reactions; `Reply`, `Edit`, `Copy`, `Remove`, `Report` |
| Remove sheet | `Remove this message?` (others' post, moderator: + `Everyone in the room will see "Message removed".`); `Remove`, `Cancel`; announce `Message removed.` |
| Edit refused | `This message can't be edited any more.`; conflict: `This message changed. Check it and try again.` |
| Report sheet | `Report this message to <org>'s admins?`; field `Add a note (optional)`, 500; `Report`, `Cancel`; after: `Reported. The club's admins will look at it.` (announce `Reported.`); twice: `You've already reported this message.` |
| Room info | heading `<team>`; `<season>`; `Coaches` (`<Name>, <tag>`); `Admins` (`<Name>`); `Families: <n>`; switch `Mute` (hint `New messages won't notify you or count in the Chat badge, except when someone mentions you.`) |
| Who reacted | heading `Reactions`; per emoji: `<glyph> <n>`, then `<Name>, <tag>` |
| Typing | `Luis Ortega is typing…`, `Luis Ortega and Kendra Price are typing…`, `3 people are typing…` |
| Lost access | `You're no longer in this team's chat.` |
| Admin without a fresh check (research R18) | `Confirm it's you in the Admin tab to open this chat.` + `Go to Admin` |
| Admin team page row | `Team chat` · `Last message 4:12 PM` / `Yesterday` / `No messages yet` |
| Report page | heading `Reported message`; `<team> · <season>`; the post (sender, tag, time); `Earlier text` (each with its time); `Removed text`; `Reported by <Name>` + note; `Remove message`, `Open in chat`, `Close report`; after close, announce `Report closed.`; closed: `Closed by <Name> · <time>`; not readable: 001's not-available sentence |
| Notices | `admin_chat_post_reported`: `A message in <team>'s team chat was reported.`; the three closed kinds: `<org>'s admins looked at the message you reported.` |
| A11y: post | `<Name>, <tag>, <4:12 PM>: <text>` (`, edited`; removed: `<Name>, <tag>, <time>: Message removed`); actions: `Reply`, `React`, `Edit`, `Copy`, `Remove`, `Report` as `accessibilityActions` |
| A11y: reaction chip | `Thumbs up, 3, including you` (`Heart`, `Laughing`, `Surprised`, `Sad`, `Praying hands`) |
| Consent (guardian v2, FR-017) | `We'll send a notification when something changes for one of your children, like a new guardian or an edit to their details, and when there's a new message in their team's chat. Notifications never include names or dates of birth. They only say there's an update, and you open the app to read it. You can turn them off any time in Account.` (onboarding and Chat tab) |
| Consent (staff v3 = `TEAMS_PROMPT.body`) | `We'll tell you on this phone when an admin adds you to a team, changes your position or removes you, when your team's schedule changes, and when there's a new message in your team's chat. Alerts never include names or team names. You can turn them off in Account.` |
| Consent (invite.v3 = `INVITE_ALERTS_PROMPT.body`) | `We'll tell you on this phone when an admin confirms you, adds you to a team, changes your position or removes you, when your team's schedule changes, and when there's a new message in your team's chat. Alerts never include names or team names. You can turn them off in Account.` |
| Consent (admin v2) | `We'll tell you when admins are invited, join, leave, or change their second sign-in step, and when there's a new message in a team chat you've posted in. Notifications never include names. They only say there's an update, and you open the app to read it. You can change this any time in Account.` |
| Account hints | guardian: `Updates about your children, and when there's a new message in their team's chat. They never include names or dates of birth.`; admin: `Alerts about admins joining or leaving and sign-in changes in your organization, and when there's a new message in a team chat you've posted in. They never include names.`; staff: `Alerts when an admin adds you to a team, changes your position or removes you, when your team's schedule changes, and when there's a new message in your team's chat. They never include names.` |
