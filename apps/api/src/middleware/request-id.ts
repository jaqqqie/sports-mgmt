import { randomUUID } from "node:crypto";
import type { MiddlewareHandler } from "hono";
import { vars } from "../context.js";

/** Generates the request id (a client-supplied one is never trusted) and echoes it as X-Request-Id. */
export function requestId(): MiddlewareHandler {
  return async (c, next) => {
    const id = randomUUID();
    vars(c).set("requestId", id);
    c.header("X-Request-Id", id);
    await next();
  };
}
