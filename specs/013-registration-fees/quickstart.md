# Quickstart: 013, registration fees

## 1. Without Stripe (fake mode: what tests and e2e use)

1. `nvm use && pnpm install`. Start the local stack as in `CLAUDE.md` (Docker running), then `pnpm exec supabase db reset` (migrations through 78).
2. Source the env snippet of `specs/001-family-profiles/quickstart.md` §3, then `export STRIPE_MODE=fake STRIPE_RETURN_BASE_URL=http://127.0.0.1:8787`. Run `pnpm --filter @sm/api dev`.
3. Set up as 009's quickstart: the Chargers with an admin who passed the second step, "Fall 2027" with divisions and registration open, Priya with Leo and Sofia, Sam as Leo's second guardian.
4. As the admin (`/v1/admin/orgs/<org>/seasons/<fall>`):
   - `GET …/fees` → `fee: null`, `stripe: "not_connected"`, `can.connect: true`, `can.setFee: true`.
   - `POST …/fees/amount` `{"expectedVersion": null, "amountCents": 50}` → 422 `fields.amountCents: "range"`; `200001` → 422; `15000` → `fee.amountCents: 15000`, `version: 1`, `counts: {paid: 0, active: N}`.
   - `POST /v1/admin/orgs/<org>/stripe/connect` `{"seasonId": "<fall>"}` → `url` = `http://127.0.0.1:8787/stripe/fake/onboard?a=acct_fake_1&next=…`. `curl -i` it → 302 to `/stripe/return?o=…&s=…` → 302 to `sportsmgmt://stripe-return?o=…&s=…&r=done`.
   - `GET …/fees` → `stripe: "connected"`.
5. As Priya:
   - `POST /v1/registration-links/lookup` → `open`, `fee: {amountCents: 15000, cardPayments: true}`.
   - register Leo (009) → `GET /v1/children/<leo>/registrations` → `fee.status: "unpaid"`, `can.pay: true`.
   - `POST /v1/children/<leo>/registrations/<r>/payments` `{"attemptId": "<uuid>"}` → 201 with `stripe.paymentIntentClientSecret`, `stripe.accountId: "acct_fake_1"`, `amountCents: 15000`. The same body → 200, the same secret.
   - `POST http://127.0.0.1:8787/stripe/fake/pay` `{"clientSecret": "…"}` → the registrations read shows `fee.status: "paid"`, `paid.via: "card"`. Starting again → 409 `fee_already_paid`.
   - `POST /stripe/fake/refund` `{"paymentIntentId": "pi_fake_1", "amountCents": 5000}` → `refunded: {amountCents: 5000, cardAmountCents: 15000}`, status still `paid`; refund the other 10000 → `refunded`.
6. As the admin: `GET …/payments` (summary and rows), `GET …/payments/<sofia's r>` → `can.markPaid: true`; `POST …/mark` `{"method": "cheque", "note": "Cheque 1042"}` → Paid; `POST …/undo-mark` → Unpaid. `GET /v1/admin/orgs/<org>/activity` lists the fee sentences.
7. Database checks:
   - `select id, outcome, reason from app.stripe_event order by received_at;`
   - `select action, child_id, after from audit.entry where action like 'fee.%' order by id;` (every `child_id` null)
   - as a coach session, `select count(*) from app.season_payment_rows('<org>','<fall>')` → 0.

## 2. With Stripe test mode (the owner's sandbox; stage 6 live smoke test)

Keys live in the repo-root `.env` (git-ignored; agents can't read it). Names:

```
STRIPE_MODE=stripe
STRIPE_SECRET_KEY=sk_test_…
STRIPE_PUBLISHABLE_KEY=pk_test_…
STRIPE_WEBHOOK_SECRET=whsec_…            # from `stripe listen` (payments, connected accounts)
STRIPE_ACCOUNTS_WEBHOOK_SECRET=whsec_…   # from `stripe listen` for thin events (one `stripe listen` session gives both forwards the same secret)
STRIPE_RETURN_BASE_URL=http://127.0.0.1:8787   # test mode only (Stripe accepts http here in test mode only)
```

1. In the env snippet's terminal, before its exports: `[ -f .env ] && { set -a; . ./.env; set +a; }` (prints nothing). Check without printing values: `for v in STRIPE_MODE STRIPE_SECRET_KEY STRIPE_PUBLISHABLE_KEY STRIPE_WEBHOOK_SECRET STRIPE_ACCOUNTS_WEBHOOK_SECRET; do [ -n "${!v}" ] && echo "$v set" || echo "$v missing"; done`.
2. Forward webhooks (Stripe CLI, logged in to the sandbox), each in its own terminal (flags as run by the spike, 2026-12-15):
   - `stripe listen --forward-connect-to http://127.0.0.1:8787/stripe/webhooks/payments --events payment_intent.succeeded,payment_intent.payment_failed,charge.refunded,refund.updated,refund.failed`
   - `stripe listen --forward-thin-to http://127.0.0.1:8787/stripe/webhooks/accounts --thin-events 'v2.core.account[configuration.merchant].capability_status_updated,v2.core.account[requirements].updated,v2.core.account.updated,v2.core.account.closed'`
3. `pnpm --filter @sm/api dev`; the app as a development build on the simulator or a phone (`pnpm --filter @sm/mobile ios`; the Stripe SDK needs a rebuild after install).
4. The runbook for the live smoke test is written at stage 6 (feature skill 2e) and covers: Connect Stripe → hosted onboarding with Stripe's test values (research S7) → back in the app, Connected; set $150; register and pay with `4242 4242 4242 4242`; a decline with `4000 0000 0000 0002`; 3-D Secure with `4000 0025 0000 3155` (the pay step must still be on top after the challenge); full and partial refunds in the Dashboard → Refunded / "Refunded $50 of $150"; replay an event with `stripe events resend <evt>` → no change; in the Dashboard, the charge is on the connected account, $150.00, **no application fee** (SC-006).

## 3. Verify

- `scripts/verify --quick` while working.
- `scripts/verify --flows fees-013` for this feature's phone flows (minutes; never green).
- The PR check (`scripts/verify`) selects every iPhone 15 flow for this branch (plan "PR check cost"): about 3½ h, once, after the review fixes.
