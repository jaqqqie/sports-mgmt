// areas: chat
/**
 * [US1-1..US1-10, US3-1, FR-001, FR-002, FR-006, FR-007, FR-015, FR-018, quickstart steps 3-5] The room and its reads: the Chat tab badge, the
 * room list, the room header, the posts with their cursors, send and its replay, the read point, Mute, and the people. The cast and the
 * expectations are in contracts/api.md "Room and posts" and the schemas of `packages/contracts/src/api/chat.ts`.
 */
import {
  CHAT_UNREAD_CAP,
  ChatBadge,
  ChatPeople,
  ChatPost,
  ChatPostResponse,
  ChatPostsPage,
  ChatRoomHeader,
  ChatRoomsResponse,
} from "@sm/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  badge,
  type ChatWorld,
  chatWorld,
  cursorOf,
  errorOf,
  expectHidden,
  expectRefused,
  fullName,
  header,
  latestPosts,
  markRead,
  mute,
  people,
  posts,
  rooms,
  send,
  sendBody,
  sendOk,
} from "./_chat-util.js";
import type { Actor, World } from "./_harness.js";
import { parsed } from "./_util.js";
import { createWorld } from "./setup.js";

let w: World;
beforeAll(async () => {
  // a fake clock for the rate limiter: one tick per request, so a loop of requests is never a 429 (as 011's push tests)
  let t = Date.now();
  w = await createWorld({ limiterNow: () => (t += 1000) });
});
afterAll(async () => {
  await w.close();
});

let cw: ChatWorld;
let first: ChatPost; // luis's first post in Navy
const FIRST_TEXT = "Thursday's practice moves to Field 4";
beforeAll(async () => {
  cw = await chatWorld(w, "cr");
}, 300_000);

const POST_KEYS = [
  "at",
  "can",
  "cursor",
  "edited",
  "editableUntil",
  "id",
  "localDate",
  "localTime",
  "mentions",
  "quote",
  "reactions",
  "removed",
  "reportedByMe",
  "sender",
  "text",
  "version",
].sort();

const roomsOf = async (a: Actor) => parsed(await rooms(a), 200, ChatRoomsResponse);
const badgeOf = async (a: Actor) => parsed(await badge(a), 200, ChatBadge);
const headerOf = async (a: Actor, teamId: string) =>
  parsed(await header(a, teamId), 200, ChatRoomHeader);
const navyRow = async (a: Actor) =>
  [...(await roomsOf(a)).active, ...(await roomsOf(a)).archived].find((r) => r.teamId === cw.navy);

describe("[US1-1, quickstart 3] the tab, the list and the header before any post", () => {
  it("the head coach sees the tab with 0 unread, Navy under active with no last post; an adult with no room and no admin right sees no tab", async () => {
    expect(await badgeOf(cw.luis)).toEqual({ showTab: true, unread: 0, mention: false });
    const r = await roomsOf(cw.luis);
    expect(r.archived).toEqual([]);
    expect(r.active.map((x) => x.teamId)).toEqual([cw.navy]);
    expect(r.active[0]).toMatchObject({
      teamName: expect.any(String),
      seasonName: "Fall 2027",
      archived: false,
      muted: false,
      needsCheck: false,
      unread: 0,
      mention: false,
      lastPost: null,
    });
    const nobody = await w.signIn("cr-nobody");
    expect((await badgeOf(nobody)).showTab).toBe(false);
    expect((await roomsOf(nobody)).active).toEqual([]);
  });

  it("[US1-1, US4-1] an org admin sees the tab with no room of their own; their list stays empty until they post", async () => {
    expect((await badgeOf(cw.hal)).showTab).toBe(true);
    expect((await roomsOf(cw.hal)).active).toEqual([]);
    expect((await roomsOf(cw.hal)).archived).toEqual([]);
  });

  it("[US4-2] the header of an admin who is not a member: access moderator, may post and moderate, cannot mute until they post, no first unread", async () => {
    const h = await headerOf(cw.hal, cw.navy);
    expect(h).toMatchObject({
      access: "moderator",
      readOnly: false,
      can: { post: true, moderate: true, mute: false },
      adminPosted: false,
      firstUnread: null,
      lastPost: null,
    });
    expect(h.me.place).toBe("org_moderator");
  });

  it("the header of a member: access member, the place and tag the next post gets, the family count, the season", async () => {
    const h = await headerOf(cw.luis, cw.navy);
    expect(h.access).toBe("member");
    expect(h.me).toEqual({ place: "team_staff", tag: "Head coach" });
    expect(h.season).toMatchObject({ name: "Fall 2027", archived: false });
    expect(h.team).toMatchObject({ id: cw.navy, archived: false });
    expect(h.can.post).toBe(true);
    // Navy's families are tanya and rob (the cast in _chat-util)
    expect(h.familyCount).toBe(2);
    const g = await headerOf(cw.tanya, cw.navy);
    expect(g.me).toEqual({ place: "family", tag: null });
    expect(g.can).toMatchObject({ post: true, moderate: false, mute: true });
  });
});

