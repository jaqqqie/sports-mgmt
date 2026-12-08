/**
 * [ADR 0018, contracts "Live socket" Behaviour, research R1 R2] `createChatLive` with a fake `sql` and a fake `WSContext`, under fake timers:
 * message validation and 4008, the watch / denied / re-check cycle, 4001 at token expiry and when the session ends, the coalescing of `changed`,
 * the typing throttle (5 per 10 s), `onNotify` parsing (including `resync`), unwatch and close, and `stop()`. Ids and event names only in and out.
 * The real database path (RLS, presence) is `integration/chat-live.test.ts`. Tests-first: `src/live/chat-live.ts` does not exist yet.
 */
import { CHAT_LIVE_CLOSE, ChatLiveServerMessage } from "@sm/contracts";
import type { WSContext } from "hono/ws";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { VerifiedClaims } from "../../src/auth/verify-jwt.js";
import type { Sql } from "../../src/db/pool.js";
import { createChatLive } from "../../src/live/chat-live.js";
import { createLogger } from "../../src/middleware/logging.js";

const TEAM = "3f1c2a4e-5b6d-4e8f-9a0b-1c2d3e4f5a6b";
const OTHER_TEAM = "5b6d3f1c-2a4e-4e8f-9a0b-1c2d3e4f5a6b";
const ADULT_A = "11111111-1111-4111-8111-111111111111";
const ADULT_B = "22222222-2222-4222-8222-222222222222";
const ADULT_C = "33333333-3333-4333-8333-333333333333";
const VIEWER = "44444444-4444-4444-8444-444444444444";
const REVALIDATE = 1_000;
const COALESCE = 250;

// --- fakes ----------------------------------------------------------------------------------------------------------------------------------

interface Call {
  text: string;
  values: unknown[];
}
interface FakeDb {
  sql: Sql;
  calls: Call[];
  /** results of successive `chat_watch` calls; the last one repeats */
  watch: (Array<{ can_read: boolean; can_post: boolean }> | Error)[];
  /** results of successive re-checks (`can_read_chat`); the last one repeats */
  access: (Array<{ live: boolean; can_read: boolean; can_post: boolean }> | Error)[];
  typingResult: boolean;
  /** every transaction fails: the database is down */
  down: boolean;
  watchCalls(): Call[];
  typingCalls(): Call[];
  unwatchCalls(): Call[];
  accessCalls(): Call[];
  /** the typing-stop `pg_notify` calls */
  notifyCalls(): Call[];
}
function fakeDb(): FakeDb {
  const db: FakeDb = {
    calls: [],
    watch: [[{ can_read: true, can_post: true }]],
    access: [[{ live: true, can_read: true, can_post: true }]],
    typingResult: true,
    down: false,
    accessCalls: () => db.calls.filter((c) => c.text.includes("can_read_chat")),
    notifyCalls: () => db.calls.filter((c) => c.text.includes("pg_notify")),
    watchCalls: () => db.calls.filter((c) => c.text.includes("chat_watch")),
    typingCalls: () => db.calls.filter((c) => c.text.includes("chat_typing")),
    unwatchCalls: () => db.calls.filter((c) => c.text.includes("chat_unwatch")),
    sql: undefined as never,
  };
  let watchIndex = 0;
  let accessIndex = 0;
  const tx = (strings: TemplateStringsArray, ...values: unknown[]) => {
    const text = strings.join("?").toLowerCase();
    db.calls.push({ text, values });
    if (text.includes("can_read_chat")) {
      const r = db.access[Math.min(accessIndex++, db.access.length - 1)];
      return r instanceof Error ? Promise.reject(r) : Promise.resolve(r);
    }
    if (text.includes("chat_watch")) {
      const r = db.watch[Math.min(watchIndex++, db.watch.length - 1)];
      return r instanceof Error ? Promise.reject(r) : Promise.resolve(r);
    }
    if (text.includes("chat_typing")) return Promise.resolve([{ chat_typing: db.typingResult }]);
    return Promise.resolve([]);
  };
  db.sql = {
    begin: async (fn: (t: typeof tx) => unknown) => {
      if (db.down) throw new Error("db is down");
      return fn(tx);
    },
  } as unknown as Sql;
  return db;
}
const sessionEnded = () => Object.assign(new Error("no actor"), { code: "SM001" });

