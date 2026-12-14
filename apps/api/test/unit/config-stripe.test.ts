/**
 * [013 contracts/api.md §4] Stripe configuration: modes, the defaults in `fake`, the refusals in production, the `sk_`/`rk_` check, and errors
 * that name the variable and never print a value (R4: "Errors name the variable only").
 */
import { describe, expect, it } from "vitest";
import { loadConfig } from "../../src/config.js";

const SECRET = "sb_secret_THIS_MUST_NEVER_BE_PRINTED_123";
const STRIPE_SECRET = "sk_test_NEVER_PRINT_THIS_STRIPE_KEY_555";
const base: Record<string, string> = {
  NODE_ENV: "test",
  PORT: "8787",
  LOG_LEVEL: "info",
  DATABASE_URL: "postgres://api_service:hunter2-password@127.0.0.1:54322/postgres",
  SUPABASE_URL: "http://127.0.0.1:54321",
  SUPABASE_SECRET_KEY: SECRET,
  LINKS_HOST: "links.example.invalid",
  APP_SCHEME: "sportsmgmt",
  APP_DISPLAY_NAME: "Sports",
  APPLE_TEAM_ID: "ABCDE12345",
  IOS_BUNDLE_ID: "com.example.sportsmgmt",
  ANDROID_PACKAGE: "com.example.sportsmgmt",
  ANDROID_SHA256_FINGERPRINTS: "00:11:22",
  PUSH_SENDER: "fake",
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test_key",
  WEBAUTHN_RP_ID: "links.example.invalid",
  WEBAUTHN_RP_ORIGINS: "https://links.example.invalid",
};
const stripeVars = {
  STRIPE_MODE: "stripe",
  STRIPE_SECRET_KEY: STRIPE_SECRET,
  STRIPE_PUBLISHABLE_KEY: "pk_test_abc",
  STRIPE_WEBHOOK_SECRET: "whsec_payments_abc",
  STRIPE_ACCOUNTS_WEBHOOK_SECRET: "whsec_accounts_abc",
  STRIPE_RETURN_BASE_URL: "https://links.example.invalid",
};
const liveKeys = { STRIPE_SECRET_KEY: "sk_live_ok_1", STRIPE_PUBLISHABLE_KEY: "pk_live_ok_1" };
/** A production environment that passes today's refusals (https origins, no fake push). */
const prod = {
  ...base,
  NODE_ENV: "production",
  PUSH_SENDER: "expo",
  EXPO_ACCESS_TOKEN: "expo-token",
  LINKS_FORM: "https",
};

function messageOf(env: Record<string, string | undefined>): string {
  try {
    loadConfig(env);
  } catch (e) {
    return String((e as Error).message);
  }
  throw new Error("loadConfig did not throw");
}

describe("[FR-004, contracts §4] modes", () => {
  it("STRIPE_MODE defaults to off; the Stripe settings stay unset", () => {
    const c = loadConfig(base);
    expect(c.stripeMode).toBe("off");
    expect(c.stripeSecretKey).toBeUndefined();
  });

  it("anything but off, fake or stripe is refused and the variable is named", () => {
    expect(messageOf({ ...base, STRIPE_MODE: "live" })).toContain("STRIPE_MODE");
  });

  it("fake: no keys needed; the two webhook secrets and the publishable key take their fixed fake defaults; the return base defaults to https://LINKS_HOST", () => {
    const c = loadConfig({ ...base, STRIPE_MODE: "fake" });
    expect(c.stripeMode).toBe("fake");
    expect(c.stripeWebhookSecret).toBe("whsec_sm_fake_payments");
    expect(c.stripeAccountsWebhookSecret).toBe("whsec_sm_fake_accounts");
    expect(c.stripePublishableKey).toBe("pk_test_sm_fake");
    expect(c.stripeReturnBaseUrl).toBe("https://links.example.invalid");
  });

  it("fake: values given in the environment win over the defaults", () => {
    const c = loadConfig({
      ...base,
      STRIPE_MODE: "fake",
      STRIPE_WEBHOOK_SECRET: "whsec_custom",
      STRIPE_RETURN_BASE_URL: "http://127.0.0.1:8787",
    });
    expect(c.stripeWebhookSecret).toBe("whsec_custom");
    expect(c.stripeReturnBaseUrl).toBe("http://127.0.0.1:8787");
  });

  it("stripe with all four variables: accepted", () => {
    const c = loadConfig({ ...base, ...stripeVars });
    expect(c).toMatchObject({
      stripeMode: "stripe",
      stripeSecretKey: STRIPE_SECRET,
      stripePublishableKey: "pk_test_abc",
      stripeWebhookSecret: "whsec_payments_abc",
      stripeAccountsWebhookSecret: "whsec_accounts_abc",
    });
  });
});

