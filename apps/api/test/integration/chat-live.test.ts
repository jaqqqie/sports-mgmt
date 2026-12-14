// areas: chat
/**
 * [SC-002, FR-014, FR-016, FR-028, ADR 0018, research R1 R2 R5, quickstart step 7] The live socket `GET /v1/chat/live`, against a REAL server:
 * `serve` on port 0 with a `ws` server (`noServer`), a short re-check interval, and the LISTEN connection wired the way `listener.ts` does it
 * (`sql.listen("sm_chat", p => chatLive.onNotify(p))`; this file does not import `listener.ts`, whose export names the contracts leave open).
 * People and posts are made through the world's in-process app, which shares the database, so a NOTIFY from a post reaches the socket.
 *
 * The server's pool connects as the database owner: `asUser` still switches to the role `authenticated` with the caller's claims per
 * transaction, so RLS and `authz.*` decide, and this avoids a second password for `api_service` (`createWorld` sets the only one).
 */

import { serve } from "@hono/node-server";
import { CHAT_LIVE_CLOSE, ChatLiveServerMessage, PUSH_BODY } from "@sm/contracts";
import { createRemoteJWKSet } from "jose";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import WebSocket, { WebSocketServer } from "ws";
import { createAuthAdmin } from "../../src/admin/auth-admin.js";
import { createApp } from "../../src/app.js";
import { createJwtVerifier, type VerifiedClaims } from "../../src/auth/verify-jwt.js";
import { loadConfig } from "../../src/config.js";
import { createPool } from "../../src/db/pool.js";
import { createChatLive } from "../../src/live/chat-live.js";
import { createLogger } from "../../src/middleware/logging.js";
import { createRateLimiter } from "../../src/middleware/rate-limit.js";
import {
  type ChatWorld,
  chatWorld,
  dispatched,
  guardianV2,
  outboxForPost,
  sendOk,
  sentTo,
  statusFor,
} from "./_chat-util.js";
import type { Actor, World } from "./_harness.js";
import { D34, enrol, NAVY, putOn } from "./_roster-util.js";
import { createWorld, readStackEnv } from "./setup.js";

let w: World;
let cw: ChatWorld;

// --- the live server ---------------------------------------------------------------------------------------------------------------------

const REVALIDATE_MS = 300;
const COALESCE_MS = 400;
const serverLogs: string[] = [];
const expiryOverride = new Map<string, number>(); // access token -> exp (seconds), for the 4001 test
let port = 0;
let stop: () => Promise<void>;

