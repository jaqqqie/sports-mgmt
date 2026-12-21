import {
  CHAT_EMOJIS,
  type ChatBadge,
  type ChatChanges as ChatChangesSchema,
  type ChatConsentAsks as ChatConsentAsksSchema,
  type ChatEmoji,
  type ChatEventPosts,
  type ChatPeople as ChatPeopleSchema,
  type ChatPlace,
  type ChatPost,
  type ChatPostsPage,
  type ChatReactors as ChatReactorsSchema,
  type ChatReportDetail,
  type ChatRoomHeader,
  type ChatRoomRow,
  type ChatRoomsResponse as ChatRoomsResponseSchema,
} from "@sm/contracts";
import type { z } from "zod";
import { ApiProblem } from "../../middleware/errors.js";
import type { Tx } from "../pool.js";
import { encodeChatCursor } from "./chat-cursor.js";

type ChatChanges = z.infer<typeof ChatChangesSchema>;
type ChatConsentAsks = z.infer<typeof ChatConsentAsksSchema>;
type ChatPeople = z.infer<typeof ChatPeopleSchema>;
type ChatReactors = z.infer<typeof ChatReactorsSchema>;
type ChatRoomsResponse = z.infer<typeof ChatRoomsResponseSchema>;

/**
 * 012 team chat reads and commands (data-model §3.4, §3.5, §3.7). Only the granted `app.*` functions are called, as the caller
 * (RLS applies). Bigints (`seq`, `rev`) travel as text and go back as `${digits}::text::bigint` (P123, research R11); dates are
 * read as text and instants as `Date`, so no value goes through a JS number or a time-zone guess.
 */

// --- the gate ---------------------------------------------------------------------------------------------------------------------

export type ChatAccess = "member" | "moderator";

/** contracts "Endpoints", the gate: null -> 404, else the access. */
export async function requireChatRoom(tx: Tx, teamId: string): Promise<ChatAccess> {
  const rows = await tx<{ access: string | null }[]>`
    select app.chat_room_access(${teamId}::uuid) as access`;
  const a = rows[0]?.access ?? null;
  if (a === null) throw ApiProblem.of("not_found");
  return a === "moderator" ? "moderator" : "member";
}

/** The post's team, or null when the caller can't see it. */
export async function chatPostRoom(tx: Tx, postId: string): Promise<string | null> {
  const rows = await tx<{ team_id: string | null }[]>`
    select app.chat_post_room(${postId}::uuid)::text as team_id`;
  return rows[0]?.team_id ?? null;
}

/** Routes for one post: its room first (null -> 404), then the room's gate. Returns the team. */
export async function requireChatPostRoom(tx: Tx, postId: string): Promise<string> {
  const teamId = await chatPostRoom(tx, postId);
  if (teamId === null) throw ApiProblem.of("not_found");
  await requireChatRoom(tx, teamId);
  return teamId;
}

// --- posts (columns P) --------------------------------------------------------------------------------------------------------------

interface PostRow {
  post_id: string;
  seq: string;
  rev: string;
  version: number;
  sender_adult_id: string;
  sender_name: string;
  sender_place: ChatPlace;
  sender_tag: string | null;
  created_at: Date;
  local_date: string;
  local_time: string;
  body: string | null;
  removed: boolean;
  edited: boolean;
  quote_post_id: string | null;
  quote_seq: string | null;
  quote_sender_name: string | null;
  quote_body: string | null;
  quote_removed: boolean | null;
  mentions: { adultId: string; name: string; snapshot: string; inRoom: boolean }[] | null;
  reactions: { emoji: ChatEmoji; count: number; mine: boolean }[] | null;
  editable_until: Date | null;
  can_edit: boolean;
  can_remove: boolean;
  can_report: boolean;
  can_react: boolean;
  reported_by_me: boolean;
  event: ChatPost["event"];
}

/** Columns P, from a function result aliased `p`. Dates and bigints as text; the rest as the database returns them. */
const postColumns = (tx: Tx) => tx`
  p.post_id, p.seq::text as seq, p.rev::text as rev, p.version, p.sender_adult_id, p.sender_name, p.sender_place::text as sender_place,
  p.sender_tag, p.created_at, p.local_date::text as local_date, p.local_time::text as local_time, p.body, p.removed, p.edited,
  p.quote_post_id, p.quote_seq::text as quote_seq, p.quote_sender_name, p.quote_body, p.quote_removed,
  p.mentions, p.reactions, p.editable_until, p.can_edit, p.can_remove, p.can_report, p.can_react, p.reported_by_me, p.event`;

