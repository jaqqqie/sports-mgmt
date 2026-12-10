// areas: chat
/**
 * [US2-1..US2-6, FR-008..FR-012, FR-010, SC-005, quickstart steps 4 and 8] What a member does with a post: quote it, react, edit it, remove it.
 * Contracts: contracts/api.md "Room and posts" (commands and their answers), data-model §3.4 (check order) and §4 (audit: one entry per edit and
 * removal, never a text).
 */
import { randomUUID } from "node:crypto";
import { ChatChanges, ChatPost, ChatPostResponse, ChatReactors } from "@sm/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  type ChatWorld,
  changes,
  chatAudit,
  chatWorld,
  edit,
  errorOf,
  expectHidden,
  expectRefused,
  latestPosts,
  posts,
  react,
  reactors,
  remove,
  send,
  sendOk,
  setPostCreatedAt,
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
beforeAll(async () => {
  cw = await chatWorld(w, "cp");
}, 300_000);

const parsePost = (res: Parameters<typeof parsed>[0], status = 200): ChatPost =>
  parsed(res, status, ChatPostResponse).post;
const one = async (viewer: Actor, id: string): Promise<ChatPost> => {
  const p = (await latestPosts(viewer, cw.navy)).find((x) => x.id === id);
  expect(p, `post ${id} is visible`).toBeDefined();
  return p as ChatPost;
};
const control = (a: Actor = cw.luis) => posts(a, cw.navy, { anchor: "latest" });

describe("[US2-2, FR-009] quoting", () => {
  it("a reply carries the quoted post's sender and CURRENT text; an edit of the quoted post shows in the quote", async () => {
    const orig = await sendOk(cw.luis, cw.navy, "Bring water bottles");
    const reply = await sendOk(cw.tanya, cw.navy, "Will do", { quotePostId: orig.postId });
    expect(reply.post.quote).toEqual({
      postId: orig.postId,
      cursor: orig.post.cursor,
      senderName: "Luis Ortega",
      text: "Bring water bottles",
      removed: false,
    });
    expect(
      parsePost(await edit(cw.luis, orig.postId, 1, "Bring water bottles and snacks")),
    ).toMatchObject({
      version: 2,
    });
    expect((await one(cw.tanya, reply.postId)).quote?.text).toBe("Bring water bottles and snacks");
  });

  it("a quoted post that is later removed shows as removed with no text (the app says 'Message removed'); quoting a removed post is 409 chat_post_removed", async () => {
    const orig = await sendOk(cw.kendra, cw.navy, "Secret handshake is a fist bump");
    const reply = await sendOk(cw.rob, cw.navy, "ha", { quotePostId: orig.postId });
    expect((await remove(cw.kendra, orig.postId)).status).toBe(200);
    const q = (await one(cw.rob, reply.postId)).quote;
    expect(q).toMatchObject({ postId: orig.postId, text: null, removed: true });
    expect(JSON.stringify(await one(cw.rob, reply.postId))).not.toContain("fist bump");
    const late = await send(cw.tanya, cw.navy, "me too", { quotePostId: orig.postId });
    expectRefused(late, 409, "chat_post_removed");
  });

  it("[quotePostId:invalid] a quote of a post in another room, or of an id nobody has, is the same 422, and reveals nothing about the other room's post", async () => {
    const gold = await sendOk(cw.ray, cw.gold, "Gold-only plan");
    const other = await send(cw.tanya, cw.navy, "hm", { quotePostId: gold.postId });
    expectRefused(other, 422, "validation_failed");
    expect(errorOf(other).fields).toEqual({ quotePostId: "invalid" });
    const missing = await send(cw.tanya, cw.navy, "hm", { quotePostId: crypto.randomUUID() });
    expect(errorOf(missing)).toEqual(errorOf(other));
    expect(JSON.stringify(other.body)).not.toContain("Gold-only");
  });
});

