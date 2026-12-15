/**
 * [013 research R15, SC-003, SC-006, FR-001, FR-002, FR-003, Principle VIII and IX] What `StripeGateway` sends to Stripe, with stripe-node's custom HTTP client
 * (`Stripe.createFetchHttpClient(fakeFetch)`): no network. The PaymentIntent carries exactly the amount, `currency=usd`, `automatic_payment_methods[enabled]=true`,
 * the description ("Fall 2027 · Org"), `metadata[sm_payment]` (our payment row's UUID), the `Stripe-Account` header and the idempotency key, and NOTHING else:
 * no application fee, customer, e-mail, name, statement descriptor, shipping, transfer or `on_behalf_of`.
 * The constructor shape is not in the contracts: `makeGateway` below is the one place to adapt (assumed options: secretKey, publishableKey, webhookSecret, accountsWebhookSecret, httpClient).
 */
import Stripe from "stripe";
import { describe, expect, it } from "vitest";
import { StripeGateway } from "../../src/payments/stripe-gateway.js";

const SECRET_KEY = "sk_test_unit_gateway_key_1234567890";
const ACCT = "acct_1UnitTest";
const PAYMENT_REF = "0c1f6b0e-6f4a-4f55-9a53-6e0a7f3f9e11"; // our card_payment row's UUID (FR-003, L2)
const ATTEMPT_KEY = `sm-pi-${PAYMENT_REF}`;
const DESCRIPTION = "Fall 2027 · Boerne Youth Chargers";

interface Sent {
  method: string;
  path: string;
  query: URLSearchParams;
  headers: Record<string, string>;
  rawBody: string;
  /** form-encoded (v1) or JSON (v2) body, parsed */
  form: URLSearchParams;
  json: unknown;
}

function lower(h: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  const entries =
    h instanceof Headers
      ? [...h.entries()]
      : Array.isArray(h)
        ? (h as [string, string][])
        : Object.entries((h ?? {}) as Record<string, string>);
  for (const [k, v] of entries) out[k.toLowerCase()] = String(v);
  return out;
}

/** Answers every call with the smallest object Stripe's SDK parses, by path. */
function reply(path: string, method: string): unknown {
  if (path === "/v1/payment_intents" && method === "POST")
    return {
      id: "pi_1UnitTest",
      object: "payment_intent",
      client_secret: "pi_1UnitTest_secret_abc",
      status: "requires_payment_method",
      amount: 15000,
      currency: "usd",
    };
  if (path.startsWith("/v1/payment_intents/"))
    return {
      id: "pi_1UnitTest",
      object: "payment_intent",
      client_secret: "pi_1UnitTest_secret_abc",
      status: "succeeded",
      amount: 15000,
      currency: "usd",
      latest_charge: {
        id: "ch_1",
        object: "charge",
        amount_refunded: 5000,
        created: 1_800_000_000,
      },
    };
  if (path === "/v1/refunds")
    return {
      object: "list",
      has_more: false,
      url: "/v1/refunds",
      data: [
        { id: "re_1", object: "refund", amount: 5000, status: "succeeded", created: 1_800_100_000 },
      ],
    };
  if (path === "/v2/core/accounts") return { id: ACCT, object: "v2.core.account" };
  if (path.startsWith("/v2/core/accounts/"))
    return {
      id: ACCT,
      object: "v2.core.account",
      configuration: { merchant: { capabilities: { card_payments: { status: "active" } } } },
    };
  if (path === "/v2/core/account_links")
    return {
      object: "v2.core.account_link",
      url: "https://connect.stripe.com/setup/e/x",
      account: ACCT,
    };
  return {};
}

function makeGateway() {
  const sent: Sent[] = [];
  const fakeFetch = async (
    input: string | URL | Request,
    init?: RequestInit,
  ): Promise<Response> => {
    const url = new URL(
      typeof input === "string" || input instanceof URL ? input.toString() : input.url,
    );
    const method = (init?.method ?? "GET").toUpperCase();
    const rawBody = typeof init?.body === "string" ? init.body : "";
    let json: unknown = null;
    try {
      json = rawBody ? JSON.parse(rawBody) : null;
    } catch {
      /* form body */
    }
    sent.push({
      method,
      path: url.pathname,
      query: url.searchParams,
      headers: lower(init?.headers),
      rawBody,
      form: json === null ? new URLSearchParams(rawBody) : new URLSearchParams(),
      json,
    });
    return new Response(JSON.stringify(reply(url.pathname, method)), {
      status: 200,
      headers: { "content-type": "application/json", "request-id": "req_unit" },
    });
  };
  const gateway = new StripeGateway({
    secretKey: SECRET_KEY,
    publishableKey: "pk_test_unit",
    webhookSecret: "whsec_unit_payments",
    accountsWebhookSecret: "whsec_unit_accounts",
    httpClient: Stripe.createFetchHttpClient(fakeFetch as never),
  } as never);
  return { gateway, sent };
}

