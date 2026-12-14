/**
 * T025 configuration validation (plan "Configuration and secrets"). Tests-first: `src/config.ts` does not exist yet.
 *
 * Interface: loadConfig(env: Record<string, string | undefined>): Config  (throws on any problem)
 *   Config has at least: port: number, nodeEnv: string, pushSender: "fake" | "expo".
 * A missing or invalid variable is a fatal error that NAMES the variable and never prints any value.
 */
import { describe, expect, it } from "vitest";
import { loadConfig } from "../../src/config.js";

const SECRET = "sb_secret_THIS_MUST_NEVER_BE_PRINTED_123";
const DB = "postgres://api_service:hunter2-password@127.0.0.1:54322/postgres";
const base: Record<string, string> = {
  NODE_ENV: "test",
  PORT: "8787",
  LOG_LEVEL: "info",
  DATABASE_URL: DB,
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
  // 002 (contracts/api.md "Configuration")
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test_key",
  WEBAUTHN_RP_ID: "links.example.invalid",
  WEBAUTHN_RP_ORIGINS: "https://links.example.invalid",
};

function messageOf(env: Record<string, string | undefined>): string {
  try {
    loadConfig(env);
  } catch (e) {
    return String((e as Error).message);
  }
  throw new Error("loadConfig did not throw");
}

describe("config validation [FR-029, plan Configuration]", () => {
  it("accepts a complete test environment", () => {
    const c = loadConfig(base);
    expect(c.port).toBe(8787);
    expect(c.pushSender).toBe("fake");
  });

  it.each(["DATABASE_URL", "SUPABASE_URL", "SUPABASE_SECRET_KEY"])(
    "a missing %s is fatal and named, with no values printed",
    (name) => {
      const env = { ...base };
      delete env[name];
      const msg = messageOf(env);
      expect(msg).toContain(name);
      expect(msg).not.toContain(SECRET);
      expect(msg).not.toContain("hunter2");
    },
  );

  it("an invalid value names the variable and does not print the value", () => {
    const msg = messageOf({ ...base, DATABASE_URL: "not a url with-secret-hunter2" });
    expect(msg).toContain("DATABASE_URL");
    expect(msg).not.toContain("hunter2");
    const msg2 = messageOf({ ...base, PORT: "eighty" });
    expect(msg2).toContain("PORT");
  });

  it("[Principle XI/ADR 0008] PUSH_SENDER=fake is refused when NODE_ENV=production", () => {
    const msg = messageOf({
      ...base,
      NODE_ENV: "production",
      PUSH_SENDER: "fake",
      EXPO_ACCESS_TOKEN: "x",
    });
    expect(msg).toContain("PUSH_SENDER");
  });

  it("[research R7] the HS256 fallback SUPABASE_JWT_SECRET is refused in production and allowed locally", () => {
    const prod = messageOf({
      ...base,
      NODE_ENV: "production",
      PUSH_SENDER: "expo",
      EXPO_ACCESS_TOKEN: "x",
      SUPABASE_JWT_SECRET: "super-secret-jwt-value",
    });
    expect(prod).toContain("SUPABASE_JWT_SECRET");
    expect(prod).not.toContain("super-secret-jwt-value");
    expect(() =>
      loadConfig({ ...base, SUPABASE_JWT_SECRET: "super-secret-jwt-value" }),
    ).not.toThrow();
  });

  it("[ADR 0009/links] LINKS_FORM=scheme is refused in production without echoing the value, https is fine", () => {
    const prod = {
      ...base,
      NODE_ENV: "production",
      PUSH_SENDER: "expo",
      EXPO_ACCESS_TOKEN: "x",
      STRIPE_MODE: "stripe",
      STRIPE_SECRET_KEY: "sk_live_x",
      STRIPE_PUBLISHABLE_KEY: "pk_live_x",
      STRIPE_WEBHOOK_SECRET: "whsec_x",
      STRIPE_ACCOUNTS_WEBHOOK_SECRET: "whsec_y",
    };
    const msg = messageOf({ ...prod, LINKS_FORM: "scheme" });
    expect(msg).toContain("LINKS_FORM");
    expect(messageOf(prod)).toContain("LINKS_FORM"); // the default is scheme
    expect(() => loadConfig({ ...prod, LINKS_FORM: "https" })).not.toThrow();
    expect(() => loadConfig({ ...base, LINKS_FORM: "scheme" })).not.toThrow(); // non-production
  });

  it("TRUST_PROXY_HOPS defaults to 0, accepts an int >= 0, and refuses anything else", () => {
    expect(loadConfig(base).trustProxyHops).toBe(0);
    expect(loadConfig({ ...base, TRUST_PROXY_HOPS: "2" }).trustProxyHops).toBe(2);
    for (const bad of ["-1", "1.5", "many"])
      expect(messageOf({ ...base, TRUST_PROXY_HOPS: bad })).toContain("TRUST_PROXY_HOPS");
  });

  it("an unknown PUSH_SENDER is refused", () => {
    expect(messageOf({ ...base, PUSH_SENDER: "carrier-pigeon" })).toContain("PUSH_SENDER");
  });
});

