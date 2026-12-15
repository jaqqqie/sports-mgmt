# Contracts: 013 API, schemas, gateway, errors, pins

**Date**: 2026-12-13 | **Plan**: [../plan.md](../plan.md) | **Data model**: [../data-model.md](../data-model.md) | **Navigation and links**: [navigation.md](navigation.md)

Money is integer cents everywhere (research R21). Dates shown to people are org-local `IsoDate` strings computed in SQL (ADR 0013). Every `/v1` route runs auth → rate limit → profile gate, as today. The Stripe routes are mounted **outside** `/v1`, beside `healthRoutes` and `linksRoutes`.

## 1. Routes

### 1.1 Guardian

| Method, path | Body → response | Reads (role: `authenticated` as the guardian) | Errors |
|---|---|---|---|
| `POST /v1/registration-links/lookup` (changed) | as 009 → `RegistrationLinkPage`; the `open` state gains `fee` | `app.registration_link` (definer, granted), `app.registration_link_children` (unchanged) | as 009 |
| `GET /v1/children/{childId}/registrations` (changed) | → `ChildRegistrationsResponse`; each item gains `fee` | `app.child` + `authz.my_active_child_ids()` under RLS (`requireMyChild`, as today: guardians read their children), `app.my_child_registrations` (definer, granted) | as 009 |
| `POST /v1/children/{childId}/registrations/{registrationId}/payments` (new) | `StartPaymentRequest` → 201 new / 200 replay `StartPaymentResponse` | `app.begin_card_payment`, `app.record_card_payment` (definer commands, granted); no table read under RLS | 404 `not_found` (not my child / not its registration / an attempt started by another adult); 410 `gone` (registration ended); 409 `season_archived`, `fee_not_owed`, `fee_already_paid`, `card_payments_unavailable`; 502 `payment_provider_failed` (Stripe refused or unreachable: nothing stored) |

Pay-start sequence, in **one** `asCaller` transaction:
1. `select * from app.begin_card_payment(attemptId, childId, registrationId)`;
2. `outcome = 'new'`: `payments.createPaymentIntent({ accountId, amountCents, description, paymentRef: attemptId, idempotencyKey: "sm-pi-" + attemptId })`, then `app.record_card_payment(attemptId, registrationId, accountId, pi.id, amountCents)`; respond 201;
3. `outcome = 'replay'`: `payments.retrievePaymentIntent(accountId, piId)` for its client secret; respond 200.
A gateway error throws `ApiProblem("payment_provider_failed")` and the transaction rolls back. `payments === null` (`STRIPE_MODE=off`) answers 409 `card_payments_unavailable` before step 1.

### 1.2 Admin (base `/v1/admin/orgs/{orgId}/seasons/{seasonId}`)

Every route: `requirePermission(tx, orgId, "fees.read" | "fees.manage")` (not held → 404, no fresh check → 403 `mfa_required`), then `requireSeasonInOrg` (reads `app.season` under RLS: readable because `fees.read` requires `season_setup.read`, data-model §2.2), then a definer read or command. No route reads a new table under RLS (they have no policy).

| Method, path | Permission | Body → response | Reads | Errors |
|---|---|---|---|---|
| `GET …/fees` | `fees.read` | → `SeasonFees` | `app.season_fee_card` | 404, 403, 410 |
| `POST …/fees/amount` | `fees.manage` | `SetFeeRequest` → `SeasonFees` | `app.set_season_fee`, then `app.season_fee_card` | 422 `validation_failed` (`fields.amountCents`: `"range"`); 409 `edit_conflict` with `error.conflict = { changedBy, changedAt }` and **no `current`** (as 009's registration conflicts: `ApiErrorSchema.conflict.current` is optional and typed `SeasonDetail`, so it can't carry `SeasonFees`; the app refetches `GET …/fees`), `season_archived` |
| `GET …/payments` | `fees.read` | → `SeasonPayments` | `app.season_fee_card`, `app.season_payment_rows`; summary computed by `@sm/domain` `paymentSummary` | 404, 403, 410 |
| `GET …/payments/{registrationId}` | `fees.read` | → `RegistrationPayment` | `app.registration_payment_detail` (empty → 404) | 404, 403, 410 |
| `POST …/payments/{registrationId}/mark` | `fees.manage` | `MarkPaidRequest` → `RegistrationPayment` | `app.mark_fee_paid`, then the detail read | 409 `fee_already_paid`, `fee_not_owed` (refunded, or no fee), `fee_already_marked`, `season_archived`; 410 `gone` |
| `POST …/payments/{registrationId}/undo-mark` | `fees.manage` | `{}` → `RegistrationPayment` | `app.undo_fee_mark`, then the detail read | 409 `season_archived`; 410 `gone` (no standing mark) |

Org-level (base `/v1/admin/orgs/{orgId}`):

