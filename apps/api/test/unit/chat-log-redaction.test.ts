/**
 * [Principle II, FR-028, plan "Constitution check"; moved from T084 into tests-first as T092] Log redaction for the 012 chat routes and the live
 * socket. Every chat route is driven with marker values: a post text, a report note, a mention name (typed inside a post) and a bearer token.
 * None may reach any log line, and every route logs its PATTERN (an unmounted path logs "unmatched"). In a NEW file because
 * `log-redaction.test.ts` runs unexcluded at stage 4 (011 analysis F3), in the style of its 002 block: the database is a stub, so every route fails
 * the same way. The stub's error carries the markers (as a real unique-violation message would echo a value), so the error path is covered too.
 * The paths with a real database are re-checked in `integration/chat-live.test.ts` (its logs) and the chat integration files (`w.logs`).
 */
import { CHAT_LIVE_CLOSE } from "@sm/contracts";
import { describe, expect, it } from "vitest";
import { createApp } from "../../src/app.js";
import { loadConfig } from "../../src/config.js";
import type { Sql } from "../../src/db/pool.js";
import { createChatLive } from "../../src/live/chat-live.js";
import { createLogger } from "../../src/middleware/logging.js";
import { createRateLimiter } from "../../src/middleware/rate-limit.js";

const M = {
  text: "marker-post-text-Thursday-Field-4-7f3a",
  note: "marker-report-note-9c1d",
  mention: "Zelda Quillfeather",
  bearer: "marker-bearer-secret-xyz",
  cursor: "marker-cursor-ZXCVBNM",
};
const ADULT = "9d3b2a7c-0000-4000-8000-000000000001";
const SESSION = "9d3b2a7c-0000-4000-8000-000000000002";
const TEAM = "8f1c2a4e-5b6d-4e8f-9a0b-1c2d3e4f5a70";
const POST = "af1c2a4e-5b6d-4e8f-9a0b-1c2d3e4f5a72";
const ORG = "3f1c2a4e-5b6d-4e8f-9a0b-1c2d3e4f5a6b";
const REPORT = "4f1c2a4e-5b6d-4e8f-9a0b-1c2d3e4f5a6c";
const VIEWER = "5f1c2a4e-5b6d-4e8f-9a0b-1c2d3e4f5a6d";
const OTHER = "6f1c2a4e-5b6d-4e8f-9a0b-1c2d3e4f5a6e";
const ALLOWED = new Set([
  "requestId",
  "method",
  "route",
  "status",
  "durationMs",
  "adultId",
  "error",
  "level",
  "time",
  "msg",
  "pid",
  "hostname",
]);