async function startLiveServer(): Promise<void> {
  const stack = readStackEnv();
  const config = loadConfig({
    NODE_ENV: "test",
    PORT: "8787",
    LOG_LEVEL: "info",
    DATABASE_URL: stack.dbUrl,
    SUPABASE_URL: stack.apiUrl,
    SUPABASE_SECRET_KEY: stack.secretKey,
    SUPABASE_PUBLISHABLE_KEY: stack.publishableKey,
    WEBAUTHN_RP_ID: "links.example.invalid",
    WEBAUTHN_RP_ORIGINS: "https://links.example.invalid",
    MFA_TOTP_ISSUER: "Sports app",
    LINKS_HOST: "links.example.invalid",
    APP_SCHEME: "sportsmgmt",
    APP_DISPLAY_NAME: "Sports",
    APPLE_TEAM_ID: "ABCDE12345",
    IOS_BUNDLE_ID: "com.example.sportsmgmt",
    ANDROID_PACKAGE: "com.example.sportsmgmt",
    ANDROID_SHA256_FINGERPRINTS: "00:11:22",
    PUSH_SENDER: "fake",
  });
  const logWrite = (line: string): void => {
    serverLogs.push(line);
  };
  const logger = createLogger({ write: logWrite }, "info");
  const sql = createPool(config.databaseUrl, { max: 5 });
  const issuer = `${stack.apiUrl}/auth/v1`;
  const real = createJwtVerifier({
    issuer,
    getKey: createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`)),
  });
  const verifyJwt = async (token: string): Promise<VerifiedClaims> => {
    const claims = await real(token);
    const exp = expiryOverride.get(token);
    return exp === undefined ? claims : { ...claims, exp };
  };
  const chatLive = createChatLive({
    sql,
    log: logger,
    revalidateMs: REVALIDATE_MS,
    coalesceMs: COALESCE_MS,
  });
  const app = createApp({
    config,
    sql,
    verifyJwt,
    limiter: createRateLimiter(),
    authAdmin: createAuthAdmin({
      supabaseUrl: config.supabaseUrl,
      secretKey: config.supabaseSecretKey,
    }),
    kickDispatcher: () => {},
    logWrite,
    logger,
    chatLive,
    payments: null,
  });
  const wss = new WebSocketServer({ noServer: true });
  const server = await new Promise<ReturnType<typeof serve>>((resolve) => {
    const s = serve({ fetch: app.fetch, port: 0, websocket: { server: wss as never } }, (info) => {
      port = info.port;
      resolve(s);
    });
  });
  const listener = postgres(stack.dbUrl, { max: 1, prepare: false, onnotice: () => {} });
  await listener.listen("sm_chat", (payload) => chatLive.onNotify(payload));
  stop = async () => {
    await chatLive.stop();
    await listener.end({ timeout: 2 });
    wss.close();
    server.close();
    await sql.end({ timeout: 2 });
  };
}

beforeAll(async () => {
  let t = Date.now();
  w = await createWorld({ limiterNow: () => (t += 1000) });
  cw = await chatWorld(w, "cl");
  await startLiveServer();
}, 300_000);
afterAll(async () => {
  for (const c of clients) c.close();
  await stop?.();
  await w.close();
});

// --- a client ---------------------------------------------------------------------------------------------------------------------------

const clients: Client[] = [];
class Client {
  readonly messages: Record<string, unknown>[] = [];
  closeCode: number | null = null;
  private constructor(readonly ws: WebSocket) {
    ws.on("message", (d) => this.messages.push(JSON.parse(String(d))));
    ws.on("close", (code) => {
      this.closeCode = code;
    });
  }
  /** Opens with a bearer token; rejects with the HTTP status when the server refuses the upgrade. */
  static open(token: string | null): Promise<Client> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(
        `ws://127.0.0.1:${port}/v1/chat/live`,
        token === null ? {} : { headers: { Authorization: `Bearer ${token}` } },
      );
      const c = new Client(ws);
      clients.push(c);
      ws.once("open", () => resolve(c));
      ws.once("unexpected-response", (_req, res) =>
        reject(Object.assign(new Error("refused"), { status: res.statusCode })),
      );
      ws.once("error", () => undefined);
    });
  }
  send(m: unknown): void {
    this.ws.send(typeof m === "string" ? m : JSON.stringify(m));
  }
  close(): void {
    if (this.ws.readyState <= 1) this.ws.close();
  }
  of(t: string): Record<string, unknown>[] {
    return this.messages.filter((m) => m.t === t);
  }
  async until(cond: () => boolean, what: string, ms = 5000): Promise<void> {
    const end = Date.now() + ms;
    while (!cond()) {
      if (Date.now() > end)
        throw new Error(`timed out waiting for ${what}; got ${JSON.stringify(this.messages)}`);
      await new Promise((r) => setTimeout(r, 25));
    }
  }
  async watching(teamId: string, viewerId = crypto.randomUUID()): Promise<string> {
    const before = this.messages.length;
    this.send({ t: "watch", teamId, viewerId });
    await this.until(
      () =>
        this.messages
          .slice(before)
          .some((m) => (m.t === "watching" || m.t === "denied") && m.teamId === teamId),
      "watching or denied",
    );
    return viewerId;
  }
}
const open = (a: Actor) => Client.open(a.accessToken);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("[ADR 0018] the upgrade and the first messages", () => {
  it("a missing or bad token is HTTP 401 before any upgrade (the existing auth middleware)", async () => {
    await expect(Client.open(null)).rejects.toMatchObject({ status: 401 });
    await expect(Client.open("not-a-token")).rejects.toMatchObject({ status: 401 });
    // the control: a good token upgrades
    const ok = await open(cw.luis);
    await ok.until(() => ok.of("ready").length === 1, "ready");
    expect(ChatLiveServerMessage.safeParse(ok.messages[0]).success).toBe(true);
    expect(ok.messages[0]).toEqual({ t: "ready" });
  });

  it("watch: a member gets watching with canPost; someone outside the room gets denied; a second watch replaces the first", async () => {
    const luis = await open(cw.luis);
    await luis.watching(cw.navy);
    expect(luis.of("watching")).toEqual([{ t: "watching", teamId: cw.navy, canPost: true }]);
    const gail = await open(cw.gail);
    await gail.watching(cw.navy);
    expect(gail.of("denied")).toEqual([{ t: "denied", teamId: cw.navy }]);
    expect(gail.of("watching")).toEqual([]);
    // one room per socket: after watching Gold, Navy's changes no longer reach this socket
    const ida = await open(cw.ida);
    await ida.watching(cw.navy);
    await ida.watching(cw.gold);
    expect(ida.of("watching").map((m) => m.teamId)).toEqual([cw.navy, cw.gold]);
    const before = ida.of("changed").length;
    await sendOk(cw.luis, cw.navy, "ida watches Gold now");
    await sleep(COALESCE_MS + 500);
    expect(ida.of("changed").length).toBe(before);
  });
});