describe("[contracts §4] refusals", () => {
  it.each([
    "STRIPE_SECRET_KEY",
    "STRIPE_PUBLISHABLE_KEY",
    "STRIPE_WEBHOOK_SECRET",
    "STRIPE_ACCOUNTS_WEBHOOK_SECRET",
  ])("stripe mode without %s: '%s is missing'", (name) => {
    const env: Record<string, string> = { ...base, ...stripeVars };
    delete env[name];
    const msg = messageOf(env);
    expect(msg).toContain(`${name} is missing`);
    expect(msg).not.toContain(STRIPE_SECRET);
    expect(msg).not.toContain(SECRET);
  });

  it.each(["sk_test_ok_1", "rk_live_ok_2"])("%s is a valid key shape", (key) => {
    expect(loadConfig({ ...base, ...stripeVars, STRIPE_SECRET_KEY: key }).stripeSecretKey).toBe(
      key,
    );
  });

  it("a key that doesn't start sk_ or rk_ is 'STRIPE_SECRET_KEY is invalid' and the value is never printed", () => {
    const bad = "pk_test_this_is_a_publishable_key_NEVER_PRINT";
    const msg = messageOf({ ...base, ...stripeVars, STRIPE_SECRET_KEY: bad });
    expect(msg).toContain("STRIPE_SECRET_KEY is invalid");
    expect(msg).not.toContain(bad);
  });

  it("[T132] STRIPE_PUBLISHABLE_KEY must be pk_live_ or pk_test_; the value is never printed", () => {
    for (const key of ["pk_test_ok", "pk_live_ok"])
      expect(
        loadConfig({ ...base, ...stripeVars, STRIPE_PUBLISHABLE_KEY: key }).stripePublishableKey,
      ).toBe(key);
    const bad = "sk_test_this_is_a_secret_key_NEVER_PRINT";
    for (const key of [bad, "pk_prod_x", "pk_live"]) {
      const msg = messageOf({ ...base, ...stripeVars, STRIPE_PUBLISHABLE_KEY: key });
      expect(msg).toContain("STRIPE_PUBLISHABLE_KEY is invalid");
      expect(msg).not.toContain(key);
    }
  });

  it("[T132] production takes live keys only: a test publishable key, or a test secret key, is refused by variable name", () => {
    const testPk = messageOf({
      ...prod,
      ...stripeVars,
      ...liveKeys,
      STRIPE_PUBLISHABLE_KEY: "pk_test_ok_9",
    });
    expect(testPk).toContain("STRIPE_PUBLISHABLE_KEY must be a live key in production");
    expect(testPk).not.toContain("pk_test_ok_9");
    const testSk = messageOf({
      ...prod,
      ...stripeVars,
      ...liveKeys,
      STRIPE_SECRET_KEY: STRIPE_SECRET,
    });
    expect(testSk).toContain("STRIPE_SECRET_KEY must be a live key in production");
    expect(testSk).not.toContain(STRIPE_SECRET);
    expect(
      loadConfig({ ...prod, ...stripeVars, ...liveKeys, STRIPE_SECRET_KEY: "rk_live_ok_3" })
        .stripeSecretKey,
    ).toBe("rk_live_ok_3");
  });

  it("production refuses off and fake: 'STRIPE_MODE must be stripe in production'", () => {
    for (const mode of [undefined, "off", "fake"]) {
      const env = { ...prod, ...(mode ? { STRIPE_MODE: mode } : {}) };
      expect(messageOf(env), String(mode)).toContain("STRIPE_MODE must be stripe in production");
    }
  });

  it("production needs an https return base URL, explicit or the default", () => {
    const msg = messageOf({
      ...prod,
      ...stripeVars,
      STRIPE_RETURN_BASE_URL: "http://links.example.invalid",
    });
    expect(msg).toContain("STRIPE_RETURN_BASE_URL");
    expect(msg).not.toContain(STRIPE_SECRET);
  });

  it("production with stripe, https and all variables is accepted (the default return base is https://LINKS_HOST)", () => {
    const env: Record<string, string> = { ...prod, ...stripeVars, ...liveKeys };
    delete env.STRIPE_RETURN_BASE_URL;
    expect(loadConfig(env).stripeReturnBaseUrl).toBe("https://links.example.invalid");
  });

  it("an unparsable STRIPE_RETURN_BASE_URL names the variable", () => {
    expect(
      messageOf({ ...base, STRIPE_MODE: "fake", STRIPE_RETURN_BASE_URL: "not a url" }),
    ).toContain("STRIPE_RETURN_BASE_URL");
  });
});