const sendBody = {
  postId: POST,
  text: `${M.text} @${M.mention}`,
  quotePostId: null,
  mentionAdultIds: [OTHER],
};
const R = "/v1/chat";
/** [method, concrete path, route pattern, body] */
const ROUTES: [string, string, string, unknown?][] = [
  ["GET", `${R}/badge`, `${R}/badge`],
  ["GET", `${R}/rooms`, `${R}/rooms`],
  ["GET", `${R}/consent-asks?installationId=${VIEWER}`, `${R}/consent-asks`],
  ["GET", `${R}/rooms/${TEAM}`, `${R}/rooms/:teamId`],
  ["GET", `${R}/rooms/${TEAM}/posts?before=${M.cursor}&limit=5`, `${R}/rooms/:teamId/posts`],
  [
    "GET",
    `${R}/rooms/${TEAM}/changes?since=${M.cursor}&viewer=${VIEWER}`,
    `${R}/rooms/:teamId/changes`,
  ],
  ["GET", `${R}/rooms/${TEAM}/people`, `${R}/rooms/:teamId/people`],
  ["POST", `${R}/rooms/${TEAM}/posts`, `${R}/rooms/:teamId/posts`, sendBody],
  ["POST", `${R}/rooms/${TEAM}/read`, `${R}/rooms/:teamId/read`, { through: M.cursor }],
  ["PUT", `${R}/rooms/${TEAM}/mute`, `${R}/rooms/:teamId/mute`, { muted: true }],
  [
    "PATCH",
    `${R}/posts/${POST}`,
    `${R}/posts/:postId`,
    { expectedVersion: 1, text: `${M.text} @${M.mention}`, mentionAdultIds: [OTHER] },
  ],
  ["POST", `${R}/posts/${POST}/remove`, `${R}/posts/:postId/remove`, { reportId: REPORT }],
  ["PUT", `${R}/posts/${POST}/reactions/thumbs_up`, `${R}/posts/:postId/reactions/:emoji`],
  ["DELETE", `${R}/posts/${POST}/reactions/thumbs_up`, `${R}/posts/:postId/reactions/:emoji`],
  ["GET", `${R}/posts/${POST}/reactions`, `${R}/posts/:postId/reactions`],
  [
    "POST",
    `${R}/posts/${POST}/report`,
    `${R}/posts/:postId/report`,
    { reportId: REPORT, note: M.note },
  ],
  ["GET", `${R}/posts/${POST}/room`, `${R}/posts/:postId/room`],
  ["GET", `${R}/live?token=${M.bearer}`, `${R}/live`],
  [
    "GET",
    `/v1/admin/orgs/${ORG}/chat-reports/${REPORT}`,
    "/v1/admin/orgs/:orgId/chat-reports/:reportId",
  ],
  [
    "POST",
    `/v1/admin/orgs/${ORG}/chat-reports/${REPORT}/close`,
    "/v1/admin/orgs/:orgId/chat-reports/:reportId/close",
    { expectedVersion: 1 },
  ],
  // bodies the schema refuses (the 422 path) carry the markers too
  ["POST", `${R}/rooms/${TEAM}/posts`, `${R}/rooms/:teamId/posts`, { text: M.text }],
  [
    "POST",
    `${R}/posts/${POST}/report`,
    `${R}/posts/:postId/report`,
    { reportId: "not-a-uuid", note: M.note.repeat(50) },
  ],
];

/** A database that answers the profile gate, then fails the way a real one does: with a message and a detail that echo the values. */
function stubSql(): Sql {
  const tx = (strings: TemplateStringsArray) => {
    const text = strings.join("?");
    if (text.includes("current_auth_user_id"))
      return Promise.resolve([{ auth_id: ADULT, adult_id: ADULT }]);
    throw Object.assign(
      new Error(`duplicate key value violates unique constraint: ${M.text} ${M.note} ${M.mention}`),
      {
        code: "23505",
        detail: `Key (body)=(${M.text}) already exists; note=${M.note}; mention=${M.mention}`,
        query: `insert into app.chat_post values ('${M.text}')`,
      },
    );
  };
  return { begin: async (fn: (t: typeof tx) => unknown) => fn(tx) } as unknown as Sql;
}

const config = () =>
  loadConfig({
    NODE_ENV: "test",
    DATABASE_URL: "postgres://api_service:x@127.0.0.1:54322/postgres",
    SUPABASE_URL: "http://127.0.0.1:54321",
    SUPABASE_SECRET_KEY: "sb_secret_x",
    SUPABASE_PUBLISHABLE_KEY: "sb_publishable_x",
    WEBAUTHN_RP_ID: "links.example.invalid",
    WEBAUTHN_RP_ORIGINS: "https://links.example.invalid",
    LINKS_HOST: "links.example.invalid",
    APP_SCHEME: "sportsmgmt",
    APP_DISPLAY_NAME: "Sports",
    APPLE_TEAM_ID: "ABCDE12345",
    IOS_BUNDLE_ID: "com.example.sportsmgmt",
    ANDROID_PACKAGE: "com.example.sportsmgmt",
    ANDROID_SHA256_FINGERPRINTS: "00:11:22",
    PUSH_SENDER: "fake",
  });