function fakeWs() {
  const sent: string[] = [];
  const closes: { code: number | undefined; reason: string | undefined }[] = [];
  const raw = { pings: 0, terminated: 0, pong: (() => {}) as () => void };
  const ws = {
    readyState: 1,
    send: (d: string) => void sent.push(d),
    close: (code?: number, reason?: string) => void closes.push({ code, reason }),
    raw: {
      ping: () => void raw.pings++,
      terminate: () => void raw.terminated++,
      on: (event: string, fn: () => void) => {
        if (event === "pong") raw.pong = fn;
      },
    },
  } as unknown as WSContext;
  return {
    ws,
    raw,
    sent,
    closes,
    msgs: () => sent.map((s) => JSON.parse(s) as Record<string, unknown>),
  };
}
const claims = (sub: string, expInSeconds = 3600): VerifiedClaims => ({
  sub,
  role: "authenticated",
  sessionId: "99999999-9999-4999-8999-999999999999",
  exp: Math.floor(Date.now() / 1000) + expInSeconds,
});

let db: FakeDb;
let logLines: string[];
function make(
  opts: {
    revalidateMs?: number;
    coalesceMs?: number;
    pingMs?: number;
    isListening?: () => boolean;
  } = {},
) {
  const log = createLogger({ write: (l: string) => void logLines.push(l) }, "info");
  return createChatLive({
    sql: db.sql,
    log,
    revalidateMs: opts.revalidateMs ?? REVALIDATE,
    coalesceMs: opts.coalesceMs ?? COALESCE,
    // Far beyond any test's clock, so the existing cases never meet a ping; the ping tests pass their own.
    pingMs: opts.pingMs ?? 10 * 60 * 60 * 1000,
    ...(opts.isListening ? { isListening: opts.isListening } : {}),
    now: () => Date.now(),
  });
}
const settle = () => vi.advanceTimersByTimeAsync(0);
const advance = (ms: number) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2027-09-06T12:00:00Z") });
  db = fakeDb();
  logLines = [];
});
afterEach(() => {
  vi.useRealTimers();
});

async function openWatching(live: ReturnType<typeof make>, adult = ADULT_A, team = TEAM) {
  const f = fakeWs();
  const s = live.open(f.ws, claims(adult), "req-1");
  await s.onMessage(JSON.stringify({ t: "watch", teamId: team, viewerId: VIEWER }));
  await settle();
  return { f, s };
}
const changedOf = (f: ReturnType<typeof fakeWs>) => f.msgs().filter((m) => m.t === "changed");
const typingOf = (f: ReturnType<typeof fakeWs>) => f.msgs().filter((m) => m.t === "typing");

describe("[open] ready, size, close", () => {
  it("sends {t:'ready'} on open; size counts open sessions and falls on close", async () => {
    const live = make();
    const f = fakeWs();
    expect(live.size()).toBe(0);
    const s = live.open(f.ws, claims(ADULT_A), "req-1");
    await settle();
    expect(f.msgs()).toEqual([{ t: "ready" }]);
    expect(live.size()).toBe(1);
    await s.onClose();
    expect(live.size()).toBe(0);
  });
});

