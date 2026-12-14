/**
 * [FR-009, contracts/links.md "Passkey relying party"; contracts/api.md "Link host"] The link host serves the passkey
 * association too: AASA gains `webcredentials` and the `/a` component, assetlinks gains `get_login_creds`, and `/a`
 * behaves exactly like `/i` (static page deferred, tokens live in the fragment). Existing 001 entries stay.
 */
import { describe, expect, it } from "vitest";
import { createApp } from "../../src/app.js";
import { loadConfig } from "../../src/config.js";
import { buildAasa } from "../../src/links/aasa.js";
import { buildAssetLinks } from "../../src/links/assetlinks.js";
import type { ChatLive } from "../../src/live/chat-live.js";
import { createLogger } from "../../src/middleware/logging.js";
import { createRateLimiter } from "../../src/middleware/rate-limit.js";

const cfg = { appleTeamId: "ABCDE12345", iosBundleId: "com.example.sportsmgmt" };
const APP_ID = "ABCDE12345.com.example.sportsmgmt";

describe("buildAasa [contracts/links.md]", () => {
  const aasa = buildAasa(cfg) as {
    applinks: { details: { appIDs: string[]; components: Record<string, string>[] }[] };
    webcredentials: { apps: string[] };
  };

  it("keeps the 001 applinks entry and adds the /a component for admin invites and /r for registration links", () => {
    expect(aasa.applinks.details).toHaveLength(1);
    expect(aasa.applinks.details[0]?.appIDs).toEqual([APP_ID]);
    expect(aasa.applinks.details[0]?.components).toEqual([
      { "/": "/i" },
      { "/": "/a" },
      { "/": "/r" },
      { "/": "/auth/confirm" },
    ]);
  });

  it("adds webcredentials for the same app id (passkeys, FR-009)", () => {
    expect(aasa.webcredentials).toEqual({ apps: [APP_ID] });
  });
});

describe("buildAssetLinks [contracts/links.md]", () => {
  it("adds get_login_creds to the existing entry (one entry, same target)", () => {
    const links = buildAssetLinks({
      androidPackage: "com.example.sportsmgmt",
      androidSha256Fingerprints: ["00:11:22"],
    }) as { relation: string[]; target: Record<string, unknown> }[];
    expect(links).toHaveLength(1);
    expect(links[0]?.relation).toEqual([
      "delegate_permission/common.handle_all_urls",
      "delegate_permission/common.get_login_creds",
    ]);
    expect(links[0]?.target).toEqual({
      namespace: "android_app",
      package_name: "com.example.sportsmgmt",
      sha256_cert_fingerprints: ["00:11:22"],
    });
  });
});

const noChatLive: ChatLive = {
  open: () => ({ onMessage: async () => {}, onClose: async () => {} }),
  onNotify: () => {},
  stop: async () => {},
  size: () => 0,
};

describe("the link host routes", () => {
  const config = loadConfig({
    NODE_ENV: "test",
    DATABASE_URL: "postgres://api_service:x@127.0.0.1:54322/postgres",
    SUPABASE_URL: "http://127.0.0.1:54321",
    SUPABASE_SECRET_KEY: "sb_secret_x",
    SUPABASE_PUBLISHABLE_KEY: "sb_publishable_x",
    WEBAUTHN_RP_ID: "links.example.invalid",
    WEBAUTHN_RP_ORIGINS: "https://links.example.invalid",
    LINKS_HOST: "links.example.invalid",
    APP_SCHEME: "sportsmgmt",
    APP_DISPLAY_NAME: "Sports",
    APPLE_TEAM_ID: "ABCDE12345",
    IOS_BUNDLE_ID: "com.example.sportsmgmt",
    ANDROID_PACKAGE: "com.example.sportsmgmt",
    ANDROID_SHA256_FINGERPRINTS: "00:11:22",
    PUSH_SENDER: "fake",
  });
  const app = createApp({
    config,
    sql: new Proxy(() => undefined, {
      apply: () => {
        throw new Error("the link routes never touch the database");
      },
    }) as never,
    verifyJwt: async () => {
      throw new Error("the link routes are public");
    },
    limiter: createRateLimiter(),
    authAdmin: {} as never,
    kickDispatcher: () => {},
    logWrite: () => {},
    logger: createLogger({ write: () => {} }, "silent"),
    chatLive: noChatLive,
    payments: null,
  });

  it("serves both documents with the 002 content, unauthenticated", async () => {
    const a = await app.request("/.well-known/apple-app-site-association");
    expect(a.status).toBe(200);
    expect(await a.json()).toEqual(buildAasa(cfg));
    const l = await app.request("/.well-known/assetlinks.json");
    expect(l.status).toBe(200);
    const body = (await l.json()) as { relation: string[] }[];
    expect(body[0]?.relation).toContain("delegate_permission/common.get_login_creds");
  });

  it("[US1-1] GET /a answers exactly like GET /i (same status, same body, nothing echoed)", async () => {
    const i = await app.request("/i?t=secret-token-should-not-echo");
    const a = await app.request("/a?t=secret-token-should-not-echo");
    expect(a.status).toBe(i.status);
    expect(await a.text()).toBe(await i.text());
    expect(a.headers.get("content-type")).toBe(i.headers.get("content-type"));
    expect(a.status).not.toBe(500);
  });
});
