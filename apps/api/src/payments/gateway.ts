/**
 * The payments gateway (013 contracts/api.md §3, ADR 0024). The routes and the webhook handler talk to Stripe only
 * through this interface, so tests inject the in-memory `FakeStripeGateway` and `STRIPE_MODE=off` runs without one.
 * Nothing here carries a child's or a guardian's data: an org name, our own ids and cents only.
 */

export interface CreateAccountInput {
  orgId: string;
  orgName: string;
  idempotencyKey: string;
}
export interface AccountState {
  accountId: string;
  cardPaymentsStatus: "active" | "pending" | "restricted" | "unsupported" | "inactive" | "closed";
  detailsSubmitted: boolean;
}
export interface CreatePaymentIntentInput {
  accountId: string;
  amountCents: number;
  description: string;
  paymentRef: string;
  idempotencyKey: string;
}
export interface PaymentIntentRef {
  id: string;
  clientSecret: string;
}

/** What `app.stripe_payment_apply` stores (data-model §3.5), built from Stripe's re-fetched objects. */
export interface PaymentSnapshot {
  /** pi.status */
  status: string;
  /** pi.amount */
  amountCents: number;
  /** pi.currency */
  currency: string;
  /** latest_charge.amount_refunded, 0 without a charge */
  amountRefundedCents: number;
  /** ISO of latest_charge.created, null without a charge */
  chargeCreatedAt: string | null;
  /** status === "succeeded" only, oldest first */
  refunds: { id: string; amountCents: number; at: string }[];
}

export interface PaymentsEvent {
  id: string;
  type: string;
  account: string | null;
  paymentIntentId: string | null;
}
export interface AccountsEvent {
  id: string;
  type: string;
  accountId: string | null;
}

/** Thrown by `verify*Event` when the signature header or the body doesn't verify. The message never echoes either. */
export class WebhookSignatureError extends Error {
  constructor() {
    super("webhook signature invalid");
    this.name = "WebhookSignatureError";
  }
}

export interface PaymentsGateway {
  readonly publishableKey: string;
  createAccount(input: CreateAccountInput): Promise<{ accountId: string }>;
  createAccountLink(
    accountId: string,
    returnUrl: string,
    refreshUrl: string,
  ): Promise<{ url: string }>;
  retrieveAccount(accountId: string): Promise<AccountState>;
  createPaymentIntent(input: CreatePaymentIntentInput): Promise<PaymentIntentRef>;
  retrievePaymentIntent(accountId: string, paymentIntentId: string): Promise<PaymentIntentRef>;
  /** The webhook re-fetch: PaymentIntent with latest_charge, and its succeeded refunds. */
  paymentSnapshot(accountId: string, paymentIntentId: string): Promise<PaymentSnapshot>;
  /** Throws WebhookSignatureError; returns Stripe's parsed event. */
  verifyPaymentsEvent(rawBody: string, signature: string | undefined): PaymentsEvent;
  verifyAccountsEvent(rawBody: string, signature: string | undefined): AccountsEvent;
}