| Method, path | Permission | Body → response | Reads | Errors |
|---|---|---|---|---|
| `POST …/stripe/connect` | `fees.manage` | `ConnectStripeRequest` → `ConnectStripeResponse` | `app.org_stripe_connection`; `requireSeasonInOrg(seasonId)`; `app.record_org_stripe_account` (research R6). A new Stripe account is created only when there is no row or the row is `closed` (closed or rejected by Stripe), which `record_org_stripe_account` then replaces (M11, data-model §3.2) | 409 `card_payments_unavailable` (`STRIPE_MODE=off`); 502 `payment_provider_failed` |
| `POST …/stripe/sync` | `fees.manage` | `{}` → `{ stripe: StripeState }` | as the caller: `requirePermission(fees.manage)`, `app.org_stripe_connection` (no row → `{ stripe: "not_connected" }`, nothing written); then gateway `retrieveAccount`; then **`asService`** → `app.stripe_account_store(account, status, detailsSubmitted)` (M2: the values come only from the gateway call; no `authenticated` command writes Stripe state); then a second read of `app.org_stripe_connection` whose `stripe_state` (`app.org_stripe_state`) is the answer: one rule, in SQL | 409 `card_payments_unavailable`; 502 |

Connect makes its Stripe calls outside any transaction: tx 1 (gate + read) → create the account if none → tx 2 (`record_org_stripe_account`) → create the account link with `returnUrl = {STRIPE_RETURN_BASE_URL}/stripe/return?o={orgId}&s={seasonId}` and `refreshUrl = …/stripe/refresh?o=…&s=…`.

### 1.3 Stripe routes (outside `/v1`, file `apps/api/src/routes/stripe.ts`, mounted in `app.ts` after `linksRoutes`)

