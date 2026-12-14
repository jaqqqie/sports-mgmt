import { randomBytes, randomUUID } from "node:crypto";
import Stripe from "stripe";
import {
  type AccountState,
  type AccountsEvent,
  type CreateAccountInput,
  type CreatePaymentIntentInput,
  type PaymentIntentRef,
  type PaymentSnapshot,
  type PaymentsEvent,
  type PaymentsGateway,
  WebhookSignatureError,
} from "./gateway.js";
import { paymentIntentIdOfEvent, relatedAccountId } from "./webhooks.js";

interface FakeIntent {
  id: string;
  clientSecret: string;
  accountId: string;
  amountCents: number;
  status: "requires_payment_method" | "succeeded";
  chargeCreatedAt: Date | null;
  refunds: { id: string; amountCents: number; at: Date }[];
}

export interface FakeStripeOptions {
  publishableKey: string;
  paymentsSecret: string;
  accountsSecret: string;
  /** Where the fake onboarding page lives (`STRIPE_RETURN_BASE_URL`). */
  returnBaseUrl: string;
}

/**
 * Stripe in memory (ADR 0024, research R15): the same interface as `StripeGateway`, used by the integration tests
 * and the e2e flows (`STRIPE_MODE=fake`). It signs the events it emits with stripe-node's own
 * `webhooks.generateTestHeaderString` and hands them to the app through `attach`ed `app.fetch`, so the signature
 * check, the event table and the re-fetch rule all run for real.
 *
 * Ids carry a per-process random part: the database outlives a test run and holds these ids under unique indexes.
 */
export class FakeStripeGateway implements PaymentsGateway {
  readonly publishableKey: string;
  /** Every gateway call with its arguments, for assertions on what was (not) sent (SC-003). */
  readonly requests: { method: string; args: unknown }[] = [];

  private readonly opts: FakeStripeOptions;
  private readonly run = randomBytes(4).toString("hex");
  private n = 0;
  private fetchFn: ((req: Request) => Response | Promise<Response>) | null = null;
  private readonly accounts = new Map<string, AccountState>();
  private readonly intents = new Map<string, FakeIntent>();
  private readonly byKey = new Map<string, string>();
  /** Only for parsing and verifying the events the fake itself signs: it never makes a request. */
  private readonly sdk = new Stripe("sk_test_sm_fake");

  constructor(opts: FakeStripeOptions) {
    this.opts = opts;
    this.publishableKey = opts.publishableKey;
  }

  /** Set after `createApp`: where signed events are delivered (`app.fetch`). */
  attach(fetchFn: (req: Request) => Response | Promise<Response>): void {
    this.fetchFn = fetchFn;
  }

  private lastStamp = 0;
  /** A strictly increasing clock: Stripe's own times can tie, but the history order the tests read must not depend on a millisecond. */
  private stamp(): Date {
    this.lastStamp = Math.max(Date.now(), this.lastStamp + 1);
    return new Date(this.lastStamp);
  }

  private next(): number {
    this.n += 1;
    return this.n;
  }
  private log(method: string, ...args: unknown[]): void {
    this.requests.push({ method, args });
  }

  // --- PaymentsGateway ---

  async createAccount(input: CreateAccountInput): Promise<{ accountId: string }> {
    this.log("createAccount", input);
    const known = this.byKey.get(input.idempotencyKey);
    if (known !== undefined) return { accountId: known };
    const accountId = `acct_fake${this.run}${this.next()}`;
    this.accounts.set(accountId, {
      accountId,
      cardPaymentsStatus: "pending",
      detailsSubmitted: false,
    });
    this.byKey.set(input.idempotencyKey, accountId);
    return { accountId };
  }

  async createAccountLink(
    accountId: string,
    returnUrl: string,
    refreshUrl: string,
  ): Promise<{ url: string }> {
    this.log("createAccountLink", accountId, returnUrl, refreshUrl);
    const base = this.opts.returnBaseUrl.replace(/\/+$/, "");
    return {
      url: `${base}/stripe/fake/onboard?a=${encodeURIComponent(accountId)}&next=${encodeURIComponent(returnUrl)}`,
    };
  }

  async retrieveAccount(accountId: string): Promise<AccountState> {
    this.log("retrieveAccount", accountId);
    const state = this.accounts.get(accountId);
    // Stripe answers 404 for an account it doesn't know; the real gateway maps that to `closed` too.
    return state
      ? { ...state }
      : { accountId, cardPaymentsStatus: "closed", detailsSubmitted: false };
  }

  async createPaymentIntent(input: CreatePaymentIntentInput): Promise<PaymentIntentRef> {
    this.log("createPaymentIntent", input);
    const known = this.byKey.get(input.idempotencyKey);
    const existing = known === undefined ? undefined : this.intents.get(known);
    if (existing) return { id: existing.id, clientSecret: existing.clientSecret };
    const id = `pi_fake${this.run}${this.next()}`;
    const clientSecret = `${id}_secret_${randomBytes(6).toString("hex")}`;
    this.intents.set(id, {
      id,
      clientSecret,
      accountId: input.accountId,
      amountCents: input.amountCents,
      status: "requires_payment_method",
      chargeCreatedAt: null,
      refunds: [],
    });
    this.byKey.set(input.idempotencyKey, id);
    return { id, clientSecret };
  }

  async retrievePaymentIntent(
    accountId: string,
    paymentIntentId: string,
  ): Promise<PaymentIntentRef> {
    this.log("retrievePaymentIntent", accountId, paymentIntentId);
    const pi = this.intentOf(accountId, paymentIntentId);
    return { id: pi.id, clientSecret: pi.clientSecret };
  }

