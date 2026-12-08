import type { Logger } from "pino";
import postgres from "postgres";
import type { ChatLive } from "./chat-live.js";

export interface ChatListener {
  start(): Promise<void>;
  stop(): Promise<void>;
  /** The LISTEN connection is up now (T111). */
  isListening(): boolean;
}

/** One LISTEN connection: `listen()` rejects when it cannot connect; `onclose` fires when it drops. */
export interface ListenConnection {
  listen(): Promise<void>;
  end(): Promise<void>;
}
export type ListenConnect = (handlers: {
  onNotify: (payload: string) => void;
  onClose: () => void;
}) => ListenConnection;

const BACKOFF_START_MS = 1_000;
const BACKOFF_MAX_MS = 30_000;

function postgresConnect(databaseListenUrl: string): ListenConnect {
  return ({ onNotify, onClose }) => {
    // `onnotify` is read by postgres.js (it is what `sql.listen` uses inside) but missing from its type declarations.
    const options: postgres.Options<Record<string, postgres.PostgresType>> & {
      onnotify: (channel: string, payload: string) => void;
    } = {
      max: 1,
      prepare: false,
      max_lifetime: null,
      fetch_types: false,
      onnotice: () => {},
      onnotify: (_channel: string, payload: string) => onNotify(payload),
      onclose: () => onClose(),
      connection: { application_name: "sm-api-listen" },
    };
    const sql = postgres(databaseListenUrl, options);
    return {
      async listen() {
        await sql`listen sm_chat`;
      },
      async end() {
        await sql.end({ timeout: 2 });
      },
    };
  };
}

/**
 * The process's one LISTEN connection (ADR 0018): a dedicated postgres.js instance with `max: 1` on `databaseListenUrl`, outside
 * the request pool. A failure to connect, or a connection that drops, is retried with backoff (1 s doubling to 30 s) on a fresh
 * connection, and `isListening()` says whether it is up. Every successful listen sends `resync` (NOTIFYs during a gap are lost,
 * and held-back `watching` messages go out). Until then live hints stop and the app's polling fallback carries on.
 */
export function createChatListener(deps: {
  databaseListenUrl: string;
  live: Pick<ChatLive, "onNotify">;
  log: Logger;
  /** Tests inject a fake connection. */
  connect?: ListenConnect;
  backoffStartMs?: number;
  backoffMaxMs?: number;
}): ChatListener {
  const { live, log } = deps;
  const connect = deps.connect ?? postgresConnect(deps.databaseListenUrl);
  const startMs = deps.backoffStartMs ?? BACKOFF_START_MS;
  const maxMs = deps.backoffMaxMs ?? BACKOFF_MAX_MS;
  let listening = false;
  let stopped = false;
  let current: ListenConnection | null = null;
  let retry: ReturnType<typeof setTimeout> | null = null;
  let delay = startMs;

  function scheduleRetry(): void {
    if (stopped || retry) return;
    const wait = delay;
    delay = Math.min(delay * 2, maxMs);
    retry = setTimeout(() => {
      retry = null;
      void attempt();
    }, wait);
  }

  async function attempt(): Promise<void> {
    if (stopped) return;
    const old = current;
    current = null;
    if (old) void old.end().catch(() => undefined);
    const conn = connect({
      onNotify: (payload) => {
        if (current === conn) live.onNotify(payload);
      },
      onClose: () => {
        if (current !== conn || stopped) return;
        listening = false;
        log.warn({ event: "listen_closed" }, "chat listener lost its connection");
        scheduleRetry();
      },
    });
    current = conn;
    try {
      await conn.listen();
      if (stopped || current !== conn) return;
      listening = true;
      delay = startMs;
      live.onNotify('{"k":"resync"}');
    } catch {
      if (current !== conn) return;
      listening = false;
      if (!stopped) log.error({ event: "listen_failed" }, "chat listener failed");
      scheduleRetry();
    }
  }

  return {
    start: attempt,
    isListening: () => listening,
    async stop() {
      stopped = true;
      listening = false;
      if (retry) clearTimeout(retry);
      retry = null;
      const conn = current;
      current = null;
      if (conn) await conn.end();
    },
  };
}