describe("[FR-001, FR-003, SC-003, SC-006] createPaymentIntent", () => {
  it("sends exactly amount, currency, automatic_payment_methods, description and metadata[sm_payment], with the connected account and the idempotency key", async () => {
    const { gateway, sent } = makeGateway();
    const ref = await gateway.createPaymentIntent({
      accountId: ACCT,
      amountCents: 15000,
      description: DESCRIPTION,
      paymentRef: PAYMENT_REF,
      idempotencyKey: ATTEMPT_KEY,
    });
    expect(ref).toEqual({ id: "pi_1UnitTest", clientSecret: "pi_1UnitTest_secret_abc" });

    const call = sent.find((s) => s.method === "POST" && s.path === "/v1/payment_intents");
    expect(call, "one POST /v1/payment_intents").toBeDefined();
    const { form, headers } = call as Sent;
    // SC-006: the amount is the fee to the cent.
    expect(Object.fromEntries(form.entries())).toEqual({
      amount: "15000",
      currency: "usd",
      "automatic_payment_methods[enabled]": "true",
      description: DESCRIPTION,
      "metadata[sm_payment]": PAYMENT_REF,
    });
    expect(headers["stripe-account"]).toBe(ACCT);
    expect(headers["idempotency-key"]).toBe(ATTEMPT_KEY);
    expect(headers.authorization).toBe(`Bearer ${SECRET_KEY}`);
  });

  it.each([
    "application_fee",
    "application_fee_amount",
    "customer",
    "receipt_email",
    "email",
    "name",
    "statement_descriptor",
    "statement_descriptor_suffix",
    "shipping",
    "on_behalf_of",
    "transfer_data",
    "transfer_group",
    "setup_future_usage",
    "payment_method_data",
    "confirm",
  ])("never sends %s", async (word) => {
    const { gateway, sent } = makeGateway();
    await gateway.createPaymentIntent({
      accountId: ACCT,
      amountCents: 15050,
      description: DESCRIPTION,
      paymentRef: PAYMENT_REF,
      idempotencyKey: ATTEMPT_KEY,
    });
    const call = sent.find((s) => s.path === "/v1/payment_intents" && s.method === "POST") as Sent;
    expect(call.rawBody).not.toContain(word);
    expect(call.query.toString()).not.toContain(word);
  });

  it("the metadata holds only our payment reference (no registration, child or adult id)", async () => {
    const { gateway, sent } = makeGateway();
    await gateway.createPaymentIntent({
      accountId: ACCT,
      amountCents: 100,
      description: DESCRIPTION,
      paymentRef: PAYMENT_REF,
      idempotencyKey: ATTEMPT_KEY,
    });
    const call = sent.find((s) => s.path === "/v1/payment_intents" && s.method === "POST") as Sent;
    const metaKeys = [...call.form.keys()].filter((k) => k.startsWith("metadata"));
    expect(metaKeys).toEqual(["metadata[sm_payment]"]);
  });
});

describe("[FR-003] reads and the webhook re-fetch use the connected account", () => {
  it("[T131, L3] the re-fetch for an event without `account` goes out on the payment row's account (the Stripe-Account header is never empty)", async () => {
    const { gateway, sent } = makeGateway();
    // the webhook passes `event.account ?? <the account app.stripe_payment_begin returned from the row>`
    const rowAccount = "acct_1RowOwner";
    await gateway.paymentSnapshot(rowAccount, "pi_1UnitTest");
    expect(sent.length).toBeGreaterThan(0);
    for (const call of sent) expect(call.headers["stripe-account"]).toBe(rowAccount);
  });

  it("retrievePaymentIntent sends the Stripe-Account header and returns the client secret", async () => {
    const { gateway, sent } = makeGateway();
    const ref = await gateway.retrievePaymentIntent(ACCT, "pi_1UnitTest");
    expect(ref).toEqual({ id: "pi_1UnitTest", clientSecret: "pi_1UnitTest_secret_abc" });
    const call = sent.find((s) => s.path === "/v1/payment_intents/pi_1UnitTest") as Sent;
    expect(call.method).toBe("GET");
    expect(call.headers["stripe-account"]).toBe(ACCT);
  });

  it("paymentSnapshot expands latest_charge and lists the payment intent's refunds, both on the connected account", async () => {
    const { gateway, sent } = makeGateway();
    const snap = await gateway.paymentSnapshot(ACCT, "pi_1UnitTest");
    expect(snap).toMatchObject({
      status: "succeeded",
      amountCents: 15000,
      currency: "usd",
      amountRefundedCents: 5000,
    });
    expect(snap.refunds).toEqual([{ id: "re_1", amountCents: 5000, at: expect.any(String) }]);
    const pi = sent.find((s) => s.path === "/v1/payment_intents/pi_1UnitTest") as Sent;
    expect(pi.query.toString()).toContain("latest_charge");
    expect(pi.headers["stripe-account"]).toBe(ACCT);
    const refunds = sent.find((s) => s.path === "/v1/refunds") as Sent;
    expect(refunds.query.get("payment_intent")).toBe("pi_1UnitTest");
    expect(refunds.headers["stripe-account"]).toBe(ACCT);
    // no write of any kind while re-fetching
    expect(sent.every((s) => s.method === "GET")).toBe(true);
  });
});