/**
 * 002 additions. Config fields these tests pin (camelCase of the env names, as 001's fields):
 * supabasePublishableKey, webauthnRpId, webauthnRpOrigins (string[]), mfaTotpIssuer.
 */
describe("[FR-009, research R9] passkey relying party and MFA configuration", () => {
  const prod = {
    ...base,
    NODE_ENV: "production",
    PUSH_SENDER: "expo",
    EXPO_ACCESS_TOKEN: "x",
    LINKS_FORM: "https",
    STRIPE_MODE: "stripe",
    STRIPE_SECRET_KEY: "sk_live_x",
    STRIPE_PUBLISHABLE_KEY: "pk_live_x",
    STRIPE_WEBHOOK_SECRET: "whsec_x",
    STRIPE_ACCOUNTS_WEBHOOK_SECRET: "whsec_y",
  };

  it("reads the new settings; the TOTP issuer defaults to APP_DISPLAY_NAME", () => {
    const c = loadConfig(base) as unknown as Record<string, unknown>;
    expect(c.supabasePublishableKey).toBe("sb_publishable_test_key");
    expect(c.webauthnRpId).toBe("links.example.invalid");
    expect(c.webauthnRpOrigins).toEqual(["https://links.example.invalid"]);
    expect(c.mfaTotpIssuer).toBe("Sports");
    const named = loadConfig({ ...base, MFA_TOTP_ISSUER: "Sports app" }) as unknown as Record<
      string,
      unknown
    >;
    expect(named.mfaTotpIssuer).toBe("Sports app");
  });

  it.each(["SUPABASE_PUBLISHABLE_KEY", "WEBAUTHN_RP_ID", "WEBAUTHN_RP_ORIGINS"])(
    "a missing %s is fatal and named, with no values printed",
    (name) => {
      const env = { ...base };
      delete env[name];
      const msg = messageOf(env);
      expect(msg).toContain(name);
      expect(msg).not.toContain(SECRET);
      expect(msg).not.toContain("hunter2");
    },
  );

  it("WEBAUTHN_RP_ID must equal LINKS_HOST: a mismatch is fatal and names both variables", () => {
    const msg = messageOf({ ...base, WEBAUTHN_RP_ID: "other.example.invalid" });
    expect(msg).toContain("WEBAUTHN_RP_ID");
    expect(msg).toContain("LINKS_HOST");
    expect(msg).not.toContain("other.example.invalid");
    expect(() => loadConfig({ ...base, WEBAUTHN_RP_ID: "links.example.invalid" })).not.toThrow();
  });

  it("WEBAUTHN_RP_ORIGINS is a comma list; blanks are dropped", () => {
    const c = loadConfig({
      ...base,
      WEBAUTHN_RP_ORIGINS: "https://links.example.invalid, android:apk-key-hash:abc_-DEF ,",
    }) as unknown as { webauthnRpOrigins: string[] };
    expect(c.webauthnRpOrigins).toEqual([
      "https://links.example.invalid",
      "android:apk-key-hash:abc_-DEF",
    ]);
  });

  it("production requires https origins (an android apk-key-hash origin is allowed alongside)", () => {
    expect(() => loadConfig(prod)).not.toThrow();
    const http = messageOf({ ...prod, WEBAUTHN_RP_ORIGINS: "http://links.example.invalid" });
    expect(http).toContain("WEBAUTHN_RP_ORIGINS");
    expect(http).not.toContain("http://links.example.invalid");
    expect(() =>
      loadConfig({
        ...prod,
        WEBAUTHN_RP_ORIGINS: "https://links.example.invalid,android:apk-key-hash:abc_-DEF",
      }),
    ).not.toThrow();
    expect(messageOf({ ...prod, WEBAUTHN_RP_ORIGINS: "ftp://links.example.invalid" })).toContain(
      "WEBAUTHN_RP_ORIGINS",
    );
    // not production: a local http origin is fine
    expect(() =>
      loadConfig({ ...base, WEBAUTHN_RP_ORIGINS: "http://links.example.invalid" }),
    ).not.toThrow();
  });
});