export function toChatPost(r: PostRow): ChatPost {
  return {
    id: r.post_id,
    cursor: encodeChatCursor({ s: r.seq }),
    version: r.version,
    sender: {
      adultId: r.sender_adult_id,
      name: r.sender_name,
      place: r.sender_place,
      tag: r.sender_tag,
    },
    at: r.created_at.toISOString(),
    localDate: r.local_date,
    localTime: r.local_time,
    text: r.removed ? null : r.body,
    removed: r.removed,
    edited: r.edited,
    quote:
      r.quote_post_id === null || r.quote_seq === null
        ? null
        : {
            postId: r.quote_post_id,
            cursor: encodeChatCursor({ s: r.quote_seq }),
            senderName: r.quote_sender_name ?? "",
            text: r.quote_removed ? null : r.quote_body,
            removed: r.quote_removed === true,
          },
    mentions: (r.mentions ?? []).map((m) => ({
      adultId: m.adultId,
      name: m.name,
      snapshot: m.snapshot,
      inRoom: m.inRoom,
    })),
    reactions: (r.reactions ?? []).map((x) => ({ emoji: x.emoji, count: x.count, mine: x.mine })),
    editableUntil: r.editable_until === null ? null : r.editable_until.toISOString(),
    can: { edit: r.can_edit, remove: r.can_remove, report: r.can_report, react: r.can_react },
    reportedByMe: r.reported_by_me,
    event: r.event,
  };
}

/** One post as the caller sees it (after a command, in the same transaction). Null when they can't read it. */
export async function chatPost(tx: Tx, postId: string): Promise<ChatPost | null> {
  const rows = await tx<PostRow[]>`
    select ${postColumns(tx)} from app.chat_post(${postId}::uuid, now()) p`;
  return rows[0] ? toChatPost(rows[0]) : null;
}

async function mustChatPost(tx: Tx, postId: string): Promise<ChatPost> {
  const p = await chatPost(tx, postId);
  if (!p) throw ApiProblem.of("not_found");
  return p;
}

export interface PostsArgs {
  before: string | null;
  after: string | null;
  around: string | null;
  anchor: "unread" | "latest" | null;
  limit: number | null;
}

export async function chatPostsPage(tx: Tx, teamId: string, a: PostsArgs): Promise<ChatPostsPage> {
  const rows = await tx<(PostRow & { more_before: boolean; more_after: boolean })[]>`
    select ${postColumns(tx)}, p.more_before, p.more_after
      from app.chat_posts(${teamId}::uuid, ${a.before}::text::bigint, ${a.after}::text::bigint, ${a.around}::uuid,
                          ${a.anchor}::text, ${a.limit}::int, now()) p
     order by p.seq::bigint`;
  const posts = rows.map(toChatPost);
  const first = posts[0];
  const last = posts[posts.length - 1];
  return {
    posts,
    olderCursor: first && rows[0]?.more_before ? first.cursor : null,
    newerCursor: last && rows[0]?.more_after ? last.cursor : null,
    changesCursor: encodeChatCursor({ r: await roomRev(tx, teamId) }),
  };
}

/** The room's newest change point (`rev`), read in the page's own transaction: the next `since` (T117, `app.chat_room_max_rev`). */
async function roomRev(tx: Tx, teamId: string): Promise<string> {
  const rows = await tx<
    { rev: string }[]
  >`select app.chat_room_max_rev(${teamId}::uuid)::text as rev`;
  return rows[0]?.rev ?? "0";
}

export async function chatChanges(
  tx: Tx,
  teamId: string,
  sinceRev: string,
  viewer: string,
): Promise<ChatChanges> {
  const watch = await tx<{ can_read: boolean }[]>`
    select can_read from app.chat_watch(${teamId}::uuid, ${viewer}::uuid)`;
  if (watch[0]?.can_read !== true) throw ApiProblem.of("not_found");
  const rows = await tx<(PostRow & { max_rev: string; more: boolean })[]>`
    select ${postColumns(tx)}, p.max_rev::text as max_rev, p.more
      from app.chat_changes(${teamId}::uuid, ${sinceRev}::text::bigint, 200, now()) p
     order by p.seq::bigint`;
  const lastRow = rows[rows.length - 1];
  return {
    posts: rows.map(toChatPost),
    next: encodeChatCursor({ r: lastRow ? (lastRow.max_rev ?? sinceRev) : sinceRev }),
    more: rows[0]?.more === true,
  };
}