describe("[FR-006, FR-007, quickstart 3] send, normalize, replay", () => {
  it("201 with the strict ChatPost; blank lines at both ends are gone; the same body again is 200 replayed with still one post", async () => {
    const body = sendBody(`\n\n${FIRST_TEXT}\n\n`);
    const res = await cw.luis.post(`/v1/chat/rooms/${cw.navy}/posts`, body);
    const out = parsed(res, 201, ChatPostResponse);
    expect(out.replayed).toBe(false);
    first = out.post;
    expect(first.text).toBe(FIRST_TEXT);
    const again = await cw.luis.post(`/v1/chat/rooms/${cw.navy}/posts`, body);
    const out2 = parsed(again, 200, ChatPostResponse);
    expect(out2.replayed).toBe(true);
    expect(out2.post.id).toBe(first.id);
    const all = await latestPosts(cw.luis, cw.navy);
    expect(all.filter((p) => p.id === body.postId)).toHaveLength(1);
    expect(all).toHaveLength(1);
  });

  it("the post has exactly ChatPost's keys, the head coach's tag, edit allowed for about 15 more minutes, team staff place", async () => {
    const page = parsed(await posts(cw.luis, cw.navy), 200, ChatPostsPage);
    const p = page.posts[0] as ChatPost;
    expect(Object.keys(p).sort()).toEqual(POST_KEYS);
    expect(p.sender).toMatchObject({
      adultId: cw.luis.userId,
      name: fullName(cw.luis),
      place: "team_staff",
      tag: "Head coach",
    });
    expect(p.can).toMatchObject({ edit: true, remove: true, report: false, react: true });
    expect(p.removed).toBe(false);
    expect(p.edited).toBe(false);
    expect(p.version).toBe(1);
    expect(p.reportedByMe).toBe(false);
    expect(p.localTime).toMatch(/^\d{2}:\d{2}$/);
    // FR-008: 15 minutes by the server clock. Arithmetic: editableUntil - now is 15 min, give or take two for a slow run.
    const ahead = (Date.parse(p.editableUntil as string) - Date.now()) / 60_000;
    expect(ahead).toBeGreaterThan(13);
    expect(ahead).toBeLessThanOrEqual(15.1);
  });

  it("[R22] the rule: drop leading and trailing blank or whitespace-only lines, keep inner blank lines and the first line's own indent", async () => {
    const { post } = await sendOk(cw.luis, cw.navy, " \n\n  indented\n\nlast line\n \n\t\n");
    expect(post.text).toBe("  indented\n\nlast line");
  });

  it("[FR-006] 1,000 characters are fine, counted as code points (1,000 emoji is 2,000 UTF-16 units); 1,001 is 422 text: too_long", async () => {
    const ok = await send(cw.luis, cw.navy, "😀".repeat(1000));
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);
    const long = await send(cw.luis, cw.navy, "😀".repeat(1001));
    expectRefused(long, 422, "validation_failed");
    expect(errorOf(long).fields).toEqual({ text: "too_long" });
  });

  it("an empty or whitespace-only text is 422 text: required, and nothing is posted", async () => {
    const before = (await latestPosts(cw.luis, cw.navy)).length;
    for (const text of ["", "   ", "\n \n\t\n"]) {
      const res = await send(cw.luis, cw.navy, text);
      expectRefused(res, 422, "validation_failed");
      expect(errorOf(res).fields).toEqual({ text: "required" });
    }
    expect((await latestPosts(cw.luis, cw.navy)).length).toBe(before);
  });

  it("[research R20] a postId already used by someone else (or in another room) is 422 postId: taken, not a replay", async () => {
    const { postId } = await sendOk(cw.luis, cw.navy, "mine");
    const stolen = await cw.kendra.post(
      `/v1/chat/rooms/${cw.navy}/posts`,
      sendBody("not mine", { postId }),
    );
    expectRefused(stolen, 422, "validation_failed");
    expect(errorOf(stolen).fields).toEqual({ postId: "taken" });
    const elsewhere = await cw.ray.post(
      `/v1/chat/rooms/${cw.gold}/posts`,
      sendBody("other room", { postId }),
    );
    expect(errorOf(elsewhere).fields).toEqual({ postId: "taken" });
  });

  it("a malformed body is 422 (no postId), never a 500; a stranger sending is 404 with a control", async () => {
    const bad = await cw.luis.post(`/v1/chat/rooms/${cw.navy}/posts`, { text: "x" });
    expect(bad.status).toBe(422);
    expectHidden(
      await send(cw.gail, cw.navy, "let me in"),
      await cw.luis.get(`/v1/chat/rooms/${cw.navy}/posts`, { query: { anchor: "latest" } }),
    );
  });
});