  async paymentSnapshot(accountId: string, paymentIntentId: string): Promise<PaymentSnapshot> {
    this.log("paymentSnapshot", accountId, paymentIntentId);
    const pi = this.intentOf(accountId, paymentIntentId);
    return {
      status: pi.status,
      amountCents: pi.amountCents,
      currency: "usd",
      amountRefundedCents: pi.refunds.reduce((sum, r) => sum + r.amountCents, 0),
      chargeCreatedAt: pi.chargeCreatedAt?.toISOString() ?? null,
      refunds: pi.refunds.map((r) => ({
        id: r.id,
        amountCents: r.amountCents,
        at: r.at.toISOString(),
      })),
    };
  }

  verifyPaymentsEvent(rawBody: string, signature: string | undefined): PaymentsEvent {
    let event: Stripe.Event;
    try {
      event = this.sdk.webhooks.constructEvent(rawBody, signature ?? "", this.opts.paymentsSecret);
    } catch {
      throw new WebhookSignatureError();
    }
    return {
      id: event.id,
      type: event.type,
      account: event.account ?? null,
      paymentIntentId: paymentIntentIdOfEvent(event.type, event.data.object),
    };
  }

  verifyAccountsEvent(rawBody: string, signature: string | undefined): AccountsEvent {
    try {
      const event = this.sdk.parseEventNotification(
        rawBody,
        signature ?? "",
        this.opts.accountsSecret,
      );
      return {
        id: event.id,
        type: event.type,
        accountId: relatedAccountId(event),
      };
    } catch {
      throw new WebhookSignatureError();
    }
  }

  // --- test and fake-route controls ---

  setAccountState(accountId: string, s: Partial<AccountState>): void {
    const current = this.accounts.get(accountId) ?? {
      accountId,
      cardPaymentsStatus: "pending" as const,
      detailsSubmitted: false,
    };
    this.accounts.set(accountId, { ...current, ...s, accountId });
  }

  /** The hosted onboarding finished: the account is active with details submitted, and Stripe says so with a thin event. */
  async completeOnboarding(accountId: string): Promise<boolean> {
    if (!this.accounts.has(accountId)) return false;
    this.setAccountState(accountId, { cardPaymentsStatus: "active", detailsSubmitted: true });
    await this.deliver("accounts", {
      id: `evt_fake${randomUUID().replaceAll("-", "")}`,
      object: "v2.core.event",
      type: "v2.core.account[configuration.merchant].capability_status_updated",
      created: new Date().toISOString(),
      related_object: {
        id: accountId,
        type: "v2.core.account",
        url: `/v2/core/accounts/${accountId}`,
      },
    });
    return true;
  }

  /** The PaymentIntent a client secret belongs to, or null. */
  intentIdOfSecret(clientSecret: string): string | null {
    for (const pi of this.intents.values()) if (pi.clientSecret === clientSecret) return pi.id;
    return null;
  }
  hasIntent(paymentIntentId: string): boolean {
    return this.intents.has(paymentIntentId);
  }

  async succeed(paymentIntentId: string): Promise<void> {
    const pi = this.mustHave(paymentIntentId);
    pi.status = "succeeded";
    pi.chargeCreatedAt ??= this.stamp();
    await this.deliver("payments", this.paymentEvent("payment_intent.succeeded", pi));
  }

  async fail(paymentIntentId: string): Promise<void> {
    const pi = this.mustHave(paymentIntentId);
    await this.deliver("payments", this.paymentEvent("payment_intent.payment_failed", pi));
  }

  async refund(paymentIntentId: string, cents: number): Promise<void> {
    const pi = this.mustHave(paymentIntentId);
    pi.refunds.push({
      id: `re_fake_${this.run}${this.next()}`,
      amountCents: cents,
      at: this.stamp(),
    });
    await this.deliver("payments", this.paymentEvent("charge.refunded", pi));
  }

  /** A signed request for a hand-made event (tests: replay, reverse order, bad signature). */
  signedRequest(endpoint: "payments" | "accounts", event: object, secret?: string): Request {
    const payload = JSON.stringify(event);
    const signature = Stripe.webhooks.generateTestHeaderString({
      payload,
      secret:
        secret ?? (endpoint === "payments" ? this.opts.paymentsSecret : this.opts.accountsSecret),
    });
    return new Request(`http://api.test/stripe/webhooks/${endpoint}`, {
      method: "POST",
      headers: { "content-type": "application/json", "stripe-signature": signature },
      body: payload,
    });
  }

  // --- internals ---

  private intentOf(accountId: string, paymentIntentId: string): FakeIntent {
    const pi = this.intents.get(paymentIntentId);
    if (!pi || pi.accountId !== accountId) throw new Error("fake stripe: no such payment intent");
    return pi;
  }
  private mustHave(paymentIntentId: string): FakeIntent {
    const pi = this.intents.get(paymentIntentId);
    if (!pi) throw new Error("fake stripe: no such payment intent");
    return pi;
  }

  private paymentEvent(type: string, pi: FakeIntent): Record<string, unknown> {
    const object = type.startsWith("payment_intent.")
      ? { id: pi.id, object: "payment_intent" }
      : { id: `ch_fake${pi.id.slice(7)}`, object: "charge", payment_intent: pi.id };
    return {
      id: `evt_fake${randomUUID().replaceAll("-", "")}`,
      object: "event",
      api_version: "2026-11-18.endive",
      created: Math.floor(Date.now() / 1000),
      type,
      account: pi.accountId,
      data: { object },
    };
  }

  private async deliver(endpoint: "payments" | "accounts", event: object): Promise<void> {
    if (this.fetchFn === null) throw new Error("fake stripe: no app attached");
    const res = await this.fetchFn(this.signedRequest(endpoint, event));
    await res.text();
    if (res.status >= 300) throw new Error(`fake stripe: the app answered ${res.status}`);
  }
}