describe("[US2-3, FR-012] reactions", () => {
  it("PUT is a set: a second PUT changes nothing; each member's own is `mine`; the count adds up; DELETE takes only the caller's", async () => {
    const p = await sendOk(cw.luis, cw.navy, "Great game everyone");
    const a = parsePost(await react(cw.tanya, p.postId, "thumbs_up"));
    expect(a.reactions).toEqual([{ emoji: "thumbs_up", count: 1, mine: true }]);
    const again = parsePost(await react(cw.tanya, p.postId, "thumbs_up"));
    expect(again.reactions).toEqual([{ emoji: "thumbs_up", count: 1, mine: true }]);
    const b = parsePost(await react(cw.rob, p.postId, "thumbs_up"));
    expect(b.reactions).toEqual([{ emoji: "thumbs_up", count: 2, mine: true }]);
    parsePost(await react(cw.kendra, p.postId, "heart"));
    // the sender's own view: counts, none of them mine; display order is the enum's (thumbs_up before heart)
    const seen = await one(cw.luis, p.postId);
    expect(seen.reactions).toEqual([
      { emoji: "thumbs_up", count: 2, mine: false },
      { emoji: "heart", count: 1, mine: false },
    ]);
    const gone = parsePost(await react(cw.tanya, p.postId, "thumbs_up", false));
    // tanya took hers back (rob's thumbs-up and kendra's heart remain), so from her side none is hers
    expect(gone.reactions).toEqual([
      { emoji: "thumbs_up", count: 1, mine: false },
      { emoji: "heart", count: 1, mine: false },
    ]);
    // deleting one that is not there is not an error and changes nothing
    parsePost(await react(cw.tanya, p.postId, "thumbs_up", false));
    expect(
      (await one(cw.luis, p.postId)).reactions.find((r) => r.emoji === "thumbs_up")?.count,
    ).toBe(1);
  });

  it("who reacted: by emoji in display order, people in the order they reacted, with place and tag", async () => {
    const p = await sendOk(cw.luis, cw.navy, "Pizza after the game");
    await react(cw.tanya, p.postId, "heart");
    await react(cw.kendra, p.postId, "thumbs_up");
    await react(cw.rob, p.postId, "heart");
    const out = parsed(await reactors(cw.luis, p.postId), 200, ChatReactors);
    expect(out.emojis.map((e) => e.emoji)).toEqual(["thumbs_up", "heart"]);
    expect(out.emojis[0]?.people).toEqual([
      { adultId: cw.kendra.userId, name: "Kendra Price", place: "team_staff", tag: "Coach" },
    ]);
    expect(out.emojis[1]?.people.map((x) => [x.name, x.place, x.tag])).toEqual([
      ["Tanya Brooks", "family", null],
      ["Rob Brooks", "family", null],
    ]);
  });

  it("a reaction on a removed post is 409 chat_post_removed; a stranger's reaction and reactor list are 404 with a control; a removal clears the reactions", async () => {
    const p = await sendOk(cw.luis, cw.navy, "Weather call at 4");
    await react(cw.tanya, p.postId, "pray");
    expectHidden(await react(cw.gail, p.postId, "pray"), await control());
    expectHidden(await reactors(cw.gail, p.postId), await control());
    expect(parsePost(await remove(cw.luis, p.postId)).reactions).toEqual([]);
    expectRefused(await react(cw.rob, p.postId, "pray"), 409, "chat_post_removed");
  });
});

