/**
 * 012: a controllable `WebSocket` stand-in installed on `global` (plan "Tests-first"; contracts "Live socket").
 *
 * `const socket = installFakeSocket()` replaces `globalThis.WebSocket` for the test (restored by the cleanup `renderApp`'s
 * `afterEach` runs). The app's `new WebSocket(url, protocols?, { headers })` makes a `FakeWebSocket` that stays `CONNECTING` until the
 * test says so; nothing happens by itself, so a test controls the order of events:
 *   `socket.sockets`            every socket the app made, oldest first (`socket.latest()`; `socket.open()` on the latest)
 *   `s.open()`                  readyState OPEN, `onopen` / "open" listeners run
 *   `s.receive(msg)`            a server message (`ChatLiveServerMessage`), delivered as a `message` event with JSON data
 *   `s.serverClose(code)`       the server closes (4001 reauth, 4008 protocol, 1001 going away): `onclose` / "close" listeners run
 *   `s.sent()`                  what the app sent, parsed (`ChatLiveClientMessage[]`); `s.sentRaw` the strings
 *   `s.closedByApp`             the code the app closed with, or null
 * `socket.connect(teamId)`: open the latest socket, deliver `{ t: "ready" }`, and (once the app sent `watch` for `teamId`) answer
 * `{ t: "watching", teamId, canPost: true }`; it returns the viewer id the app sent, so a test can match `?viewer=` on `/changes`.
 * The app owns the order (it may send `watch` on open or after `ready`), so `connect` waits for the `watch` message rather than assuming.
 */
import { act } from "@testing-library/react-native";
import { onCleanup } from "./fake-api/cleanup";

export class FakeWebSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  readonly CONNECTING = 0;
  readonly OPEN = 1;
  readonly CLOSING = 2;
  readonly CLOSED = 3;
  readyState = 0;
  onopen: ((e: unknown) => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onclose: ((e: { code: number; reason: string; wasClean: boolean }) => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  readonly sentRaw: string[] = [];
  closedByApp: number | null = null;
  private listeners = new Map<string, Set<(e: never) => void>>();

  constructor(
    readonly url: string,
    readonly protocols?: unknown,
    readonly options?: { headers?: Record<string, string> },
  ) {
    registry.sockets.push(this);
  }
  addEventListener(type: string, fn: (e: never) => void) {
    const set = this.listeners.get(type) ?? new Set();
    set.add(fn);
    this.listeners.set(type, set);
  }
  removeEventListener(type: string, fn: (e: never) => void) {
    this.listeners.get(type)?.delete(fn);
  }
  send(data: string) {
    if (this.readyState !== 1) throw new Error("INVALID_STATE_ERR: socket is not open");
    this.sentRaw.push(String(data));
  }
  close(code = 1000) {
    if (this.readyState === 3) return;
    this.closedByApp = code;
    this.readyState = 3;
    this.fire("close", { code, reason: "", wasClean: true });
  }
  private fire(type: "open" | "message" | "close" | "error", event: object) {
    const handler = {
      open: this.onopen,
      message: this.onmessage,
      close: this.onclose,
      error: this.onerror,
    }[type];
    (handler as ((e: object) => void) | null)?.(event);
    for (const fn of this.listeners.get(type) ?? []) (fn as (e: object) => void)(event);
  }

  /* ---- test controls ---- */
  async open() {
    await act(async () => {
      this.readyState = 1;
      this.fire("open", {});
    });
  }
  async receive(msg: object) {
    await act(async () => {
      this.fire("message", { data: JSON.stringify(msg) });
    });
  }
  async serverClose(code: number) {
    await act(async () => {
      this.readyState = 3;
      this.fire("close", { code, reason: "", wasClean: code === 1000 });
    });
  }
  sent(): Array<Record<string, unknown>> {
    return this.sentRaw.map((s) => JSON.parse(s) as Record<string, unknown>);
  }
}

const registry: { sockets: FakeWebSocket[] } = { sockets: [] };

export interface FakeSocketControl {
  readonly sockets: readonly FakeWebSocket[];
  latest(): FakeWebSocket;
  /** Open the latest socket, deliver `ready`, wait for the app's `watch`, answer `watching`. Returns the viewer id. */
  connect(teamId: string, opts?: { canPost?: boolean }): Promise<string>;
}

export function installFakeSocket(): FakeSocketControl {
  registry.sockets = [];
  const original = (globalThis as { WebSocket?: unknown }).WebSocket;
  (globalThis as { WebSocket?: unknown }).WebSocket = FakeWebSocket;
  onCleanup(() => {
    (globalThis as { WebSocket?: unknown }).WebSocket = original;
    registry.sockets = [];
  });
  const control: FakeSocketControl = {
    get sockets() {
      return registry.sockets;
    },
    latest() {
      const s = registry.sockets.at(-1);
      if (!s) throw new Error("the app has not opened a socket");
      return s;
    },
    async connect(teamId, opts = {}) {
      const s = control.latest();
      await s.open();
      await s.receive({ t: "ready" });
      // The app sends `watch` on open or on `ready`; give its effects a few turns to do it.
      for (let i = 0; i < 20 && !s.sent().some((m) => m.t === "watch"); i++) {
        await act(async () => {
          await new Promise<void>((r) => setTimeout(r, 0));
        });
      }
      const watch = s.sent().find((m) => m.t === "watch");
      if (!watch || watch.teamId !== teamId)
        throw new Error(`the app did not send watch for ${teamId}: ${s.sentRaw.join(" ")}`);
      await s.receive({ t: "watching", teamId, canPost: opts.canPost ?? true });
      return String(watch.viewerId);
    },
  };
  return control;
}