describe("[R2, 4008] a message is validated before anything runs", () => {
  const bad: [string, string][] = [
    ["not JSON", "hello"],
    ["an empty string", ""],
    ["a JSON array", "[]"],
    ["an unknown type", JSON.stringify({ t: "subscribe" })],
    ["no type", JSON.stringify({ teamId: TEAM })],
    ["watch without a viewer id", JSON.stringify({ t: "watch", teamId: TEAM })],
    [
      "watch with a team id that is not a uuid",
      JSON.stringify({ t: "watch", teamId: "nope", viewerId: VIEWER }),
    ],
    ["a key the schema does not know (strict)", JSON.stringify({ t: "typing", text: "hello" })],
    [
      "over 1,024 bytes",
      JSON.stringify({ t: "watch", teamId: TEAM, viewerId: VIEWER, pad: "x".repeat(1100) }),
    ],
    [
      "over 1,024 BYTES though under 1,024 characters",
      JSON.stringify({ t: "typing", pad: "é".repeat(600) }),
    ],
  ];
  it.each(bad)("%s closes with 4008 and runs no query", async (_label, raw) => {
    const live = make();
    const f = fakeWs();
    const s = live.open(f.ws, claims(ADULT_A), "req-1");
    await s.onMessage(raw);
    await settle();
    expect(f.closes.map((c) => c.code)).toEqual([CHAT_LIVE_CLOSE.protocol]);
    expect(db.calls.filter((c) => !c.text.includes("set_config"))).toEqual([]);
  });

  it("a valid message just under the limit is fine; unwatch before any watch is fine", async () => {
    const live = make();
    const f = fakeWs();
    const s = live.open(f.ws, claims(ADULT_A), "req-1");
    await s.onMessage(JSON.stringify({ t: "unwatch" }));
    await s.onMessage(JSON.stringify({ t: "watch", teamId: TEAM, viewerId: VIEWER }));
    await settle();
    expect(f.closes).toEqual([]);
    expect(f.msgs().map((m) => m.t)).toEqual(["ready", "watching"]);
  });
});

describe("[watch] watching, denied, session ended", () => {
  it("can_read: watching with canPost from the database, and chat_watch is called with the team and viewer ids", async () => {
    db.watch = [[{ can_read: true, can_post: false }]];
    const live = make();
    const { f } = await openWatching(live);
    expect(f.msgs().at(-1)).toEqual({ t: "watching", teamId: TEAM, canPost: false });
    expect(ChatLiveServerMessage.safeParse(f.msgs().at(-1)).success).toBe(true);
    expect(db.watchCalls()[0]?.values).toEqual(expect.arrayContaining([TEAM, VIEWER]));
  });

  it("not readable: denied, and the session gets nothing afterwards", async () => {
    db.watch = [[{ can_read: false, can_post: false }]];
    const live = make();
    const { f } = await openWatching(live);
    expect(f.msgs().at(-1)).toEqual({ t: "denied", teamId: TEAM });
    live.onNotify(JSON.stringify({ k: "changed", teamId: TEAM }));
    await advance(COALESCE * 4);
    expect(changedOf(f)).toEqual([]);
    expect(f.closes).toEqual([]);
  });

  it("the session has ended (SM001 from the database): the socket closes with 4001", async () => {
    db.watch = [sessionEnded()];
    const live = make();
    const { f } = await openWatching(live);
    expect(f.closes.map((c) => c.code)).toEqual([CHAT_LIVE_CLOSE.reauth]);
  });

  it("a second watch replaces the first: the old room no longer reaches the socket, the new one does", async () => {
    const live = make();
    const { f, s } = await openWatching(live, ADULT_A, TEAM);
    await s.onMessage(JSON.stringify({ t: "watch", teamId: OTHER_TEAM, viewerId: VIEWER }));
    await settle();
    live.onNotify(JSON.stringify({ k: "changed", teamId: TEAM }));
    await advance(COALESCE * 3);
    expect(changedOf(f)).toEqual([]);
    live.onNotify(JSON.stringify({ k: "changed", teamId: OTHER_TEAM }));
    await advance(COALESCE * 3);
    expect(changedOf(f)).toEqual([{ t: "changed", teamId: OTHER_TEAM }]);
  });
});