describe("[SC-002, FR-016] changed: an id and a name of an event, never the post", () => {
  it("another adult's post reaches a watcher as exactly {t:'changed', teamId}: no text, no sender, no counts", async () => {
    const luis = await open(cw.luis);
    await luis.watching(cw.navy);
    const secret = "live-secret-marker-42";
    await sendOk(cw.kendra, cw.navy, `A post with ${secret}`);
    await luis.until(() => luis.of("changed").length >= 1, "changed");
    expect(luis.of("changed")[0]).toEqual({ t: "changed", teamId: cw.navy });
    const all = JSON.stringify(luis.messages);
    for (const leak of [secret, "kendra", cw.kendra.userId, cw.kendra.firstName])
      expect(all).not.toContain(leak);
    for (const m of luis.messages) expect(ChatLiveServerMessage.safeParse(m).success).toBe(true);
  });

  it("a burst of posts is coalesced: fewer 'changed' than posts, at least one, and a later post still gets its own", async () => {
    const luis = await open(cw.luis);
    await luis.watching(cw.navy);
    const n = 6;
    await Promise.all(
      Array.from({ length: n }, (_, i) => sendOk(cw.kendra, cw.navy, `burst ${i}`)),
    );
    await luis.until(() => luis.of("changed").length >= 1, "the burst's changed");
    await sleep(COALESCE_MS * 2 + 300);
    const seen = luis.of("changed").length;
    expect(seen).toBeGreaterThanOrEqual(1);
    expect(seen).toBeLessThan(n);
    await sendOk(cw.kendra, cw.navy, "after the burst");
    await luis.until(() => luis.of("changed").length > seen, "the next changed");
  });

  it("a room nobody watches sends nothing to a watcher of another room", async () => {
    const ray = await open(cw.ray);
    await ray.watching(cw.gold);
    await sendOk(cw.luis, cw.navy, "navy only");
    await sleep(COALESCE_MS + 400);
    expect(ray.of("changed")).toEqual([]);
  });
});