describe("[US1-1..US1-3, FR-015, quickstart 4] a guardian's first look, and the read point", () => {
  it("one unread: the badge, the list row (preview, sender, count), the header's first unread, and the unread anchor start at the post", async () => {
    // Tanya joined before any post, so everything luis posted counts: 1 (first) + 1 (indent) + 1 (emoji) + 1 (mine) = 4
    // (the three rejected sends add nothing). The earlier posts are by luis; none is tanya's.
    const b = await badgeOf(cw.tanya);
    expect(b).toEqual({ showTab: true, unread: 4, mention: false });
    const row = await navyRow(cw.tanya);
    expect(row?.unread).toBe(4);
    expect(row?.lastPost).toMatchObject({ senderName: "Luis Ortega", removed: false });
    const h = await headerOf(cw.tanya, cw.navy);
    expect(h.firstUnread).toBe(first.cursor);
    const page = parsed(await posts(cw.tanya, cw.navy, { anchor: "unread" }), 200, ChatPostsPage);
    expect(page.posts[0]?.id).toBe(first.id);
  });

  it("reading through the newest post: 204, the badge and the row go to 0 and the header has no first unread", async () => {
    const all = await latestPosts(cw.tanya, cw.navy);
    const newest = all[all.length - 1] as ChatPost;
    const res = await markRead(cw.tanya, cw.navy, newest.cursor);
    expect(res.status, JSON.stringify(res.body)).toBe(204);
    expect(await badgeOf(cw.tanya)).toEqual({ showTab: true, unread: 0, mention: false });
    expect((await navyRow(cw.tanya))?.unread).toBe(0);
    expect((await headerOf(cw.tanya, cw.navy)).firstUnread).toBeNull();
    // a read point only grows: reading an older post later changes nothing
    expect((await markRead(cw.tanya, cw.navy, first.cursor)).status).toBe(204);
    expect((await badgeOf(cw.tanya)).unread).toBe(0);
  });

  it("[through:invalid] a read mark with a cursor from another room is 422, not a 404 that would reveal the post", async () => {
    const g = await sendOk(cw.ray, cw.gold, "gold post");
    const res = await markRead(cw.tanya, cw.navy, g.post.cursor);
    expectRefused(res, 422, "validation_failed");
    expect(errorOf(res).fields).toEqual({ through: "invalid" });
  });
});