// --- commands -------------------------------------------------------------------------------------------------------------------------

export interface SendArgs {
  postId: string;
  text: string;
  quotePostId: string | null;
  mentionAdultIds: string[];
  eventId?: string | null | undefined;
}

export async function sendChatPost(
  tx: Tx,
  teamId: string,
  a: SendArgs,
): Promise<{ post: ChatPost; replayed: boolean }> {
  const rows = await tx<{ post_id: string; replayed: boolean }[]>`
    select post_id, replayed
      from app.send_chat_post(${teamId}::uuid, ${a.postId}::uuid, ${a.text}::text, ${a.quotePostId}::uuid, ${a.mentionAdultIds}::uuid[], ${a.eventId ?? null}::uuid)`;
  return { post: await mustChatPost(tx, a.postId), replayed: rows[0]?.replayed === true };
}

/** The raw row of a post inside `app.chat_event_posts().posts` (snake_case, instants as text). */
type EventPostJson = Omit<PostRow, "created_at" | "editable_until"> & {
  created_at: string;
  editable_until: string | null;
};

/** 031: the latest posts about one event, newest first, and the total. Empty when the room can't be read (the route gates first). */
export async function chatEventPosts(
  tx: Tx,
  teamId: string,
  eventId: string,
  limit: number,
): Promise<ChatEventPosts> {
  const rows = await tx<{ posts: EventPostJson[]; total: number }[]>`
    select posts, total from app.chat_event_posts(${teamId}::uuid, ${eventId}::uuid, ${limit}::int, now())`;
  const row = rows[0];
  if (!row) return { items: [], total: 0 };
  return {
    items: row.posts.map((j) =>
      toChatPost({
        ...j,
        created_at: new Date(j.created_at),
        editable_until: j.editable_until === null ? null : new Date(j.editable_until),
      }),
    ),
    total: row.total,
  };
}

export async function editChatPost(
  tx: Tx,
  postId: string,
  expectedVersion: number,
  text: string,
  mentionAdultIds: string[],
): Promise<ChatPost> {
  await tx`select app.edit_chat_post(${postId}::uuid, ${expectedVersion}::int, ${text}::text, ${mentionAdultIds}::uuid[])`;
  return mustChatPost(tx, postId);
}

export async function removeChatPost(
  tx: Tx,
  postId: string,
  reportId: string | null,
): Promise<ChatPost> {
  await tx`select app.remove_chat_post(${postId}::uuid, ${reportId}::uuid)`;
  return mustChatPost(tx, postId);
}

export async function setChatReaction(
  tx: Tx,
  postId: string,
  emoji: ChatEmoji,
  on: boolean,
): Promise<ChatPost> {
  await tx`select app.set_chat_reaction(${postId}::uuid, ${emoji}::app.chat_emoji, ${on}::boolean)`;
  return mustChatPost(tx, postId);
}

export async function markChatRead(tx: Tx, teamId: string, seq: string): Promise<void> {
  await tx`select app.mark_chat_read(${teamId}::uuid, ${seq}::text::bigint)`;
}

export async function setChatMute(tx: Tx, teamId: string, muted: boolean): Promise<void> {
  await tx`select app.set_chat_mute(${teamId}::uuid, ${muted}::boolean)`;
}

export async function reportChatPost(
  tx: Tx,
  postId: string,
  reportId: string,
  note: string | null,
): Promise<{ reportId: string; replayed: boolean }> {
  const rows = await tx<{ report_id: string; replayed: boolean }[]>`
    select report_id, replayed from app.report_chat_post(${reportId}::uuid, ${postId}::uuid, ${note}::text)`;
  return { reportId: rows[0]?.report_id ?? reportId, replayed: rows[0]?.replayed === true };
}

export async function closeChatReport(
  tx: Tx,
  orgId: string,
  reportId: string,
  expectedVersion: number,
): Promise<number> {
  const rows = await tx<{ version: number }[]>`
    select app.close_chat_report(${orgId}::uuid, ${reportId}::uuid, ${expectedVersion}::int) as version`;
  return rows[0]?.version ?? expectedVersion;
}

// --- room reads ---------------------------------------------------------------------------------------------------------------------

export async function chatBadge(tx: Tx): Promise<ChatBadge> {
  const rows = await tx<{ show_tab: boolean; unread: number; mention: boolean }[]>`
    select show_tab, unread::int as unread, mention from app.my_chat_badge()`;
  const r = rows[0];
  return { showTab: r?.show_tab === true, unread: r?.unread ?? 0, mention: r?.mention === true };
}