describe("[US2-4, FR-008, SC-005] edit", () => {
  it("within 15 minutes: version 2, edited; the response is the post; an unchanged text writes nothing", async () => {
    const p = await sendOk(cw.tanya, cw.navy, "See you at 5");
    const e = parsePost(await edit(cw.tanya, p.postId, 1, "See you at 5:30"));
    expect(e).toMatchObject({ version: 2, edited: true, text: "See you at 5:30" });
    expect(await edit(cw.tanya, p.postId, 2, "See you at 5:30")).toMatchObject({ status: 200 });
    expect((await one(cw.tanya, p.postId)).version).toBe(2);
  });

  it("a stale version is 409 edit_conflict with conflict.changedBy null (only the sender edits) and changedAt null (no invented time, T115)", async () => {
    const p = await sendOk(cw.tanya, cw.navy, "Gate code is 1234");
    await edit(cw.tanya, p.postId, 1, "Gate code is 4321");
    const stale = await edit(cw.tanya, p.postId, 1, "Gate code is 0000");
    expectRefused(stale, 409, "edit_conflict");
    expect(errorOf(stale).conflict?.changedBy).toBeNull();
    expect(errorOf(stale).conflict?.changedAt).toBeNull();
    expect((await one(cw.tanya, p.postId)).text).toBe("Gate code is 4321");
  });

  it("after 15 minutes: 409 chat_edit_window_closed, by the server's clock, and the text stays", async () => {
    const p = await sendOk(cw.tanya, cw.navy, "Late edit target");
    await setPostCreatedAt(w, p.postId, 16);
    const res = await edit(cw.tanya, p.postId, 1, "too late");
    expectRefused(res, 409, "chat_edit_window_closed");
    const seen = await one(cw.tanya, p.postId);
    expect(seen.text).toBe("Late edit target");
    expect(seen.editableUntil).toBeNull();
    expect(seen.can.edit).toBe(false);
    // and just inside the window it is still allowed (14 minutes ago)
    const q = await sendOk(cw.tanya, cw.navy, "Inside the window");
    await setPostCreatedAt(w, q.postId, 14);
    expect((await edit(cw.tanya, q.postId, 1, "Still fine")).status).toBe(200);
  });

  it("[US2-6] another adult's post is not theirs to edit: 404, with a control (even the head coach and an admin)", async () => {
    const p = await sendOk(cw.tanya, cw.navy, "Mine alone");
    for (const other of [cw.kendra, cw.luis, cw.hal, cw.rob]) {
      expectHidden(await edit(other, p.postId, 1, "hijack"), await control());
    }
    expect((await one(cw.tanya, p.postId)).text).toBe("Mine alone");
  });

  it("[FR-010, SC-005] one audit entry per edit, none for a send or an unchanged edit, and no text in any entry", async () => {
    const p = await sendOk(cw.tanya, cw.navy, "Audit me: secret-marker-aaa");
    // `before` is read immediately before the action under test
    const before = (await chatAudit(w, cw.navy)).length;
    // a send wrote no entry (FR-010): the log holds no entry for this post yet
    expect(JSON.stringify(await chatAudit(w, cw.navy))).not.toContain(p.postId);
    expect((await edit(cw.tanya, p.postId, 1, "Audit me: secret-marker-bbb")).status).toBe(200);
    const rows = await chatAudit(w, cw.navy);
    expect(rows.length).toBe(before + 1);
    const last = rows[rows.length - 1];
    expect(last?.action).toBe("chat_post.edited");
    expect(last?.actor_adult_id).toBe(cw.tanya.userId);
    expect(JSON.stringify(rows)).not.toContain("secret-marker");
    const noop = rows.length;
    await edit(cw.tanya, p.postId, 2, "Audit me: secret-marker-bbb");
    expect((await chatAudit(w, cw.navy)).length).toBe(noop);
  });
});

describe("[US2-5, US2-6, FR-009, FR-010, SC-005] remove", () => {
  it("own post: removed, no text, no reactions, still in the room as 'removed'; removing again is a 200 no-op that writes no second entry", async () => {
    const p = await sendOk(cw.tanya, cw.navy, "Oops wrong chat: private-marker-1");
    await react(cw.rob, p.postId, "laugh");
    const before = (await chatAudit(w, cw.navy)).length;
    const out = parsePost(await remove(cw.tanya, p.postId));
    expect(out).toMatchObject({ removed: true, text: null, reactions: [] });
    expect(out.can).toMatchObject({ edit: false, remove: false, react: false });
    const rows = await chatAudit(w, cw.navy);
    expect(rows.length).toBe(before + 1);
    expect(rows[rows.length - 1]?.action).toBe("chat_post.removed");
    expect(JSON.stringify(rows)).not.toContain("private-marker");
    const again = await remove(cw.tanya, p.postId);
    expect(again.status).toBe(200);
    expect((await chatAudit(w, cw.navy)).length).toBe(before + 1);
    expect(JSON.stringify(await posts(cw.rob, cw.navy, { anchor: "latest" }))).not.toContain(
      "private-marker",
    );
  });

  it("the head coach removes anyone's post; an admin removes anyone's post; both audited with who", async () => {
    const a = await sendOk(cw.tanya, cw.navy, "head coach will remove this");
    const b = await sendOk(cw.rob, cw.navy, "an admin will remove this");
    const before = (await chatAudit(w, cw.navy)).length;
    expect(parsePost(await remove(cw.luis, a.postId)).removed).toBe(true);
    expect(parsePost(await remove(cw.hal, b.postId)).removed).toBe(true);
    const rows = (await chatAudit(w, cw.navy)).slice(before);
    expect(rows.map((r) => r.action)).toEqual(["chat_post.removed", "chat_post.removed"]);
    expect(rows.map((r) => r.actor_adult_id)).toEqual([cw.luis.userId, cw.hal.userId]);
    expect(rows.map((r) => r.after?.byModerator)).toEqual([true, true]);
  });

  it("[US2-6] the assistant coach and another guardian cannot remove someone else's post: 404, with a control; the post stays", async () => {
    const p = await sendOk(cw.tanya, cw.navy, "kendra cannot remove this");
    expectHidden(await remove(cw.kendra, p.postId), await control());
    expectHidden(await remove(cw.rob, p.postId), await control());
    expectHidden(await remove(cw.gail, p.postId), await control());
    expect((await one(cw.luis, p.postId)).removed).toBe(false);
  });

  it("an assistant removes their own post (any member may), and the post list shows removed posts with text null", async () => {
    const p = await sendOk(cw.kendra, cw.navy, "kendra's own");
    expect(parsePost(await remove(cw.kendra, p.postId)).removed).toBe(true);
    const seen = await one(cw.luis, p.postId);
    expect(seen).toMatchObject({ removed: true, text: null, reactions: [] });
    expect(ChatPost.safeParse(seen).success).toBe(true);
  });
});

