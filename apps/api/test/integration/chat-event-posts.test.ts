// areas: chat
/**
 * [031 A3, A4, A5, A6] A chat post about one event of the room's own team: sending with `eventId`, the `event` on a post, and
 * `GET /v1/chat/rooms/:teamId/events/:eventId/posts`. Bodies are read raw (the strict `ChatPost` contract gains `event` with the code).
 * Two orgs: Chargers (Navy, Gold) and Wimberley (standalone). Navy's readers are luis, kendra, alice, bob; hal is its org admin.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  errorOf,
  expectHidden,
  expectRefused,
  type IsolationWorld,
  isolationWorld,
  remove,
  sendBody,
} from "./_chat-util.js";
import type { Actor, World } from "./_harness.js";
import { NAVY } from "./_roster-util.js";
import { createWorld } from "./setup.js";

let w: World;
beforeAll(async () => {
  let t = Date.now();
  w = await createWorld({ limiterNow: () => (t += 1000) });
});
afterAll(async () => {
  await w.close();
});

let iw: IsolationWorld;
let navy: string;
beforeAll(async () => {
  iw = await isolationWorld(w);
  navy = iw.hal.team[NAVY] as string;
}, 300_000);

type Raw = { id: string; text?: string; event: Record<string, unknown> | null };
const room = (t: string) => `/v1/chat/rooms/${t}`;
const sendAbout = (who: Actor, team: string, text: string, eventId: string | null) =>
  who.post(`${room(team)}/posts`, { ...sendBody(text), ...(eventId === null ? {} : { eventId }) });
const aboutOk = async (who: Actor, team: string, text: string, ev: string) => {
  const res = await sendAbout(who, team, text, ev);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return (res.body as { post: Raw }).post;
};
const eventPosts = (who: Actor, team: string, ev: string, query?: Record<string, number>) =>
  who.get(`${room(team)}/events/${ev}/posts`, query ? { query } : undefined);
const listed = (res: { status: number; body: unknown }) => {
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body as { items: Raw[]; total: number };
};

describe("[A3] sending a post about an event", () => {
  it("stores the event of the room's team and returns it on the post", async () => {
    const post = await aboutOk(
      iw.luis,
      navy,
      "About Saturday: bring water [a3-ok]",
      iw.ev.navyGame,
    );
    expect(post.event).toMatchObject({
      id: iw.ev.navyGame,
      kind: "game",
      cancelled: false,
      ended: false,
    });
    expect(Object.keys(post.event as object).sort()).toEqual([
      "cancel",
      "cancelled",
      "changed",
      "date",
      "ended",
      "endsAt",
      "id",
      "kind",
      "location",
      "startTime",
    ]);
  });

  it("a guardian can tag too", async () => {
    const post = await aboutOk(iw.alice, navy, "Can we carpool? [a3-guardian]", iw.ev.navyPractice);
    expect(post.event?.id).toBe(iw.ev.navyPractice);
  });

  it("an event of another team of the same org, another org's event and an unknown id are all 422 eventId: invalid, and nothing is stored", async () => {
    for (const ev of [
      iw.ev.goldPractice,
      iw.ev.wimPractice,
      iw.ev.mustPractice,
      crypto.randomUUID(),
    ]) {
      const body = { ...sendBody(`never stored [a3-bad-${ev}]`), eventId: ev };
      const res = await iw.luis.post(`${room(navy)}/posts`, body);
      expectRefused(res, 422, "validation_failed");
      expect(errorOf(res).fields).toEqual({ eventId: "invalid" });
      const again = await iw.luis.get(`${room(navy)}/posts`, {
        query: { anchor: "latest", limit: 100 },
      });
      expect(JSON.stringify(again.body)).not.toContain(body.postId);
    }
  });

  it("no eventId is a post about nothing (event null), as before", async () => {
    const res = await sendAbout(iw.luis, navy, "Plain post [a3-plain]", null);
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect((res.body as { post: Raw }).post.event).toBeNull();
  });

  it("a malformed eventId is a validation error, not a server error", async () => {
    const res = await iw.luis.post(`${room(navy)}/posts`, {
      ...sendBody("bad id [a3-malformed]"),
      eventId: "not-a-uuid",
    });
    expect(res.status).toBe(422);
  });
});

describe("[A4] who gets the event details", () => {
  it("guardians, coaches and the org admin read the event on the post", async () => {
    const post = await aboutOk(iw.luis, navy, "Field change [a4-read]", iw.ev.navyPractice);
    for (const who of [iw.alice, iw.bob, iw.kendra, iw.luis, iw.hal.admin]) {
      const page = await who.get(`${room(navy)}/posts`, {
        query: { anchor: "latest", limit: 100 },
      });
      const mine = (page.body as { posts: Raw[] }).posts.find((p) => p.id === post.id);
      expect(mine?.event?.id, JSON.stringify(page.body)).toBe(iw.ev.navyPractice);
    }
  });

  it("a removed post carries no event", async () => {
    const post = await aboutOk(iw.luis, navy, "Oops [a4-removed]", iw.ev.navyPractice);
    expect((await remove(iw.luis, post.id)).status).toBe(200);
    const page = await iw.alice.get(`${room(navy)}/posts`, {
      query: { anchor: "latest", limit: 100 },
    });
    const mine = (page.body as { posts: Raw[] }).posts.find((p) => p.id === post.id);
    expect(mine, "the removed post is still listed (as removed)").toBeDefined();
    expect(mine?.event).toBeNull();
  });
});

describe("[A5] GET /v1/chat/rooms/:teamId/events/:eventId/posts", () => {
  it("returns the latest posts about the event, newest first, with the total, and leaves out removed posts", async () => {
    const ev = iw.ev.navyGame;
    const made: Raw[] = [];
    for (const [who, text] of [
      [iw.luis, "about-ev-1"],
      [iw.alice, "about-ev-2"],
      [iw.kendra, "about-ev-3"],
      [iw.bob, "about-ev-4"],
    ] as const) {
      made.push(await aboutOk(who, navy, `${text} [a5-list]`, ev));
    }
    const gone = await aboutOk(iw.luis, navy, "about-ev-removed [a5-list]", ev);
    expect((await remove(iw.luis, gone.id)).status).toBe(200);
    await aboutOk(iw.luis, navy, "about another event [a5-list]", iw.ev.navyPractice);

    const before = listed(await eventPosts(iw.alice, navy, ev, { limit: 100 })).total;
    const page = listed(await eventPosts(iw.alice, navy, ev));
    expect(page.total).toBe(before);
    expect(page.items.length).toBe(3);
    expect(page.items.map((p) => p.id)).toEqual(
      made
        .slice(-3)
        .reverse()
        .map((p) => p.id),
    );
    expect(page.items.every((p) => p.event?.id === ev)).toBe(true);
    const two = listed(await eventPosts(iw.alice, navy, ev, { limit: 2 }));
    expect(two.items.length).toBe(2);
    expect(two.total).toBe(before);
    const all = listed(await eventPosts(iw.alice, navy, ev, { limit: 100 }));
    expect(all.items.map((p) => p.id)).not.toContain(gone.id);
    expect(all.items.map((p) => p.id)).toEqual(expect.arrayContaining(made.map((p) => p.id)));
  });

  it("an event nobody posted about is 200 with no items and total 0", async () => {
    const page = listed(await eventPosts(iw.alice, navy, crypto.randomUUID()));
    expect(page).toEqual({ items: [], total: 0 });
  });

  it("is 404 for someone who cannot read the room, with the same positive control", async () => {
    await aboutOk(iw.luis, navy, "visible to the room [a5-hidden]", iw.ev.navyGame);
    const control = await eventPosts(iw.alice, navy, iw.ev.navyGame);
    for (const who of [iw.olga, iw.pia, iw.cody, iw.priya, iw.tom, iw.carla]) {
      expectHidden(await eventPosts(who, navy, iw.ev.navyGame), control);
    }
  });

  it("is 404 for another org's admin even when the event belongs to their own org", async () => {
    await aboutOk(iw.luis, navy, "mine [a5-cross]", iw.ev.navyGame);
    const control = await eventPosts(iw.alice, navy, iw.ev.navyGame);
    expectHidden(await eventPosts(iw.pia, navy, iw.ev.wimPractice), control);
  });

  it("another team's event asked through this room returns nothing", async () => {
    await aboutOk(iw.luis, navy, "tagged [a5-wrong-team]", iw.ev.navyGame);
    const page = listed(await eventPosts(iw.luis, navy, iw.ev.goldPractice));
    expect(page).toEqual({ items: [], total: 0 });
  });
});
