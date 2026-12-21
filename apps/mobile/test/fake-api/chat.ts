/**
 * 012 (specs/012-team-chat): the chat endpoints of the fake API (contracts/api.md "Endpoints"), as a wrapper around any `FakeApi`
 * the way `schedules.ts` does it: `chatOn(api, init)` answers the chat routes itself and passes every other request to the base
 * fake. Tests wrap the fake they need: `chatOn(newApi({ me: aliceMe }), { rooms: [navyRoom()] })`; `fake-api/index.ts` does not list it.
 *
 * By default there is NO chat state: `chatOn(api)` with no `rooms`, `badge`, `list` or `reports` answers 404 `not_found` on every chat
 * route, which is what an unregistered route does, so every existing screen test renders as it does today (pin P116).
 *
 * The example world (SC and spec "example world"): Boerne Youth Chargers, Fall 2027, today Mon 2027-09-06 (Sep 6, America/Chicago,
 * UTC-5 in September). The signed-in adult ("me") is Tanya Brooks, a guardian on 3rd-4th Navy, unless `init.me` says otherwise.
 * People: Luis Ortega (head coach), Kendra Price (assistant, tag "Coach"), Dana Whitfield (admin), Tanya and Rob Brooks, Carlos
 * Garza, Jen Collins (parents). No child's name appears anywhere (FR-023, FR-026).
 *
 * Posts are held in order; a post's position is its `seq` (1, 2, ...), its cursor is base64url `{"v":1,"s":"<seq>"}`; each change
 * of a post (edit, remove, reaction, `change()`) bumps a global `rev` and `GET .../changes?since=<{"v":1,"r":"<rev>"}>` answers the posts
 * whose rev is newer (contracts "Cursor", research R11). The fake never derives counts from posts: `badge`, `list` and each room's
 * `header` are what the test seeds, as the server sends them; only the commands change the room's posts.
 *
 * Writes answer what the real API answers (contracts "Errors"): 201 / 200 `ChatPostResponse` (replayed on the same `postId`), 409
 * `season_archived` / `team_archived` / `chat_post_removed` / `chat_edit_window_closed` / `chat_already_reported` / `edit_conflict`
 * (`conflict: { changedBy: null, changedAt }`), 404, 410, 422 `fields`. `chat.fail(...)` injects any answer for any
 * path and method; `chat.requests` logs the writes with their bodies; `chat.reads` logs the GETs.
 */
import type {
  ChatBadge,
  ChatEmoji,
  ChatPlace,
  ChatPost,
  ChatReportDetail,
  ChatRoomHeader,
  ChatRoomRow,
} from "@sm/contracts";
import {
  type ChatConsentPurpose as ChatConsentPurposeSchema,
  type ChatPeople as ChatPeopleSchema,
  type ChatReactors as ChatReactorsSchema,
  SendChatPostRequest,
} from "@sm/contracts";
import type { FakeApi } from "../_helpers";
import { aliceMe } from "../fixtures";

// The contracts export these three as schemas only (the mobile app has no zod dependency): the types are read off them.
type ChatPeople = (typeof ChatPeopleSchema)["_output"];
type ChatReactors = (typeof ChatReactorsSchema)["_output"];
type ChatConsentPurpose = (typeof ChatConsentPurposeSchema)["_output"];