describe("[FR-014] typing", () => {
  it("is relayed to the others watching the room, never to the typist or to another room, as {t:'typing', teamId, adultId}", async () => {
    const luis = await open(cw.luis);
    const kendra = await open(cw.kendra);
    const gail = await open(cw.gail);
    await luis.watching(cw.navy);
    await kendra.watching(cw.navy);
    await gail.watching(cw.gold);
    luis.send({ t: "typing" });
    await kendra.until(() => kendra.of("typing").length >= 1, "typing");
    expect(kendra.of("typing")[0]).toEqual({
      t: "typing",
      teamId: cw.navy,
      adultId: cw.luis.userId,
    });
    await sleep(300);
    expect(luis.of("typing")).toEqual([]);
    expect(gail.of("typing")).toEqual([]);
  });

  it("at most 5 per 10 seconds per socket: 8 sent at once, 5 relayed", async () => {
    const luis = await open(cw.luis);
    const kendra = await open(cw.kendra);
    await luis.watching(cw.navy);
    await kendra.watching(cw.navy);
    for (let i = 0; i < 8; i++) luis.send({ t: "typing" });
    await kendra.until(() => kendra.of("typing").length >= 5, "five typing");
    await sleep(600);
    expect(kendra.of("typing")).toHaveLength(5); // 8 sent, the limit is 5 (contracts "Live socket": typing)
  });

  it("typing before watching, or in a room the socket is denied, is ignored (no relay, the socket stays open)", async () => {
    const kendra = await open(cw.kendra);
    await kendra.watching(cw.navy);
    const gail = await open(cw.gail);
    gail.send({ t: "typing" });
    await gail.watching(cw.navy); // denied
    gail.send({ t: "typing" });
    await sleep(400);
    expect(kendra.of("typing")).toEqual([]);
    expect(gail.closeCode).toBeNull();
  });
});

describe("[FR-005, ADR 0018, R3] a member who leaves is denied within the re-check", () => {
  it("watching, then taken off the team: 'denied' arrives within a few re-checks and no more 'changed' follows", async () => {
    const ned = await w.signIn("cl-ned", {
      profile: { firstName: "Ned", lastName: "Fox", phone: "+15125550161" },
    });
    const kid = await enrol(w, cw, ned, { first: "Nan", last: "Fox", grade: "3", division: D34 });
    await putOn(cw, kid.registrationId, NAVY);
    const sock = await open(ned);
    await sock.watching(cw.navy);
    expect(sock.of("watching")).toHaveLength(1);
    await putOn(cw, kid.registrationId, null);
    await sock.until(
      () => sock.of("denied").length >= 1,
      "denied after the re-check",
      REVALIDATE_MS * 10 + 3000,
    );
    expect(sock.of("denied")[0]).toEqual({ t: "denied", teamId: cw.navy });
    const changed = sock.of("changed").length;
    await sendOk(cw.luis, cw.navy, "ned should not hear this");
    await sleep(COALESCE_MS + 500);
    expect(sock.of("changed").length).toBe(changed);
  });
});

describe("[ADR 0018] closing: expiry and protocol errors", () => {
  it("at the token's expiry the server closes with 4001 (reauth)", async () => {
    const phone = await w.secondSession(cw.luis);
    expiryOverride.set(phone.accessToken, Math.floor(Date.now() / 1000) + 2);
    const c = await open(phone);
    await c.until(() => c.of("ready").length === 1, "ready");
    await c.until(() => c.closeCode !== null, "the close", 8000);
    expect(c.closeCode).toBe(CHAT_LIVE_CLOSE.reauth);
  });

  it("an unparseable message, an unknown one and an oversized one close with 4008 (protocol)", async () => {
    const cases: [string, unknown][] = [
      ["not json", "this is not json"],
      ["unknown type", { t: "subscribe-all" }],
      ["a watch with a bad team id", { t: "watch", teamId: "nope", viewerId: crypto.randomUUID() }],
      [
        "oversized (more than 1,024 bytes)",
        { t: "watch", teamId: cw.navy, viewerId: crypto.randomUUID(), pad: "x".repeat(2000) },
      ],
    ];
    for (const [label, msg] of cases) {
      const c = await open(cw.luis);
      await c.until(() => c.of("ready").length === 1, "ready");
      c.send(msg);
      await c.until(() => c.closeCode !== null, `the close for ${label}`);
      expect(c.closeCode, label).toBe(CHAT_LIVE_CLOSE.protocol);
    }
    // the control: a well-formed message keeps the socket open
    const ok = await open(cw.luis);
    await ok.watching(cw.navy);
    expect(ok.closeCode).toBeNull();
  });
});

