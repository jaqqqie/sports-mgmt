import { getConnInfo } from "@hono/node-server/conninfo";
import type { Context, MiddlewareHandler } from "hono";
import { vars } from "../context.js";
import type { AppDeps } from "../deps.js";
import { ApiProblem } from "./errors.js";
import { MINUTE_MS } from "./rate-limit.js";

/** Failed or missing credentials per client address per minute (contracts/api.md: IP for unauthenticated routes). */
const UNAUTH_RULES = [{ limit: 60, windowMs: MINUTE_MS }];

/**
 * The address to count unauthenticated failures against. By default the socket address: `X-Forwarded-For`
 * is client-supplied and would let anyone pick a fresh key per request. Only when `TRUST_PROXY_HOPS` = N > 0
 * is the header used, taking the Nth entry from the right (the one our outermost trusted proxy appended).
 */
export function pickClientAddress(
  forwardedFor: string | undefined,
  socketAddress: string | undefined,
  trustProxyHops: number,
): string {
  if (trustProxyHops > 0 && forwardedFor) {
    const entries = forwardedFor.split(",").map((s) => s.trim());
    const picked = entries[entries.length - trustProxyHops];
    if (picked) return picked;
  }
  return socketAddress ?? "unknown";
}

function clientAddress(c: Context, trustProxyHops: number): string {
  let socket: string | undefined;
  try {
    socket = getConnInfo(c).remote.address;
  } catch {
    socket = undefined; // in-process requests (tests) have no socket
  }
  return pickClientAddress(c.req.header("x-forwarded-for"), socket, trustProxyHops);
}

/**
 * Bearer token -> verified claims (research R7). On success sets `claims` and `adultId` (the JWT `sub`).
 * Missing or invalid: 401 `unauthenticated`, counted per client address.
 * A revoked session still has a valid JWT; the profile gate catches that against the database.
 */
export function auth(deps: AppDeps): MiddlewareHandler {
  return async (c, next) => {
    const header = c.req.header("authorization");
    const match = header === undefined ? null : /^Bearer\s+(\S+)$/i.exec(header);
    try {
      if (!match) throw ApiProblem.of("unauthenticated");
      const claims = await deps.verifyJwt(match[1] as string);
      const v = vars(c);
      v.set("claims", claims);
      v.set("adultId", claims.sub);
    } catch (err) {
      const limited = deps.limiter.check(
        `ip:${clientAddress(c, deps.config.trustProxyHops)}`,
        UNAUTH_RULES,
      );
      if (!limited.allowed) {
        throw new ApiProblem(429, "rate_limited", {
          headers: { "Retry-After": String(limited.retryAfterSeconds) },
        });
      }
      throw err instanceof ApiProblem ? err : ApiProblem.of("unauthenticated");
    }
    await next();
  };
}