export async function chatRooms(tx: Tx): Promise<ChatRoomsResponse> {
  const rows = await tx<
    {
      team_id: string;
      team_name: string;
      season_name: string;
      org_name: string;
      archived: boolean;
      muted: boolean;
      today: string;
      unread: number;
      mention: boolean;
      last_at: Date | null;
      last_local_date: string | null;
      last_local_time: string | null;
      last_sender_name: string | null;
      last_removed: boolean | null;
      last_preview: string | null;
    }[]
  >`
    select team_id, team_name, season_name, org_name, archived, muted, today::text as today,
           unread::int as unread, mention, last_at, last_local_date::text as last_local_date,
           last_local_time::text as last_local_time, last_sender_name, last_removed, last_preview
      from app.my_chat_rooms(now())`;
  const toRow = (r: (typeof rows)[number]): ChatRoomRow => ({
    teamId: r.team_id,
    teamName: r.team_name,
    seasonName: r.season_name,
    orgName: r.org_name,
    archived: r.archived,
    muted: r.muted,
    today: r.today,
    unread: r.unread,
    mention: r.mention,
    lastPost:
      r.last_at === null || r.last_local_date === null || r.last_local_time === null
        ? null
        : {
            senderName: r.last_sender_name ?? "",
            removed: r.last_removed === true,
            preview: r.last_removed === true ? null : r.last_preview,
            at: r.last_at.toISOString(),
            localDate: r.last_local_date,
            localTime: r.last_local_time,
          },
  });
  return {
    active: rows.filter((r) => !r.archived).map(toRow),
    archived: rows.filter((r) => r.archived).map(toRow),
  };
}

export async function chatConsentAsks(tx: Tx, installationId: string): Promise<ChatConsentAsks> {
  const rows = await tx<{ purpose: ChatConsentAsks["asks"][number] }[]>`
    select p::text as purpose from app.my_chat_consent_asks(${installationId}::uuid) p`;
  return { asks: rows.map((r) => r.purpose) };
}

export async function chatRoomHeader(tx: Tx, teamId: string): Promise<ChatRoomHeader | null> {
  const rows = await tx<
    {
      team_name: string;
      team_archived: boolean;
      season_id: string;
      season_name: string;
      season_archived: boolean;
      org_id: string;
      org_name: string;
      today: string;
      access: ChatAccess;
      my_place: ChatPlace;
      my_tag: string | null;
      can_post: boolean;
      can_moderate: boolean;
      can_mute: boolean;
      muted: boolean;
      admin_posted: boolean;
      first_unread_seq: string | null;
      last_at: Date | null;
      last_local_date: string | null;
      last_local_time: string | null;
      family_count: number;
    }[]
  >`
    select team_name, team_archived, season_id, season_name, season_archived, org_id, org_name, today::text as today,
           access::text as access, my_place::text as my_place, my_tag, can_post, can_moderate, can_mute, muted, admin_posted,
           first_unread_seq::text as first_unread_seq, last_at, last_local_date::text as last_local_date,
           last_local_time::text as last_local_time, family_count::int as family_count
      from app.chat_room_header(${teamId}::uuid, now())`;
  const r = rows[0];
  if (!r) return null;
  return {
    team: { id: teamId, name: r.team_name, archived: r.team_archived },
    season: { id: r.season_id, name: r.season_name, archived: r.season_archived },
    org: { id: r.org_id, name: r.org_name },
    today: r.today,
    access: r.access,
    me: { place: r.my_place, tag: r.my_tag },
    readOnly: r.team_archived || r.season_archived,
    can: { post: r.can_post, moderate: r.can_moderate, mute: r.can_mute },
    muted: r.muted,
    adminPosted: r.admin_posted,
    firstUnread: r.first_unread_seq === null ? null : encodeChatCursor({ s: r.first_unread_seq }),
    lastPost:
      r.last_at === null || r.last_local_date === null || r.last_local_time === null
        ? null
        : {
            at: r.last_at.toISOString(),
            localDate: r.last_local_date,
            localTime: r.last_local_time,
          },
    familyCount: r.family_count,
  };
}

