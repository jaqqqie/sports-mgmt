import {
  CHAT_LIVE_CLOSE,
  CHAT_LIVE_MESSAGE_MAX_BYTES,
  CHAT_TYPING_SHOW_MS,
  ChatLiveClientMessage,
  type ChatLiveServerMessage,
} from "@sm/contracts";
import type { WSContext } from "hono/ws";
import type { Logger } from "pino";
import { z } from "zod";
import type { VerifiedClaims } from "../auth/verify-jwt.js";
import { asUser } from "../db/as-user.js";
import type { Sql } from "../db/pool.js";

/** One process's live sessions. Fed by the LISTEN connection; ids only in and out (ADR 0018). */
export interface ChatLive {
  /** Called by the upgrade route's onOpen. Returns the session's handlers for onMessage/onClose. */
  open(ws: WSContext, claims: VerifiedClaims, requestId: string): ChatLiveSession;
  /** A NOTIFY payload from channel `sm_chat` (listener.ts). Unparseable payloads are dropped. */
  onNotify(payload: string): void;
  /** Closes every socket with 1001 and clears timers. */
  stop(): Promise<void>;
  /** Tests: sessions open now. */
  size(): number;
}
export interface ChatLiveSession {
  onMessage(raw: string): Promise<void>;
  onClose(): Promise<void>;
}
export interface ChatLiveOptions {
  sql: Sql;
  log: Logger;
  /** Default 15_000 (research R1); tests pass a small value. */
  revalidateMs?: number;
  /** Default 250 (coalescing of "changed"). */
  coalesceMs?: number;
  /** Default 20_000: a ping per socket; no pong by the next ping and the socket is terminated. */
  pingMs?: number;
  /** The LISTEN connection is up (T111). `watching` is held back while it is not; default always. */
  isListening?: () => boolean;
  now?: () => number;
}

const MAX_MESSAGE_BYTES = CHAT_LIVE_MESSAGE_MAX_BYTES;
const TYPING_LIMIT = 5;
const TYPING_WINDOW_MS = 10_000;
/** watch/unwatch token bucket (T107). */
const WATCH_LIMIT = 10;
const WATCH_WINDOW_MS = 10_000;
/** Open sockets per adult; the oldest is closed for a sixth (T107). */
const MAX_SOCKETS_PER_ADULT = 5;
const CLOSE_POLICY = 1008;
const MINUTE_MS = 60_000;
const CLOSE_GOING_AWAY = 1001;
const CLOSE_INTERNAL = 1011;
const CLOSE_NORMAL = 1000;

const Uuid = z.uuid();
const Notify = z.union([
  z.object({ k: z.literal("changed"), teamId: Uuid }),
  z.object({ k: z.literal("typing"), teamId: Uuid, adultId: Uuid, typing: z.boolean().optional() }),
  z.object({ k: z.literal("resync") }),
]);

interface Watch {
  teamId: string;
  viewerId: string;
  canPost: boolean;
}

/** The `ws` library's socket behind hono's WSContext (`ws.raw`); a fake in unit tests may lack all of it. */
interface RawSocket {
  ping?: () => void;
  terminate?: () => void;
  on?: (event: string, fn: () => void) => void;
}

interface Session {
  ws: WSContext;
  raw: RawSocket;
  alive: boolean;
  pingTimer: ReturnType<typeof setInterval> | null;
  /** `watching` has been sent for the current watch (held back while the LISTEN connection is down). */
  announced: boolean;
  watchAt: number[];
  lastTypingAt: number;
  claims: VerifiedClaims;
  requestId: string;
  watch: Watch | null;
  closed: boolean;
  expiryTimer: ReturnType<typeof setTimeout> | null;
  revalidateTimer: ReturnType<typeof setInterval> | null;
  coalesceTimer: ReturnType<typeof setTimeout> | null;
  typingAt: number[];
  /** Messages run one after another: a typing message never overtakes the watch before it. */
  queue: Promise<void>;
  revalidating: boolean;
}

function isSessionEnded(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { code?: unknown }).code === "SM001";
}

