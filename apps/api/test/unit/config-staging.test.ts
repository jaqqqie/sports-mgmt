/**
 * [docs/staging.md] DEPLOY_ENV=staging: a production-built hosted stack on Stripe TEST keys and no push. It narrows exactly two production
 * rules (fake push allowed and no Expo token needed; test keys instead of live keys) and leaves every other production refusal in place.
 * Without DEPLOY_ENV=staging, production is exactly as strict as before.
 */
import { describe, expect, it } from "vitest";
import { loadConfig } from "../../src/config.js";

const base: Record<string, string> = {
  NODE_ENV: "production",
  DATABASE_URL: "postgres://api_service:pw@db.example.invalid:5432/postgres",
  SUPABASE_URL: "https://abc.supabase.example.invalid",
  SUPABASE_SECRET_KEY: "sb_secret_FAKE_for_tests",
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test_key",
  LINKS_HOST: "sm-staging.fly.example.invalid",
  WEBAUTHN_RP_ID: "sm-staging.fly.example.invalid",
  WEBAUTHN_RP_ORIGINS: "https://sm-staging.fly.example.invalid",
  LINKS_FORM: "https",
  APP_SCHEME: "sportsmgmt",
  APP_DISPLAY_NAME: "Sideline360 Beta",
  APPLE_TEAM_ID: "ABCDE12345",
  IOS_BUNDLE_ID: "com.sideline360.app.beta",
  ANDROID_PACKAGE: "com.sideline360.app.beta",
  ANDROID_SHA256_FINGERPRINTS: "00:11:22",
  STRIPE_MODE: "stripe",
  STRIPE_SECRET_KEY: "sk_test_FAKE_staging_1",
  STRIPE_PUBLISHABLE_KEY: "pk_test_FAKE_staging_1",
  STRIPE_WEBHOOK_SECRET: "whsec_FAKE_payments",
  STRIPE_ACCOUNTS_WEBHOOK_SECRET: "whsec_FAKE_accounts",
  PUSH_SENDER: "fake",
};
const staging = { ...base, DEPLOY_ENV: "staging" };

function messageOf(env: Record<string, string | undefined>): string {
  try {
    loadConfig(env);
  } catch (e) {
    return String((e as Error).message);
  }
  throw new Error("loadConfig did not throw");
}

describe("staging allowances", () => {
  it("a staging deploy with test keys and fake push is accepted", () => {
    const c = loadConfig(staging);
    expect(c.deployEnv).toBe("staging");
    expect(c.nodeEnv).toBe("production");
    expect(c.pushSender).toBe("fake");
  });

  it("the same environment without DEPLOY_ENV is refused for fake push and test keys", () => {
    const msg = messageOf(base);
    expect(msg).toContain("PUSH_SENDER=fake is not allowed in production");
    expect(msg).toContain("STRIPE_PUBLISHABLE_KEY must be a live key in production");
    expect(msg).toContain("STRIPE_SECRET_KEY must be a live key in production");
  });

  it("staging with PUSH_SENDER=expo needs no Expo token; production still does", () => {
    expect(loadConfig({ ...staging, PUSH_SENDER: "expo" }).pushSender).toBe("expo");
    expect(messageOf({ ...base, PUSH_SENDER: "expo" })).toContain("EXPO_ACCESS_TOKEN is missing");
  });

  it("staging refuses live keys, so it can never move real money", () => {
    const msg = messageOf({
      ...staging,
      STRIPE_SECRET_KEY: "sk_live_FAKE_staging_1",
      STRIPE_PUBLISHABLE_KEY: "pk_live_FAKE_staging_1",
    });
    expect(msg).toContain("STRIPE_SECRET_KEY must be a test key in staging");
    expect(msg).toContain("STRIPE_PUBLISHABLE_KEY must be a test key in staging");
    expect(msg).not.toContain("sk_live_FAKE_staging_1");
  });

  it("staging keeps every other production refusal", () => {
    expect(messageOf({ ...staging, STRIPE_MODE: "fake" })).toContain("STRIPE_MODE must be stripe");
    expect(messageOf({ ...staging, STRIPE_MODE: "off" })).toContain("STRIPE_MODE must be stripe");
    expect(messageOf({ ...staging, SUPABASE_JWT_SECRET: "x" })).toContain("SUPABASE_JWT_SECRET");
    expect(messageOf({ ...staging, LINKS_FORM: "scheme" })).toContain("LINKS_FORM=scheme");
    expect(messageOf({ ...staging, WEBAUTHN_RP_ORIGINS: "http://x.example.invalid" })).toContain(
      "WEBAUTHN_RP_ORIGINS",
    );
    expect(messageOf({ ...staging, STRIPE_RETURN_BASE_URL: "http://x.example.invalid" })).toContain(
      "STRIPE_RETURN_BASE_URL must be https",
    );
    expect(messageOf({ ...staging, STRIPE_WEBHOOK_SECRET: "" })).toContain(
      "STRIPE_WEBHOOK_SECRET is missing",
    );
  });

  it("DEPLOY_ENV only takes the value staging", () => {
    expect(messageOf({ ...base, DEPLOY_ENV: "prod" })).toContain("DEPLOY_ENV");
  });

  it("DEPLOY_ENV=staging does not loosen a non-production environment's key checks or turn on anything", () => {
    const c = loadConfig({ ...staging, NODE_ENV: "development", STRIPE_MODE: "off" });
    expect(c.stripeMode).toBe("off");
  });
});

describe("PORT (Render injects its own; the Blueprint pins 8787)", () => {
  it("is read from the environment", () => {
    expect(loadConfig({ ...staging, PORT: "10000" }).port).toBe(10000);
    expect(loadConfig(staging).port).toBe(8787);
  });
});