export async function chatPeople(tx: Tx, teamId: string): Promise<ChatPeople> {
  const rows = await tx<
    { adult_id: string; name: string; place: ChatPlace; tag: string | null; grp: number }[]
  >`
    select adult_id, name, place::text as place, tag, grp::int as grp
      from app.chat_room_people(${teamId}::uuid)`;
  const person = (r: (typeof rows)[number]) => ({
    adultId: r.adult_id,
    name: r.name,
    place: r.place,
    tag: r.tag,
  });
  // The function orders by group, position and name; the groups are 1 staff, 2 admins who posted, 3 families.
  return {
    coaches: rows.filter((r) => r.grp === 1).map(person),
    admins: rows.filter((r) => r.grp === 2).map(person),
    families: rows.filter((r) => r.grp === 3).map(person),
  };
}

export async function chatReactors(tx: Tx, postId: string): Promise<ChatReactors> {
  const rows = await tx<
    { emoji: ChatEmoji; adult_id: string; name: string; place: ChatPlace; tag: string | null }[]
  >`
    select emoji::text as emoji, adult_id, name, place::text as place, tag
      from app.chat_post_reactors(${postId}::uuid)`;
  // The function orders by emoji (enum order), then by when they reacted: keep that order inside each emoji.
  return {
    emojis: CHAT_EMOJIS.flatMap((emoji) => {
      const people = rows
        .filter((r) => r.emoji === emoji)
        .map((r) => ({ adultId: r.adult_id, name: r.name, place: r.place, tag: r.tag }));
      return people.length === 0 ? [] : [{ emoji, people }];
    }),
  };
}

// --- reports --------------------------------------------------------------------------------------------------------------------------

export async function chatReportDetail(
  tx: Tx,
  orgId: string,
  reportId: string,
): Promise<ChatReportDetail | null> {
  const rows = await tx<
    {
      report_id: string;
      version: number;
      created_at: Date;
      local_date: string;
      local_time: string;
      note: string | null;
      reporter_name: string;
      reporter_place: ChatPlace;
      reporter_tag: string | null;
      closed_at: Date | null;
      closed_local_date: string | null;
      closed_local_time: string | null;
      closed_by_name: string | null;
      team_id: string;
      team_name: string;
      season_name: string;
      archived: boolean;
      post_id: string;
      post_seq: string;
      sender_name: string;
      sender_place: ChatPlace;
      sender_tag: string | null;
      post_created_at: Date;
      post_local_date: string;
      post_local_time: string;
      removed: boolean;
      current_text: string | null;
      removed_text: string | null;
      earlier_texts: { text: string; localDate: string; localTime: string }[] | null;
      can_remove: boolean;
      can_close: boolean;
    }[]
  >`
    select report_id, version, created_at, local_date::text as local_date, local_time::text as local_time, note,
           reporter_name, reporter_place::text as reporter_place, reporter_tag, closed_at,
           closed_local_date::text as closed_local_date, closed_local_time::text as closed_local_time, closed_by_name,
           team_id, team_name, season_name, archived, post_id, post_seq::text as post_seq, sender_name,
           sender_place::text as sender_place, sender_tag, post_created_at, post_local_date::text as post_local_date,
           post_local_time::text as post_local_time, removed, current_text, removed_text, earlier_texts, can_remove, can_close
      from app.chat_report_detail(${orgId}::uuid, ${reportId}::uuid, now())`;
  const r = rows[0];
  if (!r) return null;
  return {
    report: {
      id: r.report_id,
      version: r.version,
      at: r.created_at.toISOString(),
      localDate: r.local_date,
      localTime: r.local_time,
      note: r.note,
      reporter: { name: r.reporter_name, place: r.reporter_place, tag: r.reporter_tag },
      closed:
        r.closed_at === null || r.closed_local_date === null || r.closed_local_time === null
          ? null
          : {
              byName: r.closed_by_name,
              localDate: r.closed_local_date,
              localTime: r.closed_local_time,
            },
    },
    team: { id: r.team_id, name: r.team_name, seasonName: r.season_name, archived: r.archived },
    post: {
      id: r.post_id,
      cursor: encodeChatCursor({ s: r.post_seq }),
      sender: {
        name: r.sender_name,
        place: r.sender_place,
        tag: r.sender_tag,
      },
      at: r.post_created_at.toISOString(),
      localDate: r.post_local_date,
      localTime: r.post_local_time,
      removed: r.removed,
      currentText: r.removed ? null : r.current_text,
      removedText: r.removed_text,
      earlierTexts: (r.earlier_texts ?? []).map((e) => ({
        text: e.text,
        localDate: e.localDate,
        localTime: e.localTime,
      })),
    },
    can: { remove: r.can_remove, close: r.can_close },
  };
}
