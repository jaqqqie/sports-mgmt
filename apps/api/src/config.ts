import { z } from "zod";

/**
 * Environment configuration (plan "Configuration and secrets").
 * A missing or invalid variable is fatal and is reported by NAME only. No value is ever put in a message.
 */

const text = z.string().min(1);
const url = z.string().refine((v) => URL.canParse(v));

const Env = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  // `staging` (docs/staging.md): a hosted, production-built stack that runs on Stripe TEST keys and no push. Only meaningful with
  // NODE_ENV=production; it narrows two production rules (below) and relaxes nothing else.
  DEPLOY_ENV: z.enum(["staging"]).optional(),
  PORT: z.coerce.number().int().min(1).max(65535).default(8787),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  DATABASE_URL: url,
  DATABASE_LISTEN_URL: url.optional(),
  SUPABASE_URL: url,
  SUPABASE_SECRET_KEY: text,
  SUPABASE_JWT_SECRET: text.optional(),
  SUPABASE_PUBLISHABLE_KEY: text,
  WEBAUTHN_RP_ID: text,
  WEBAUTHN_RP_ORIGINS: text,
  MFA_TOTP_ISSUER: text.optional(),
  LINKS_HOST: text,
  APP_SCHEME: text,
  LINKS_FORM: z.enum(["scheme", "https"]).default("scheme"),
  APP_DISPLAY_NAME: text,
  APPLE_TEAM_ID: text,
  IOS_BUNDLE_ID: text,
  ANDROID_PACKAGE: text,
  ANDROID_SHA256_FINGERPRINTS: text,
  PUSH_SENDER: z.enum(["fake", "expo"]).default("expo"),
  EXPO_ACCESS_TOKEN: text.optional(),
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).default(0),
  // 013 (contracts/api.md §4): card payments. `off` = no gateway, `fake` = in-memory Stripe (tests, e2e), `stripe` = real.
  STRIPE_MODE: z.enum(["off", "fake", "stripe"]).default("off"),
  STRIPE_SECRET_KEY: text.optional(),
  STRIPE_PUBLISHABLE_KEY: text.optional(),
  STRIPE_WEBHOOK_SECRET: text.optional(),
  STRIPE_ACCOUNTS_WEBHOOK_SECRET: text.optional(),
  STRIPE_RETURN_BASE_URL: url.optional(),
});

export interface Config {
  nodeEnv: "development" | "test" | "production";
  /** `staging`: production rules hold except the two named in `loadConfig`. Unset everywhere else. */
  deployEnv: "staging" | undefined;
  port: number;
  logLevel: "fatal" | "error" | "warn" | "info" | "debug" | "trace" | "silent";
  databaseUrl: string;
  /** The LISTEN connection (ADR 0018): a session connection when hosted. Defaults to `databaseUrl`. */
  databaseListenUrl: string;
  supabaseUrl: string;
  /** Used only by src/admin/auth-admin.ts. */
  supabaseSecretKey: string;
  /** Local HS256 fallback; refused in production. */
  supabaseJwtSecret: string | undefined;
  /** The public `apikey` for gotrue calls made with the caller's own bearer token (MFA). */
  supabasePublishableKey: string;
  /** WebAuthn relying party id; equals `linksHost` (research R9). */
  webauthnRpId: string;
  /** Allowed WebAuthn origins: https URLs, plus `android:apk-key-hash:<hash>` entries. */
  webauthnRpOrigins: string[];
  /** The issuer shown in authenticator apps; defaults to the app display name. */
  mfaTotpIssuer: string;
  linksHost: string;
  appScheme: string;
  /** Form of the links we emit: `scheme` (001 default) or `https` (plan D1). */
  linksForm: "scheme" | "https";
  appDisplayName: string;
  appleTeamId: string;
  iosBundleId: string;
  androidPackage: string;
  androidSha256Fingerprints: string[];
  pushSender: "fake" | "expo";
  expoAccessToken: string | undefined;
  /** Reverse proxies in front of the API whose `X-Forwarded-For` entries we trust; 0 = none (socket address). */
  trustProxyHops: number;
  /** 013: `off` = card payments aren't offered (no gateway); `fake` = in-memory Stripe; `stripe` = real Stripe (ADR 0024). */
  stripeMode: "off" | "fake" | "stripe";
  stripeSecretKey: string | undefined;
  stripePublishableKey: string | undefined;
  /** Verifies `POST /stripe/webhooks/payments`. */
  stripeWebhookSecret: string | undefined;
  /** Verifies `POST /stripe/webhooks/accounts` (a separate endpoint, a separate secret: Stripe signs per endpoint). */
  stripeAccountsWebhookSecret: string | undefined;
  /** Where Stripe's return and refresh pages live; the 302s to the app scheme are served from here. Default `https://${LINKS_HOST}`. */
  stripeReturnBaseUrl: string;
}

