// areas: chat, schedules
/**
 * [036 A1, A2, A3] What a chat post says about its event (place, cancellation before or after the post, changed since) and that a cancel, a
 * change and a delete each reach `GET .../changes`, so an open room updates. Bodies are read raw (the strict `ChatPost` gains the keys with
 * the code). Each test adds its own events. Two orgs: Chargers (Navy) and Wimberley; pia and cody are outsiders to Navy's room.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  changes,
  expectHidden,
  type IsolationWorld,
  isolationWorld,
  react,
  remove,
  sendBody,
} from "./_chat-util.js";
import type { Actor, World } from "./_harness.js";
import { NAVY } from "./_roster-util.js";
import {
  addOk,
  adminScope,
  cancelOk,
  changeOk,
  deleteOk,
  practiceBody,
  type Scope,
} from "./_schedule-util.js";
import { shiftIso } from "./_util.js";
import { createWorld } from "./setup.js";

let w: World;
let iw: IsolationWorld;
let navy: string;
let scope: Scope;
beforeAll(async () => {
  let t = Date.now();
  w = await createWorld({ limiterNow: () => (t += 1000) });
  iw = await isolationWorld(w);
  navy = iw.hal.team[NAVY] as string;
  scope = adminScope(iw.hal, navy);
}, 300_000);
afterAll(async () => {
  await w.close();
});

type Raw = { id: string; event: Record<string, unknown> | null };
const room = () => `/v1/chat/rooms/${navy}`;
let day = 20;
const newEvent = async () =>
  (await addOk(iw.hal.admin, scope, practiceBody(shiftIso(iw.hal.startDate, day++)))).out
    .eventIds[0] as string;
const about = async (who: Actor, ev: string, text: string) => {
  const res = await who.post(`${room()}/posts`, { ...sendBody(text), eventId: ev });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return (res.body as { post: Raw }).post;
};
/** Where a reader is up to now. */
const cursor = async (who: Actor) => {
  const res = await who.get(`${room()}/posts`, { query: { anchor: "latest" } });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return (res.body as { changesCursor: string }).changesCursor;
};
const changed = async (who: Actor, since: string) => {
  const res = await changes(who, navy, since);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return (res.body as { posts: Raw[] }).posts;
};
/** The setup of each case: an event, a post about it by the coach, and the guardian's cursor after it. */
const posted = async (text: string) => {
  const ev = await newEvent();
  const post = await about(iw.luis, ev, text);
  return { ev, post, since: await cursor(iw.alice) };
};
/** Another org's adults get nothing from the same read. */
const outsidersGetNothing = async (since: string) => {
  const control = await changes(iw.alice, navy, since);
  for (const who of [iw.pia, iw.cody]) expectHidden(await changes(who, navy, since), control);
};

describe("[036 A1] the event on a post", () => {
  it("carries the place, and no cancellation or change while there is none", async () => {
    const { post } = await posted("Bring water [036-plain]");
    expect(post.event).toMatchObject({
      location: expect.any(String),
      changed: false,
      cancel: null,
    });
  });
});

describe("[036 A3] an open room hears of it", () => {
  it("a cancel: the guardian's changes carry the post with the reason, cancelled after it; a later post says before it", async () => {
    const { ev, post, since } = await posted("See you there [036-cancel]");
    await cancelOk(iw.hal.admin, scope, ev, 1, "other", "Gym floor wet");
    const mine = (await changed(iw.alice, since)).find((p) => p.id === post.id);
    expect(mine?.event).toMatchObject({
      cancelled: true,
      cancel: { reason: "other", reasonText: "Gym floor wet", afterPost: true },
    });
    const later = await about(iw.luis, ev, "Sorry all [036-after-cancel]");
    expect(later.event).toMatchObject({ cancel: { afterPost: false } });
    await outsidersGetNothing(since);
  });

  it("a change: the guardian's changes carry the new place, marked changed; a later post is not", async () => {
    const { ev, post, since } = await posted("See you there [036-change]");
    await changeOk(iw.hal.admin, scope, ev, 1, { location: "Field 9" });
    const mine = (await changed(iw.alice, since)).find((p) => p.id === post.id);
    expect(mine?.event).toMatchObject({ location: "Field 9", changed: true });
    const later = await about(iw.luis, ev, "New field [036-after-change]");
    expect(later.event).toMatchObject({ location: "Field 9", changed: false });
    await outsidersGetNothing(since);
  });

  it("a delete: the guardian's changes carry the post with no event", async () => {
    const { ev, post, since } = await posted("See you there [036-delete]");
    await deleteOk(iw.hal.admin, scope, ev, 1);
    const mine = (await changed(iw.alice, since)).find((p) => p.id === post.id);
    expect(mine, "the post is listed again").toBeDefined();
    expect(mine?.event).toBeNull();
    await outsidersGetNothing(since);
  });
});

/** Reviews of 036: `rev` must be in commit order, and the commands of the two features must not deadlock. */
describe("[036 A3] an event changes while the room is busy", () => {
  it("a room reading along ends with every event as it is, and nothing fails", async () => {
    const made = [];
    for (let i = 0; i < 4; i++) {
      const p = await posted(`Busy ${i}`);
      made.push({ ...p, extra: await about(iw.luis, p.ev, `Busy extra ${i}`) });
    }
    let since = await cursor(iw.alice);
    const seen = new Map<string, Record<string, unknown> | null>();
    const read = async () => {
      const res = await changes(iw.alice, navy, since);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      const body = res.body as { posts: Raw[]; next: string };
      since = body.next;
      for (const p of body.posts) seen.set(p.id, p.event);
    };
    let busy = true;
    const reader = (async () => {
      while (busy) await read();
    })();
    try {
      for (const { ev, post, extra } of made) {
        const results = await Promise.all([
          cancelOk(iw.hal.admin, scope, ev, 1).then(() => ({ status: 200, body: null })),
          iw.alice.post(`${room()}/posts`, { ...sendBody("Tagged"), eventId: ev }),
          iw.luis.post(`${room()}/posts`, sendBody("Plain")),
          iw.hal.admin.post(`${room()}/posts`, sendBody("From the office")),
          remove(iw.hal.admin, extra.id),
          ...["heart", "laugh", "wow"].map((e) => react(iw.alice, post.id, e)),
        ]);
        expect(
          results.filter((r) => r.status >= 300).map((r) => [r.status, r.body]),
          "every command answers",
        ).toEqual([]);
      }
    } finally {
      busy = false;
      await reader;
    }
    await read();
    for (const { post } of made) expect(seen.get(post.id)).toMatchObject({ cancelled: true });
  });

  it("a cancel, a change and a delete each wait for a chat write that holds the room", async () => {
    const acts = {
      cancel: (ev: string) => cancelOk(iw.hal.admin, scope, ev, 1),
      change: (ev: string) => changeOk(iw.hal.admin, scope, ev, 1, { location: "Field 8" }),
      delete: (ev: string) => deleteOk(iw.hal.admin, scope, ev, 1),
    };
    expect(navy).toMatch(/^[0-9a-f-]{36}$/);
    for (const [name, act] of Object.entries(acts)) {
      const { ev } = await posted(`Held ${name}`);
      const order: string[] = [];
      const held = w
        .sql(
          `do $do$ begin
             perform 1 from app.chat_room where team_id = '${navy}' for update;
             perform pg_sleep(1.5);
           end $do$`,
        )
        .then(() => order.push("room released"));
      await new Promise((r) => setTimeout(r, 400));
      await Promise.all([held, act(ev).then(() => order.push(name))]);
      expect(order).toEqual(["room released", name]);
    }
  });
});
