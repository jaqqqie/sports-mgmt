import type { MiddlewareHandler } from "hono";
import { matchedRoutes } from "hono/route";
import pino from "pino";
import { vars } from "../context.js";

export interface LogSink {
  write: (line: string) => void;
}

export function createLogger(sink: LogSink, level = "info"): pino.Logger {
  return pino({ level }, sink);
}

/**
 * The route PATTERN (e.g. /v1/children/:childId) of the handler that answers. Hono's matched list
 * also holds later routes that match but never run (/seasons/:seasonId behind /seasons/archived),
 * so take the FIRST non-wildcard match: registration order is dispatch order, and a request that a
 * middleware rejects (401) still names the route it was bound for. Wildcards are middleware only;
 * an unmatched request never logs its raw path.
 */
function routePattern(c: Parameters<MiddlewareHandler>[0]): string {
  const p = matchedRoutes(c).find((r) => !r.path.endsWith("*"))?.path ?? "";
  return p === "" ? "unmatched" : p;
}

/**
 * One JSON line per request, with a fixed allowlist (FR-029, contracts/api.md Logging):
 * requestId, method, route pattern, status, durationMs, adultId, error.code.
 * Bodies, headers, query strings, raw paths and SQL parameters are never read here.
 */
export function requestLogger(opts: LogSink & { level?: string }): MiddlewareHandler {
  const log = createLogger({ write: opts.write }, opts.level);
  return async (c, next) => {
    const start = performance.now();
    try {
      await next();
    } finally {
      const v = vars(c);
      const status = c.res.status;
      const errorCode = v.get("errorCode");
      const entry = {
        requestId: v.get("requestId"),
        method: c.req.method,
        route: routePattern(c),
        status,
        durationMs: Math.round(performance.now() - start),
        adultId: v.get("adultId"),
        ...(typeof errorCode === "string" ? { error: { code: errorCode } } : {}),
      };
      if (status >= 500) log.error(entry, "request");
      else log.info(entry, "request");
    }
  };
}
