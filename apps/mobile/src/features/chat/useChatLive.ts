import {
  CHAT_FALLBACK_REFETCH_MS,
  CHAT_TYPING_SEND_EVERY_MS,
  ChatLiveServerMessage,
} from "@sm/contracts";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { getAccessToken } from "@/auth/session";
import { getConfig } from "@/config";
import { useIsScreenFocused } from "@/features/common/useIsFocused";

/** Reconnect after 1, 2, 5, 10, then every 30 seconds (research R3; not measured). */
const BACKOFF_MS = [1_000, 2_000, 5_000, 10_000, 30_000] as const;

/** React Native's `WebSocket` takes request headers as a third argument, which the DOM typings don't have. */
type NativeWebSocket = new (
  url: string,
  protocols?: string | string[] | null,
  options?: { headers?: Record<string, string> },
) => WebSocket;

/**
 * The live socket of an open room (contracts "Live socket", ADR 0018; research R3). It carries ids and event names only: `changed`
 * makes the room read `changes` through the normal RLS route, `denied` re-reads the header (whose 404 is lost access), `typing` names an
 * adult who is typing.
 *  - Connects while the room's screen is in front and the app is active (`AppState`), with the session's bearer token in a header;
 *    closes when either stops. After a close it reconnects with backoff and a fresh token (the server closes with 4001 at token
 *    expiry); the first `watching` after a gap also reads `changes`, since a `changed` in the gap was never sent.
 *  - While not watching (connecting, closed, denied) the room is read every `CHAT_FALLBACK_REFETCH_MS` instead.
 *  - `sendTyping` sends `{ t: "typing" }` at most once per `CHAT_TYPING_SEND_EVERY_MS`, and only while watching. `sendTypingStop` sends
 *    `{ t: "typing_stop" }` at once (the composer was cleared or sent) and lets the next keystroke send `typing` again; leaving the room
 *    (or the screen losing focus) sends it too, just before the socket closes (US3-3: the others' line goes at once).
 * `viewerId` is made once per opened room and marks this screen's presence (it suppresses this room's push while it is open).
 */
export function useChatLive(opts: {
  teamId: string;
  viewerId: string;
  enabled: boolean;
  onChanged: () => void;
  onDenied: () => void;
  /** `typing` is false when that adult stopped (the server's `typing: false`): the line goes at once. */
  onTyping: (adultId: string, typing: boolean) => void;
}): { watching: boolean; sendTyping: () => void; sendTypingStop: () => void } {
  const { teamId, viewerId, enabled } = opts;
  const [watching, setWatching] = useState(false);
  const focused = useIsScreenFocused();
  const [active, setActive] = useState(AppState.currentState === "active");
  const cb = useRef(opts);
  cb.current = opts;
  const socket = useRef<WebSocket | null>(null);
  const canPost = useRef(false);
  const lastTyping = useRef(0);

  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => setActive(s === "active"));
    return () => sub.remove();
  }, []);

  const run = enabled && focused && active;

  useEffect(() => {
    if (!run) return;
    let dead = false;
    let attempt = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let everWatched = false;

    const schedule = () => {
      if (dead) return;
      const wait = BACKOFF_MS[Math.min(attempt, BACKOFF_MS.length - 1)] ?? 30_000;
      attempt += 1;
      timer = setTimeout(() => void connect(), wait);
    };

    const connect = async () => {
      let token: string | null = null;
      try {
        token = await getAccessToken();
      } catch {
        token = null;
      }
      if (dead) return;
      if (!token) {
        schedule();
        return;
      }
      const url = `${getConfig().apiBaseUrl.replace(/^http/, "ws")}/v1/chat/live`;
      const Socket = WebSocket as unknown as NativeWebSocket; // read now: tests install a stand-in
      const ws = new Socket(url, undefined, { headers: { Authorization: `Bearer ${token}` } });
      socket.current = ws;
      ws.onmessage = (e) => {
        let parsed: unknown;
        try {
          parsed = JSON.parse(String(e.data));
        } catch {
          return;
        }
        const msg = ChatLiveServerMessage.safeParse(parsed);
        if (!msg.success || dead) return;
        const m = msg.data;
        if (m.t === "ready") {
          ws.send(JSON.stringify({ t: "watch", teamId, viewerId }));
        } else if (m.t === "watching" && m.teamId === teamId) {
          attempt = 0;
          canPost.current = m.canPost;
          setWatching(true);
          if (everWatched) cb.current.onChanged(); // catch up on what the gap missed
          everWatched = true;
        } else if (m.t === "denied" && m.teamId === teamId) {
          setWatching(false);
          cb.current.onDenied();
        } else if (m.t === "changed" && m.teamId === teamId) {
          cb.current.onChanged();
        } else if (m.t === "typing" && m.teamId === teamId) {
          cb.current.onTyping(m.adultId, m.typing !== false);
        }
      };
      ws.onclose = () => {
        if (socket.current === ws) socket.current = null;
        setWatching(false);
        if (!dead) schedule();
      };
      ws.onerror = () => {
        // A close follows; nothing to show.
      };
    };

    void connect();
    return () => {
      dead = true;
      if (timer) clearTimeout(timer);
      const ws = socket.current;
      socket.current = null;
      setWatching(false);
      try {
        if (ws?.readyState === 1 && canPost.current) ws.send(JSON.stringify({ t: "typing_stop" }));
        ws?.close(1000);
      } catch {
        // already closed
      }
    };
  }, [run, teamId, viewerId]);

  // The fallback: read the room on a timer while the socket isn't watching.
  useEffect(() => {
    if (!run || watching) return;
    const id = setInterval(() => cb.current.onChanged(), CHAT_FALLBACK_REFETCH_MS);
    return () => clearInterval(id);
  }, [run, watching]);

  const sendTyping = useCallback(() => {
    const ws = socket.current;
    if (!watching || !canPost.current || !ws || ws.readyState !== 1) return;
    const now = Date.now();
    if (now - lastTyping.current < CHAT_TYPING_SEND_EVERY_MS) return;
    lastTyping.current = now;
    ws.send(JSON.stringify({ t: "typing" }));
  }, [watching]);

  const sendTypingStop = useCallback(() => {
    const ws = socket.current;
    lastTyping.current = 0;
    if (!watching || !canPost.current || !ws || ws.readyState !== 1) return;
    ws.send(JSON.stringify({ t: "typing_stop" }));
  }, [watching]);

  return { watching, sendTyping, sendTypingStop };
}
