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
import { buildPaymentSnapshot, paymentIntentIdOfEvent, relatedAccountId } from "./webhooks.js";

/** research S1: the API version stripe-node 23.3.0 pins. */
export const STRIPE_API_VERSION = "2026-11-18.endive";
/** plan risk R4: no Stripe call holds a request for longer than this. */
export const STRIPE_TIMEOUT_MS = 10_000;

export interface StripeGatewayOptions {
  secretKey: string;
  publishableKey: string;
  webhookSecret: string;
  accountsWebhookSecret: string;
  /** Tests pass `Stripe.createFetchHttpClient(fakeFetch)` to see the exact requests (no network). */
  httpClient?: Stripe.HttpClient;
}

/**
 * Stripe Connect with direct charges on v2 accounts (ADR 0024, contracts/api.md §3). Nothing here sends a child's or
 * a guardian's data: the PaymentIntent carries the amount, `currency=usd`, automatic payment methods, a description
 * ("Season · Org") and our payment row's UUID. Never `application_fee_amount`, a customer or a receipt e-mail.
 */
export class StripeGateway implements PaymentsGateway {
  readonly publishableKey: string;
  private readonly stripe: Stripe;
  private readonly webhookSecret: string;
  private readonly accountsWebhookSecret: string;

  constructor(opts: StripeGatewayOptions) {
    this.publishableKey = opts.publishableKey;
    this.webhookSecret = opts.webhookSecret;
    this.accountsWebhookSecret = opts.accountsWebhookSecret;
    this.stripe = new Stripe(opts.secretKey, {
      apiVersion: STRIPE_API_VERSION,
      timeout: STRIPE_TIMEOUT_MS,
      maxNetworkRetries: 0,
      telemetry: false,
      ...(opts.httpClient ? { httpClient: opts.httpClient } : {}),
    });
  }

  async createAccount(input: CreateAccountInput): Promise<{ accountId: string }> {
    const account = await this.stripe.v2.core.accounts.create(
      {
        display_name: input.orgName,
        dashboard: "full",
        // [PENDING SPIKE] S1: whether `identity.entity_type` must be sent here instead of chosen in onboarding.
        identity: { country: "us" },
        configuration: {
          merchant: { capabilities: { card_payments: { requested: true } } },
        },
        defaults: {
          currency: "usd",
          responsibilities: { fees_collector: "stripe", losses_collector: "stripe" },
        },
        metadata: { sm_org: input.orgId },
        include: ["configuration.merchant", "requirements"],
      },
      { idempotencyKey: input.idempotencyKey },
    );
    return { accountId: account.id };
  }

  async createAccountLink(
    accountId: string,
    returnUrl: string,
    refreshUrl: string,
  ): Promise<{ url: string }> {
    const link = await this.stripe.v2.core.accountLinks.create({
      account: accountId,
      use_case: {
        type: "account_onboarding",
        account_onboarding: {
          return_url: returnUrl,
          refresh_url: refreshUrl,
          // contracts/api.md §3 asks for the merchant configuration only. stripe-node 23.3.0's types don't list
          // `configurations` yet, so it is spread in rather than named. [PENDING SPIKE] S2: confirm it against the live API.
          ...{ configurations: ["merchant"] },
        },
      },
    });
    return { url: link.url };
  }

  async retrieveAccount(accountId: string): Promise<AccountState> {
    let account: Awaited<ReturnType<Stripe["v2"]["core"]["accounts"]["retrieve"]>>;
    try {
      account = await this.stripe.v2.core.accounts.retrieve(accountId, {
        include: ["configuration.merchant", "requirements"],
      });
    } catch (err) {
      // An account Stripe no longer knows is closed for our purposes (M11).
      if ((err as { statusCode?: number } | null)?.statusCode === 404)
        return { accountId, cardPaymentsStatus: "closed", detailsSubmitted: false };
      throw err;
    }
    // [PENDING SPIKE] S2/Q4: no v2 field is known to say "never started", so details count as submitted
    // (plan Q4 fallback: the Fees card says "Stripe needs more details" for an unfinished account).
    const detailsSubmitted = true;
    if (account.closed === true)
      return { accountId, cardPaymentsStatus: "closed", detailsSubmitted };
    const status = account.configuration?.merchant?.capabilities?.card_payments?.status;
    return {
      accountId,
      cardPaymentsStatus:
        status === "active" ||
        status === "pending" ||
        status === "restricted" ||
        status === "unsupported"
          ? status
          : "inactive",
      detailsSubmitted,
    };
  }

  async createPaymentIntent(input: CreatePaymentIntentInput): Promise<PaymentIntentRef> {
    // [PENDING SPIKE] S3: the per-request `stripeAccount` option.
    const pi = await this.stripe.paymentIntents.create(
      {
        amount: input.amountCents,
        currency: "usd",
        automatic_payment_methods: { enabled: true },
        description: input.description,
        metadata: { sm_payment: input.paymentRef },
      },
      { stripeAccount: input.accountId, idempotencyKey: input.idempotencyKey },
    );
    return refOf(pi);
  }

  async retrievePaymentIntent(
    accountId: string,
    paymentIntentId: string,
  ): Promise<PaymentIntentRef> {
    const pi = await this.stripe.paymentIntents.retrieve(
      paymentIntentId,
      {},
      {
        stripeAccount: accountId,
      },
    );
    return refOf(pi);
  }

  async paymentSnapshot(accountId: string, paymentIntentId: string): Promise<PaymentSnapshot> {
    if (accountId === "") throw new Error("no connected account for this payment");
    const pi = await this.stripe.paymentIntents.retrieve(
      paymentIntentId,
      { expand: ["latest_charge"] },
      { stripeAccount: accountId },
    );
    // [PENDING SPIKE] S5: the refund list's shape and whether `amount_refunded` counts pending refunds.
    const refunds = await this.stripe.refunds.list(
      { payment_intent: paymentIntentId, limit: 100 },
      { stripeAccount: accountId },
    );
    return buildPaymentSnapshot(pi, refunds.data);
  }

  verifyPaymentsEvent(rawBody: string, signature: string | undefined): PaymentsEvent {
    let event: Stripe.Event;
    try {
      event = this.stripe.webhooks.constructEvent(rawBody, signature ?? "", this.webhookSecret);
    } catch {
      throw new WebhookSignatureError();
    }
    return {
      id: event.id,
      type: event.type,
      // [PENDING SPIKE] S4a: whether the top-level `account` carries the connected account id.
      account: event.account ?? null,
      paymentIntentId: paymentIntentIdOfEvent(event.type, event.data.object),
    };
  }

  verifyAccountsEvent(rawBody: string, signature: string | undefined): AccountsEvent {
    try {
      // [PENDING SPIKE] S4b: the thin-event parser's name.
      const event = this.stripe.parseEventNotification(
        rawBody,
        signature ?? "",
        this.accountsWebhookSecret,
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
}

function refOf(pi: Stripe.PaymentIntent): PaymentIntentRef {
  if (pi.client_secret === null || pi.client_secret === undefined)
    throw new Error("Stripe returned no client secret");
  return { id: pi.id, clientSecret: pi.client_secret };
}