export function createChatLive(opts: ChatLiveOptions): ChatLive {
  const { sql, log } = opts;
  const revalidateMs = opts.revalidateMs ?? 15_000;
  const coalesceMs = opts.coalesceMs ?? 250;
  const pingMs = opts.pingMs ?? 20_000;
  const isListening = opts.isListening ?? (() => true);
  const now = opts.now ?? Date.now;

  const sessions = new Set<Session>();
  const byTeam = new Map<string, Set<Session>>();
  const byAdult = new Map<string, Session[]>();

  // Per-minute counts (FR-028): flushed lazily when the minute rolls over, so no timer is left running.
  let bucketStart = now();
  const counts = { opened: 0, closed: 0, denied: 0, protocolErrors: 0 };
  function count(key: keyof typeof counts): void {
    const t = now();
    if (t - bucketStart >= MINUTE_MS) {
      log.info({ event: "chat_live_counts", ...counts, open: sessions.size });
      for (const k of Object.keys(counts) as (keyof typeof counts)[]) counts[k] = 0;
      bucketStart = t;
    }
    counts[key] += 1;
  }

  function send(s: Session, msg: ChatLiveServerMessage): void {
    if (s.closed) return;
    try {
      s.ws.send(JSON.stringify(msg));
    } catch {
      // The socket is going away; its close handler cleans up.
    }
  }

  function unregister(s: Session): void {
    if (s.watch) {
      const set = byTeam.get(s.watch.teamId);
      set?.delete(s);
      if (set?.size === 0) byTeam.delete(s.watch.teamId);
    }
    if (s.revalidateTimer) clearInterval(s.revalidateTimer);
    s.revalidateTimer = null;
    if (s.coalesceTimer) clearTimeout(s.coalesceTimer);
    s.coalesceTimer = null;
    s.watch = null;
  }

  async function unwatchInDb(s: Session, viewerId: string): Promise<void> {
    try {
      await asUser(
        sql,
        { claims: s.claims, requestId: s.requestId },
        (tx) => tx`select app.chat_unwatch(${viewerId}::uuid)`,
      );
    } catch {
      // Best effort: presence expires by itself.
    }
  }

  /** Marks the session finished and logs once; `unwatch` also clears presence. */
  function finish(s: Session, code: number): Watch | null {
    if (s.closed) return null;
    s.closed = true;
    const was = s.watch;
    unregister(s);
    if (s.expiryTimer) clearTimeout(s.expiryTimer);
    s.expiryTimer = null;
    if (s.pingTimer) clearInterval(s.pingTimer);
    s.pingTimer = null;
    const mine = byAdult.get(s.claims.sub)?.filter((x) => x !== s) ?? [];
    if (mine.length === 0) byAdult.delete(s.claims.sub);
    else byAdult.set(s.claims.sub, mine);
    sessions.delete(s);
    count("closed");
    log.info({ event: "chat_live_close", code });
    return was;
  }

  /** The typing line goes at once for the room's other viewers (`typing: false`, through the same channel as typing). */
  async function notifyTypingStop(s: Session, teamId: string): Promise<void> {
    const payload = JSON.stringify({ k: "typing", teamId, adultId: s.claims.sub, typing: false });
    try {
      await asUser(
        sql,
        { claims: s.claims, requestId: s.requestId },
        (tx) => tx`select pg_notify('sm_chat', ${payload}::text)`,
      );
    } catch {
      // Best effort: the line fades by itself after CHAT_TYPING_SHOW_MS.
    }
  }

  /** On leave: only when this socket typed within the time the line shows. */
  async function clearTypingOnLeave(s: Session, w: Watch): Promise<void> {
    if (!w.canPost || s.lastTypingAt === 0 || now() - s.lastTypingAt >= CHAT_TYPING_SHOW_MS) return;
    await notifyTypingStop(s, w.teamId);
  }

  async function leave(s: Session, w: Watch): Promise<void> {
    await clearTypingOnLeave(s, w);
    await unwatchInDb(s, w.viewerId);
  }

  function closeFromServer(s: Session, code: number, reason: string): void {
    if (s.closed) return;
    const was = finish(s, code);
    if (code === CHAT_LIVE_CLOSE.protocol) count("protocolErrors");
    try {
      s.ws.close(code, reason);
    } catch {
      // Already closed.
    }
    // Presence is only cleared when the session itself is still good (4001 means it is gone).
    if (was && code !== CHAT_LIVE_CLOSE.reauth) void leave(s, was);
  }

  /** Ping each socket; no pong since the last ping means a dead peer: terminate and finish like a close. */
  function pingTick(s: Session): void {
    if (s.closed) return;
    if (!s.alive) {
      const was = finish(s, 1006);
      try {
        s.raw.terminate?.();
      } catch {
        // Already gone.
      }
      if (was) void leave(s, was);
      return;
    }
    s.alive = false;
    try {
      s.raw.ping?.();
    } catch {
      // The next tick terminates it.
    }
  }

  function register(s: Session, w: Watch): void {
    unregister(s);
    s.watch = w;
    s.announced = false;
    let set = byTeam.get(w.teamId);
    if (!set) {
      set = new Set();
      byTeam.set(w.teamId, set);
    }
    set.add(s);
    s.revalidateTimer = setInterval(() => void revalidate(s), revalidateMs);
  }

  async function chatWatch(s: Session, w: Pick<Watch, "teamId" | "viewerId">) {
    const rows = await asUser(
      sql,
      { claims: s.claims, requestId: s.requestId },
      (tx) => tx`select * from app.chat_watch(${w.teamId}::uuid, ${w.viewerId}::uuid)`,
    );
    const row = rows[0] as { can_read?: boolean; can_post?: boolean } | undefined;
    return { canRead: row?.can_read === true, canPost: row?.can_post === true };
  }

  /**
   * The re-check: access only, no `chat_viewer` write (presence is renewed by the client's watch and `/changes`). A session that
   * has ended answers `live = false`.
   */
  async function chatAccess(s: Session, teamId: string) {
    const rows = await asUser(
      sql,
      { claims: s.claims, requestId: s.requestId },
      (tx) =>
        tx`select authz.current_auth_user_id() is not null as live, authz.can_read_chat(${teamId}::uuid) as can_read, authz.can_post_chat(${teamId}::uuid) as can_post`,
    );
    const row = rows[0] as { live?: boolean; can_read?: boolean; can_post?: boolean } | undefined;
    return {
      live: row?.live === true,
      canRead: row?.can_read === true,
      canPost: row?.can_post === true,
    };
  }

  async function revalidate(s: Session): Promise<void> {
    const w = s.watch;
    if (s.closed || !w || s.revalidating) return;
    s.revalidating = true;
    try {
      const r = await chatAccess(s, w.teamId);
      if (s.closed || s.watch !== w) return;
      if (!r.live) {
        closeFromServer(s, CHAT_LIVE_CLOSE.reauth, "session ended");
      } else if (!r.canRead) {
        unregister(s);
        count("denied");
        send(s, { t: "denied", teamId: w.teamId });
      } else {
        w.canPost = w.canPost && r.canPost;
      }
    } catch (err) {
      if (isSessionEnded(err)) closeFromServer(s, CHAT_LIVE_CLOSE.reauth, "session ended");
      // Any other failure: keep the session and try again at the next tick.
    } finally {
      s.revalidating = false;
    }
  }

  async function doWatch(s: Session, m: { teamId: string; viewerId: string }): Promise<void> {
    const old = s.watch;
    try {
      const r = await chatWatch(s, m);
      if (s.closed) return;
      if (!r.canRead) {
        unregister(s);
        count("denied");
        send(s, { t: "denied", teamId: m.teamId });
        return;
      }
      register(s, { teamId: m.teamId, viewerId: m.viewerId, canPost: r.canPost });
      if (isListening()) {
        send(s, { t: "watching", teamId: m.teamId, canPost: r.canPost });
        s.announced = true;
      }
      if (old && old.viewerId !== m.viewerId) await unwatchInDb(s, old.viewerId);
    } catch (err) {
      if (isSessionEnded(err)) closeFromServer(s, CHAT_LIVE_CLOSE.reauth, "session ended");
      else closeFromServer(s, CLOSE_INTERNAL, "error");
    }
  }

  async function doTyping(s: Session): Promise<void> {
    const w = s.watch;
    if (s.closed || !w || !w.canPost) return;
    const t = now();
    s.typingAt = s.typingAt.filter((at) => t - at < TYPING_WINDOW_MS);
    if (s.typingAt.length >= TYPING_LIMIT) return;
    s.typingAt.push(t);
    s.lastTypingAt = t;
    try {
      await asUser(
        sql,
        { claims: s.claims, requestId: s.requestId },
        (tx) => tx`select app.chat_typing(${w.teamId}::uuid)`,
      );
    } catch (err) {
      if (isSessionEnded(err)) closeFromServer(s, CHAT_LIVE_CLOSE.reauth, "session ended");
      // Typing is best effort.
    }
  }

  async function doTypingStop(s: Session): Promise<void> {
    const w = s.watch;
    if (s.closed || !w || !w.canPost) return;
    s.lastTypingAt = 0;
    await notifyTypingStop(s, w.teamId);
  }

  async function doUnwatch(s: Session): Promise<void> {
    const w = s.watch;
    if (!w) return;
    unregister(s);
    await leave(s, w);
  }

  /** Trailing-edge coalescing: the first notify of a burst starts the timer, the rest ride on it. */
  function ring(s: Session, teamId: string): void {
    if (s.closed || s.coalesceTimer) return;
    s.coalesceTimer = setTimeout(() => {
      s.coalesceTimer = null;
      if (s.watch?.teamId === teamId) send(s, { t: "changed", teamId });
    }, coalesceMs);
  }

  return {
    open(ws, claims, requestId) {
      const s: Session = {
        ws,
        raw: (ws.raw ?? {}) as RawSocket,
        alive: true,
        pingTimer: null,
        announced: false,
        watchAt: [],
        lastTypingAt: 0,
        claims,
        requestId,
        watch: null,
        closed: false,
        expiryTimer: null,
        revalidateTimer: null,
        coalesceTimer: null,
        typingAt: [],
        queue: Promise.resolve(),
        revalidating: false,
      };
      const mine = byAdult.get(claims.sub) ?? [];
      byAdult.set(claims.sub, mine);
      while (mine.length >= MAX_SOCKETS_PER_ADULT) {
        const oldest = mine.shift();
        if (oldest) closeFromServer(oldest, CLOSE_POLICY, "too many connections");
      }
      mine.push(s);
      sessions.add(s);
      s.raw.on?.("pong", () => {
        s.alive = true;
      });
      s.pingTimer = setInterval(() => pingTick(s), pingMs);
      count("opened");
      log.info({ event: "chat_live_open" });
      s.expiryTimer = setTimeout(
        () => closeFromServer(s, CHAT_LIVE_CLOSE.reauth, "token expired"),
        Math.max(0, claims.exp * 1000 - now()),
      );
      send(s, { t: "ready" });
      return {
        onMessage(raw: string): Promise<void> {
          if (s.closed) return Promise.resolve();
          let msg: ChatLiveClientMessage | null = null;
          if (typeof raw === "string" && Buffer.byteLength(raw, "utf8") <= MAX_MESSAGE_BYTES) {
            try {
              const parsed = ChatLiveClientMessage.safeParse(JSON.parse(raw));
              msg = parsed.success ? parsed.data : null;
            } catch {
              msg = null;
            }
          }
          if (msg === null) {
            closeFromServer(s, CHAT_LIVE_CLOSE.protocol, "protocol");
            return Promise.resolve();
          }
          const m = msg;
          if (m.t === "watch" || m.t === "unwatch") {
            const t = now();
            s.watchAt = s.watchAt.filter((at) => t - at < WATCH_WINDOW_MS);
            if (s.watchAt.length >= WATCH_LIMIT) {
              closeFromServer(s, CHAT_LIVE_CLOSE.protocol, "protocol");
              return Promise.resolve();
            }
            s.watchAt.push(t);
          }
          const run = s.queue.then(async () => {
            if (s.closed) return;
            if (m.t === "watch") await doWatch(s, m);
            else if (m.t === "typing") await doTyping(s);
            else if (m.t === "typing_stop") await doTypingStop(s);
            else await doUnwatch(s);
          });
          s.queue = run.catch(() => undefined);
          return s.queue;
        },
        async onClose(): Promise<void> {
          const was = finish(s, CLOSE_NORMAL);
          if (was) await leave(s, was);
        },
      };
    },

    onNotify(payload) {
      let json: unknown;
      try {
        json = JSON.parse(payload);
      } catch {
        return;
      }
      const parsed = Notify.safeParse(json);
      if (!parsed.success) return;
      const n = parsed.data;
      if (n.k === "resync") {
        for (const s of sessions) {
          if (!s.watch) continue;
          // A watch that was held back while LISTEN was down is announced now; the others get the catch-up hint.
          if (!s.announced && isListening()) {
            send(s, { t: "watching", teamId: s.watch.teamId, canPost: s.watch.canPost });
            s.announced = true;
          }
          ring(s, s.watch.teamId);
        }
        return;
      }
      const watchers = byTeam.get(n.teamId);
      if (!watchers) return;
      for (const s of watchers) {
        if (n.k === "changed") ring(s, n.teamId);
        else if (s.claims.sub !== n.adultId)
          send(
            s,
            n.typing === false
              ? { t: "typing", teamId: n.teamId, adultId: n.adultId, typing: false }
              : { t: "typing", teamId: n.teamId, adultId: n.adultId },
          );
      }
    },

    async stop() {
      for (const s of [...sessions]) {
        finish(s, CLOSE_GOING_AWAY);
        try {
          s.ws.close(CLOSE_GOING_AWAY, "going away");
        } catch {
          // Already closed.
        }
      }
      sessions.clear();
      byTeam.clear();
      byAdult.clear();
    },

    size: () => sessions.size,
  };
}