describe("[FR-007, research R11, R25] pages and cursors", () => {
  const texts = ["p1", "p2", "p3", "p4", "p5", "p6"];
  let ids: string[] = [];
  beforeAll(async () => {
    ids = [];
    for (const t of texts) ids.push((await sendOk(cw.kendra, cw.navy, t)).postId);
  }, 60_000);

  it("the latest page, oldest first, with an older cursor and no newer cursor; every post parses with the strict ChatPost", async () => {
    const page = parsed(
      await posts(cw.luis, cw.navy, { anchor: "latest", limit: 2 }),
      200,
      ChatPostsPage,
    );
    expect(page.posts.map((p) => p.text)).toEqual(["p5", "p6"]);
    expect(page.olderCursor).not.toBeNull();
    expect(page.newerCursor).toBeNull();
    for (const p of page.posts) expect(ChatPost.safeParse(p).success).toBe(true);
  });

  it("before / after page through without a gap or a repeat; after the oldest post the older cursor is null", async () => {
    const latest = parsed(
      await posts(cw.luis, cw.navy, { anchor: "latest", limit: 2 }),
      200,
      ChatPostsPage,
    );
    const older = parsed(
      await posts(cw.luis, cw.navy, { before: latest.olderCursor as string, limit: 2 }),
      200,
      ChatPostsPage,
    );
    expect(older.posts.map((p) => p.text)).toEqual(["p3", "p4"]);
    expect(older.newerCursor).not.toBeNull();
    const newer = parsed(
      await posts(cw.luis, cw.navy, { after: older.newerCursor as string, limit: 50 }),
      200,
      ChatPostsPage,
    );
    expect(newer.posts.map((p) => p.text)).toEqual(["p5", "p6"]);
    expect(newer.newerCursor).toBeNull();
    const everything = await latestPosts(cw.luis, cw.navy, 100);
    expect(everything[0]?.id).toBe(first.id);
    const top = parsed(
      await posts(cw.luis, cw.navy, { before: everything[1]?.cursor as string, limit: 100 }),
      200,
      ChatPostsPage,
    );
    expect(top.posts.map((p) => p.id)).toEqual([first.id]);
    expect(top.olderCursor).toBeNull();
  });

  it("around a post: the post is in the page, with the posts before and after it; around a post of another room is 422 around: invalid", async () => {
    const page = parsed(
      await posts(cw.luis, cw.navy, { around: ids[2] as string }),
      200,
      ChatPostsPage,
    );
    const seen = page.posts.map((p) => p.id);
    expect(seen).toContain(ids[2]);
    expect(seen.indexOf(ids[1] as string)).toBe(seen.indexOf(ids[2] as string) - 1);
    expect(seen.indexOf(ids[3] as string)).toBe(seen.indexOf(ids[2] as string) + 1);
    const gold = await sendOk(cw.ray, cw.gold, "in gold");
    const res = await posts(cw.luis, cw.navy, { around: gold.postId });
    expectRefused(res, 422, "validation_failed");
    expect(errorOf(res).fields).toEqual({ around: "invalid" });
  });

  it("changesCursor: /changes since it is empty; after an edit it holds exactly that post, replaced by id", async () => {
    const page = parsed(
      await posts(cw.luis, cw.navy, { anchor: "latest", limit: 2 }),
      200,
      ChatPostsPage,
    );
    const quiet = await cw.luis.get(`/v1/chat/rooms/${cw.navy}/changes`, {
      query: { since: page.changesCursor, viewer: crypto.randomUUID() },
    });
    expect(quiet.status, JSON.stringify(quiet.body)).toBe(200);
    expect((quiet.body as { posts: unknown[]; more: boolean }).posts).toEqual([]);
    expect((quiet.body as { more: boolean }).more).toBe(false);
    const edited = await cw.kendra.patch(`/v1/chat/posts/${ids[5]}`, {
      expectedVersion: 1,
      text: "p6 edited",
      mentionAdultIds: [],
    });
    expect(edited.status, JSON.stringify(edited.body)).toBe(200);
    const after = await cw.luis.get(`/v1/chat/rooms/${cw.navy}/changes`, {
      query: { since: page.changesCursor, viewer: crypto.randomUUID() },
    });
    const body = after.body as { posts: ChatPost[]; next: string };
    expect(body.posts.map((p) => [p.id, p.text, p.edited])).toEqual([[ids[5], "p6 edited", true]]);
    expect(typeof body.next).toBe("string");
  });

  it("[422 cursor] a cursor that is the wrong shape, the wrong kind (a changes cursor as before) or not a cursor at all is 422 fields.cursor: invalid_cursor", async () => {
    for (const bad of [
      "AAAAAAAA",
      cursorOf("r", "5"),
      Buffer.from('{"v":1,"s":"1e3"}').toString("base64url"),
    ]) {
      const res = await posts(cw.luis, cw.navy, { before: bad });
      expectRefused(res, 422, "validation_failed");
      expect(errorOf(res).fields?.cursor, bad).toBe("invalid_cursor");
    }
    const wrongKind = await cw.luis.get(`/v1/chat/rooms/${cw.navy}/changes`, {
      query: { since: cursorOf("s", "5"), viewer: crypto.randomUUID() },
    });
    expectRefused(wrongKind, 422, "validation_failed");
    expect(errorOf(wrongKind).fields?.cursor).toBe("invalid_cursor");
  });

  it("[ChatPostsQuery] more than one of before, after, around, anchor is 422; a cursor with digits beyond a JS number still works (never through a Number)", async () => {
    const both = await posts(cw.luis, cw.navy, { anchor: "latest", around: ids[0] as string });
    expect(both.status).toBe(422);
    const huge = await posts(cw.luis, cw.navy, { before: cursorOf("s", "9007199254740993999") });
    expect(huge.status, JSON.stringify(huge.body)).toBe(200);
    expect((huge.body as { posts: unknown[] }).posts.length).toBeGreaterThan(0);
  });
});