describe("[SC-004, research R5] presence: a watching screen suppresses its own push; unwatch restores it", () => {
  it("while the socket watches the room the guardian's push is skipped_chat_rule; after unwatch the next post is sent", async () => {
    await guardianV2(cw.tanya);
    const sock = await open(cw.tanya);
    const viewerId = await sock.watching(cw.navy);
    expect(sock.of("watching")).toHaveLength(1);
    let a = "";
    await dispatched(w, async () => {
      a = (await sendOk(cw.luis, cw.navy, "tanya is watching")).postId;
    });
    expect(sentTo(w, cw.tanya)).toEqual([]);
    expect(statusFor(await outboxForPost(w, a), cw.tanya)).toEqual(["skipped_chat_rule"]);
    sock.send({ t: "unwatch" });
    const end = Date.now() + 5000;
    for (;;) {
      const rows = await w.sql<{ n: number }>(
        "select count(*)::int as n from app.chat_viewer where id = $1::uuid",
        [viewerId],
      );
      if (rows[0]?.n === 0) break;
      if (Date.now() > end) throw new Error("the viewer row was not removed after unwatch");
      await sleep(50);
    }
    await dispatched(w, async () => {
      await sendOk(cw.luis, cw.navy, "tanya has unwatched");
    });
    const got = sentTo(w, cw.tanya);
    expect(got).toHaveLength(1);
    expect(got[0]?.body).toBe(PUSH_BODY);
  });

  it("closing the socket removes the presence too (a clean close)", async () => {
    const sock = await open(cw.rob);
    const viewerId = await sock.watching(cw.navy);
    const present = await w.sql<{ n: number }>(
      "select count(*)::int as n from app.chat_viewer where id = $1::uuid",
      [viewerId],
    );
    expect(present[0]?.n).toBe(1);
    sock.close();
    const end = Date.now() + 5000;
    for (;;) {
      const rows = await w.sql<{ n: number }>(
        "select count(*)::int as n from app.chat_viewer where id = $1::uuid",
        [viewerId],
      );
      if (rows[0]?.n === 0) break;
      if (Date.now() > end) throw new Error("the viewer row was not removed after close");
      await sleep(50);
    }
  });
});

describe("[FR-028, Principle II] the live server's own logs", () => {
  it("log open and close events with a code and counts only: no id of a person, no team id, no payload, no text", async () => {
    const lines = serverLogs.map((l) => l.trim()).filter((l) => l !== "");
    const events = lines.map((l) => JSON.parse(l) as Record<string, unknown>);
    expect(events.some((e) => e.event === "chat_live_open")).toBe(true);
    const closes = events.filter((e) => e.event === "chat_live_close");
    expect(closes.length).toBeGreaterThan(0);
    for (const c of closes) expect(typeof c.code).toBe("number");
    // The access log (existing, FR-029) names the caller's adultId for the upgrade request itself; what chat adds is the chat_live_* events
    // and counts, which must hold no person id, name, team id or payload. Nothing anywhere may hold a team id, a text or a token.
    const chatLines = events
      .filter((e) => typeof e.event === "string" && e.event.startsWith("chat_live"))
      .map((e) => JSON.stringify(e));
    const mine = chatLines.join("\n");
    const everything = lines.join("\n");
    const people = [cw.luis, cw.kendra, cw.tanya, cw.rob, cw.gail, cw.ray, cw.ida, cw.hal];
    for (const a of people) {
      expect(mine).not.toContain(a.userId);
      expect(mine).not.toContain(a.firstName);
    }
    for (const id of [cw.navy, cw.gold]) expect(everything).not.toContain(id);
    for (const marker of [
      "live-secret-marker-42",
      "burst",
      "tanya is watching",
      '"t":"typing"',
      '"t":"watch"',
    ])
      expect(everything).not.toContain(marker);
    expect(everything).not.toContain("Bearer");
    expect(everything).not.toContain(cw.luis.accessToken);
  });
});