describe("[FR-004, Principle IX] account creation and onboarding", () => {
  it("createAccount sends the org's name and our org id only: no person, e-mail, phone or bank detail, and no card_payments beyond 'requested'", async () => {
    const { gateway, sent } = makeGateway();
    const out = await gateway.createAccount({
      orgId: "9d3b2a7c-0000-4000-8000-0000000000aa",
      orgName: "Boerne Youth Chargers",
      idempotencyKey: "sm-acct-9d3b2a7c-0000-4000-8000-0000000000aa",
    });
    expect(out).toEqual({ accountId: ACCT });
    const call = sent.find((s) => s.path === "/v2/core/accounts" && s.method === "POST") as Sent;
    expect(call.headers["idempotency-key"]).toBe("sm-acct-9d3b2a7c-0000-4000-8000-0000000000aa");
    const body = call.json as Record<string, unknown>;
    expect(body.display_name).toBe("Boerne Youth Chargers");
    expect(body.dashboard).toBe("full");
    expect(body.metadata).toEqual({ sm_org: "9d3b2a7c-0000-4000-8000-0000000000aa" });
    expect((body.identity as { country: string }).country).toBe("us");
    expect(body.defaults).toMatchObject({
      currency: "usd",
      responsibilities: { fees_collector: "stripe", losses_collector: "stripe" },
    });
    for (const word of ["email", "phone", "individual", "person", "bank", "application_fee"])
      expect(call.rawBody, word).not.toContain(word);
  });

  it("createAccountLink asks for merchant onboarding with the given return and refresh URLs and returns the url", async () => {
    const { gateway, sent } = makeGateway();
    const ret = "https://links.example.invalid/stripe/return?o=a&s=b";
    const refresh = "https://links.example.invalid/stripe/refresh?o=a&s=b";
    const out = await gateway.createAccountLink(ACCT, ret, refresh);
    expect(out.url).toBe("https://connect.stripe.com/setup/e/x");
    const call = sent.find((s) => s.path === "/v2/core/account_links") as Sent;
    expect(call.json).toMatchObject({
      account: ACCT,
      use_case: {
        type: "account_onboarding",
        account_onboarding: { return_url: ret, refresh_url: refresh },
      },
    });
    // Stripe rejects `configurations` here ("Unknown field", spike 2026-12-15): it must not be sent.
    expect(JSON.stringify(call.json)).not.toContain("configurations");
  });

  it("retrieveAccount reads the merchant configuration and answers the card-payments status", async () => {
    const { gateway, sent } = makeGateway();
    const state = await gateway.retrieveAccount(ACCT);
    expect(state.accountId).toBe(ACCT);
    expect(state.cardPaymentsStatus).toBe("active");
    const call = sent.find((s) => s.path === `/v2/core/accounts/${ACCT}`) as Sent;
    expect(call.method).toBe("GET");
    expect(call.query.toString()).toContain("configuration.merchant");
  });
});

describe("[SC-003] the secret key stays in the Authorization header", () => {
  it("no request carries the secret key in its URL or body", async () => {
    const { gateway, sent } = makeGateway();
    await gateway.createPaymentIntent({
      accountId: ACCT,
      amountCents: 15000,
      description: DESCRIPTION,
      paymentRef: PAYMENT_REF,
      idempotencyKey: ATTEMPT_KEY,
    });
    await gateway.createAccount({ orgId: "o", orgName: "Org", idempotencyKey: "k" });
    for (const s of sent) {
      expect(s.rawBody).not.toContain(SECRET_KEY);
      expect(`${s.path}?${s.query}`).not.toContain(SECRET_KEY);
    }
  });
});