export const ORG_NAME = "Boerne Youth Chargers";
export const TODAY = "2027-09-06";
export const CH = {
  org: "0a000000-0000-4000-8000-000000000001",
  season: "5e000000-0000-4000-8000-000000000001",
  division: "d1000000-0000-4000-8000-000000000001",
  navy: "e1000000-0000-4000-8000-000000000001",
  gold: "e1000000-0000-4000-8000-000000000002",
  wimberley: "e1000000-0000-4000-8000-000000000003",
  report: "f9000000-0000-4000-8000-000000000001",
  notice: "f7000000-0000-4000-8000-000000000001",
} as const;
/** Post ids: `PID(n)`. */
export const PID = (n: number) => `b0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

export type Person = ChatPeople["coaches"][number];
const person = (n: number, name: string, place: ChatPlace, tag: string | null): Person => ({
  adultId: `c0a00000-0000-4000-8000-${String(n).padStart(12, "0")}`,
  name,
  place,
  tag,
});
export const PEOPLE = {
  luis: person(1, "Luis Ortega", "team_staff", "Head coach"),
  kendra: person(2, "Kendra Price", "team_staff", "Coach"),
  dana: person(3, "Dana Whitfield", "org_moderator", "Admin"),
  // Tanya is "me": the session's adult (the fake auth's default id), so `isMine` checks line up.
  tanya: { ...person(4, "Tanya Brooks", "family", null), adultId: aliceMe.authUserId },
  rob: person(5, "Rob Brooks", "family", null),
  carlos: person(6, "Carlos Garza", "family", null),
  jen: person(7, "Jen Collins", "family", null),
} as const;

/* ---- time and cursors ---- */
const b64 = (s: string) => btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64 = (s: string) => atob(s.replace(/-/g, "+").replace(/_/g, "/"));
export const cursorS = (seq: number) => b64(JSON.stringify({ v: 1, s: String(seq) }));
export const cursorR = (rev: number) => b64(JSON.stringify({ v: 1, r: String(rev) }));
const unS = (c: string | null | undefined): number | null => {
  if (!c) return null;
  try {
    return Number(JSON.parse(unb64(c)).s);
  } catch {
    return null;
  }
};
const unR = (c: string | null | undefined): number => {
  try {
    return Number(JSON.parse(unb64(String(c))).r);
  } catch {
    return 0;
  }
};
/** An org-local (America/Chicago, UTC-5) date and time as the wire carries them. */
export function stamp(date: string, time: string) {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const [hh, mm] = time.split(":").map(Number) as [number, number];
  return {
    at: new Date(Date.UTC(y, m - 1, d, hh + 5, mm)).toISOString(),
    localDate: date,
    localTime: time,
  };
}
const localOf = (ms: number) => {
  const d = new Date(ms - 5 * 3_600_000);
  const p = (n: number) => String(n).padStart(2, "0");
  return {
    localDate: `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}`,
    localTime: `${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`,
  };
};

/* ---- builders ---- */
export interface PostInit {
  /** Its position in the room (1 = first); also the id (`PID(n)`) and cursor. */
  n: number;
  text?: string | null;
  sender?: Person;
  date?: string;
  time?: string;
  removed?: boolean;
  edited?: boolean;
  quote?: ChatPost["quote"];
  mentions?: ChatPost["mentions"];
  reactions?: ChatPost["reactions"] | undefined;
  can?: Partial<ChatPost["can"]>;
  editableUntil?: string | null;
  version?: number;
  reportedByMe?: boolean;
}
/** One post as the caller sees it. By default a parent's post at 4:00 PM + n minutes on `TODAY`; not mine, so no Edit. */
export function chatPost(i: PostInit): ChatPost {
  const sender = i.sender ?? PEOPLE.luis;
  const minutes = 16 * 60 + i.n;
  const time =
    i.time ??
    `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
  const removed = i.removed ?? false;
  const mine = sender.adultId === PEOPLE.tanya.adultId;
  return {
    id: PID(i.n),
    cursor: cursorS(i.n),
    version: i.version ?? 1,
    sender: {
      adultId: sender.adultId,
      name: sender.name,
      place: sender.place,
      tag: sender.tag,
    },
    ...stamp(i.date ?? TODAY, time),
    text: removed ? null : (i.text ?? `Post ${i.n}`),
    removed,
    edited: i.edited ?? false,
    quote: i.quote ?? null,
    mentions: i.mentions ?? [],
    reactions: removed ? [] : (i.reactions ?? []),
    editableUntil: i.editableUntil ?? null,
    can: {
      edit: mine && !removed && (i.editableUntil ?? null) !== null,
      remove: mine && !removed,
      report: !mine && !removed,
      react: !removed,
      ...i.can,
    },
    reportedByMe: i.reportedByMe ?? false,
    event: null,
  } as ChatPost;
}
/** A quote of `p` as the server sends it. */
export const quoteOf = (p: ChatPost): NonNullable<ChatPost["quote"]> => ({
  postId: p.id,
  cursor: p.cursor,
  senderName: p.sender.name,
  text: p.text,
  removed: p.removed,
});

