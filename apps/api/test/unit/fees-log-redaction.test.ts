/**
 * [013 SC-003, FR-002, FR-012, M15, contracts/api.md §1.3 "The handler logs { stripeEventId, type, outcome } only: never the body"] Log redaction for the
 * fee routes and the Stripe routes, in the style of `chat-log-redaction.test.ts`: the database is a stub that fails the way a real one does (its error
 * echoes the markers), so the error path is covered too. A webhook request's body, its signature header and the Stripe secret key never reach a log
 * line; a mark's note ("Cheque 1042") never reaches a log line or an error body, including a 201-character note (422). The paths with a real
 * database (a mark refused with 409) are checked in `integration/fees-admin.test.ts` against `w.logs`.
 */
import { describe, expect, it } from "vitest";
import { createApp } from "../../src/app.js";
import { loadConfig } from "../../src/config.js";
import type { Sql } from "../../src/db/pool.js";
import { createLogger } from "../../src/middleware/logging.js";
import { createRateLimiter } from "../../src/middleware/rate-limit.js";
import { FakeStripeGateway } from "../../src/payments/fake-gateway.js";

const M = {
  note: "Cheque 1042",
  longNote: `${"Cheque 1042 ".repeat(20)}x`.slice(0, 201), // 201 characters: one over FEE_NOTE_MAX (200)
  body: "marker-webhook-body-Leo-Ortega-7f3a",
  signature: "marker-signature-v1-deadbeef",
  secretKey: "sk_test_MARKER_SECRET_KEY_9c1d",
  bearer: "marker-bearer-secret-xyz",
};
const ADULT = "9d3b2a7c-0000-4000-8000-000000000001";
const SESSION = "9d3b2a7c-0000-4000-8000-000000000002";
const ORG = "3f1c2a4e-5b6d-4e8f-9a0b-1c2d3e4f5a6b";
const SEASON = "4f1c2a4e-5b6d-4e8f-9a0b-1c2d3e4f5a6c";
const REG = "5f1c2a4e-5b6d-4e8f-9a0b-1c2d3e4f5a6d";
const CHILD = "6f1c2a4e-5b6d-4e8f-9a0b-1c2d3e4f5a6e";
const ATTEMPT = "7f1c2a4e-5b6d-4e8f-9a0b-1c2d3e4f5a6f";
const ALLOWED = new Set([
  "requestId",
  "method",
  "route",
  "status",
  "durationMs",
  "adultId",
  "error",
  "level",
  "time",
  "msg",
  "pid",
  "hostname",
  // contracts §1.3: the webhook handler's own line
  "stripeEventId",
  "type",
  "outcome",
]);

const A = `/v1/admin/orgs/${ORG}/seasons/${SEASON}`;
const AP = "/v1/admin/orgs/:orgId/seasons/:seasonId";
/** [method, concrete path, route pattern, body] */
const ROUTES: [string, string, string, unknown?][] = [
  ["GET", `${A}/fees`, `${AP}/fees`],
  ["POST", `${A}/fees/amount`, `${AP}/fees/amount`, { expectedVersion: null, amountCents: 15000 }],
  ["GET", `${A}/payments`, `${AP}/payments`],
  ["GET", `${A}/payments/${REG}`, `${AP}/payments/:registrationId`],
  [
    "POST",
    `${A}/payments/${REG}/mark`,
    `${AP}/payments/:registrationId/mark`,
    { method: "cheque", note: M.note },
  ],
  // the 422 path: a note over 200 characters
  [
    "POST",
    `${A}/payments/${REG}/mark`,
    `${AP}/payments/:registrationId/mark`,
    { method: "cheque", note: M.longNote },
  ],
  ["POST", `${A}/payments/${REG}/undo-mark`, `${AP}/payments/:registrationId/undo-mark`, {}],
  [
    "POST",
    `/v1/admin/orgs/${ORG}/stripe/connect`,
    "/v1/admin/orgs/:orgId/stripe/connect",
    { seasonId: SEASON },
  ],
  ["POST", `/v1/admin/orgs/${ORG}/stripe/sync`, "/v1/admin/orgs/:orgId/stripe/sync", {}],
  [
    "POST",
    `/v1/children/${CHILD}/registrations/${REG}/payments`,
    "/v1/children/:childId/registrations/:registrationId/payments",
    { attemptId: ATTEMPT },
  ],
];

function stubSql(): Sql {
  const tx = (strings: TemplateStringsArray) => {
    const text = strings.join("?");
    if (text.includes("current_auth_user_id"))
      return Promise.resolve([{ auth_id: ADULT, adult_id: ADULT }]);
    throw Object.assign(
      new Error(`duplicate key value violates unique constraint: ${M.note} ${M.body}`),
      {
        code: "23505",
        detail: `Key (note)=(${M.note}) already exists`,
        query: `insert ... '${M.note}'`,
      },
    );
  };
  return { begin: async (fn: (t: typeof tx) => unknown) => fn(tx) } as unknown as Sql;
}

const config = () =>
  loadConfig({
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
    STRIPE_MODE: "fake",
    STRIPE_SECRET_KEY: M.secretKey,
    STRIPE_RETURN_BASE_URL: "http://127.0.0.1:8787",
  });