describe("[T102] an admin who is also a member", () => {
  it("posts with the member tag (not 'Admin') and keeps remove-any in that room", async () => {
    // Ida is an org admin (MFA-checked) and the head coach of 6th Navy.
    const adminPost = await sendOk(cw.hal, cw.sixth, "Admin note in 6th Navy");
    const mine = await sendOk(cw.ida, cw.sixth, "Head coach Ida here");
    expect(mine.post.sender).toMatchObject({ place: "team_staff", tag: "Head coach" });
    const seen = (await latestPosts(cw.ida, cw.sixth)).find((x) => x.id === adminPost.postId);
    expect(seen?.can.remove, "an admin who is a member can remove anyone's post").toBe(true);
    expect(parsePost(await remove(cw.ida, adminPost.postId)).removed).toBe(true);
  });
});

describe("[T116] mentions over the limit", () => {
  it("21 mentions is 422 validation_failed with fields.mentions = too_many (send and edit); never the body's own field name", async () => {
    const ids = Array.from({ length: 21 }, () => randomUUID());
    const res = await send(cw.luis, cw.navy, "Hello everyone", { mentionAdultIds: ids });
    expectRefused(res, 422, "validation_failed");
    expect(errorOf(res).fields).toEqual({ mentions: "too_many" });
    const p = await sendOk(cw.luis, cw.navy, "Editable");
    const ed = await edit(cw.luis, p.postId, 1, "Editable again", ids);
    expectRefused(ed, 422, "validation_failed");
    expect(errorOf(ed).fields).toEqual({ mentions: "too_many" });
  });
});

describe("[T112] /changes orders posts by seq", () => {
  it("an edited older post comes after the newer ones by rev but before them in the answer", async () => {
    const a = await sendOk(cw.luis, cw.navy, "order A");
    const b = await sendOk(cw.luis, cw.navy, "order B");
    const c = await sendOk(cw.luis, cw.navy, "order C");
    const page = await posts(cw.luis, cw.navy, { anchor: "latest" });
    const since = (page.body as { changesCursor: string }).changesCursor;
    await edit(cw.luis, a.postId, 1, "order A edited");
    await edit(cw.luis, c.postId, 1, "order C edited");
    await edit(cw.luis, b.postId, 1, "order B edited");
    const out = parsed(await changes(cw.luis, cw.navy, since), 200, ChatChanges);
    expect(out.posts.map((x) => x.id)).toEqual([a.postId, b.postId, c.postId]);
    // the cursor from the posts page is the room's newest rev: nothing is left after it
    const again = parsed(await changes(cw.luis, cw.navy, out.next), 200, ChatChanges);
    expect(again.posts).toEqual([]);
  });
});