describe("[re-check] every revalidateMs", () => {
  it("re-checks access for the watched room without a chat_watch (no presence renewal); a no turns into denied and the session is unregistered", async () => {
    db.access = [
      [{ live: true, can_read: true, can_post: true }],
      [{ live: true, can_read: false, can_post: false }],
    ];
    const live = make();
    const { f } = await openWatching(live);
    expect(db.watchCalls()).toHaveLength(1);
    await advance(REVALIDATE + 10);
    expect(db.accessCalls()).toHaveLength(1);
    expect(db.watchCalls(), "the re-check never renews chat_viewer").toHaveLength(1);
    await advance(REVALIDATE + 10);
    expect(db.accessCalls()).toHaveLength(2);
    expect(f.msgs().at(-1)).toEqual({ t: "denied", teamId: TEAM });
    live.onNotify(JSON.stringify({ k: "changed", teamId: TEAM }));
    await advance(COALESCE * 3);
    expect(changedOf(f)).toEqual([]);
    const calls = db.accessCalls().length;
    await advance(REVALIDATE * 3);
    expect(db.accessCalls().length, "an unregistered session is not re-checked").toBe(calls);
    expect(db.watchCalls()).toHaveLength(1);
  });

  it("a yes keeps the session; a gone session closes with 4001", async () => {
    db.access = [
      [{ live: true, can_read: true, can_post: true }],
      [{ live: false, can_read: false, can_post: false }],
    ];
    const live = make();
    const { f } = await openWatching(live);
    await advance(REVALIDATE + 10);
    expect(f.closes).toEqual([]);
    expect(f.msgs().filter((m) => m.t === "denied")).toEqual([]);
    await advance(REVALIDATE + 10);
    expect(f.closes.map((c) => c.code)).toEqual([CHAT_LIVE_CLOSE.reauth]);
  });

  it("an SM001 from the re-check also closes with 4001", async () => {
    db.access = [sessionEnded()];
    const live = make();
    const { f } = await openWatching(live);
    await advance(REVALIDATE + 10);
    expect(f.closes.map((c) => c.code)).toEqual([CHAT_LIVE_CLOSE.reauth]);
  });
});

describe("[expiry] 4001 at the token's exp", () => {
  it("closes with 4001 at exp, not before, with or without a watch", async () => {
    const live = make();
    const f = fakeWs();
    live.open(f.ws, claims(ADULT_A, 30), "req-1");
    await advance(29_000);
    expect(f.closes).toEqual([]);
    await advance(1_500);
    expect(f.closes.map((c) => c.code)).toEqual([CHAT_LIVE_CLOSE.reauth]);
  });
});

describe("[coalescing] changed", () => {
  it("a burst of notifies for the room is one changed per session (trailing edge); a later notify is another; other rooms and non-watchers get none", async () => {
    const live = make();
    const a = await openWatching(live, ADULT_A, TEAM);
    const b = await openWatching(live, ADULT_B, TEAM);
    const c = await openWatching(live, ADULT_C, OTHER_TEAM);
    const idle = fakeWs();
    live.open(idle.ws, claims("55555555-5555-4555-8555-555555555555"), "req-9");
    for (let i = 0; i < 5; i++) live.onNotify(JSON.stringify({ k: "changed", teamId: TEAM }));
    await advance(COALESCE * 3);
    expect(changedOf(a.f)).toEqual([{ t: "changed", teamId: TEAM }]);
    expect(changedOf(b.f)).toEqual([{ t: "changed", teamId: TEAM }]);
    expect(changedOf(c.f)).toEqual([]);
    expect(changedOf(idle)).toEqual([]);
    live.onNotify(JSON.stringify({ k: "changed", teamId: TEAM }));
    await advance(COALESCE * 3);
    expect(changedOf(a.f)).toHaveLength(2);
    // nothing in the message but the event and the team id
    for (const m of a.f.msgs()) expect(ChatLiveServerMessage.safeParse(m).success).toBe(true);
  });
});

