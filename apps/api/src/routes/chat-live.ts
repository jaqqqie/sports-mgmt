import { upgradeWebSocket } from "@hono/node-server";
import { Hono } from "hono";
import type { AppEnv } from "../context.js";
import type { AppDeps } from "../deps.js";
import type { ChatLiveSession } from "../live/chat-live.js";

/**
 * `GET /v1/chat/live` (ADR 0018): a WebSocket upgrade behind the `/v1` middlewares (auth runs first, so a bad
 * token is a plain 401 before any upgrade). The session logic is `live/chat-live.ts`; this route only wires it.
 */
export function chatLiveRoutes(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  app.get(
    "/chat/live",
    upgradeWebSocket((c) => {
      const claims = c.get("claims");
      const requestId = c.get("requestId");
      let session: ChatLiveSession | undefined;
      return {
        onOpen(_event, ws) {
          session = deps.chatLive.open(ws, claims, requestId);
        },
        onMessage(event) {
          // A binary frame is not part of the protocol: "" fails validation and closes with 4008.
          void session?.onMessage(typeof event.data === "string" ? event.data : "");
        },
        onClose() {
          void session?.onClose();
        },
      };
    }),
  );
  return app;
}
