# 0024. Payments: Stripe Connect direct charges, Payment Sheet, webhooks as the record

- Status: Accepted at the 013 plan gate, 2026-12-13, by recommendation (the owner's rule in specs/013-registration-fees/spec.md Status). Confirmed by the test-mode spike on 2026-12-15 ("Spike results" below), with one correction: the account link takes no `configurations` field.
- Date: 2026-12-13
- Feature: specs/013-registration-fees

## Context

Families pay an organization's season fee in the app (013). The constitution sets the limits:
- Principle VIII: card details are entered only into Stripe's own components, the org is the merchant of record, and the platform never holds, pools or moves families' money. Changing that needs an ADR plus counsel.
- Principle IX: each third party that receives personal data is listed in an ADR with exactly what it receives.
- Secrets come from the environment and never reach the app bundle or logs.

The owner's brief: no platform fee or markup; refunds happen in Stripe, by the org; the org connects through Stripe's hosted onboarding in an in-app browser and comes back by a deep link; Stripe's webhooks are the record of truth. The app is mobile-first (Expo SDK 58, React Native 0.88); the API is Node 22 + Hono, running each request as the caller in Postgres.

Stripe facts are from Stripe's docs as read on 2026-12-13 (research S1–S8 in specs/013-registration-fees/research.md). The 013 test-mode spike (2026-12-15) confirmed or corrected each item it could reach; the rest need the app on a device and stay open in release blocker 37(e).

## Decision

### Accounts
- One Stripe connected account per organization at a time, created by our API on the org admin's first **Connect Stripe**. If Stripe closes or rejects it, the app offers **Connect Stripe** again, and the new account replaces the stored one (audited with both ids); past payments keep the account they were charged on. with **Accounts v2** (`POST /v2/core/accounts`, API version `2026-11-18.endive`, `stripe` npm 23.3.0):
  - `dashboard: "full"`: the org has its own Stripe Dashboard (refunds, disputes, payouts, receipts are the org's);
  - `defaults.responsibilities: { fees_collector: "stripe", losses_collector: "stripe" }`: Stripe bills the org's account for processing and dispute fees and owns negative-balance losses; the platform pays no Connect fees;
  - `identity.country: "us"`, `defaults.currency: "usd"`, `configuration.merchant.capabilities.card_payments.requested: true`, `display_name` = the org's name, `metadata.sm_org` = our org id.
  - The sandbox creates it as is (spike). Live mode is unconfirmed until the live setup (release blocker 37(b)). `identity.entity_type` is not sent: the org chooses it in onboarding (spike).
  - The platform's own Stripe account must have Connect turned on (Dashboard → Connect), with Accounts v2; otherwise account creation fails with `non_connect_platform_accounts_v2_access_blocked` (spike). Accounts v1 with platform-owned losses is refused outright.
- Dashboard type and responsibilities can't change after creation, so this choice is per account for good.
- Account state is written only from Stripe: by webhooks, and by the admin's "sync" after onboarding, which re-reads the account through our server and stores the result through a service-only database function (no user-level command writes Stripe state).
- We store only the account id and its state as Stripe reports it (card payments `active`/`pending`/`restricted`/`unsupported`, closed). Never bank details.

### Onboarding
- Stripe-hosted onboarding (`POST /v2/core/account_links`, `use_case: account_onboarding`), opened with `expo-web-browser` `openAuthSessionAsync` (ASWebAuthenticationSession on iOS, Custom Tabs on Android). Embedded web views are not supported by Stripe.
- `return_url` and `refresh_url` are HTTPS pages on our links host (`/stripe/return`, `/stripe/refresh`) that only redirect to the app scheme (`sportsmgmt://stripe-return?o=<org>&s=<season>&r=done|refresh`). Stripe requires HTTPS in live mode. The pages carry no secret and mint nothing: a stale link (`refresh`) goes back to the signed-in app, which asks the API for a fresh link under the admin's own session and MFA. Stripe refuses a custom-scheme return URL; test mode accepts `http://localhost` (spike). Whether a 302 to the scheme ends the auth session on iOS: open until the in-app smoke test (release blocker 37(e)).
- The hosted onboarding of a `full` account opens on a Stripe sign-in screen (sign in, or create the org's own Stripe login), so the Fees card says so before **Connect Stripe** (spike, the owner's click-through).
- A v2 account create honours `Idempotency-Key`: a repeated key returns the same account (spike).
- The account link takes only `return_url`, `refresh_url` and `collection_options`; `configurations` is an unknown field and is not sent (spike: the first build sent it, and every link would have failed).
- Reaching the return page means nothing by itself: the API re-reads the account from Stripe.

### Charges
- **Direct charges**: a PaymentIntent created **on the connected account** (`Stripe-Account` header; stripe-node's per-request `stripeAccount` option, confirmed by the spike), `automatic_payment_methods.enabled: true`, amount = the season's fee in cents, `currency: usd`, **no `application_fee_amount`**, no Customer (cards aren't saved).
- The app shows Stripe's **Payment Sheet** (`@stripe/stripe-react-native`, Apple Pay and card, Google Pay where available), initialised with the PaymentIntent's client secret, the platform's **publishable key** and the connected account id, all returned by our API at the moment of paying. The publishable key is public; the app has no Stripe key built in.
- SDK version: Expo SDK 58 bundles 0.81.0; npm latest is 0.87.0. 0.81.0 is installed (`npx expo install`) and built on RN 0.88 (013 T004). Apple Pay needs one platform Apple Merchant ID (a non-secret build-time setting, `APPLE_MERCHANT_ID`, read by `app.config.ts`; builds without it offer cards only), a Stripe-issued certificate and the Xcode capability (release blocker); whether each connected account needs its own Apple Pay registration: open until Apple Pay is set up (release blocker 37(c)).
- A pay attempt is idempotent: the app's attempt id is our row id and Stripe's `Idempotency-Key`.

### Webhooks are the record of truth
- Two endpoints, mounted outside our authenticated `/v1` API, each with its own signing secret, verified on the raw request body:
  - `/stripe/webhooks/payments`, **connected-accounts** scope, snapshot events: `payment_intent.succeeded`, `payment_intent.payment_failed`, `charge.refunded`, `refund.updated`, `refund.failed`;
  - `/stripe/webhooks/accounts`, **platform** scope, thin v2 events: `v2.core.account[configuration.merchant].capability_status_updated`, `v2.core.account[requirements].updated`, `v2.core.account.updated`, `v2.core.account.closed`.
  - The connected account id is read from the event's `account` field; stripe-node parses the thin events with `parseEventNotification` (both confirmed by the spike).
- **Idempotent**: every verified event id is stored (`app.stripe_event`) with its outcome (`applied` or `ignored` with a reason). A seen id changes nothing.
- **Order-independent**: events are hints, not data. For each event we lock that payment (or account) in Postgres, **re-fetch** its current state from Stripe (the PaymentIntent with its latest charge and succeeded refunds, or the account), store Stripe's state, and commit. Two events for one payment are serialised by the lock, so the last commit carries the latest state, whatever order they arrived in. Refund state comes from the charge's `amount_refunded` (refunds can be pending, failed or cancelled), never from event order.
- A client's report that the sheet succeeded never marks anything paid: the app polls our API until the webhook has been applied.
- Writes from webhooks go through narrow `security definer` functions granted only to the API's service role (`api_service`), which can store Stripe-reported facts for known payments and accounts and nothing else. Unknown accounts or payments are acknowledged and recorded as ignored.

### What Stripe receives (Principle IX)

| When | Data sent | Why |
|---|---|---|
| Account creation | org display name, country `us`, currency `usd`, the account configuration above, `metadata.sm_org` (our org's UUID) | to open the org's merchant account |
| Account link | the account id, our return and refresh URLs (org and season UUIDs) | onboarding |
| Payment | amount and currency (USD), the org's connected account, `metadata.sm_payment` (an opaque UUID of our payment row, which maps to the registration in our database), and a description naming the season and the org ("Fall 2027 · Boerne Youth Chargers") | the charge |
| Re-fetches | ids only (account, PaymentIntent) | order-independent state |
| From the phone, by Stripe's Payment Sheet SDK (not by our code) | what the payer enters or picks: card number, expiry, security code, postal code, or the Apple Pay / Google Pay wallet token and the billing details the wallet shares; the PaymentIntent client secret, our publishable key and the org's account id; device and fraud-prevention signals the SDK collects (device type, OS and app version, IP address, and similar risk data under Stripe's terms). **No child data**: the sheet shows only the org's name and the amount, and our code passes it nothing else | to take the payment and screen it for fraud; Stripe is the processor (M10) |

Never sent: any child's name, birth date, grade or other child data; guardians' names, emails or phones; receipt email; statement descriptor overrides; customer objects. What an admin types into Stripe's onboarding and what a payer types into Stripe's sheet go to Stripe directly under Stripe's terms; our servers never see card numbers, security codes or bank details.

### Secrets
- `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_ACCOUNTS_WEBHOOK_SECRET` come from the environment (the secret store when hosted; a git-ignored `.env`, sourced by the shell, for local work). The API's config refuses to start in production without them and names missing variables, never values. Nothing logs them; webhook handling logs event id, type and outcome only.
- The publishable key (`STRIPE_PUBLISHABLE_KEY`) is also server config, returned to the app when it pays. The app bundle holds no Stripe key; `scripts/checks/no-secrets-in-mobile.sh` refuses `sk_`, `rk_`, `whsec_` and the secret variable names under `apps/mobile`.
- `STRIPE_MODE` = `off` (default: no card payments, the server boots without Stripe values), `fake` (an in-memory gateway that signs its own events, for tests and e2e; refused in production), `stripe`.

## Spike results (2026-12-15, Stripe sandbox, stripe-node 23.3.0)

One v2 account (`full`, Stripe-owned fees and losses) onboarded through the hosted flow by the owner, then:

| Check | Result |
|---|---|
| Direct charge of $150 on the connected account (`pm_card_visa`) | succeeded; `application_fee_amount` null; no card number in the charge object |
| Same `Idempotency-Key` twice | same PaymentIntent |
| Declined card (`pm_card_chargeDeclined`) | `card_declined` / `generic_decline`, and a `payment_intent.payment_failed` event |
| Refund $50, then the rest | both `succeeded`; the charge shows `amount_refunded` 15000, `refunded: true`; `refunds.list` returns both, newest first |
| Connected-account snapshot events (`stripe listen --forward-connect-to`) | `payment_intent.succeeded`, `payment_intent.payment_failed`, `refund.created`, `charge.refunded`, `refund.updated`, each with the top-level `account` |
| Platform thin events (`stripe listen --thin-events`) | `v2.core.account[requirements].updated`, `v2.core.account[configuration.merchant].capability_status_updated` and others, parsed by `parseEventNotification` |
| Re-delivering each received event | every one verifies again: duplicates are real and `app.stripe_event` must absorb them (it does) |
| A forged event | rejected (400) |
| Local signing secrets | one `stripe listen` session gives the same secret to both forwards |
| A PaymentIntent on an account that hasn't onboarded | created (`requires_payment_method`); our API doesn't offer card payments until `card_payments` is `active` |
| "Never started" onboarding | a fresh account has `identity.entity_type` null and no ToS date, the onboarded one has both. Not tested on a half-finished signup, so the plan's Q4 fallback stays (details count as submitted; the card says "Stripe needs more details") |

Not reached without the app on a device (release blocker 37(e)): the in-app browser's return through the 302, the Payment Sheet itself, 3-D Secure's return, Apple Pay, and webhook delivery times under our API.

## Alternatives considered

- **Destination charges with Express accounts** (the business plan's first choice; research 04 §2.5). The platform would be the merchant of record and liable for refunds and disputes, and would pay Connect's per-account and payout fees. It contradicts Principle VIII's "the org is the merchant of record" and the owner's brief. Rejected.
- **Stripe Checkout** (a Stripe-hosted web page). Card entry is still Stripe's, but it leaves the app for a browser, needs a second return link, and gives weaker Apple Pay in-app. Kept as the fallback if the React Native SDK can't be built on RN 0.88.
- **Payment Links**: an amount per link, so each fee change needs new links, and there is no clean per-registration reference. Rejected.
- **Applying webhook payloads as they arrive** (no re-fetch): simpler, but order-dependent and wrong for refunds that are cancelled or fail. Rejected.
- **Accounts v1 (`type: standard`)**: the legacy path Stripe now steers new platforms away from. Rejected unless the spike finds v2 unusable in test mode.
- **Minting a new account link on the refresh page**: Stripe's suggestion, but our page has no session there, so it would need a bearer token in the URL. Rejected for the hand-back-to-the-app flow above.

## Consequences

- No money touches the platform: no money-transmission exposure from the flow itself (counsel to confirm, spec release blocker 1). Refunds, disputes, payouts and receipts live in each org's Stripe Dashboard.
- The platform earns nothing from payments; its revenue is the org subscription (later).
- Every money state in our database is a copy of Stripe's, re-fetched per event. The cost is one Stripe round trip per event while a database connection is held (not measured).
- Two webhook endpoints and two signing secrets to configure per environment (release blocker).
- The mobile app gains a native SDK and a config plugin: a native rebuild, and the PR check runs every phone test once.
- Revisit when: adding the platform's own subscription billing (Accounts v2 customer configuration); in-season charges or instalments; disputes in the app; a web portal (Stripe's web Payment Element would reuse the same PaymentIntent flow).
