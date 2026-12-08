/**
 * [T111, ADR 0018] `createChatListener` with a fake connection under fake timers: LISTEN is retried with backoff after a failed
 * connect and after a dropped connection, `isListening()` follows, every successful listen sends `resync`, notifications pass
 * through, and `stop()` leaves no timer behind.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createChatListener, type ListenConnect } from "../../src/live/listener.js";
import { createLogger } from "../../src/middleware/logging.js";

interface Conn {
  failListen: boolean;
  ended: boolean;
  notify: (p: string) => void;
  close: () => void;
}
let conns: Conn[];
let failNext: number;
const connect: ListenConnect = ({ onNotify, onClose }) => {
  const c: Conn = { failListen: failNext > 0, ended: false, notify: onNotify, close: onClose };
  if (failNext > 0) failNext -= 1;
  conns.push(c);
  return {
    listen: () => (c.failListen ? Promise.reject(new Error("refused")) : Promise.resolve()),
    end: async () => {
      c.ended = true;
    },
  };
};
const log = createLogger({ write: () => {} }, "info");
const make = (onNotify: (p: string) => void) =>
  createChatListener({
    databaseListenUrl: "postgres://unused",
    live: { onNotify },
    log,
    connect,
    backoffStartMs: 1_000,
    backoffMaxMs: 4_000,
  });

beforeEach(() => {
  vi.useFakeTimers();
  conns = [];
  failNext = 0;
});
afterEach(() => vi.useRealTimers());

describe("chat listener", () => {
  it("listens, sends resync, passes notifications through and stops cleanly", async () => {
    const got: string[] = [];
    const l = make((p) => got.push(p));
    expect(l.isListening()).toBe(false);
    await l.start();
    expect(l.isListening()).toBe(true);
    expect(got).toEqual(['{"k":"resync"}']);
    conns[0]?.notify('{"k":"changed"}');
    expect(got).toHaveLength(2);
    await l.stop();
    expect(l.isListening()).toBe(false);
    expect(conns[0]?.ended).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("retries a failed connect with doubling backoff capped at the maximum", async () => {
    failNext = 3;
    const got: string[] = [];
    const l = make((p) => got.push(p));
    await l.start();
    expect(l.isListening()).toBe(false);
    await vi.advanceTimersByTimeAsync(999);
    expect(conns).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(conns).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(conns).toHaveLength(3);
    expect(l.isListening()).toBe(false);
    await vi.advanceTimersByTimeAsync(4_000);
    expect(conns).toHaveLength(4);
    expect(l.isListening()).toBe(true);
    expect(got).toEqual(['{"k":"resync"}']);
    await l.stop();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("a dropped connection turns isListening off, reconnects on a fresh connection and resyncs; stale notifications are ignored", async () => {
    const got: string[] = [];
    const l = make((p) => got.push(p));
    await l.start();
    conns[0]?.close();
    expect(l.isListening()).toBe(false);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(conns).toHaveLength(2);
    expect(conns[0]?.ended).toBe(true);
    expect(l.isListening()).toBe(true);
    expect(got).toEqual(['{"k":"resync"}', '{"k":"resync"}']);
    conns[0]?.notify('{"k":"changed"}');
    expect(got).toHaveLength(2);
    await l.stop();
  });

  it("stop() while a retry is waiting cancels it", async () => {
    failNext = 1;
    const l = make(() => {});
    await l.start();
    await l.stop();
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(conns).toHaveLength(1);
  });
});
