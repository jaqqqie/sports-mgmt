import { z } from "zod";
import { IsoDate, IsoDateTime, Uuid } from "./common.js";
import { CancelReason, EventKind, TimeOfDay } from "./schedules.js";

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

const ChatText = z.string().transform((s, ctx) => {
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

/** The sender as the report page shows it: no id (FR-030 keeps the reported sender out of the admin's hands). */
export const ChatReportSender = ChatSender.omit({ adultId: true });
export type ChatReportSender = z.infer<typeof ChatReportSender>;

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
 * The event a post is about (031): only for a reader who can also read the team's schedule, and not on a removed post; else null.
 * What a card shows, as the event is now (036): no notes, opponent or roster. `cancelled` says the same as `cancel !== null`.
 */
export const ChatPostEvent = z.strictObject({
  id: Uuid,
  kind: EventKind,
  date: IsoDate,
  startTime: TimeOfDay,
  cancelled: z.boolean(),
  ended: z.boolean(),
  /** When it ends: a card in a room that stays open turns to "Ended" by itself. */
  endsAt: IsoDateTime,
  location: z.string(),
  /** Its date, times or place changed after this post was written. */
  changed: z.boolean(),
  cancel: z
    .strictObject({
      reason: CancelReason,
      reasonText: z.string().nullable(),
      /** Cancelled after this post was written ("Since cancelled"). */
      afterPost: z.boolean(),
    })
    .nullable(),
});
export type ChatPostEvent = z.infer<typeof ChatPostEvent>;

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
  /** The event this post is about, when the caller may read the team's schedule (031). */
  event: ChatPostEvent.nullable(),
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
  .refine(
    (q) => [q.before, q.after, q.around, q.anchor].filter((v) => v !== undefined).length <= 1,
    "one_of",
  );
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
  /** An event of this room's team the post is about (031); anything else is `fields.eventId = "invalid"`. */
  eventId: Uuid.nullable().optional(),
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
      people: z.array(
        z.object({ adultId: Uuid, name: z.string(), place: ChatPlace, tag: z.string().nullable() }),
      ),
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
    closed: z
      .object({ byName: z.string().nullable(), localDate: IsoDate, localTime: TimeOfDay })
      .nullable(),
  }),
  team: z.object({ id: Uuid, name: z.string(), seasonName: z.string(), archived: z.boolean() }),
  post: z.object({
    id: Uuid,
    cursor: ChatCursor,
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
export const CloseChatReportRequest = z.object({ expectedVersion: z.number().int().min(1) });
export const ChatReportVersion = z.object({ version: z.number().int().min(1) });

export const ChatRoomParams = z.object({ teamId: Uuid });

/** 031: `GET /chat/rooms/:teamId/events/:eventId/posts`: the latest posts about one event, newest first, and how many there are. */
export const ChatEventPostsParams = z.object({ teamId: Uuid, eventId: Uuid });
export const ChatEventPostsQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).optional(),
});
export const ChatEventPosts = z.object({
  items: z.array(ChatPost),
  total: z.number().int().min(0),
});
export type ChatEventPosts = z.infer<typeof ChatEventPosts>;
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
  /** The composer was cleared or sent: the room's other viewers lose the typing line at once. */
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
  /** Unknown, malformed or oversized message. */
  protocol: 4008,
} as const;