export function roomHeader(over: Partial<ChatRoomHeader> = {}): ChatRoomHeader {
  return {
    team: { id: CH.navy, name: "3rd–4th Navy", archived: false },
    season: { id: CH.season, name: "Fall 2027", archived: false },
    org: { id: CH.org, name: ORG_NAME },
    today: TODAY,
    access: "member",
    me: { place: "family", tag: null },
    readOnly: false,
    can: { post: true, moderate: false, mute: true },
    muted: false,
    adminPosted: false,
    firstUnread: null,
    lastPost: null,
    familyCount: 9,
    ...over,
  } as ChatRoomHeader;
}
export const navyPeople = (): ChatPeople => ({
  coaches: [PEOPLE.luis, PEOPLE.kendra],
  admins: [],
  families: [PEOPLE.tanya, PEOPLE.rob, PEOPLE.carlos, PEOPLE.jen],
});
export function roomRow(over: Partial<ChatRoomRow> = {}): ChatRoomRow {
  return {
    teamId: CH.navy,
    teamName: "3rd–4th Navy",
    seasonName: "Fall 2027",
    orgName: ORG_NAME,
    archived: false,
    muted: false,
    today: TODAY,
    unread: 0,
    mention: false,
    lastPost: {
      senderName: "Luis Ortega",
      removed: false,
      preview: "Thursday's practice moves to Field 4",
      ...stamp(TODAY, "16:12"),
    },
    ...over,
  } as ChatRoomRow;
}

export interface FakeRoom {
  header: ChatRoomHeader;
  people: ChatPeople;
  /** "ok", or what every route of the room answers: "gone" 404. */
  access: "ok" | "gone";
  entries: Array<{ seq: number; rev: number; post: ChatPost }>;
  reactors: Record<string, ChatReactors["emojis"]>;
  readThrough: string | null;
  viewers: string[];
}
export interface RoomInit {
  header?: Partial<ChatRoomHeader> | undefined;
  people?: ChatPeople;
  posts?: ChatPost[];
  access?: FakeRoom["access"];
}

export interface ChatInit {
  /** The signed-in adult as the room sees them (sender of a new post). Default Tanya, a parent. */
  me?: Person;
  badge?: ChatBadge;
  list?: { active: ChatRoomRow[]; archived: ChatRoomRow[] };
  consentAsks?: ChatConsentPurpose[];
  rooms?: Record<string, RoomInit>;
  reports?: Record<string, ChatReportDetail>;
  /** Posts per page of `GET .../posts` (the real `CHAT_PAGE` is 50). */
  pageSize?: number;
}
export interface ChatFailure {
  /** 0 = a transport failure (no answer). */
  status: number;
  code: string;
  fields?: Record<string, string>;
}
export interface ChatState {
  me: Person;
  badge: ChatBadge | null;
  list: { active: ChatRoomRow[]; archived: ChatRoomRow[] } | null;
  consentAsks: ChatConsentPurpose[] | null;
  rooms: Record<string, FakeRoom>;
  reports: Record<string, ChatReportDetail>;
  pageSize: number;
  rev: number;
  /** Writes, in order, with bodies: `{ path: "POST /v1/chat/rooms/<id>/posts", body }`. */
  requests: Array<{ path: string; body?: unknown }>;
  reads: string[];
  readMarks: Array<{ teamId: string; through: string }>;
  mutes: Array<{ teamId: string; muted: boolean }>;
  /** Another adult posts in a room (a new post at the end). */
  append(teamId: string, post: ChatPost): void;
  /** Another adult changes a post (edit, removal, reaction): a new rev. */
  change(teamId: string, postId: string, patch: Partial<ChatPost>): void;
  /** `access` of a room, changed between requests (a child taken off the team). */
  setAccess(teamId: string, access: FakeRoom["access"]): void;
  fail(method: string, path: string | RegExp, failure: ChatFailure, times?: number): void;
  /** While set, a send (`POST .../posts`) waits for it before answering: the post stays "Sending…". */
  hold: Promise<void> | null;
  /** GETs whose path matches wait until the returned function is called; they then answer from the state at that time. */
  holdReads(path: RegExp): () => void;
  /** The next `n` writes COMMIT, then the client never hears (a dropped reply): the retry-with-the-same-id case. */
  dropReplies: number;
}
export type ChatApi = FakeApi & { chat: ChatState };