describe("[US1-1, SC-004 area] the badge cap", () => {
  it("101 unread posts in one room: the badge and the row say 100, which the app shows as 99+", async () => {
    // gail is on Gold only; ray posts 101 times after gail joined, so all 101 count: min(100, 101) = 100 (ChatBadge.unread, CHAT_UNREAD_CAP)
    for (let i = 0; i < 101; i++) await sendOk(cw.ray, cw.gold, `gold ${i}`);
    const b = await badgeOf(cw.gail);
    expect(b.unread).toBe(CHAT_UNREAD_CAP);
    const row = (await roomsOf(cw.gail)).active.find((r) => r.teamId === cw.gold);
    expect(row?.unread).toBe(CHAT_UNREAD_CAP);
  }, 120_000);
});

describe("[US1-2, FR-001] the list: most recent first, archived apart", () => {
  it("an adult in two rooms sees the one with the newer post first, each with its last post", async () => {
    // ida is head coach of 6th Navy (a member there) and an admin; she also posts in Gold as an admin, so the list has two rooms
    const six = await sendOk(cw.ida, cw.sixth, "six first");
    await sendOk(cw.ida, cw.gold, "gold second");
    const r = await roomsOf(cw.ida);
    expect(r.active.map((x) => x.teamId)).toEqual([cw.gold, cw.sixth]);
    expect(r.active[1]?.lastPost?.senderName).toBe(fullName(cw.ida));
    expect(r.active[1]?.lastPost?.preview).toBe("six first");
    await sendOk(cw.ida, cw.sixth, "six third");
    expect((await roomsOf(cw.ida)).active.map((x) => x.teamId)).toEqual([cw.sixth, cw.gold]);
    expect(six.post.sender.place).toBe("team_staff");
  });

  it("the preview is the first line, at most 80 characters", async () => {
    await sendOk(cw.kendra, cw.navy, `${"x".repeat(100)}\nsecond line`);
    const row = await navyRow(cw.luis);
    expect(row?.lastPost?.preview).toBe("x".repeat(80));
  });
});

