/**
 * Integration test world (T028): implements `_harness.d.ts`.
 *
 * Boots `createApp(deps)` IN PROCESS against the local Supabase stack (real GoTrue, real Postgres) with the
 * fake push sender. Personas get real sessions through the Auth admin `generateLink({ type: "magiclink" })`
 * and `verifyOtp({ token_hash, type: "email" })` (research S1): no e-mail is sent. Nothing here prints a key,
 * a password or a token. The stack is started by someone else; this file only reads its status.
 */
import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import { createRemoteJWKSet } from "jose";
import postgres from "postgres";
import { createAuthAdmin } from "../../src/admin/auth-admin.js";
import { createApp } from "../../src/app.js";
import { createJwtVerifier } from "../../src/auth/verify-jwt.js";
import { loadConfig } from "../../src/config.js";
import { createPool } from "../../src/db/pool.js";
import type { ChatLive } from "../../src/live/chat-live.js";
import { createLogger } from "../../src/middleware/logging.js";
import { createRateLimiter } from "../../src/middleware/rate-limit.js";
import { FakeStripeGateway } from "../../src/payments/fake-gateway.js";
import { createDispatcher } from "../../src/push/dispatcher.js";
import { FakePushSender } from "../../src/push/fake-sender.js";
import type {
  Actor,
  ApiResponse,
  CreatedChild,
  ProfileInput,
  RequestOptions,
  World,
} from "./_harness.js";

interface StackEnv {
  apiUrl: string;
  dbUrl: string;
  secretKey: string;
  publishableKey: string;
}

const REPO_ROOT = fileURLToPath(new URL("../../../../", import.meta.url));

function parseEnvOutput(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split("\n")) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (!m) continue;
    let value = m[2] as string;
    if (value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1);
    out[m[1] as string] = value;
  }
  return out;
}

/** From the environment when all four are set (CI), else `supabase status -o env`. Never prints values. */
export function readStackEnv(): StackEnv {
  let src: Record<string, string | undefined> = process.env;
  if (!(src.API_URL && src.DB_URL && src.SECRET_KEY && (src.PUBLISHABLE_KEY ?? src.ANON_KEY))) {
    try {
      src = parseEnvOutput(
        execFileSync("pnpm", ["exec", "supabase", "status", "-o", "env"], {
          cwd: REPO_ROOT,
          stdio: ["ignore", "pipe", "ignore"],
          encoding: "utf8",
        }),
      );
    } catch {
      throw new Error("The local Supabase stack is not running (`supabase status` failed).");
    }
  }
  const apiUrl = src.API_URL;
  const dbUrl = src.DB_URL;
  const secretKey = src.SECRET_KEY;
  const publishableKey = src.PUBLISHABLE_KEY ?? src.ANON_KEY;
  if (!apiUrl || !dbUrl || !secretKey || !publishableKey) {
    throw new Error(
      "The local Supabase stack status is missing API_URL, DB_URL, SECRET_KEY or key.",
    );
  }
  return { apiUrl, dbUrl, secretKey, publishableKey };
}

export const authOptions = { auth: { persistSession: false, autoRefreshToken: false } } as const;
const rand = (n: number) => randomBytes(n).toString("hex");
const randLetters = (n: number) =>
  Array.from(randomBytes(n), (b) => String.fromCharCode(97 + (b % 26))).join("");

function jwtClaim(token: string, name: string): string {
  const payload = JSON.parse(
    Buffer.from(token.split(".")[1] as string, "base64url").toString("utf8"),
  );
  return String(payload[name]);
}

function inviteTokenOf(url: string): string {
  const m = /#t=([A-Za-z0-9_-]+)$/.exec(url);
  if (!m) throw new Error("inviteUrl has no #t= token");
  return m[1] as string;
}

function yearsAgoIso(years: number): string {
  const d = new Date();
  d.setUTCFullYear(d.getUTCFullYear() - years);
  return d.toISOString().slice(0, 10);
}

/** The world app opens no sockets: a no-op `chatLive` unless a test passes a real one (`chat-live.test.ts` builds its own app). */
const noChatLive: ChatLive = {
  open: () => ({ onMessage: async () => {}, onClose: async () => {} }),
  onNotify: () => {},
  stop: async () => {},
  size: () => 0,
};

/** The world plus the gateway its app was built with (null with `{ payments: null }`) and the app's own `fetch`. */
export type PaymentsWorld = World & {
  payments: FakeStripeGateway | null;
  fetch: (req: Request) => Promise<Response>;
};