type Handle = (input: unknown, init?: { method?: string; body?: unknown }) => Promise<unknown>;
const reply = (status: number, body?: unknown) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
  text: async () => (body === undefined ? "" : JSON.stringify(body)),
});
const err = (status: number, code: string, extra: Record<string, unknown> = {}) =>
  reply(status, { error: { code, message: "fake", ...extra } });

const roomOf = (init: RoomInit = {}): FakeRoom => {
  const entries = (init.posts ?? []).map((post, i) => ({ seq: i + 1, rev: i + 1, post }));
  return {
    header: roomHeader(init.header),
    people: init.people ?? navyPeople(),
    access: init.access ?? "ok",
    entries,
    reactors: {},
    readThrough: null,
    viewers: [],
  };
};

export function chatOn(base: FakeApi, init: ChatInit = {}): ChatApi {
  const impl = base as unknown as { handle: Handle; setOffline(v: boolean): void };
  const inner = impl.handle.bind(impl);
  let offline = false;
  const setOffline = impl.setOffline.bind(impl);
  impl.setOffline = (v: boolean) => {
    offline = v;
    setOffline(v);
  };
  const failures: Array<{
    method: string;
    path: string | RegExp;
    failure: ChatFailure;
    left: number;
  }> = [];
  const heldReads: { path: RegExp; until: Promise<void> }[] = [];
  const chat: ChatState = {
    me: init.me ?? PEOPLE.tanya,
    badge: init.badge ?? null,
    list: init.list ?? null,
    consentAsks: init.consentAsks ?? null,
    rooms: Object.fromEntries(Object.entries(init.rooms ?? {}).map(([id, r]) => [id, roomOf(r)])),
    reports: init.reports ?? {},
    pageSize: init.pageSize ?? 50,
    rev: 0,
    requests: [],
    reads: [],
    readMarks: [],
    mutes: [],
    hold: null,
    holdReads(path) {
      let release = () => {};
      const until = new Promise<void>((done) => {
        release = done;
      });
      const held = { path, until };
      heldReads.push(held);
      return () => {
        heldReads.splice(heldReads.indexOf(held), 1);
        release();
      };
    },
    dropReplies: 0,
    append(teamId, post) {
      const room = chat.rooms[teamId];
      if (!room) throw new Error(`no room ${teamId}`);
      const seq = (room.entries.at(-1)?.seq ?? 0) + 1;
      room.entries.push({ seq, rev: bump(), post: { ...post, cursor: cursorS(seq) } });
    },
    change(teamId, postId, patch) {
      const e = chat.rooms[teamId]?.entries.find((x) => x.post.id === postId);
      if (!e) throw new Error(`no post ${postId}`);
      e.post = { ...e.post, ...patch };
      e.rev = bump();
    },
    setAccess(teamId, access) {
      const room = chat.rooms[teamId];
      if (room) room.access = access;
    },
    fail(method, path, failure, times = 1) {
      failures.push({ method, path, failure, left: times });
    },
  };
  // Seeded posts start at rev = seq; the counter continues after the largest.
  chat.rev = Math.max(0, ...Object.values(chat.rooms).flatMap((r) => r.entries.map((e) => e.rev)));
  function bump() {
    chat.rev += 1;
    return chat.rev;
  }

  const find = (postId: string) => {
    for (const [teamId, room] of Object.entries(chat.rooms)) {
      const e = room.entries.find((x) => x.post.id === postId);
      if (e) return { teamId, room, e };
    }
    return null;
  };
  /** The gate of every `{teamId}` route: 404, or the room. */
  const gate = (teamId: string): FakeRoom | ReturnType<typeof err> => {
    const room = chat.rooms[teamId];
    if (!room || room.access === "gone") return err(404, "not_found");
    return room;
  };
  const frozen = (room: FakeRoom) =>
    room.header.readOnly || room.header.team.archived || room.header.season.archived;
  const archivedError = (room: FakeRoom) =>
    err(409, room.header.team.archived ? "team_archived" : "season_archived");
  const page = (room: FakeRoom, from: number, to: number) => {
    const slice = room.entries.slice(from, to);
    return {
      posts: slice.map((x) => x.post),
      olderCursor: from > 0 ? cursorS(room.entries[from]?.seq ?? 1) : null,
      newerCursor: to < room.entries.length ? cursorS(room.entries[to - 1]?.seq ?? 1) : null,
      changesCursor: cursorR(chat.rev),
    };
  };
  const nowStamp = () => {
    const ms = Date.now();
    return { at: new Date(ms).toISOString(), ...localOf(ms) };
  };

  // biome-ignore lint/suspicious/noExplicitAny: request bodies are parsed JSON the handlers read by key
  const answer = (method: string, path: string, q: URLSearchParams, body: Record<string, any>) => {
    const rx = (re: RegExp, text: string) => re.exec(text);
    if (method === "GET" && path === "/v1/chat/badge")
      return chat.badge ? reply(200, chat.badge) : err(404, "not_found");
    if (method === "GET" && path === "/v1/chat/rooms")
      return chat.list ? reply(200, chat.list) : err(404, "not_found");
    if (method === "GET" && path === "/v1/chat/consent-asks")
      return chat.consentAsks ? reply(200, { asks: chat.consentAsks }) : err(404, "not_found");

    const mRoomOf = rx(/^\/v1\/chat\/posts\/([^/]+)\/room$/, path);
    if (mRoomOf && method === "GET") {
      const hit = find(mRoomOf[1] as string);
      return hit && hit.room.access !== "gone"
        ? reply(200, { teamId: hit.teamId })
        : err(404, "not_found");
    }

    const mRoom = rx(/^\/v1\/chat\/rooms\/([^/]+)(\/.*)?$/, path);
    if (mRoom) {
      const teamId = mRoom[1] as string;
      const sub = mRoom[2] ?? "";
      const room = gate(teamId);
      if ("ok" in room) return room;
      if (method === "GET" && sub === "") return reply(200, room.header);
      if (method === "GET" && sub === "/people") return reply(200, room.people);
      if (method === "GET" && sub === "/posts") {
        const n = room.entries.length;
        const size = Number(q.get("limit") ?? chat.pageSize);
        const before = unS(q.get("before"));
        const after = unS(q.get("after"));
        const around = q.get("around");
        if (before !== null) {
          const to = room.entries.findIndex((e) => e.seq >= before);
          const end = to < 0 ? n : to;
          return reply(200, page(room, Math.max(0, end - size), end));
        }
        if (after !== null) {
          const from = room.entries.findIndex((e) => e.seq > after);
          const start = from < 0 ? n : from;
          return reply(200, page(room, start, Math.min(n, start + size)));
        }
        if (around !== null) {
          const i = room.entries.findIndex((e) => e.post.id === around);
          if (i < 0) return err(422, "validation_failed", { fields: { around: "invalid" } });
          const start = Math.max(0, Math.min(i - Math.floor(size / 2), n - size));
          return reply(200, page(room, Math.max(0, start), Math.min(n, Math.max(0, start) + size)));
        }
        const fu = unS(room.header.firstUnread);
        if ((q.get("anchor") ?? "unread") === "unread" && fu !== null) {
          const i = room.entries.findIndex((e) => e.seq >= fu);
          const start = Math.max(0, i - 3);
          return reply(200, page(room, start, Math.min(n, start + size)));
        }
        return reply(200, page(room, Math.max(0, n - size), n));
      }
      if (method === "GET" && sub === "/changes") {
        const since = unR(q.get("since"));
        room.viewers.push(q.get("viewer") ?? "");
        const posts = room.entries.filter((e) => e.rev > since).map((e) => e.post);
        return reply(200, { posts, next: cursorR(chat.rev), more: false });
      }
      if (method === "POST" && sub === "/posts") {
        const parsed = SendChatPostRequest.safeParse(body);
        if (!parsed.success) {
          const field = String(parsed.error.issues[0]?.path[0] ?? "text");
          const reason = String(parsed.error.issues[0]?.message ?? "invalid");
          return err(422, "validation_failed", {
            fields: { [field]: /too_long|required/.test(reason) ? reason : "invalid" },
          });
        }
        const req = parsed.data;
        const again = room.entries.find((e) => e.post.id === req.postId);
        if (again) return reply(200, { post: again.post, replayed: true });
        if (frozen(room)) return archivedError(room);
        const quoted = req.quotePostId
          ? room.entries.find((e) => e.post.id === req.quotePostId)
          : undefined;
        if (req.quotePostId && !quoted)
          return err(422, "validation_failed", { fields: { quotePostId: "invalid" } });
        if (quoted?.post.removed) return err(409, "chat_post_removed");
        const everyone = [...room.people.coaches, ...room.people.admins, ...room.people.families];
        const seq = (room.entries.at(-1)?.seq ?? 0) + 1;
        const t = nowStamp();
        const post = {
          id: req.postId,
          cursor: cursorS(seq),
          version: 1,
          sender: {
            adultId: chat.me.adultId,
            name: chat.me.name,
            place: room.header.me.place,
            tag: room.header.me.tag,
          },
          ...t,
          text: req.text,
          removed: false,
          edited: false,
          quote: quoted ? quoteOf(quoted.post) : null,
          mentions: req.mentionAdultIds.flatMap((id) => {
            const p = everyone.find((x) => x.adultId === id);
            return p ? [{ adultId: id, name: p.name, snapshot: p.name, inRoom: true }] : [];
          }),
          reactions: [],
          editableUntil: new Date(Date.parse(t.at) + 15 * 60_000).toISOString(),
          can: { edit: true, remove: true, report: false, react: true },
          reportedByMe: false,
          event: null,
        } as ChatPost;
        room.entries.push({ seq, rev: bump(), post });
        room.header = {
          ...room.header,
          lastPost: { at: t.at, localDate: t.localDate, localTime: t.localTime },
        };
        return reply(201, { post, replayed: false });
      }
      if (method === "POST" && sub === "/read") {
        chat.readMarks.push({ teamId, through: body.through });
        room.readThrough = body.through;
        return reply(204);
      }
      if (method === "PUT" && sub === "/mute") {
        chat.mutes.push({ teamId, muted: body.muted });
        room.header = { ...room.header, muted: body.muted };
        return reply(204);
      }
      return err(404, "not_found");
    }

    const mPost = rx(/^\/v1\/chat\/posts\/([^/]+)(\/.*)?$/, path);
    if (mPost) {
      const hit = find(mPost[1] as string);
      if (!hit || hit.room.access === "gone") return err(404, "not_found");
      const { room, e } = hit;
      const sub = mPost[2] ?? "";
      const update = (next: ChatPost) => {
        e.post = next;
        e.rev = bump();
        return reply(200, { post: next, replayed: false });
      };
      if (method === "GET" && sub === "/reactions")
        return reply(200, { emojis: room.reactors[e.post.id] ?? [] });
      if (method === "PATCH" && sub === "") {
        if (!e.post.can.edit && !e.post.removed) {
          if (e.post.sender.adultId !== chat.me.adultId) return err(404, "not_found");
        }
        if (frozen(room)) return archivedError(room);
        if (e.post.removed) return err(409, "chat_post_removed");
        if (body.expectedVersion !== e.post.version)
          return err(409, "edit_conflict", {
            conflict: { changedBy: null, changedAt: new Date(Date.now()).toISOString() },
          });
        if (!e.post.editableUntil || Date.parse(e.post.editableUntil) < Date.now())
          return err(409, "chat_edit_window_closed");
        return update({
          ...e.post,
          text: String(body.text)
            .replace(/^\s*\n|\n\s*$/g, "")
            .trim(),
          edited: true,
          version: e.post.version + 1,
        });
      }
      if (method === "POST" && sub === "/remove") {
        if (frozen(room)) return archivedError(room);
        if (!e.post.can.remove) return err(404, "not_found");
        const res = update({
          ...e.post,
          removed: true,
          text: null,
          reactions: [],
          can: { ...e.post.can, edit: false, remove: false, report: false, react: false },
        });
        for (const other of room.entries) {
          if (other.post.quote?.postId === e.post.id)
            other.post = {
              ...other.post,
              quote: { ...other.post.quote, removed: true, text: null },
            };
        }
        for (const r of Object.values(chat.reports)) {
          if (r.post.id === e.post.id) {
            r.post.removed = true;
            r.post.currentText = null;
            r.post.removedText = r.post.removedText ?? "(removed text)";
            r.can.remove = false;
          }
        }
        return res;
      }
      const mReact = rx(/^\/reactions\/([^/]+)$/, sub);
      if (mReact && (method === "PUT" || method === "DELETE")) {
        const emoji = mReact[1] as ChatEmoji;
        if (frozen(room)) return archivedError(room);
        if (e.post.removed) return err(409, "chat_post_removed");
        const mine = method === "PUT";
        const others = e.post.reactions.find((r) => r.emoji === emoji);
        const count =
          (others?.count ?? 0) + (mine ? (others?.mine ? 0 : 1) : others?.mine ? -1 : 0);
        const rest = e.post.reactions.filter((r) => r.emoji !== emoji);
        const order = ["thumbs_up", "heart", "laugh", "wow", "sad", "pray"];
        const next = (count > 0 ? [...rest, { emoji, count, mine }] : rest).sort(
          (a, b) => order.indexOf(a.emoji) - order.indexOf(b.emoji),
        );
        return update({ ...e.post, reactions: next });
      }
      if (method === "POST" && sub === "/report") {
        if (e.post.removed) return err(409, "chat_post_removed");
        if (e.post.reportedByMe) return err(409, "chat_already_reported");
        if (e.post.sender.adultId === chat.me.adultId)
          return err(422, "validation_failed", { fields: { postId: "own" } });
        if (String(body.note ?? "").length > 500)
          return err(422, "validation_failed", { fields: { note: "too_long" } });
        e.post = { ...e.post, reportedByMe: true };
        e.rev = bump();
        return reply(201, { reportId: body.reportId, replayed: false });
      }
    }

    const mReport = rx(/^\/v1\/admin\/orgs\/([^/]+)\/chat-reports\/([^/]+)(\/close)?$/, path);
    if (mReport) {
      const report = chat.reports[mReport[2] as string];
      if (!report) return err(410, "gone");
      if (method === "GET" && !mReport[3]) return reply(200, report);
      if (method === "POST" && mReport[3]) {
        if (body.expectedVersion !== report.report.version) return err(409, "edit_conflict");
        const t = nowStamp();
        report.report = {
          ...report.report,
          version: report.report.version + 1,
          closed: { byName: chat.me.name, localDate: t.localDate, localTime: t.localTime },
        };
        report.can = { ...report.can, close: false };
        return reply(200, { version: report.report.version });
      }
    }
    return err(404, "not_found");
  };

  const mineRe = /^\/v1\/(chat\/.*|admin\/orgs\/[^/]+\/chat-reports\/.*)$/;
  impl.handle = async (input: unknown, opts: { method?: string; body?: unknown } = {}) => {
    const method = (opts.method ?? "GET").toUpperCase();
    const url = new URL(String(input));
    const path = url.pathname;
    if (!mineRe.test(path)) return inner(input, opts);
    const body = typeof opts.body === "string" ? JSON.parse(opts.body) : undefined;
    await Promise.resolve();
    if (offline) throw new TypeError("Network request failed");
    // The base fake logs what it answers; log these here so `api.callsTo` sees them.
    (base.calls as { method: string; path: string; body?: unknown }[]).push({
      method,
      path: `${path}${url.search}`,
      ...(body !== undefined ? { body } : null),
    });
    if (method === "GET") chat.reads.push(`${path}${url.search}`);
    else chat.requests.push({ path: `${method} ${path}`, body });
    const hit = failures.find(
      (f) =>
        f.left > 0 &&
        f.method === method &&
        (typeof f.path === "string" ? f.path === path : f.path.test(path)),
    );
    if (hit) {
      hit.left -= 1;
      if (hit.failure.status === 0) throw new TypeError("Network request failed");
      return err(
        hit.failure.status,
        hit.failure.code,
        hit.failure.fields ? { fields: hit.failure.fields } : {},
      );
    }
    if (!base.auth.signedIn) return err(401, "unauthenticated");
    if (method === "POST" && /\/posts$/.test(path) && chat.hold) await chat.hold;
    const held = method === "GET" && heldReads.find((h) => h.path.test(path));
    if (held) await held.until;
    const res = answer(method, path, url.searchParams, body);
    if (method !== "GET" && chat.dropReplies > 0) {
      chat.dropReplies -= 1;
      throw new TypeError("Network request failed");
    }
    return res;
  };
  return Object.assign(base, { chat }) as unknown as ChatApi;
}