export class ConfigError extends Error {
  constructor(problems: string[]) {
    super(`Invalid configuration: ${problems.join("; ")}`);
    this.name = "ConfigError";
  }
}

export function loadConfig(env: Record<string, string | undefined>): Config {
  // Empty strings count as unset (an empty line in an env file is a missing value).
  const cleaned: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(env)) cleaned[k] = v === "" ? undefined : v;

  const parsed = Env.safeParse(cleaned);
  const problems: string[] = [];
  if (!parsed.success) {
    const seen = new Set<string>();
    for (const issue of parsed.error.issues) {
      const name = String(issue.path[0] ?? "environment");
      if (seen.has(name)) continue;
      seen.add(name);
      problems.push(`${name} is ${cleaned[name] === undefined ? "missing" : "invalid"}`);
    }
    throw new ConfigError(problems);
  }
  const e = parsed.data;

  const staging = e.NODE_ENV === "production" && e.DEPLOY_ENV === "staging";
  if (e.NODE_ENV === "production") {
    if (e.PUSH_SENDER === "fake" && !staging)
      problems.push("PUSH_SENDER=fake is not allowed in production");
    if (e.SUPABASE_JWT_SECRET !== undefined)
      problems.push("SUPABASE_JWT_SECRET (HS256 fallback) is not allowed in production");
    if (e.PUSH_SENDER === "expo" && e.EXPO_ACCESS_TOKEN === undefined && !staging)
      problems.push("EXPO_ACCESS_TOKEN is missing");
  }
  if (e.WEBAUTHN_RP_ID !== e.LINKS_HOST) problems.push("WEBAUTHN_RP_ID must equal LINKS_HOST");
  const rpOrigins = e.WEBAUTHN_RP_ORIGINS.split(",")
    .map((s) => s.trim())
    .filter((s) => s !== "");
  const allowedScheme = e.NODE_ENV === "production" ? /^https:\/\// : /^https?:\/\//;
  if (
    rpOrigins.length === 0 ||
    !rpOrigins.every(
      (o) =>
        (allowedScheme.test(o) && URL.canParse(o)) ||
        /^android:apk-key-hash:[A-Za-z0-9_-]+$/.test(o),
    )
  )
    problems.push(
      `WEBAUTHN_RP_ORIGINS is invalid${e.NODE_ENV === "production" ? " (https origins only)" : ""}`,
    );
  if (e.NODE_ENV === "production" && e.LINKS_FORM === "scheme")
    problems.push("LINKS_FORM=scheme is not allowed in production (use https)");
  const returnBase = (e.STRIPE_RETURN_BASE_URL ?? `https://${e.LINKS_HOST}`).replace(/\/+$/, "");
  if (e.NODE_ENV === "production") {
    if (e.STRIPE_MODE !== "stripe") problems.push("STRIPE_MODE must be stripe in production");
    if (!returnBase.startsWith("https://"))
      problems.push("STRIPE_RETURN_BASE_URL must be https in production");
  }
  if (e.STRIPE_MODE === "stripe") {
    for (const name of [
      "STRIPE_SECRET_KEY",
      "STRIPE_PUBLISHABLE_KEY",
      "STRIPE_WEBHOOK_SECRET",
      "STRIPE_ACCOUNTS_WEBHOOK_SECRET",
    ] as const)
      if (e[name] === undefined) problems.push(`${name} is missing`);
  }
  if (e.STRIPE_SECRET_KEY !== undefined && !/^(sk|rk)_/.test(e.STRIPE_SECRET_KEY))
    problems.push("STRIPE_SECRET_KEY is invalid");
  if (e.STRIPE_PUBLISHABLE_KEY !== undefined && !/^pk_(live|test)_/.test(e.STRIPE_PUBLISHABLE_KEY))
    problems.push("STRIPE_PUBLISHABLE_KEY is invalid");
  if (e.NODE_ENV === "production" && e.STRIPE_MODE === "stripe") {
    // Production takes live keys only, and the two must agree: a live secret key with a test publishable key (or the
    // reverse) would start payments the app can never finish. Staging is the mirror image: test keys only, so a staging
    // deploy can never move real money.
    const want = staging ? "test" : "live";
    if (
      e.STRIPE_PUBLISHABLE_KEY !== undefined &&
      !e.STRIPE_PUBLISHABLE_KEY.startsWith(`pk_${want}_`)
    )
      problems.push(
        `STRIPE_PUBLISHABLE_KEY must be a ${want} key in ${staging ? "staging" : "production"}`,
      );
    if (
      e.STRIPE_SECRET_KEY !== undefined &&
      !new RegExp(`^(sk|rk)_${want}_`).test(e.STRIPE_SECRET_KEY)
    )
      problems.push(
        `STRIPE_SECRET_KEY must be a ${want} key in ${staging ? "staging" : "production"}`,
      );
  }
  if (problems.length > 0) throw new ConfigError(problems);
  const fake = e.STRIPE_MODE === "fake";

  return {
    nodeEnv: e.NODE_ENV,
    deployEnv: e.DEPLOY_ENV,
    port: e.PORT,
    logLevel: e.LOG_LEVEL,
    databaseUrl: e.DATABASE_URL,
    databaseListenUrl: e.DATABASE_LISTEN_URL ?? e.DATABASE_URL,
    supabaseUrl: e.SUPABASE_URL.replace(/\/+$/, ""),
    supabaseSecretKey: e.SUPABASE_SECRET_KEY,
    supabaseJwtSecret: e.SUPABASE_JWT_SECRET,
    supabasePublishableKey: e.SUPABASE_PUBLISHABLE_KEY,
    webauthnRpId: e.WEBAUTHN_RP_ID,
    webauthnRpOrigins: rpOrigins,
    mfaTotpIssuer: e.MFA_TOTP_ISSUER ?? e.APP_DISPLAY_NAME,
    linksHost: e.LINKS_HOST,
    appScheme: e.APP_SCHEME,
    linksForm: e.LINKS_FORM,
    appDisplayName: e.APP_DISPLAY_NAME,
    appleTeamId: e.APPLE_TEAM_ID,
    iosBundleId: e.IOS_BUNDLE_ID,
    androidPackage: e.ANDROID_PACKAGE,
    androidSha256Fingerprints: e.ANDROID_SHA256_FINGERPRINTS.split(",")
      .map((s) => s.trim())
      .filter((s) => s !== ""),
    pushSender: e.PUSH_SENDER,
    expoAccessToken: e.EXPO_ACCESS_TOKEN,
    trustProxyHops: e.TRUST_PROXY_HOPS,
    stripeMode: e.STRIPE_MODE,
    stripeSecretKey: e.STRIPE_SECRET_KEY,
    stripePublishableKey: e.STRIPE_PUBLISHABLE_KEY ?? (fake ? "pk_test_sm_fake" : undefined),
    stripeWebhookSecret: e.STRIPE_WEBHOOK_SECRET ?? (fake ? "whsec_sm_fake_payments" : undefined),
    stripeAccountsWebhookSecret:
      e.STRIPE_ACCOUNTS_WEBHOOK_SECRET ?? (fake ? "whsec_sm_fake_accounts" : undefined),
    stripeReturnBaseUrl: returnBase,
  };
}