describe("[typing] relay and throttle", () => {
  it("a typing notify reaches the others watching the room, never the typist", async () => {
    const live = make();
    const a = await openWatching(live, ADULT_A);
    const b = await openWatching(live, ADULT_B);
    const other = await openWatching(live, ADULT_C, OTHER_TEAM);
    live.onNotify(JSON.stringify({ k: "typing", teamId: TEAM, adultId: ADULT_A }));
    await advance(10);
    expect(typingOf(a.f)).toEqual([]);
    expect(typingOf(b.f)).toEqual([{ t: "typing", teamId: TEAM, adultId: ADULT_A }]);
    expect(typingOf(other.f)).toEqual([]);
  });

  it("a typing message runs chat_typing for the watched team; at most 5 per 10 seconds per session, then a window later it works again", async () => {
    const live = make();
    const { f, s } = await openWatching(live, ADULT_A);
    for (let i = 0; i < 7; i++) await s.onMessage(JSON.stringify({ t: "typing" }));
    await settle();
    expect(db.typingCalls()).toHaveLength(5);
    expect(db.typingCalls()[0]?.values).toEqual(expect.arrayContaining([TEAM]));
    expect(f.closes, "a dropped typing message is not an error").toEqual([]);
    await advance(10_100);
    await s.onMessage(JSON.stringify({ t: "typing" }));
    await settle();
    expect(db.typingCalls()).toHaveLength(6);
  });

  it("is ignored before a watch, when the room denied the socket, and when the viewer cannot post", async () => {
    const live = make();
    const f = fakeWs();
    const s = live.open(f.ws, claims(ADULT_A), "req-1");
    await s.onMessage(JSON.stringify({ t: "typing" }));
    expect(db.typingCalls()).toEqual([]);
    db.watch = [[{ can_read: false, can_post: false }]];
    await s.onMessage(JSON.stringify({ t: "watch", teamId: TEAM, viewerId: VIEWER }));
    await s.onMessage(JSON.stringify({ t: "typing" }));
    expect(db.typingCalls()).toEqual([]);
    const ro = make();
    db.watch = [[{ can_read: true, can_post: false }]];
    const g = fakeWs();
    const s2 = ro.open(g.ws, claims(ADULT_B), "req-2");
    await s2.onMessage(JSON.stringify({ t: "watch", teamId: TEAM, viewerId: VIEWER }));
    await s2.onMessage(JSON.stringify({ t: "typing" }));
    expect(db.typingCalls()).toEqual([]);
    expect(f.closes).toEqual([]);
    expect(g.closes).toEqual([]);
  });
});

describe("[onNotify] parsing", () => {
  it("drops what it cannot parse or does not know, without throwing and without sending", async () => {
    const live = make();
    const a = await openWatching(live);
    for (const payload of [
      "",
      "not json",
      "null",
      "[]",
      "42",
      "{}",
      JSON.stringify({ k: "changed" }),
      JSON.stringify({ k: "changed", teamId: "nope" }),
      JSON.stringify({ k: "typing", teamId: TEAM }),
      JSON.stringify({ k: "typing", teamId: TEAM, adultId: "nope" }),
      JSON.stringify({ k: "zzz", teamId: TEAM }),
    ]) {
      expect(() => live.onNotify(payload), payload).not.toThrow();
    }
    await advance(COALESCE * 4);
    expect(changedOf(a.f)).toEqual([]);
    expect(typingOf(a.f)).toEqual([]);
  });

  it("resync: every watching session gets changed (the catch-up after a LISTEN reconnect); sessions that watch nothing get none", async () => {
    const live = make();
    const a = await openWatching(live, ADULT_A, TEAM);
    const b = await openWatching(live, ADULT_B, OTHER_TEAM);
    const idle = fakeWs();
    live.open(idle.ws, claims(ADULT_C), "req-3");
    live.onNotify('{"k":"resync"}');
    await advance(COALESCE * 3);
    expect(changedOf(a.f)).toEqual([{ t: "changed", teamId: TEAM }]);
    expect(changedOf(b.f)).toEqual([{ t: "changed", teamId: OTHER_TEAM }]);
    expect(changedOf(idle)).toEqual([]);
  });
});