describe("[FR-028] the chat routes", () => {
  const lines: string[] = [];
  const write = (l: string) => void lines.push(l);
  const logger = createLogger({ write }, "debug");
  const sql = stubSql();
  const app = createApp({
    config: config(),
    sql,
    verifyJwt: async () => ({
      sub: ADULT,
      role: "authenticated",
      sessionId: SESSION,
      aal: "aal2",
      exp: Math.floor(Date.now() / 1000) + 3600,
    }),
    limiter: createRateLimiter(),
    authAdmin: {} as never,
    kickDispatcher: () => {},
    logWrite: write,
    logger,
    chatLive: createChatLive({ sql, log: logger }),
    payments: null,
  } as never);

  it("every chat route is mounted and logs its PATTERN; no text, note, mention name, token, cursor or id reaches any line", async () => {
    for (const [method, path, pattern, body] of ROUTES) {
      const before = lines.length;
      const res = await app.request(path, {
        method,
        headers: {
          Authorization: `Bearer ${M.bearer}`,
          ...(body === undefined ? {} : { "content-type": "application/json" }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      await res.text();
      const entry = JSON.parse(lines[lines.length - 1] as string) as {
        route: string;
        status: number;
      };
      expect(lines.length, `${method} ${path} logs one line`).toBe(before + 1);
      expect(entry.route, `${method} ${path} is mounted and logs its pattern`).toBe(pattern);
      expect(entry.status, `${method} ${path}`).toBe(res.status);
    }
    const text = lines.join("\n");
    for (const marker of [...Object.values(M), M.note.repeat(50)])
      expect(text, marker).not.toContain(marker);
    for (const part of ["Zelda", "Quillfeather", "Thursday", "Field-4"])
      expect(text).not.toContain(part);
    for (const id of [TEAM, POST, ORG, REPORT, VIEWER, OTHER]) expect(text, id).not.toContain(id);
    expect(text).not.toContain("duplicate key");
    expect(text).not.toContain("insert into");
    for (const l of lines)
      for (const key of Object.keys(JSON.parse(l) as object))
        expect(ALLOWED.has(key), `unexpected log field ${key}`).toBe(true);
  });
});

describe("[FR-028] the live socket", () => {
  it("messages and notifications that carry markers never reach a log line; open and close are logged with a code", async () => {
    const lines: string[] = [];
    const log = createLogger({ write: (l: string) => void lines.push(l) }, "debug");
    const tx = (strings: TemplateStringsArray) => {
      const text = strings.join("?");
      if (text.includes("chat_watch")) return Promise.resolve([{ can_read: true, can_post: true }]);
      return Promise.resolve([]);
    };
    const sql = { begin: async (fn: (t: typeof tx) => unknown) => fn(tx) } as unknown as Sql;
    const live = createChatLive({ sql, log });
    const sent: string[] = [];
    const closes: number[] = [];
    const ws = {
      readyState: 1,
      send: (d: string) => void sent.push(d),
      close: (c?: number) => void closes.push(c ?? 0),
    };
    const session = live.open(
      ws as never,
      {
        sub: ADULT,
        role: "authenticated",
        sessionId: SESSION,
        exp: Math.floor(Date.now() / 1000) + 3600,
      },
      "request-1",
    );
    await session.onMessage(JSON.stringify({ t: "watch", teamId: TEAM, viewerId: VIEWER }));
    // a notification payload and a hostile message with markers in them
    live.onNotify(
      JSON.stringify({
        k: "typing",
        teamId: TEAM,
        adultId: OTHER,
        text: M.text,
        note: M.note,
        name: M.mention,
      }),
    );
    live.onNotify(`not json ${M.text} ${M.note}`);
    await session.onMessage(
      JSON.stringify({ t: "typing", text: M.text, note: M.note, name: M.mention }),
    );
    await session.onClose();
    await live.stop();
    expect(closes).toContain(CHAT_LIVE_CLOSE.protocol);
    const events = lines.map((l) => JSON.parse(l) as Record<string, unknown>);
    expect(events.some((e) => e.event === "chat_live_open")).toBe(true);
    expect(events.some((e) => e.event === "chat_live_close" && typeof e.code === "number")).toBe(
      true,
    );
    const text = lines.join("\n");
    for (const marker of [M.text, M.note, M.mention, "Zelda", "Thursday"])
      expect(text, marker).not.toContain(marker);
    for (const id of [ADULT, TEAM, VIEWER, OTHER, SESSION]) expect(text, id).not.toContain(id);
    // nothing the phone is sent holds a marker either (ids and event names only)
    for (const m of sent)
      for (const marker of [M.text, M.note, M.mention]) expect(m).not.toContain(marker);
  });
});
