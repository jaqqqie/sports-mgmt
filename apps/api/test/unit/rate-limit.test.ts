/**
 * T025 rate limiter (contracts/api.md "Rate limits": in memory per process, keyed by adult id, or by IP when
 * unauthenticated). Tests-first: `src/middleware/rate-limit.ts` does not exist yet.
 *
 * Interface: createRateLimiter({ now: () => number }) ->
 *   { check(key: string, rules: Array<{ limit: number; windowMs: number }>): { allowed: boolean; retryAfterSeconds: number } }
 * A request is allowed only if every rule has room; `retryAfterSeconds` (an integer >= 1) is set when denied.
 * The route-level table (10/min and 50/day for lookup/accept/decline, 20/day for create/reshare, 120/min otherwise)
 * is exercised end to end in integration/invites.test.ts.
 */
import { describe, expect, it } from "vitest";
import { createRateLimiter } from "../../src/middleware/rate-limit.js";

const MIN = 60_000;
const DAY = 24 * 60 * MIN;

describe("rate limiter [FR-002, contracts/api.md]", () => {
  it("allows the limit, denies the next, and says when to retry", () => {
    let t = 1_000_000;
    const rl = createRateLimiter({ now: () => t });
    const rules = [{ limit: 10, windowMs: MIN }];
    for (let i = 0; i < 10; i++) expect(rl.check("adult-1", rules).allowed).toBe(true);
    const denied = rl.check("adult-1", rules);
    expect(denied.allowed).toBe(false);
    expect(Number.isInteger(denied.retryAfterSeconds)).toBe(true);
    expect(denied.retryAfterSeconds).toBeGreaterThanOrEqual(1);
    expect(denied.retryAfterSeconds).toBeLessThanOrEqual(60);
    t += MIN + 1;
    expect(rl.check("adult-1", rules).allowed).toBe(true);
  });

  it("keeps keys apart (per adult, per IP)", () => {
    const rl = createRateLimiter({ now: () => 0 });
    const rules = [{ limit: 1, windowMs: MIN }];
    expect(rl.check("adult-1", rules).allowed).toBe(true);
    expect(rl.check("adult-1", rules).allowed).toBe(false);
    expect(rl.check("adult-2", rules).allowed).toBe(true);
    expect(rl.check("ip:203.0.113.9", rules).allowed).toBe(true);
  });

  it("applies every rule: 10 per minute AND 50 per day", () => {
    let t = 0;
    const rl = createRateLimiter({ now: () => t });
    const rules = [
      { limit: 10, windowMs: MIN },
      { limit: 50, windowMs: DAY },
    ];
    let allowed = 0;
    for (let minute = 0; minute < 10; minute++) {
      for (let i = 0; i < 10; i++) if (rl.check("a", rules).allowed) allowed++;
      t += MIN + 1;
    }
    expect(allowed).toBe(50);
    const denied = rl.check("a", rules);
    expect(denied.allowed).toBe(false);
    expect(denied.retryAfterSeconds).toBeGreaterThan(60);
    t += DAY;
    expect(rl.check("a", rules).allowed).toBe(true);
  });

  it("caps the number of keys and evicts the oldest-inserted first", () => {
    const rl = createRateLimiter({ now: () => 0, maxKeys: 3 });
    const rules = [{ limit: 1, windowMs: MIN }];
    for (const k of ["k1", "k2", "k3", "k4"]) expect(rl.check(k, rules).allowed).toBe(true);
    // k1 was evicted, so it starts fresh; k4 is still limited.
    expect(rl.check("k4", rules).allowed).toBe(false);
    expect(rl.check("k1", rules).allowed).toBe(true);
  });

  it("sweeps keys whose newest hit is outside the window, not only those idle for a day", () => {
    let t = 0;
    const rl = createRateLimiter({ now: () => t, maxKeys: 6000 });
    const rules = [{ limit: 1, windowMs: MIN }];
    rl.check("old", rules);
    t += 2 * MIN;
    // The sweep runs on the 5,000th check ("old" was the first), so by then "old" must be gone
    // even though it is far less than a day old: 5,000 fill keys remain, not 5,001.
    for (let i = 0; i < 4_999; i++) rl.check(`fill-${i}`, rules);
    expect(rl.size()).toBe(4_999);
  });
});