| Method, path | Auth | Does | Answers |
|---|---|---|---|
| `POST /stripe/webhooks/payments` | Stripe signature, `STRIPE_WEBHOOK_SECRET` | research R14, payments | 200 `{ "received": true }` (applied, duplicate, ignored); 400 `bad_request` (signature or body); 413 (over 256 KB); 503 (re-fetch failed, nothing stored; answered **directly** by the handler, `c.json({ received: false }, 503)`, not through `ApiProblem`: `payment_provider_failed` maps to 502 for the app's routes, and Stripe only needs a non-2xx to retry; M3); 404 when `STRIPE_MODE=off` |
| `POST /stripe/webhooks/accounts` | Stripe signature, `STRIPE_ACCOUNTS_WEBHOOK_SECRET` | research R14, thin account events | as above |
| `GET /stripe/return?o=&s=` | none | 302 → `sportsmgmt://stripe-return?o={o}&s={s}&r=done`, `Cache-Control: no-store` | 404 plain text when `o`/`s` aren't UUIDs |
| `GET /stripe/refresh?o=&s=` | none | 302 → `…&r=refresh` | as above |
| `GET /stripe/fake/onboard?a=&next=` | `STRIPE_MODE=fake` and not production only | marks the fake account `active` with details submitted, delivers a signed `v2.core.account[configuration.merchant].capability_status_updated` thin event to `/stripe/webhooks/accounts` through `app.fetch`, then 302 → `next`. `next` is accepted only when `new URL(next).origin === new URL(STRIPE_RETURN_BASE_URL).origin` and its path is `/stripe/return` or `/stripe/refresh` (L4: compare the parsed origin, never a string prefix, which `http://127.0.0.1:8787.evil.example` would pass); else 404 | 404 otherwise |
| `POST /stripe/fake/pay` | as above; body `{ clientSecret }` | marks the fake PaymentIntent succeeded and delivers `payment_intent.succeeded` (signed) | 200 `{ ok: true }`; 404 unknown secret |
| `POST /stripe/fake/refund` | as above; body `{ paymentIntentId, amountCents }` | adds a refund and delivers `charge.refunded` (signed) | 200; 404 |

The webhook routes don't go through `auth`, `rateLimit` or `profileGate`; the root app's `requestId` and `requestLogger` still log method, path, status and time. The handler logs `{ stripeEventId, type, outcome }` only: never the body.

The scheme in the 302 is `config.appScheme`. No route echoes any query value other than the two validated UUIDs.

## 2. Schemas (verbatim; `packages/contracts/src/api/fees.ts` unless named)

```ts
// packages/contracts/src/api/fees.ts (new). Imports only common.ts (no cycles: registrations.ts and admin.ts import this file).
import { z } from "zod";
import { ChangedBy, IsoDate, IsoDateTime, Uuid } from "./common.js";

export const FEE_MIN_CENTS = 100;
export const FEE_MAX_CENTS = 200_000;
export const FEE_NOTE_MAX = 200;
export const Cents = z.number().int().min(0);
export const FeeCents = z.number().int().min(FEE_MIN_CENTS).max(FEE_MAX_CENTS);

export const FeeStatus = z.enum(["unpaid", "paid", "refunded"]);
export type FeeStatus = z.infer<typeof FeeStatus>;
/** not_connected: no account, or Stripe closed or rejected it (M11: Connect Stripe again); needs_details: anything short of card payments active. */
export const StripeState = z.enum(["not_connected", "connected", "needs_details"]);
export type StripeState = z.infer<typeof StripeState>;
export const MarkMethod = z.enum(["cash", "cheque"]);
export type MarkMethod = z.infer<typeof MarkMethod>;

// --- Guardian ---
/** On ChildRegistration (registrations.ts): null = no fee and no payment (FR-008 "no fee"). */
export const ChildRegistrationFee = z.object({
  status: FeeStatus,
  /** The season's current fee; null when the fee was cleared after a payment. */
  amountCents: FeeCents.nullable(),
  /**
   * null unless paid. "card": a card payment stands; "org": paid to the org (a mark), never who or the note.
   * amountCents = the FIRST succeeded card payment's amount (H2: two $150 payments still read "Paid $150 on <first date>"); null for via "org".
   */
  paid: z.object({ via: z.enum(["card", "org"]), amountCents: Cents.nullable(), on: IsoDate }).nullable(),
  /** null unless a refund exists. amountCents of cardAmountCents ("Refunded $50 of $150"). */
  refunded: z.object({ amountCents: Cents, cardAmountCents: Cents, on: IsoDate }).nullable(),
  can: z.object({ pay: z.boolean() }),
});
export type ChildRegistrationFee = z.infer<typeof ChildRegistrationFee>;

/** On RegistrationLinkPage's open state (registrations.ts): null = no fee. */
export const LinkFee = z.object({ amountCents: FeeCents, cardPayments: z.boolean() });
export type LinkFee = z.infer<typeof LinkFee>;

export const StartPaymentParams = z.object({ childId: Uuid, registrationId: Uuid });
export const StartPaymentRequest = z.object({ attemptId: Uuid });
export type StartPaymentRequest = z.infer<typeof StartPaymentRequest>;
export const StartPaymentResponse = z.object({
  attemptId: Uuid,
  amountCents: FeeCents,
  /** Stripe's names, passed straight to the SDK. The publishable key is public (research R3). */
  stripe: z.object({
    publishableKey: z.string().min(1),
    accountId: z.string().regex(/^acct_[A-Za-z0-9]+$/),
    paymentIntentClientSecret: z.string().min(1),
    merchantDisplayName: z.string().min(1),
  }),
});
export type StartPaymentResponse = z.infer<typeof StartPaymentResponse>;

// --- Admin ---
export const SeasonFees = z.object({
  fee: z.object({ amountCents: FeeCents, version: z.number().int().min(1), updatedAt: IsoDateTime, updatedBy: ChangedBy.nullable() }).nullable(),
  stripe: StripeState,
  /** Active registrations: paid / all. */
  counts: z.object({ paid: z.number().int().min(0), active: z.number().int().min(0) }),
  /** data-model `season_fee_card.has_payments`: any registration of the season whose fee state isn't `none` (L11). */
  hasPayments: z.boolean(),
  can: z.object({
    /** fees.manage && the server takes card payments (STRIPE_MODE !== off) && stripe !== connected. */
    connect: z.boolean(),
    /** fees.manage && season not archived. */
    setFee: z.boolean(),
    /** fee !== null || hasPayments (hasPayments as defined above). */
    seePayments: z.boolean(),
  }),
});
export type SeasonFees = z.infer<typeof SeasonFees>;

export const SetFeeRequest = z.object({
  /** null when the season has no fee yet. */
  expectedVersion: z.number().int().min(1).nullable(),
  /** null clears the fee. */
  amountCents: z.number().int().nullable(),
});
export type SetFeeRequest = z.infer<typeof SetFeeRequest>;

export const PaymentRow = z.object({
  registrationId: Uuid,
  child: z.object({ firstName: z.string(), lastName: z.string() }),
  /** null = "Needs a division". */
  divisionName: z.string().nullable(),
  registrationStatus: z.enum(["active", "withdrawn", "removed"]),
  registeredOn: IsoDate,
  status: FeeStatus,
  /** null unless paid. */
  paidVia: z.enum(["card", "cash", "cheque"]).nullable(),
  paidOn: IsoDate.nullable(),
  /** Refunded rows: the newest refund's org-local date ("Refunded · Jul 20"). */
  refundedOn: IsoDate.nullable(),
});
export type PaymentRow = z.infer<typeof PaymentRow>;

export const SeasonPayments = z.object({
  season: z.object({ id: Uuid, name: z.string(), archived: z.boolean() }),
  orgName: z.string(),
  feeCents: FeeCents.nullable(),
  summary: z.object({
    paid: z.object({ count: z.number().int().min(0), totalCents: Cents }),
    unpaid: z.object({ count: z.number().int().min(0), owedCents: Cents }),
    /** M13: count of rows in status refunded; totalCents = Σ refunds of THOSE rows only (a partial refund on a Paid row isn't counted here). */
    refunded: z.object({ count: z.number().int().min(0), totalCents: Cents }),
  }),
  /** Last name, first name order; the app filters by status (Unpaid first). */
  rows: z.array(PaymentRow),
});
export type SeasonPayments = z.infer<typeof SeasonPayments>;

export const PaymentHistoryItem = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("card"), amountCents: Cents, on: IsoDate }),
  z.object({ kind: z.literal("refund"), amountCents: Cents, on: IsoDate }),
  z.object({
    kind: z.literal("mark"),
    method: MarkMethod,
    note: z.string().nullable(),
    by: z.string(),
    on: IsoDate,
    undone: z.object({ by: z.string(), on: IsoDate }).nullable(),
  }),
]);
export type PaymentHistoryItem = z.infer<typeof PaymentHistoryItem>;

export const RegistrationPayment = z.object({
  registrationId: Uuid,
  /** `select name from app.season where id = $seasonId and organization_id = $orgId`, read under RLS in the same transaction right after `requireSeasonInOrg` (which returns void; `fees.read` implies `season_setup.read`), not from `registration_payment_detail` (L7). */
  seasonName: z.string(),
  child: z.object({ firstName: z.string(), lastName: z.string() }),
  divisionName: z.string().nullable(),
  registrationStatus: z.enum(["active", "withdrawn", "removed"]),
  feeCents: FeeCents.nullable(),
  /** null = "no fee" (only reachable for an ended registration whose payments were all on a cleared fee). */
  status: FeeStatus.nullable(),
  /** standing card payments + a standing mark >= 2: "Paid twice. Refund one in Stripe." (AS-23). */
  paidTwice: z.boolean(),
  /** Newest first. */
  history: z.array(PaymentHistoryItem),
  can: z.object({
    /** fees.manage && status === "unpaid" && active && !archived. */
    markPaid: z.boolean(),
    /** fees.manage && a standing mark && !archived. */
    undoMark: z.boolean(),
  }),
});
export type RegistrationPayment = z.infer<typeof RegistrationPayment>;

export const PaymentParams = z.object({ orgId: Uuid, seasonId: Uuid, registrationId: Uuid });
export const MarkPaidRequest = z.object({
  method: MarkMethod,
  /** Trimmed by the app; "" is sent as null. */
  note: z.string().trim().min(1).max(FEE_NOTE_MAX).nullable(),
});
export type MarkPaidRequest = z.infer<typeof MarkPaidRequest>;

export const ConnectStripeRequest = z.object({ seasonId: Uuid });
export const ConnectStripeResponse = z.object({ url: z.string().url() });
export type ConnectStripeResponse = z.infer<typeof ConnectStripeResponse>;
export const StripeSyncResponse = z.object({ stripe: StripeState });
```

Changes to existing files:

```ts
// packages/contracts/src/api/registrations.ts
import { ChildRegistrationFee, LinkFee } from "./fees.js";
// RegistrationLinkPage, state "open": add
    /** 013: null = no fee set. */
    fee: LinkFee.nullable(),
// ChildRegistration: add (after `team`)
  /** 013: null = no fee and no payment. */
  fee: ChildRegistrationFee.nullable(),

// packages/contracts/src/api/staff.ts: PERMISSION_KEYS, appended after "own_team_chat.moderate"
  "fees.read",
  "fees.manage",

// packages/contracts/src/api/admin.ts: ORG_AUDIT_ACTIONS, appended after "team_event.deleted"
  "fee.amount_changed",
  "fee.stripe_connected",
  "fee.marked_paid",
  "fee.mark_undone",
  "fee.card_paid",
  "fee.card_refunded",
// OrgActivityItem: add (optional, like `schedule`)
  /** 013: fee actions only. Names come from the audit payload snapshot. */
  fee: z.object({
    childName: z.string().nullable(),
    amountCents: z.number().int().nullable(),
    fromAmountCents: z.number().int().nullable(),
    method: z.enum(["cash", "cheque"]).nullable(),
  }).optional(),

// packages/contracts/src/errors.ts
// SM_CODES += "SM054", "SM055", "SM056", "SM057"
// API_ERROR_CODES += "fee_already_paid", "fee_not_owed", "card_payments_unavailable", "fee_already_marked", "payment_provider_failed"
// HTTP_STATUS_BY_ERROR_CODE: the first four 409, payment_provider_failed 502
// SM_MAPPING: SM054 fee_already_paid, SM055 fee_not_owed, SM056 card_payments_unavailable, SM057 fee_already_marked
```

`apps/api/src/db/errors.ts` `ERROR_MESSAGES` (developer text, fixed strings):
- `fee_already_paid`: "This fee is already paid."
- `fee_not_owed`: "This season has no fee to pay."
- `card_payments_unavailable`: "Card payments aren't available for this organization right now."
- `fee_already_marked`: "This fee is already marked paid."
- `payment_provider_failed`: "The payment service didn't answer. Try again."

### 2.1 Where each new key travels (rule 5)

| Key | DB → | API → | Contract schemas it passes | App |
|---|---|---|---|---|
| `fee` on a registration | `my_child_registrations` 9 appended columns (H2: incl. `first_card_paid_cents`) | `listChildRegistrations` (`db/queries/registrations.ts`) builds `ChildRegistrationFee` | `ChildRegistration` → `ChildRegistrationsResponse` | `SeasonsCard` row, pay step (reads the cached `childRegistrations(childId)` query) |
| link `fee` | `registration_link.fee_cents`, `card_payments` | `lookupRegistrationLink` | `RegistrationLinkPage` (open) | `SignUpPage` Season fee card; `RegisterForm` decides whether to open the pay step |
| pay start | `begin_card_payment` | `routes/fees.ts` + gateway | `StartPaymentRequest`, `StartPaymentResponse`, `ApiErrorSchema` (5 new codes) | `features/fees/usePayStep.ts`, `paymentSheet` |
| Fees card | `season_fee_card` | `db/queries/fees.ts` `seasonFees`; a version conflict goes through a new `withFeeConflict` in `routes/withConflict.ts` (who and when from the newest `fee.amount_changed` entry, read in a second transaction gated on `fees.read`, as `withRegistrationConflict`) | `SeasonFees`; `ApiErrorSchema` (5 new codes; `conflict` without `current`) | `FeesCard`, `SetFeeSheet` (on 409 shows 014's conflict line and refetches) |
| Payments page | `season_payment_rows` | `seasonPayments` + `paymentSummary` | `SeasonPayments`, `PaymentRow` | `PaymentsPage` |
| payment page | `registration_payment_detail` | `registrationPayment` | `RegistrationPayment`, `PaymentHistoryItem` | `PaymentPage`, `MarkPaidSheet` |
| org activity `fee` | `audit.entry.after/before` (§2.4) | `admin.ts` `feeParts`, `KNOWN_ACTIONS`, the `fees.read` filter | `OrgAuditAction`, `OrgActivityItem`, `OrgActivityResponse`, and `OrgDetail.activity` (the org page's 5 latest) | `@sm/domain` `orgActivity.ts` sentences, `ActivityCard` |
| permissions | `app.permission_key` | `permissionsIn`, `OrgDetail.permissions` | `PermissionKey` (`PERMISSION_KEYS`), `OrgDetail.permissions`, `MeResponse` if it lists permissions, `LeagueDetail.permissions` (league filter: unchanged values) | `SeasonPage` shows the Fees card when `OrgDetail.permissions` includes `fees.read` |
| link kind `stripe_return` | n/a | `/stripe/return` 302 | `InternalRoute` (`links.ts`) | `+native-intent.tsx` → season page (navigation.md) |

No notice, push payload or `ActivityItem` (the child's Activity) changes: fee audit entries have no `child_id` (data-model §2.4), so `listActivity` never returns them.

### 2.2 Webhook snapshot (API → `app.stripe_payment_apply`)

Built in `apps/api/src/payments/webhooks.ts` from the re-fetched PaymentIntent (`expand: ["latest_charge"]`) and `refunds.list({ payment_intent })` on the connected account (research S5; the refund list's shape confirmed by the spike, 2026-12-15):

```ts
export interface PaymentSnapshot {
  status: string;                       // pi.status
  amountCents: number;                  // pi.amount
  currency: string;                     // pi.currency
  amountRefundedCents: number;          // latest_charge.amount_refunded, 0 without a charge
  chargeCreatedAt: string | null;       // ISO of latest_charge.created, null without a charge
  refunds: { id: string; amountCents: number; at: string }[]; // status === "succeeded" only, oldest first
}
```

## 3. The payments gateway (`apps/api/src/payments/gateway.ts`, API-B owns)

```ts
export interface CreateAccountInput { orgId: string; orgName: string; idempotencyKey: string }
export interface AccountState { accountId: string; cardPaymentsStatus: "active" | "pending" | "restricted" | "unsupported" | "inactive" | "closed"; detailsSubmitted: boolean }
export interface CreatePaymentIntentInput {
  accountId: string; amountCents: number; description: string; paymentRef: string; idempotencyKey: string;
}
export interface PaymentIntentRef { id: string; clientSecret: string }

export interface PaymentsGateway {
  readonly publishableKey: string;
  createAccount(input: CreateAccountInput): Promise<{ accountId: string }>;
  createAccountLink(accountId: string, returnUrl: string, refreshUrl: string): Promise<{ url: string }>;
  retrieveAccount(accountId: string): Promise<AccountState>;
  createPaymentIntent(input: CreatePaymentIntentInput): Promise<PaymentIntentRef>;
  retrievePaymentIntent(accountId: string, paymentIntentId: string): Promise<PaymentIntentRef>;
  /** The webhook re-fetch: PaymentIntent with latest_charge, and its succeeded refunds. */
  paymentSnapshot(accountId: string, paymentIntentId: string): Promise<PaymentSnapshot>;
  /** Throws WebhookSignatureError; returns Stripe's parsed event. */
  verifyPaymentsEvent(rawBody: string, signature: string | undefined): PaymentsEvent;
  verifyAccountsEvent(rawBody: string, signature: string | undefined): AccountsEvent;
}
export interface PaymentsEvent { id: string; type: string; account: string | null; paymentIntentId: string | null }
export interface AccountsEvent { id: string; type: string; accountId: string | null }
```

`stripe-gateway.ts` (stripe-node 23.3.0, API version `2026-11-18.endive`):
- `createAccount`: `stripe.v2.core.accounts.create({ display_name: orgName, dashboard: "full", identity: { country: "us" }, configuration: { merchant: { capabilities: { card_payments: { requested: true } } } }, defaults: { currency: "usd", responsibilities: { fees_collector: "stripe", losses_collector: "stripe" } }, metadata: { sm_org: orgId }, include: ["configuration.merchant", "requirements"] }, { idempotencyKey })`. `identity.entity_type` is not sent: the org chooses it in onboarding (confirmed by the spike, 2026-12-15).
- `createAccountLink`: `stripe.v2.core.accountLinks.create({ account, use_case: { type: "account_onboarding", account_onboarding: { configurations: ["merchant"], return_url, refresh_url } } })`.
- `retrieveAccount`: `stripe.v2.core.accounts.retrieve(id, { include: ["configuration.merchant", "requirements"] })`; `cardPaymentsStatus` from `configuration.merchant.capabilities.card_payments.status` (absent → `inactive`; 404 or closed → `closed`); `detailsSubmitted` is `true` (Q4's fallback: no v2 field was confirmed, research S2).
- `createPaymentIntent`: `stripe.paymentIntents.create({ amount, currency: "usd", automatic_payment_methods: { enabled: true }, description, metadata: { sm_payment: paymentRef } }, { stripeAccount: accountId, idempotencyKey })` (the per-request `stripeAccount` option, confirmed by the spike, 2026-12-15). **Nothing else**: no `application_fee_amount`, `customer`, `receipt_email`, `statement_descriptor`, `shipping`, or child data (FR-001, FR-003).
- `verifyPaymentsEvent`: `stripe.webhooks.constructEvent(raw, sig, STRIPE_WEBHOOK_SECRET)`; `account` from `event.account` (confirmed by the spike, 2026-12-15); when it is null, the handler passes null and `app.stripe_payment_begin` uses the `card_payment` row's own `stripe_account_id`, found by PaymentIntent id, and returns it so the re-fetch is made on that account (L3, T131).
- `verifyAccountsEvent`: the thin-event parser with `STRIPE_ACCOUNTS_WEBHOOK_SECRET` (`parseEventNotification`, confirmed by the spike, 2026-12-15); `accountId` from `related_object.id`.

`fake-gateway.ts`: the same interface in memory; ids `acct_fake_<n>`, `pi_fake_<n>`, client secrets `pi_fake_<n>_secret_<random>`; `deliver(event)` signs with `Stripe.webhooks.generateTestHeaderString({ payload, secret })` and posts it to the app (a `fetch` function injected after `createApp`). Test controls: `setAccountState`, `succeed(piId)`, `fail(piId)`, `refund(piId, cents)`, `requests` (every call with its arguments, for SC-003 assertions in integration tests).

`AppDeps` gains `payments: PaymentsGateway | null`; `index.ts` builds it from `config.stripeMode`; `setup.ts` passes `new FakeStripeGateway(...)` by default (opt out with `{ payments: null }` for the `off` tests).

## 4. Config (`apps/api/src/config.ts`, API-B owns)

Schema additions (names only in errors):

```ts
  STRIPE_MODE: z.enum(["off", "fake", "stripe"]).default("off"),
  STRIPE_SECRET_KEY: text.optional(),
  STRIPE_PUBLISHABLE_KEY: text.optional(),
  STRIPE_WEBHOOK_SECRET: text.optional(),
  STRIPE_ACCOUNTS_WEBHOOK_SECRET: text.optional(),
  STRIPE_RETURN_BASE_URL: url.optional(),
```

Refusals: in production `STRIPE_MODE` must be `stripe` ("STRIPE_MODE must be stripe in production") and `STRIPE_RETURN_BASE_URL` (or its default) must be `https://`; with `stripe` the four Stripe variables are required ("STRIPE_SECRET_KEY is missing", …); `STRIPE_SECRET_KEY` must start `sk_` or `rk_` ("STRIPE_SECRET_KEY is invalid"). `STRIPE_PUBLISHABLE_KEY` must start `pk_live_` or `pk_test_` ("STRIPE_PUBLISHABLE_KEY is invalid"); in production with `STRIPE_MODE=stripe` both keys must be live (`pk_live_`; `sk_live_` or `rk_live_`): "STRIPE_PUBLISHABLE_KEY must be a live key in production", "STRIPE_SECRET_KEY must be a live key in production" (names only, never the value). `Config` gains `stripeMode`, `stripeSecretKey`, `stripePublishableKey`, `stripeWebhookSecret`, `stripeAccountsWebhookSecret`, `stripeReturnBaseUrl` (default `https://${LINKS_HOST}`). In `fake` mode the two webhook secrets default to `whsec_sm_fake_payments` / `whsec_sm_fake_accounts` and the publishable key to `pk_test_sm_fake`.

E2E runner (`e2e/runner/run.ts` `startApi`) adds `STRIPE_MODE: "fake"`, `STRIPE_RETURN_BASE_URL: "http://127.0.0.1:8787"`. The integration `setup.ts` adds `STRIPE_MODE: "fake"`.

## 5. Org activity (API-A)

- `admin.ts`: `isFeeAction = (a) => a.startsWith("fee.")`; `listOrgActivity` drops fee actions unless `permissions.includes("fees.read")`; `feeParts(r)` builds `fee` from the payload (`childName` from `childFirstName`/`childLastName`; `amountCents` from `after.amountCents` or `after.amountRefundedCents` for refunds; `fromAmountCents` from `before.amountCents` / `before.amountRefundedCents`; `method` for marks); `season` from `after.seasonName`; `division` from `after.divisionName`; actor `system` for `fee.card_*`.
- `@sm/domain` `orgActivity.ts`: the six sentences of research R13, using `formatMoney`.

## 6. Pins the new names will hit (stage 3 assigns each to the lane that adds the name)

Found by grep at `main` 56b924b; stage 3 re-runs the greps (`"own_team_chat.moderate"`, `toHaveLength(23)`, `enum_range(null::app.permission_key)`, `"team_event.deleted"`, `toHaveLength(55)`, `slice(-21)`, `SM053`, `toHaveLength(53)`, `my_child_registrations`, `registration_link`, `seasonStartDate`, `46 relations`, `4784`, `audit_entry_select`, `Fees are paid to`).

| # | File:line | Pins | Lane |
|---|---|---|---|
| P1 | `packages/contracts/test/staff.test.ts:59-84` | `PERMISSION_KEYS` is exactly the 23 keys | Contracts |
| P2 | `packages/contracts/test/leagues.test.ts:63`, `registrations.test.ts:398` | `toHaveLength(23)` → 25 | Contracts |
| P3 | `packages/contracts/test/schedules.test.ts:464` | `PERMISSION_KEYS.slice(-9, -5)` → `slice(-11, -7)` | Contracts |
| P4 | `packages/contracts/test/api.test.ts:735`, `league-optional.test.ts:149-150` | `ORG_AUDIT_ACTIONS` `toHaveLength(55)` → 61 | Contracts |
| P5 | `packages/contracts/test/api.test.ts:1194`, `league-optional.test.ts:193` | loops over `ORG_AUDIT_ACTIONS.slice(-21)`: read each; the window now ends with the fee actions | Contracts |
| P6 | `packages/contracts/test/schedules.test.ts:472` | `ORG_AUDIT_ACTIONS.slice(-4)` equals the `team_event.*` four → `slice(-10, -6)` | Contracts |
| P7 | `packages/contracts/test/errors.test.ts:12-13,39,121`, `chat.test.ts:370`, `schedules.test.ts:589-591` | `SM_CODES` 53, last `SM053`; `API_ERROR_CODES` 53 | Contracts |
| P8 | `supabase/tests/database/024_role_invariants.sql:97-103` | `enum_range(null::app.permission_key)` string; needs-MFA list; teams-area list ("the other seventeen" → nineteen) | DB |
| P9 | `supabase/tests/database/010_catalog_guards.sql:65` (the 23-key array), `:95,119,393` ("46 relations"), `:292,313` (function-name lists incl. `my_child_registrations`, `registration_link`), `:636` (matrix completeness) | DB |
| P10 | `010_catalog_guards.sql`: the count of functions granted to `authenticated`/`api_service` if pinned (grep `api_service` in the file) | DB |
| P11 | `supabase/tests/database/030_isolation_matrix.sql:4,12,85-86`; `00001_helpers.sql:2226-2251,2342` | 46 relations, 4784 cells → 51, 5304 | DB |
| P12 | `supabase/tests/database/032_mfa_gate.sql:352` | needs-MFA rows by key list (add a line for the fee keys) | DB |
| P13 | `supabase/tests/database/078_league_audit.sql:206` | the exact text of `audit_entry_select`'s qual | DB |
| P14 | `supabase/tests/database/083_registration_reads.sql:28-36,52,61-71`; `088_roster_reads.sql:29-31,37,42,51-53` | column lists of `registration_link` and `my_child_registrations`; definer attributes and grants by name | DB |
| P15 | `supabase/tests/database/044_audit_006.sql:199-200` | "the entry of migration 71 is the newest" role.changed for the coach: still true (013 changes `org_admin` only); check any org_admin `role.changed` pin | DB |
| P16 | `apps/api/test/integration/registrations-register.test.ts:183-190` | `toMatchObject` on a `ChildRegistration` (passes; add `fee: null`) and `:48` `page.season toEqual` (unchanged: `fee` sits beside `season`) | API-A |
| P17 | mobile `ChildRegistration` fixtures: `apps/mobile/test/schedules-support.ts`, `test/screens/{child-next-card,child-profile,schedule-stack,child-seasons,loading-states,child-seasons-team}.test.tsx` | objects typed `ChildRegistration` lack `fee` (type error): add `fee: null` | Mobile-A |
| P18 | open `RegistrationLinkPage` fixtures: `apps/mobile/test/fake-api/registrations.ts`, `test/screens/{manage-todo,manage-search}.test.tsx` | add `fee: null` | Mobile-A |
| P19 | `apps/mobile/test/screens/sign-up.test.tsx:47` and `e2e/flows/reg-009-us1-open-register.yaml:100` | "Fees are paid to … outside the app." stays when no fee: unchanged, keep | none (read) |
| P20 | `e2e/selection/areas.ts` `AREAS` | adding `fees`; `e2e/selection` tests that pin the area list (grep `AREAS` in `e2e/test`) | E2E |
| P21 | `scripts/checks/no-e2e-in-release.sh` markers; `apps/mobile/test` unit test of `metro.e2e-alias.js`'s table (grep `resolveE2eAlias`) | a new alias row and marker (cases in a new file, tasks P38) | **Mobile-A** (owns `metro.e2e-alias.js` and `no-e2e-in-release.sh`; M12) |
| P22 | `apps/api/test/integration/*` building `AppDeps` by hand (`chat-live.test.ts:95` builds its own app; also `test/unit/{aasa,chat-log-redaction,log-redaction}.test.ts`, tasks P34) | the new `payments` dep | API-B |
| P23 | product copy "later" near payments: `app.role` description of the treasurer ("Payments and reports come later") | stays true (treasurer holds no fee key): keep | none |

## 7. Wording (exact; `@sm/domain` `fees.ts` and `apps/mobile/src/features/fees/wording.ts`)

Money: `formatMoney(15000) = "$150"`, `formatMoney(15050) = "$150.50"`, `formatMoney(615000) = "$6,150"`.

Sign-up page (new strings in `apps/mobile/src/features/fees/wording.ts`, Mobile-A; `SIGN_UP` in `features/registration/wording.ts` is untouched, P19):
- `feeHeading`: "Season fee"
- `feeAmount(cents)`: "$150"
- `feeInApp(org)`: "Per child, paid to {org} in the app."
- `feeDirect(org)`: "Per child, paid to {org} directly."
- no fee: today's `fees(org)` line, unchanged.

Pay step:
- heading after Register: "{First} is signed up for {Season}"; from the child page: "Pay {First}'s {Season} fee"
- `"{Division} · {Org}"` (division "Needs a division" when null)
- "Season fee {amount}"
- "Card details go to Stripe, not to this app."
- buttons "Pay {amount}", "Pay later"
- "{First} stays registered either way. You can pay any time from {First}'s page."
- confirming: "Confirming…"; paid: "Paid. Thank you." + "Done"; sent: "Payment sent. It will show as Paid once Stripe confirms it."
- refused before the sheet: `fee_already_paid` "This fee is already paid."; `card_payments_unavailable` "Card payments aren't available right now. Pay {Org} directly."; `payment_provider_failed` and offline: 014's error box with Try again.
- declined or cancelled: back on the pay step, no message (Stripe's sheet shows the decline itself).

Child page row (FR-010): labels "Paid" (tone `neutral`), "Unpaid" (`warning`), "Refunded" (`info`) beside "Registered" (`positive`); lines:
- unpaid: "Season fee {amount}, not paid yet." + button "Pay {amount}" (only when `can.pay`); when `can.pay` is false: "Season fee {amount}. Pay {Org} directly."
- paid by card: "Paid {amount} on {Mon D, YYYY}"; paid to org: "Paid to {Org} on {Mon D, YYYY}"
- partial refund: "Refunded {r} of {amount}"; refunded: "{Org} refunded {amount} on {Mon D, YYYY}"

Fees card (A1):
- heading "Fees"
- not connected: "To take card payments, connect {Org} to Stripe. Stripe pays families' money straight to your bank. Stripe will ask you to sign in, or to create a Stripe account for {Org}." + "Connect Stripe" (sentence 3 added after the 2026-12-15 spike: the hosted onboarding opens on a Stripe sign-in screen)
- needs details: "Stripe needs more details" + "Finish Stripe setup"
- connected: "Connected"
- fee: "{amount}" + "{n} of {m} paid" + "Who has paid"; buttons "Set fee" / "Change fee"
- server off (`can.connect` false, not connected): "Card payments aren't set up on this server."

Set fee sheet (A2): label "Season fee"; help "Families pay exactly this amount. No extra charges are added. Stripe's processing fee comes out of what {Org} receives. The app takes nothing."; "Save", "Cancel"; error "Enter an amount from $1 to $2,000, with at most two decimal places."; clearing → no fee.

Payments page (A3): heading "{Season} payments"; summary "Paid" `{n} · {total}`, "Unpaid" `{n} · {owed} owed`, "Refunded" `{n} · {total}` (spoken "Paid, 41, 6,150 dollars"); filters "Unpaid", "Paid", "Refunded"; rows "{First Last}", "{Division}" or "Needs a division", then "registered {Mon D}" (unpaid) or "Card · {Mon D}" / "Cash · {Mon D}" / "Cheque · {Mon D}" (paid), "Refunded · {Mon D}" (refunded), "Withdrawn"/"Removed" after the division; empty group: "No one here."

Payment page (A4): heading "{First Last}"; "{Division}"; "Season fee {amount}"; status line; history lines "Card payment {amount} · {Mon D, YYYY}", "Refund {amount} · {Mon D, YYYY}", "Marked paid ({Cash|Cheque}) by {Name} · {Mon D, YYYY}" + note line, "Undone by {Name} · {Mon D, YYYY}"; "Paid twice. Refund one in Stripe."; buttons "Mark as paid", "Undo mark paid".

Mark paid sheet: heading "Mark as paid"; choices "Cash", "Cheque"; "Note (optional)"; "Mark paid", "Cancel".