/**
 * `payments: null` opts out of the gateway (`STRIPE_MODE=off`, 013): card payments aren't offered and the Stripe routes
 * answer 404. By default the world runs `STRIPE_MODE=fake` with an in-memory `FakeStripeGateway` that delivers its
 * signed events to this world's own app.
 */
export async function createWorld(
  opts: { limiterNow?: () => number; chatLive?: ChatLive; payments?: null } = {},
): Promise<PaymentsWorld> {
  const stack = readStackEnv();

  // The API connects as `api_service` with a password made up for this run and set through the owner URL.
  const owner = postgres(stack.dbUrl, { max: 2, prepare: false, onnotice: () => {} });
  const apiPassword = rand(24);
  await owner.unsafe(`alter role api_service with login password '${apiPassword}'`);
  const apiDbUrl = new URL(stack.dbUrl);
  apiDbUrl.username = "api_service";
  apiDbUrl.password = apiPassword;

  const config = loadConfig({
    NODE_ENV: "test",
    PORT: "8787",
    LOG_LEVEL: "info",
    DATABASE_URL: apiDbUrl.toString(),
    SUPABASE_URL: stack.apiUrl,
    SUPABASE_SECRET_KEY: stack.secretKey,
    // 002 (contracts/api.md "Configuration"): the API talks to gotrue MFA with the caller's bearer + this key.
    SUPABASE_PUBLISHABLE_KEY: stack.publishableKey,
    WEBAUTHN_RP_ID: "links.example.invalid",
    WEBAUTHN_RP_ORIGINS: "https://links.example.invalid",
    MFA_TOTP_ISSUER: "Sports app",
    LINKS_HOST: "links.example.invalid",
    APP_SCHEME: "sportsmgmt",
    APP_DISPLAY_NAME: "Sports",
    APPLE_TEAM_ID: "ABCDE12345",
    IOS_BUNDLE_ID: "com.example.sportsmgmt",
    ANDROID_PACKAGE: "com.example.sportsmgmt",
    ANDROID_SHA256_FINGERPRINTS: "00:11:22",
    PUSH_SENDER: "fake",
    STRIPE_MODE: opts.payments === null ? "off" : "fake",
    STRIPE_RETURN_BASE_URL: "http://127.0.0.1:8787",
  });

  const logs: Record<string, unknown>[] = [];
  const logWrite = (line: string): void => {
    for (const l of line.split("\n")) if (l.trim() !== "") logs.push(JSON.parse(l));
  };
  const logger = createLogger({ write: logWrite }, "info");

  const sql = createPool(config.databaseUrl, { max: 5 });
  const push = new FakePushSender();
  const dispatcher = createDispatcher({
    sql,
    sender: push,
    title: config.appDisplayName,
    log: logger,
  });

  const realAdmin = createAuthAdmin({
    supabaseUrl: config.supabaseUrl,
    secretKey: config.supabaseSecretKey,
  });
  const deletedAuthUserIds: string[] = [];
  const deletedFactorIds: string[] = [];
  let failNextDelete = false;
  let failNextFactorDelete = false;
  // 002 (plan: `admin/auth-admin.ts` gains listFactors and deleteFactor(userId, factorId)).
  const realFactors = realAdmin as typeof realAdmin & {
    deleteFactor(userId: string, factorId: string): Promise<void>;
  };
  const authAdmin = {
    ...realAdmin,
    async deleteFactor(userId: string, factorId: string): Promise<void> {
      if (failNextFactorDelete) {
        failNextFactorDelete = false;
        throw new Error("injected auth admin factor failure");
      }
      await realFactors.deleteFactor(userId, factorId);
      deletedFactorIds.push(factorId);
    },
    async deleteUser(userId: string): Promise<void> {
      if (failNextDelete) {
        failNextDelete = false;
        throw new Error("injected auth admin failure");
      }
      await realAdmin.deleteUser(userId);
      deletedAuthUserIds.push(userId);
    },
  };

  const payments =
    config.stripeMode === "fake"
      ? new FakeStripeGateway({
          publishableKey: config.stripePublishableKey as string,
          paymentsSecret: config.stripeWebhookSecret as string,
          accountsSecret: config.stripeAccountsWebhookSecret as string,
          returnBaseUrl: config.stripeReturnBaseUrl,
        })
      : null;

  const issuer = `${stack.apiUrl}/auth/v1`;
  const app = createApp({
    config,
    sql,
    verifyJwt: createJwtVerifier({
      issuer,
      getKey: createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`)),
    }),
    limiter: createRateLimiter(opts.limiterNow ? { now: opts.limiterNow } : {}),
    authAdmin,
    kickDispatcher: () => dispatcher.kick(), // a no-op: the loop is never started in tests
    logWrite,
    logger,
    chatLive: opts.chatLive ?? noChatLive,
    payments,
  });
  payments?.attach((req) => app.fetch(req));

  const admin = createClient(stack.apiUrl, stack.secretKey, authOptions);

  /** A new auth.sessions row for `email`: magic-link token hash from the admin API, then verifyOtp. */
  async function newSession(email: string): Promise<{ userId: string; accessToken: string }> {
    const link = await admin.auth.admin.generateLink({ type: "magiclink", email });
    const tokenHash = link.data?.properties?.hashed_token;
    if (link.error || !tokenHash) throw new Error("generateLink failed");
    const anon = createClient(stack.apiUrl, stack.publishableKey, authOptions);
    const verified = await anon.auth.verifyOtp({ token_hash: tokenHash, type: "email" });
    const session = verified.data.session;
    if (verified.error || !session) throw new Error("verifyOtp failed");
    return { userId: session.user.id, accessToken: session.access_token };
  }

  async function call<T>(
    token: string,
    method: string,
    path: string,
    opts: RequestOptions = {},
  ): Promise<ApiResponse<T>> {
    const url = new URL(path, "http://api.test");
    for (const [k, v] of Object.entries(opts.query ?? {})) {
      if (v !== undefined) url.searchParams.set(k, String(v));
    }
    const headers: Record<string, string> = { ...(opts.headers ?? {}) };
    const bearer = opts.token === undefined ? token : opts.token;
    if (bearer !== null) headers.Authorization = `Bearer ${bearer}`;
    const init: RequestInit = { method, headers };
    if (opts.json !== undefined) {
      headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(opts.json);
    }
    const res = await app.fetch(new Request(url, init));
    const text = await res.text();
    let body: unknown = null;
    if (text !== "") {
      try {
        body = JSON.parse(text);
      } catch {
        body = text;
      }
    }
    return { status: res.status, body: body as T, headers: res.headers };
  }

  function makeActor(base: {
    label: string;
    userId: string;
    email: string;
    firstName: string;
    lastName: string;
    phone: string;
    accessToken: string;
    installationId: string;
    pushToken: string;
  }): Actor {
    const sessionId = jwtClaim(base.accessToken, "session_id");
    const actor: Actor = {
      ...base,
      sessionId,
      request: (method, path, opts) => call(base.accessToken, method, path, opts),
      get: (path, opts) => call(base.accessToken, "GET", path, opts),
      post: (path, json, opts) => call(base.accessToken, "POST", path, { ...opts, json }),
      put: (path, json, opts) => call(base.accessToken, "PUT", path, { ...opts, json }),
      patch: (path, json, opts) => call(base.accessToken, "PATCH", path, { ...opts, json }),
      delete: (path, opts) => call(base.accessToken, "DELETE", path, opts),
    };
    return actor;
  }

  const world: PaymentsWorld = {
    payments,
    fetch: async (req) => app.fetch(req),
    async signIn(label, opts) {
      const unique = `${label.toLowerCase().replace(/[^a-z0-9-]/g, "-")}-${rand(2)}`;
      const email = `${unique}@example.test`;
      const profileOpt = opts?.profile ?? true;
      const profile: ProfileInput =
        typeof profileOpt === "object"
          ? profileOpt
          : {
              // Letters only and unlike any constant in a push message, so tests can search for them.
              firstName: `Fn${randLetters(6)}`,
              lastName: `Ln${randLetters(6)}`,
              phone: `+1415555${String(Math.floor(Math.random() * 10_000)).padStart(4, "0")}`,
            };
      const session = await newSession(email);
      const actor = makeActor({
        label: unique,
        userId: session.userId,
        email,
        firstName: profile.firstName,
        lastName: profile.lastName,
        phone: profile.phone,
        accessToken: session.accessToken,
        installationId: randomUUID(),
        pushToken: `ExponentPushToken[${rand(11)}]`,
      });
      if (profileOpt !== false) {
        const res = await actor.post("/v1/me/profile", {
          firstName: profile.firstName,
          lastName: profile.lastName,
          phone: profile.phone,
          isAdult: true,
          ageAttestationVersion: "age18.v1",
        });
        if (res.status !== 201) throw new Error(`profile setup failed with status ${res.status}`);
      }
      return actor;
    },

    async secondSession(actor) {
      const session = await newSession(actor.email);
      return makeActor({
        label: actor.label,
        userId: actor.userId,
        email: actor.email,
        firstName: actor.firstName,
        lastName: actor.lastName,
        phone: actor.phone,
        accessToken: session.accessToken,
        installationId: randomUUID(),
        pushToken: `ExponentPushToken[${rand(11)}]`,
      });
    },

    async signOutEverywhere(actor) {
      const { error } = await admin.auth.admin.signOut(actor.accessToken, "global");
      if (error) throw new Error("global sign-out failed");
    },

    async createChild(actor, input = {}) {
      const body = {
        firstName: input.firstName ?? `Kid${randLetters(6)}`,
        lastName: input.lastName ?? `Kn${randLetters(6)}`,
        ...(input.preferredName === undefined ? {} : { preferredName: input.preferredName }),
        dateOfBirth: input.dateOfBirth ?? yearsAgoIso(8),
        ...(input.myRelationship === undefined ? {} : { myRelationship: input.myRelationship }),
      };
      const res = await actor.post<{ child: CreatedChild & Record<string, string> }>(
        "/v1/children",
        body,
      );
      if (res.status !== 201) throw new Error(`createChild failed with status ${res.status}`);
      const c = res.body.child;
      return {
        id: c.id,
        firstName: c.firstName as string,
        lastName: c.lastName as string,
        dateOfBirth: c.dateOfBirth as string,
      };
    },

    async addGuardian(childId, managing, guardian, relationship = "parent") {
      const created = await managing.post<{
        invite: { inviteId: string };
        inviteUrl: string;
      }>(`/v1/children/${childId}/invites`, {
        inviteeName: `Invitee${randLetters(5)}`,
        relationship,
        contact: { kind: "email", value: guardian.email },
      });
      if (created.status !== 201)
        throw new Error(`create invite failed with status ${created.status}`);
      const { inviteId } = created.body.invite;
      const token = inviteTokenOf(created.body.inviteUrl);
      const accepted = await guardian.post("/v1/invites/accept", { token });
      if (accepted.status !== 200) throw new Error(`accept failed with status ${accepted.status}`);
      const confirmed = await managing.post(`/v1/invites/${inviteId}/confirm`);
      if (confirmed.status !== 200)
        throw new Error(`confirm failed with status ${confirmed.status}`);
      return { inviteId };
    },

    async sql<T extends Record<string, unknown> = Record<string, unknown>>(
      text: string,
      params: unknown[] = [],
    ): Promise<T[]> {
      const args = params as postgres.ParameterOrJSON<never>[];
      // Fixture writes to a table the audit-coverage trigger guards (data-model §5.7) would fail at commit: the
      // test is moving a column (e.g. expires_at back in time), not making a change the product must audit. Switch
      // that table's coverage trigger off inside this one transaction only (DDL is transactional).
      const table = /^\s*(?:update|insert\s+into|delete\s+from)\s+app\.([a-z_]+)/i.exec(text)?.[1];
      if (table === undefined) {
        return Array.from(await owner.unsafe(text, args)) as unknown as T[];
      }
      const trigger = `app.${table}`;
      const name = `${table}_require_audit`;
      const rows = await owner.begin(async (tx) => {
        const guarded = await tx.unsafe(
          "select 1 from pg_trigger where tgrelid = $1::regclass and tgname = $2",
          [trigger, name],
        );
        if (guarded.length > 0) await tx.unsafe(`alter table ${trigger} disable trigger ${name}`);
        const out = await tx.unsafe(text, args);
        if (guarded.length > 0) await tx.unsafe(`alter table ${trigger} enable trigger ${name}`);
        return Array.from(out);
      });
      return rows as unknown as T[];
    },

    push,
    runDispatcher: () => dispatcher.runOnce(),
    runReceiptCheck: () => dispatcher.runReceiptCheck(),
    logs,
    deletedAuthUserIds,
    failNextAuthDelete: () => {
      failNextDelete = true;
    },
    deletedFactorIds,
    failNextFactorDelete: () => {
      failNextFactorDelete = true;
    },

    async close() {
      await dispatcher.stop();
      await sql.end({ timeout: 5 });
      await owner.end({ timeout: 5 });
    },
  };
  return world;
}