/** `chatOn` with the Navy room of the example world: Luis, Kendra, Tanya (me), and the posts given. */
export function navyChat(
  base: FakeApi,
  posts: ChatPost[],
  over: { header?: Partial<ChatRoomHeader>; init?: ChatInit } = {},
): ChatApi {
  return chatOn(base, {
    badge: { showTab: true, unread: 0, mention: false } as ChatBadge,
    list: { active: [roomRow()], archived: [] },
    ...over.init,
    rooms: {
      [CH.navy]: { posts, ...(over.header ? { header: over.header } : null) },
      ...over.init?.rooms,
    },
  });
}

/** A report as the admin reads it (Dana opens Rob's report of Carlos' post). */
export function reportDetail(over: Partial<ChatReportDetail> = {}): ChatReportDetail {
  const p = chatPost({
    n: 3,
    sender: PEOPLE.carlos,
    text: "Call me about Ella's knee: 555-0100",
    time: "16:20",
  });
  return {
    report: {
      id: CH.report,
      version: 1,
      ...stamp(TODAY, "17:02"),
      note: "Not OK to post about another kid's injury here",
      reporter: { name: "Rob Brooks", place: "family", tag: null },
      closed: null,
    },
    team: { id: CH.navy, name: "3rd–4th Navy", seasonName: "Fall 2027", archived: false },
    post: {
      id: p.id,
      cursor: p.cursor,
      sender: { name: p.sender.name, place: p.sender.place, tag: p.sender.tag }, // no adultId (FR-030)
      at: p.at,
      localDate: p.localDate,
      localTime: p.localTime,
      removed: false,
      currentText: p.text,
      removedText: null,
      earlierTexts: [],
    },
    can: { remove: true, close: true },
    ...over,
  } as ChatReportDetail;
}

/* ---- small helpers the chat tests share ---- */

/** Whether a pressable is disabled (`accessibilityState.disabled`, or `aria-disabled`). */
export const isDisabled = (el: { props: Record<string, unknown> }): boolean =>
  Boolean(
    (el.props.accessibilityState as { disabled?: boolean } | undefined)?.disabled ??
      el.props["aria-disabled"],
  );

/** The testIDs matching `re`, in the order they render (top of the screen first). */
export const idsInOrder = (
  r: { view: { queryAllByTestId(re: RegExp): Array<{ props: { testID?: string } }> } },
  re: RegExp,
): string[] => r.view.queryAllByTestId(re).map((n) => String(n.props.testID));

/** `n` copies of a character, as the composer would hold them. */
export const chars = (n: number, ch = "a"): string => ch.repeat(n);