describe("[US1-10, FR-018] Mute", () => {
  it("a muted room leaves the badge but not the list, except a post that mentions the member, which counts (US1-10)", async () => {
    const all = await latestPosts(cw.rob, cw.navy);
    expect((await markRead(cw.rob, cw.navy, (all[all.length - 1] as ChatPost).cursor)).status).toBe(
      204,
    );
    expect((await mute(cw.rob, cw.navy, true)).status).toBe(204);
    expect((await headerOf(cw.rob, cw.navy)).muted).toBe(true);
    await sendOk(cw.luis, cw.navy, "plain news");
    // A: not a mention: the badge stays 0, the row shows 1 and says muted
    expect(await badgeOf(cw.rob)).toEqual({ showTab: true, unread: 0, mention: false });
    const row = await navyRow(cw.rob);
    expect(row).toMatchObject({ muted: true, unread: 1, mention: false });
    // B: mentions rob: the badge counts that one post (1, not 2), the row counts both (2) and carries the mention
    await sendOk(cw.luis, cw.navy, `@${fullName(cw.rob)} can you bring cones?`, {
      mentionAdultIds: [cw.rob.userId],
    });
    expect(await badgeOf(cw.rob)).toEqual({ showTab: true, unread: 1, mention: true });
    expect(await navyRow(cw.rob)).toMatchObject({ muted: true, unread: 2, mention: true });
    expect((await mute(cw.rob, cw.navy, false)).status).toBe(204);
    expect((await headerOf(cw.rob, cw.navy)).muted).toBe(false);
  });

  it("a stranger cannot mute a room; a muted state is the caller's own (tanya is not muted by rob)", async () => {
    expectHidden(
      await mute(cw.gail, cw.navy, true),
      await cw.luis.get(`/v1/chat/rooms/${cw.navy}/posts`, { query: { anchor: "latest" } }),
    );
    expect((await headerOf(cw.tanya, cw.navy)).muted).toBe(false);
  });
});

describe("[US3-1, FR-003, FR-024, FR-026] people", () => {
  it("coaches head first then by name with their tags; families by name; no admin until one posts, then they are listed with their tag", async () => {
    const p0 = parsed(await people(cw.luis, cw.navy), 200, ChatPeople);
    expect(p0.coaches.map((x) => [x.name, x.tag, x.place])).toEqual([
      ["Luis Ortega", "Head coach", "team_staff"],
      ["Kendra Price", "Coach", "team_staff"],
    ]);
    expect(p0.admins).toEqual([]);
    // names ascending: "Rob Brooks" < "Tanya Brooks"
    expect(p0.families.map((x) => [x.name, x.place, x.tag])).toEqual([
      ["Rob Brooks", "family", null],
      ["Tanya Brooks", "family", null],
    ]);
    await sendOk(cw.hal, cw.navy, "Admin note for the team");
    const p1 = parsed(await people(cw.luis, cw.navy), 200, ChatPeople);
    expect(p1.admins.map((x) => [x.name, x.place])).toEqual([[fullName(cw.hal), "org_moderator"]]);
    expect(typeof p1.admins[0]?.tag).toBe("string");
    // the admin who posted is now in the room list, under Navy, with the post as the last one
    const r = await roomsOf(cw.hal);
    expect(r.active.map((x) => x.teamId)).toContain(cw.navy);
    expect((await headerOf(cw.hal, cw.navy)).adminPosted).toBe(true);
  });

  it("an admin who is also a member of another team is a member there, not a listed admin; the people read of another team is 404 for a stranger", async () => {
    // ida coaches 6th Navy: in Navy she is only an admin who has not posted, so she is not listed
    const p = parsed(await people(cw.luis, cw.navy), 200, ChatPeople);
    expect(p.admins.map((a) => a.adultId)).not.toContain(cw.ida.userId);
    expectHidden(await people(cw.gail, cw.navy), await people(cw.luis, cw.navy));
  });
});

describe("[US4-2] reading as a non-member admin", () => {
  it("marking read is the admin's own state; a stranger's header is 404 with a control", async () => {
    const all = await latestPosts(cw.marcus, cw.navy);
    expect(all.length).toBeGreaterThan(1);
    expect(
      (await markRead(cw.marcus, cw.navy, (all[all.length - 1] as ChatPost).cursor)).status,
    ).toBe(204);
    // marcus has not posted: no unread at all (the floor is the room's newest post), and nothing in his list
    expect((await headerOf(cw.marcus, cw.navy)).firstUnread).toBeNull();
    expect((await roomsOf(cw.marcus)).active).toEqual([]);
    expectHidden(await header(cw.gail, cw.navy), await people(cw.luis, cw.navy));
  });
});