function build() {
  const lines: string[] = [];
  const write = (l: string) => void lines.push(l);
  const logger = createLogger({ write }, "debug");
  const cfg = config();
  const payments = new FakeStripeGateway({
    publishableKey: "pk_test_sm_fake",
    paymentsSecret: "whsec_sm_fake_payments",
    accountsSecret: "whsec_sm_fake_accounts",
    returnBaseUrl: "http://127.0.0.1:8787",
  });
  const app = createApp({
    config: cfg,
    sql: stubSql(),
    verifyJwt: async () => ({
      sub: ADULT,
      role: "authenticated",
      sessionId: SESSION,
      aal: "aal2",
      exp: Math.floor(Date.now() / 1000) + 3600,
    }),
    limiter: createRateLimiter(),
    authAdmin: {} as never,
    kickDispatcher: () => {},
    logWrite: write,
    logger,
    chatLive: {
      open: () => ({ onMessage: async () => {}, onClose: async () => {} }),
      onNotify: () => {},
      stop: async () => {},
      size: () => 0,
    },
    payments,
  } as never);
  payments.attach((req) => app.fetch(req));
  return { app, lines, payments };
}

describe("[M15, SC-003] the fee routes", () => {
  it("every fee route is mounted and logs its PATTERN; a mark's note never reaches a log line or an error body", async () => {
    const { app, lines } = build();
    for (const [method, path, pattern, body] of ROUTES) {
      const before = lines.length;
      const res = await app.request(path, {
        method,
        headers: {
          Authorization: `Bearer ${M.bearer}`,
          ...(body === undefined ? {} : { "content-type": "application/json" }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      const text = await res.text();
      const entry = JSON.parse(lines[lines.length - 1] as string) as {
        route: string;
        status: number;
      };
      expect(lines.length, `${method} ${path} logs one line`).toBe(before + 1);
      expect(entry.route, `${method} ${path} is mounted and logs its pattern`).toBe(pattern);
      expect(entry.status).toBe(res.status);
      expect(text, `${method} ${path} error body`).not.toContain("Cheque 1042");
      expect(text).not.toContain("duplicate key");
    }
    const all = lines.join("\n");
    for (const marker of [M.note, M.longNote, M.bearer, M.secretKey])
      expect(all, marker).not.toContain(marker);
    expect(all).not.toContain("duplicate key");
    expect(all).not.toContain("insert ...");
    for (const id of [REG, CHILD, ATTEMPT, ORG, SEASON]) expect(all, id).not.toContain(id);
    for (const l of lines)
      for (const key of Object.keys(JSON.parse(l) as object))
        expect(ALLOWED.has(key), `unexpected log field ${key}`).toBe(true);
  });
});

describe("[SC-003, contracts §1.3] the Stripe routes", () => {
  it("a webhook's body, its signature header and the secret key never reach a log line; a signed event logs only { stripeEventId, type, outcome }", async () => {
    const { app, lines, payments } = build();
    const event = {
      id: "evt_unit_redaction_1",
      object: "event",
      type: "payment_intent.succeeded",
      account: "acct_unit1",
      created: 1_800_000_000,
      data: { object: { id: "pi_unit1", object: "payment_intent", description: M.body } },
    };
    // a bad signature
    const bad = await app.request("/stripe/webhooks/payments", {
      method: "POST",
      headers: { "content-type": "application/json", "stripe-signature": M.signature },
      body: JSON.stringify(event),
    });
    expect(bad.status).toBe(400);
    const badText = await bad.text();
    expect(badText).not.toContain(M.body);
    // a good signature (the stub database fails after it, whatever the answer is)
    const good = payments.signedRequest("payments", event);
    const res = await app.fetch(good);
    await res.text();
    const accounts = payments.signedRequest("accounts", {
      id: "evt_unit_redaction_2",
      object: "v2.core.event",
      type: "v2.core.account[configuration.merchant].capability_status_updated",
      related_object: {
        id: "acct_unit1",
        type: "v2.core.account",
        url: "/v2/core/accounts/acct_unit1",
      },
      created: "2027-01-01T00:00:00.000Z",
    });
    await (await app.fetch(accounts)).text();

    const all = lines.join("\n");
    for (const marker of [M.body, M.signature, M.secretKey, "whsec_sm_fake", "Leo-Ortega"])
      expect(all, marker).not.toContain(marker);
    // the signature header of the good request (t=...,v1=...) never appears either
    const header = good.headers.get("stripe-signature") ?? "";
    const v1 = /v1=([0-9a-f]+)/.exec(header)?.[1];
    expect(v1, "the signed request carries a v1 signature").toBeTruthy();
    expect(all).not.toContain(v1 as string);
    for (const l of lines)
      for (const key of Object.keys(JSON.parse(l) as object))
        expect(ALLOWED.has(key), `unexpected log field ${key}`).toBe(true);
    const routes = lines.map((l) => (JSON.parse(l) as { route: string }).route);
    expect(routes).toContain("/stripe/webhooks/payments");
    expect(routes).toContain("/stripe/webhooks/accounts");
  });

  it("an oversize or unsigned body is refused without being logged", async () => {
    const { app, lines } = build();
    const huge = JSON.stringify({ filler: M.body.repeat(10_000) });
    const res = await app.request("/stripe/webhooks/payments", {
      method: "POST",
      headers: { "content-type": "application/json", "stripe-signature": M.signature },
      body: huge,
    });
    expect(res.status).toBe(413);
    expect(lines.join("\n")).not.toContain(M.body);
  });
});