describe("[unwatch, close, stop]", () => {
  it("unwatch clears presence (chat_unwatch with the viewer id) and stops the hints; a close does the same and clears every timer", async () => {
    const live = make();
    const a = await openWatching(live, ADULT_A);
    await a.s.onMessage(JSON.stringify({ t: "unwatch" }));
    await settle();
    expect(db.unwatchCalls()).toHaveLength(1);
    expect(db.unwatchCalls()[0]?.values).toEqual(expect.arrayContaining([VIEWER]));
    live.onNotify(JSON.stringify({ k: "changed", teamId: TEAM }));
    await advance(COALESCE * 3);
    expect(changedOf(a.f)).toEqual([]);
    const b = await openWatching(live, ADULT_B);
    await b.s.onClose();
    await settle();
    expect(db.unwatchCalls()).toHaveLength(2);
    await a.s.onClose();
    expect(live.size()).toBe(0);
    expect(vi.getTimerCount(), "expiry, re-check and coalescing timers are all cleared").toBe(0);
  });

  it("a failed unwatch on close is swallowed (best effort: presence expires by itself)", async () => {
    const live = make();
    const a = await openWatching(live);
    db.down = true;
    await expect(a.s.onClose()).resolves.toBeUndefined();
    expect(live.size()).toBe(0);
  });

  it("stop() closes every socket with 1001, clears the timers and empties the set", async () => {
    const live = make();
    const a = await openWatching(live, ADULT_A);
    const b = await openWatching(live, ADULT_B, OTHER_TEAM);
    await live.stop();
    expect(a.f.closes.map((c) => c.code)).toEqual([1001]);
    expect(b.f.closes.map((c) => c.code)).toEqual([1001]);
    expect(live.size()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("[logs] FR-028", () => {
  it("logs chat_live_open and chat_live_close with a code, and never an id, a team id or a payload", async () => {
    const live = make();
    const a = await openWatching(live, ADULT_A);
    live.onNotify(JSON.stringify({ k: "typing", teamId: TEAM, adultId: ADULT_B }));
    await a.s.onMessage("garbage that closes the socket");
    await settle();
    await a.s.onClose();
    const events = logLines.map((l) => JSON.parse(l) as Record<string, unknown>);
    expect(events.some((e) => e.event === "chat_live_open")).toBe(true);
    const close = events.find((e) => e.event === "chat_live_close");
    expect(close?.code).toBe(CHAT_LIVE_CLOSE.protocol);
    const text = logLines.join("\n");
    for (const secret of [TEAM, OTHER_TEAM, ADULT_A, ADULT_B, VIEWER, "garbage"])
      expect(text).not.toContain(secret);
  });
});

describe("[T095] typing_stop and leave clear the typing line", () => {
  it("accepts {t:'typing_stop'} (strict), sends a typing:false notice for the watched room and relays it to the others, never the typist", async () => {
    const live = make();
    const a = await openWatching(live, ADULT_A);
    const b = await openWatching(live, ADULT_B);
    await a.s.onMessage(JSON.stringify({ t: "typing_stop" }));
    await settle();
    expect(a.f.closes).toEqual([]);
    expect(db.notifyCalls()).toHaveLength(1);
    const payload = JSON.parse(String(db.notifyCalls()[0]?.values[0]));
    expect(payload).toEqual({ k: "typing", teamId: TEAM, adultId: ADULT_A, typing: false });
    live.onNotify(JSON.stringify(payload));
    await advance(10);
    expect(typingOf(b.f)).toEqual([{ t: "typing", teamId: TEAM, adultId: ADULT_A, typing: false }]);
    expect(ChatLiveServerMessage.safeParse(typingOf(b.f)[0]).success).toBe(true);
    expect(typingOf(a.f)).toEqual([]);
    await a.s.onMessage(JSON.stringify({ t: "typing_stop", extra: 1 }));
    expect(a.f.closes.map((c) => c.code)).toEqual([CHAT_LIVE_CLOSE.protocol]);
  });

  it("typing_stop is ignored before a watch and when the viewer cannot post", async () => {
    const live = make();
    const f = fakeWs();
    const s = live.open(f.ws, claims(ADULT_A), "req-1");
    await s.onMessage(JSON.stringify({ t: "typing_stop" }));
    expect(db.notifyCalls()).toEqual([]);
    db.watch = [[{ can_read: true, can_post: false }]];
    await s.onMessage(JSON.stringify({ t: "watch", teamId: TEAM, viewerId: VIEWER }));
    await s.onMessage(JSON.stringify({ t: "typing_stop" }));
    expect(db.notifyCalls()).toEqual([]);
  });

  it("unwatch and close clear the line only when the socket typed within the time the line shows", async () => {
    const live = make();
    const quiet = await openWatching(live, ADULT_A);
    await quiet.s.onMessage(JSON.stringify({ t: "unwatch" }));
    await settle();
    expect(db.notifyCalls()).toEqual([]);
    const typist = await openWatching(live, ADULT_B);
    await typist.s.onMessage(JSON.stringify({ t: "typing" }));
    await typist.s.onMessage(JSON.stringify({ t: "unwatch" }));
    await settle();
    expect(db.notifyCalls()).toHaveLength(1);
    const closer = await openWatching(live, ADULT_C);
    await closer.s.onMessage(JSON.stringify({ t: "typing" }));
    await closer.s.onClose();
    expect(db.notifyCalls()).toHaveLength(2);
    const stale = await openWatching(live, ADULT_A);
    await stale.s.onMessage(JSON.stringify({ t: "typing" }));
    await advance(6_000);
    await stale.s.onClose();
    expect(db.notifyCalls(), "the line already faded").toHaveLength(2);
  });
});

describe("[T109] ping and pong", () => {
  const PING = 20_000;
  it("pings every pingMs; a pong keeps the socket, a missed pong terminates it and clears presence", async () => {
    const live = make({ pingMs: PING, revalidateMs: 10 * PING });
    const a = await openWatching(live, ADULT_A);
    await advance(PING + 10);
    expect(a.f.raw.pings).toBe(1);
    a.f.raw.pong();
    await advance(PING);
    expect(a.f.raw.pings).toBe(2);
    expect(a.f.raw.terminated).toBe(0);
    await advance(PING);
    expect(a.f.raw.terminated).toBe(1);
    expect(live.size()).toBe(0);
    await settle();
    expect(db.unwatchCalls()).toHaveLength(1);
    await advance(PING * 3);
    expect(a.f.raw.pings, "a finished session is not pinged again").toBe(2);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("[T107] limits", () => {
  it("the 11th watch/unwatch within 10 s closes with 4008; a window later it is fine", async () => {
    const live = make();
    const f = fakeWs();
    const s = live.open(f.ws, claims(ADULT_A), "req-1");
    for (let i = 0; i < 10; i++)
      await s.onMessage(
        JSON.stringify(i % 2 ? { t: "unwatch" } : { t: "watch", teamId: TEAM, viewerId: VIEWER }),
      );
    expect(f.closes).toEqual([]);
    await s.onMessage(JSON.stringify({ t: "unwatch" }));
    expect(f.closes.map((c) => c.code)).toEqual([CHAT_LIVE_CLOSE.protocol]);

    const g = fakeWs();
    const s2 = live.open(g.ws, claims(ADULT_B), "req-2");
    for (let i = 0; i < 10; i++) await s2.onMessage(JSON.stringify({ t: "unwatch" }));
    await advance(10_100);
    await s2.onMessage(JSON.stringify({ t: "unwatch" }));
    expect(g.closes).toEqual([]);
  });

  it("a sixth socket of one adult closes the oldest with 1008; other adults are not touched", async () => {
    const live = make();
    const socks = Array.from({ length: 5 }, () => fakeWs());
    for (const f of socks) live.open(f.ws, claims(ADULT_A), "req");
    const other = fakeWs();
    live.open(other.ws, claims(ADULT_B), "req");
    expect(live.size()).toBe(6);
    const sixth = fakeWs();
    live.open(sixth.ws, claims(ADULT_A), "req");
    expect(socks[0]?.closes.map((c) => c.code)).toEqual([1008]);
    expect(socks.slice(1).every((f) => f.closes.length === 0)).toBe(true);
    expect(sixth.closes).toEqual([]);
    expect(other.closes).toEqual([]);
    expect(live.size()).toBe(6);
  });
});

describe("[T111] watching waits for LISTEN", () => {
  it("holds watching back while not listening, then announces it with the next resync", async () => {
    let listening = false;
    const live = make({ isListening: () => listening });
    const g = fakeWs();
    const sess = live.open(g.ws, claims(ADULT_B), "req");
    await sess.onMessage(JSON.stringify({ t: "watch", teamId: TEAM, viewerId: VIEWER }));
    await settle();
    expect(g.msgs().filter((m) => m.t === "watching")).toEqual([]);
    expect(g.closes).toEqual([]);
    listening = true;
    live.onNotify('{"k":"resync"}');
    await advance(COALESCE + 10);
    expect(g.msgs().filter((m) => m.t === "watching")).toEqual([
      { t: "watching", teamId: TEAM, canPost: true },
    ]);
    expect(changedOf(g)).toHaveLength(1);
    live.onNotify('{"k":"resync"}');
    await advance(COALESCE + 10);
    expect(
      g.msgs().filter((m) => m.t === "watching"),
      "announced once",
    ).toHaveLength(1);
  });
});
