import type { MiddlewareHandler } from "hono";
import { vars } from "../context.js";
import { ApiProblem } from "./errors.js";

export interface RateRule {
  limit: number;
  windowMs: number;
}

export interface RateCheck {
  allowed: boolean;
  /** Integer >= 1 when denied; 0 when allowed. */
  retryAfterSeconds: number;
}

export interface RateLimiter {
  check(key: string, rules: RateRule[]): RateCheck;
}

export const MINUTE_MS = 60_000;
export const DAY_MS = 24 * 60 * MINUTE_MS;

/** contracts/api.md "Rate limits". */
export const DEFAULT_RULES: RateRule[] = [{ limit: 120, windowMs: MINUTE_MS }];
export const INVITE_LOOKUP_RULES: RateRule[] = [
  { limit: 10, windowMs: MINUTE_MS },
  { limit: 50, windowMs: DAY_MS },
];
export const CLUB_SEARCH_RULES: RateRule[] = [
  { limit: 30, windowMs: MINUTE_MS },
  { limit: 300, windowMs: DAY_MS },
];
/** 046: a public club's sign-up is open to strangers; far above a family's need. */
export const REGISTER_RULES: RateRule[] = [
  { limit: 10, windowMs: MINUTE_MS },
  { limit: 50, windowMs: DAY_MS },
];
/** 047: a parent reading and saving a child's details: health notes and addresses, so well under the default. */
export const DETAILS_RULES: RateRule[] = [
  { limit: 30, windowMs: MINUTE_MS },
  { limit: 200, windowMs: DAY_MS },
];
/** 047: an admin opening private details, one family at a time. */
export const PRIVATE_DETAILS_RULES: RateRule[] = [
  { limit: 60, windowMs: MINUTE_MS },
  { limit: 500, windowMs: DAY_MS },
];
/** 048: a coach's phone downloading its health notes (at launch, on return, at most once a minute) and reporting openings. */
export const EMERGENCY_RULES: RateRule[] = [
  { limit: 20, windowMs: MINUTE_MS },
  { limit: 300, windowMs: DAY_MS },
];
/** 049: an admin adding PDFs, up to 5 MB each. */
export const WAIVER_UPLOAD_RULES: RateRule[] = [
  { limit: 10, windowMs: MINUTE_MS },
  { limit: 40, windowMs: DAY_MS },
];
/** 049: every PDF sent to a phone: a family reads about six at a sign-up. */
export const WAIVER_OPEN_RULES: RateRule[] = [
  { limit: 30, windowMs: MINUTE_MS },
  { limit: 300, windowMs: DAY_MS },
];
/** 051: a league inviting who runs each of its clubs: up to 50 in one sitting, with retries. */
export const CLUB_INVITE_RULES: RateRule[] = [
  { limit: 30, windowMs: MINUTE_MS },
  { limit: 200, windowMs: DAY_MS },
];
export const INVITE_CREATE_RULES: RateRule[] = [{ limit: 20, windowMs: DAY_MS }];

/**
 * In-memory sliding-window limiter, per process. A request is allowed only if every rule has room,
 * and only allowed requests are counted.
 */
export const MAX_RATE_KEYS = 50_000;

export function createRateLimiter(
  opts: { now?: () => number; maxKeys?: number } = {},
): RateLimiter & { size(): number } {
  const now = opts.now ?? Date.now;
  const maxKeys = opts.maxKeys ?? MAX_RATE_KEYS;
  const hits = new Map<string, number[]>();
  /** The longest window each key was last checked with: the sweep drops a key once its newest hit is older. */
  const windows = new Map<string, number>();
  let sinceSweep = 0;

  function sweep(t: number): void {
    for (const [key, list] of hits) {
      const last = list[list.length - 1];
      if (last === undefined || last <= t - (windows.get(key) ?? DAY_MS)) {
        hits.delete(key);
        windows.delete(key);
      }
    }
  }

  function store(key: string, list: number[], maxWindow: number): void {
    // Re-insert so Map order tracks the most recent write, then evict the oldest-inserted keys.
    hits.delete(key);
    hits.set(key, list);
    windows.set(key, maxWindow);
    while (hits.size > maxKeys) {
      const oldest = hits.keys().next().value as string;
      hits.delete(oldest);
      windows.delete(oldest);
    }
  }

  return {
    size: () => hits.size,
    check(key, rules) {
      const t = now();
      if (++sinceSweep >= 5_000) {
        sinceSweep = 0;
        sweep(t);
      }
      const maxWindow = Math.max(...rules.map((r) => r.windowMs));
      const list = (hits.get(key) ?? []).filter((ts) => ts > t - maxWindow);
      let retryMs = 0;
      for (const rule of rules) {
        const inWindow = list.filter((ts) => ts > t - rule.windowMs);
        if (inWindow.length >= rule.limit) {
          // The slot frees when the (count - limit + 1)-th oldest hit leaves the window.
          const freeing = inWindow[inWindow.length - rule.limit] as number;
          retryMs = Math.max(retryMs, freeing + rule.windowMs - t);
        }
      }
      if (retryMs > 0) {
        store(key, list, maxWindow);
        return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil(retryMs / 1000)) };
      }
      list.push(t);
      store(key, list, maxWindow);
      return { allowed: true, retryAfterSeconds: 0 };
    },
  };
}

/**
 * Per-route limit keyed by the verified adult (or the IP, via `keyOf`). Add it to a route after auth:
 * `app.post("/invites/lookup", rateLimit(limiter, "invite-lookup", INVITE_LOOKUP_RULES), handler)`.
 */
export function rateLimit(
  limiter: RateLimiter,
  bucket: string,
  rules: RateRule[],
  keyOf: (c: Parameters<MiddlewareHandler>[0]) => string = (c) =>
    String(vars(c).get("adultId") ?? "anonymous"),
): MiddlewareHandler {
  return async (c, next) => {
    const result = limiter.check(`${bucket}:${keyOf(c)}`, rules);
    if (!result.allowed) {
      throw new ApiProblem(429, "rate_limited", {
        headers: { "Retry-After": String(result.retryAfterSeconds) },
      });
    }
    await next();
  };
}
