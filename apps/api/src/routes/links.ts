import { Hono } from "hono";
import type { AppEnv } from "../context.js";
import type { AppDeps } from "../deps.js";
import { buildAasa } from "../links/aasa.js";
import { buildAssetLinks } from "../links/assetlinks.js";

/**
 * Link host routes (contracts/links.md). The computer fallback page is deferred (plan D1), so a browser
 * request to `/i`, `/a`, `/r` or `/auth/confirm` gets a plain 404 that echoes nothing. Tokens live in the URL fragment,
 * which browsers never send, and nothing here reads the query string either.
 */
export function linksRoutes(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const { config } = deps;

  app.get("/.well-known/apple-app-site-association", (c) => c.json(buildAasa(config)));
  app.get("/.well-known/assetlinks.json", (c) => c.json(buildAssetLinks(config)));

  const plain404 = (c: { text: (t: string, s: 404) => Response }) => c.text("Not Found", 404);
  app.get("/i", plain404);
  app.get("/a", plain404); // admin invites (002), same page as /i
  app.get("/r", plain404); // registration links (009), the code is in the fragment
  app.get("/auth/confirm", plain404);

  return app;
}
