# Implementation Plan: Registration fees (payments, first slice)

**Branch**: `013-registration-fees` (from `main` at 56b924b) | **Date**: 2026-12-13 | **Spec**: [spec.md](spec.md) (approved 2026-12-13)

**Status**: Plan gate passed by recommendation (owner's rule, spec Status; Q1–Q4 below). The test-mode spike (a real test payment and webhook) runs as soon as the owner's Stripe test keys exist. The spike ran on 2026-12-15 (T080; ADR 0024 "Spike results"): it confirmed the design and corrected one call (the account link's `configurations` field); claims only the app on a device can show stay open in release blocker 37(e).

**Artifacts**:
- [research.md](research.md): code facts F1–F20 (read in the migrations and source at 56b924b; no database was started), Stripe facts S1–S8 (docs, 2026-12-13), decisions R1–R21.
- [data-model.md](data-model.md): migrations 76–78, five tables, the fee-state rule, commands, reads (exact columns), service functions, audit, the step-5b list, personal data, pgTAP.
- [contracts/api.md](contracts/api.md): routes with the tables each reads, zod schemas (verbatim), the gateway interface, config, the path of each new key to the screen, errors, pins, wording.
- [contracts/navigation.md](contracts/navigation.md): the new link kinds, routes, the navigation and focus contract, stack tests, test ids.
- [quickstart.md](quickstart.md): run it with the fake and with Stripe test mode.
- **ADR**: new [0024](../../docs/adr/0024-stripe-connect-direct-charges.md) (Proposed). Amendments to 0015 (two permissions; the `fee.*` audit gate) and 0007 (fee entries carry no `child_id`) are written by the Docs lane after the gate.

## In plain words (for the gate)

**What gets built.** An org admin connects the org to Stripe once, from any season page, through Stripe's own sign-up pages in an in-app browser. The admin sets one fee per season. A parent sees the fee on the sign-up page, registers as today, and then gets a "Pay $150 / Pay later" step that opens Stripe's own payment sheet (Apple Pay or card). The child's page shows Unpaid, Paid or Refunded, with a Pay button while unpaid, for every guardian. The admin's new Payments page shows who has paid, and lets the admin mark a cash or cheque payment (and undo it).

**How money stays safe.**
- The charge is made on the org's own Stripe account: the org is the seller, and the money goes straight to the org's bank. We take no fee and hold nothing.
- Card details only ever go into Stripe's sheet.
- The app shows "Paid" only after Stripe itself tells our server, through a signed message. A message that arrives twice, or out of order, can't confuse it: each time, our server asks Stripe for the payment's current state and stores that.
- Only org admins (with their second sign-in step) see fees and payments. Coaches and other roles see nothing, and guardians see only their own children's status.

**Key decisions** (details in research):
1. **Stripe setup** (R1, ADR 0024): Stripe's newer account type (Accounts v2), with the org's own full Stripe dashboard. Stripe bills the org for card fees and disputes. Alternatives: Express accounts with destination charges (the platform would be the seller: rejected), or Stripe Checkout in a browser (kept as the fallback if the phone SDK won't build).
2. **Webhooks are the record** (R14): each message is checked, stored once, and answered by re-reading Stripe's current state under a lock.
3. **The phone gets Stripe's public key from our server** when paying (R3), so no new build setting is needed.
4. **The server runs without Stripe** (`STRIPE_MODE=off`, R4), so tests and other features need no Stripe keys. Tests and phone flows use a built-in fake Stripe that signs its own messages (R15, R16). The real Stripe is checked once, by hand, in test mode at stage 6.
5. **Fee status is computed, never stored** (R8): one SQL rule decides Unpaid, Paid or Refunded. When the fee changes, unpaid families owe the new amount.
6. **Audit**: six new audit actions. They are kept off the child's Activity page and shown in the admin's Activity only to fee readers (R12, R13).

**Biggest risks** (full table below):
- the Stripe phone SDK may not build on our React Native version (spike);
- a 3-D Secure bank check returning to the app might send the app to Home (spike);
- the PR check will run every phone test once, about 3½ hours, because the app's packages change.

### Questions for the plan gate

**Decided by recommendation (2026-12-13, owner's rule in spec Status):** Q1 key from our server; Q2 all six fee events to fee readers; Q3 back to the app for a fresh link; Q4 the fallback wording if the spike finds no "never started" field.

1. **Where the phone gets Stripe's public key (R3).** *Recommended:* from our server, in the answer to "start a payment". No build setting; test and live keys can't drift apart.
   - Alternative: a build setting (`EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY`). It's the usual Expo way, but it adds a key to every build script and to the shared config file.
2. **Card payments in the admin's Activity (R13).** The spec says to follow what Activity does for registrations, which lists parents' sign-ups. *Recommended:* list all six fee events to fee readers: fee set or changed, Stripe connected, marked paid, mark undone, card payment, refund. A busy season adds one line per family who pays.
   - Alternative: list only the admins' own actions (fee, Stripe, marks). Card payments and refunds would still be on the Payments page.
3. **A stale Stripe sign-up link (R7).** *Recommended:* send the admin back to the app, which opens a fresh link by itself under their own sign-in. No secret ever sits in a web address.
   - Alternative (Stripe's suggestion): our web page makes the fresh link itself. That needs a token in the address that lets anyone holding it continue the org's Stripe sign-up.
4. **"Left before starting" on the Fees card (AS-2).** If the spike finds no Stripe field that says the admin never started, *recommended:* show "Stripe needs more details" with **Finish Stripe setup** in both cases. That's a small wording change from AS-2.

No requirement in the spec was found unbuildable. Readings taken here (see "Spec points" at the end): Payments-page totals, refunded rows' second line, marks only on active registrations, a guardian not seeing a withdrawn child's paid fee.

## Summary

- **Schema** (data-model §2): `season_fee`, `org_stripe_account`, `card_payment`, `fee_mark`, `stripe_event`; RLS on, no policy, no grant; composite FKs to the existing `season_registration_id_season_org_key` (no new constraint, P42); six audit actions; `audit_entry_select` narrowed for `fee.*`.
- **Permissions**: `fees.read`, `fees.manage` (area admin, MFA), org admin only; `assert_role_definitions` gains 013's two rules.
- **Commands**: set fee, record (or replace a closed) Stripe account, begin and record a card payment, mark paid, undo. The Stripe sync writes the account's state through a service function, never as the caller (M2).
- **Reads**: the Fees card, the Payments rows, the payment detail, the Stripe connection; `registration_link` and `my_child_registrations` re-created with fee columns appended.
- **Service functions** (`api_service` only): ignore, payment begin/apply, account begin/apply, account store (the sync route's write).
- **API**:
  - `routes/fees.ts` (guardian pay-start, admin fee, payments, marks, Stripe connect and sync);
  - `routes/stripe.ts` (two webhooks, the return pages, the fake's routes);
  - `payments/{gateway,stripe-gateway,fake-gateway,webhooks}.ts`, `db/queries/fees.ts`;
  - changes to `registrations.ts` queries, org activity, `config.ts`, `deps.ts`, `index.ts`, `app.ts`, `errors.ts`, `withConflict.ts`.
- **App**:
  - the sign-up page's Season fee card, the pay step, the child page's fee line and Pay button;
  - the season page's Fees card with the Set fee sheet and Stripe onboarding;
  - the Payments page, the payment page and the Mark paid sheet;
  - org activity sentences, the `stripe_return` link, the Stripe SDK with an e2e fake.

## Technical Context

**Language/Version**: unchanged (TypeScript ~6.0, Node 22.23.5, SQL/PL/pgSQL on Postgres 17, Expo SDK 58 / RN 0.88.1).

**Primary Dependencies** (new):
- API: `stripe` 23.3.0 (API version `2026-11-18.endive`).
- App:
  - `@stripe/stripe-react-native` via `npx expo install` (SDK 58 pins 0.81.0; 0.81.0 built on RN 0.88, T004), with its config plugin `["@stripe/stripe-react-native", { merchantIdentifier: process.env.APPLE_MERCHANT_ID, enableGooglePay: true }]`. `APPLE_MERCHANT_ID` is a non-secret build-time variable read in `app.config.ts`; builds without it (development, e2e, CI) have no Apple Pay and a card-only sheet; the real id is release blocker 37(c) (research R22, L9);
  - `expo-web-browser ~58.1.0`.
- Both are native: the development and e2e builds are rebuilt (`build-ios.sh` re-runs prebuild when `app.config.ts`, `package.json` or the lockfile changes).
- `no-tracking-sdks.sh` doesn't list either.

**Storage**: migrations 76–78 (data-model). 2 enum labels, 2 permission rows, 1 `role.changed` entry, 5 tables, **no** new constraint on `season_registration` (P42), 6 audit actions, 12 functions granted to `authenticated` (10 new + the 2 re-created reads; `registration_link`'s fee columns null unless `open`, P29), 6 to `api_service`, 5 internal, 2 re-created reads, 1 re-created trigger function, 1 re-created policy.

**Testing**:
- pgTAP: `103`–`108` new; `00001`, `010`, `024`, `030`, `032`, `078`, `083`, `088` changed (pins, contracts/api.md §6). World `tests.seed_fees()` on 009's.
- Vitest:
  - contracts: the fees schemas, `PERMISSION_KEYS`, `ORG_AUDIT_ACTIONS`, errors, the two link kinds;
  - domain: `formatMoney`, `parseMoneyInput`, `paymentSummary`, the fee lines, the six activity sentences;
  - API unit: `config-stripe` (modes, refusals, names only), `stripe-gateway-requests` (the exact fields sent, via stripe-node's custom HTTP client: SC-003, SC-006), `webhook-snapshot`;
  - API integration (fake gateway, signed events): `fees-admin`, `fees-guardian-pay`, `fees-webhooks`, `fees-isolation`, `fees-activity`.
- jest-expo: the screens, the fake API, the stack tests.
- Maestro: seven flows (below).

**Target Platform / Project Type**: unchanged.

**Performance Goals**: SC-001 (register and pay in under 2 minutes, a target measured at stage 6 in Stripe test mode). Nothing else is promised. Every time or limit in this plan is **unmeasured** (see "Measured and unmeasured").

**Constraints**:
- no card data anywhere;
- no child data to Stripe;
- no application fee;
- no role key outside migration 77;
- nothing else in the app gated by payment (FR-018: no existing read or command changes behaviour by fee status, and `105` asserts that team placement, schedule reads and chat posting work the same for an Unpaid registration);
- release blockers stay open.

**Scale/Scope**:
- 3 migrations;
- contracts: 1 new file plus 5 changed;
- domain: 1 new file plus 2 changed;
- API: 7 new files and about 9 changed;
- app: 3 new routes, about 16 new files in `features/fees`, about 9 changed.

## Constitution Check

| Principle | How this plan meets it | Evidence |
|---|---|---|
| I. Tenant isolation | Five new tables, RLS on, no policy, no grant; every read is a definer function gated by `has_permission(org, 'fees.read')` or guardianship; every write is a command that repeats `require_permission` or the guardian check; money writes go through the API (pay-start in one caller transaction; webhooks through `api_service`-only functions). Composite FKs keep payments in the registration's org. The matrix grows to 51 relations (5304 cells), three orgs in the world | `030`, `104`, `fees-isolation.test.ts` |
| II. Data minimisation | No new child field. `fees.read` holders get first and last name, division, registration status and date, and payments: nothing else (FR-014). The mark's note is restricted to `fees.read` and never logged. Purpose and sensitivity per field: data-model §6 | `104`, `107`; `log-redaction` test extended with a webhook body |
| IV. Append-only audit | One entry per money change: fee set/changed/cleared, mark, undo, card success, refund change (actor Stripe), and the Stripe connection. Marks are never deleted (undo is a new state, audited). Events are stored once | `106`, `108` |
| V. Guardians | Any active guardian of the child sees the status and can pay (FR-009, AS-11); a removed guardian can't (the begin command checks guardianship live) | `105`, `fees-guardian-pay.test.ts` |
| VIII. No card data, no custody | Direct charges on the org's account, no application fee, card entry only in Stripe's sheet; our tables have no card or bank column | ADR 0024; `stripe-gateway-requests.test.ts`; stage-6 Dashboard check (SC-006); security review |
| IX. No child data to third parties | Stripe receives amount, currency, account, an opaque payment UUID, "Season · Org", and the org's name at account creation: ADR 0024's table | `stripe-gateway-requests.test.ts` asserts the exact fields |
| XI. Accessibility | Status labels spoken with their text; the summary block spoken as "Paid, 41, 6,150 dollars"; focus per contracts/navigation.md; 2× text cap; 44 pt targets; tokens only. The screen-reader pass and the a11y flow run at stage 6 if the machine allows, else release blocker 37 | jest a11y checks; `fees-013-a11y` |
| XIII. Mobile-first | Every task (connect, set fee, who has paid, mark) is on the phone | flows |
| Admin MFA | Both keys need MFA (CHECK); reads `has_permission`, commands `require_permission`; 403 `mfa_required` (AS-21) | `032`, `104`, `fees-admin.test.ts` |
| Secrets | Server keys from the environment only; `STRIPE_MODE=stripe` required in production; names-only errors; the app holds no Stripe key (the publishable key comes from the API); `no-secrets-in-mobile.sh` gains `sk_live_\|sk_test_\|rk_live_\|rk_test_\|whsec_\|STRIPE_SECRET_KEY\|STRIPE_WEBHOOK_SECRET\|STRIPE_ACCOUNTS_WEBHOOK_SECRET` | `config-stripe.test.ts`; the check |
| Law follows the user | Texas 604A.0021: no surcharge; the fee screen says families pay exactly the fee (AS-4). Counsel questions stay release blockers (spec) | wording pinned in tests |
| Outbound requests | Only Stripe, only ADR 0024's fields; the User-Agent is stripe-node's own (no personal data) | as IX |
| III, VI, VII, X, XII | Not touched (no documents, messaging, consent purposes, league rules or background checks) | – |
| Roles stay abstract | Access by permission; the role key appears only in migration 77's grant | `no-role-literals.sh`, `024` |

No constitution amendment is needed. Complexity Tracking: one conditional item (below).

## Project Structure

### Documentation (this feature)

```text
specs/013-registration-fees/
├── spec.md  plan.md  research.md  data-model.md  quickstart.md
├── contracts/api.md  contracts/navigation.md
├── checklists/
└── tasks.md            (stage 3)
docs/adr/0024-stripe-connect-direct-charges.md (new, Proposed)
```

### Source code touched

```text
supabase/migrations/20261213000076_76_enums_013.sql, …77_77_fees_schema.sql, …78_78_fees_commands.sql
supabase/tests/database/{103_fee_invariants,104_fee_isolation,105_commands_fees,106_fee_audit,107_fee_reads,108_stripe_service}.sql (new)
supabase/tests/database/{00001_helpers,010_catalog_guards,024_role_invariants,030_isolation_matrix,032_mfa_gate,078_league_audit,083_registration_reads,088_roster_reads}.sql
packages/contracts/src/api/{fees.ts (new),index.ts,registrations.ts,staff.ts,admin.ts}, src/{errors.ts,links.ts} (+ tests)
packages/domain/src/{fees.ts (new),orgActivity.ts,index.ts} (+ tests)
apps/api/package.json (stripe)
apps/api/src/payments/{gateway,stripe-gateway,fake-gateway,webhooks}.ts (new)
apps/api/src/routes/{fees.ts,stripe.ts (new),withConflict.ts}, src/app.ts
apps/api/src/db/queries/{fees.ts (new),registrations.ts,admin.ts}, src/db/errors.ts
apps/api/src/{config,deps,index}.ts
apps/api/test/integration/{fees-admin,fees-guardian-pay,fees-webhooks,fees-isolation,fees-activity}.test.ts, _fees-util.ts (new); setup.ts
apps/api/test/unit/{config-stripe,stripe-gateway-requests,webhook-snapshot}.test.ts (new)
apps/mobile/package.json, app.config.ts, metro.e2e-alias.js
apps/mobile/src/app/+native-intent.tsx
apps/mobile/src/app/(tabs)/kids/[childId]/pay.tsx (new)
apps/mobile/src/app/(tabs)/admin/[orgId]/seasons/[seasonId]/payments/{index,[registrationId]}.tsx (new), …/seasons/[seasonId]/index.tsx
apps/mobile/src/features/fees/{PayStep,usePayStep,paymentSheet,paymentSheet.e2e,ChildFeeLine,SignUpFeeCard,wording,FeesCard,SetFeeSheet,PaymentsPage,PaymentPage,MarkPaidSheet,useFeesQueries,feesApi,openOnboarding,adminWording}.ts(x) (new)
apps/mobile/src/features/registration/{SignUpPage,RegisterForm,SeasonsCard,registrationApi}.tsx/ts, features/seasons/SeasonPage.tsx, src/api/keys.ts
apps/mobile/test/fake-api/{fees-guardian,fees-admin (new),index,registrations}.ts, test/fixtures and the ChildRegistration fixtures (pin P17)
apps/mobile/test/screens/{sign-up-fee,pay-step,child-season-fee,fees-card,set-fee,payments-page,payment-page,fees-stack,fees-admin-stack}.test.tsx (new)
scripts/checks/{no-secrets-in-mobile,no-e2e-in-release}.sh
e2e/flows/fees-013-*.yaml (7), e2e/runner/{plans-013.ts (new),plans.ts,run.ts}, e2e/selection/areas.ts, e2e/flows/TESTIDS.md
docs/adr/0024 (new), 0015 and 0007 (amendments); docs/release-blockers.md (wrap-up)
```

**Structure Decision**: the existing monorepo layout. The API gains a `payments/` folder for the gateway; the app gains `features/fees/`.

## Flows (app)

The navigation and focus contract, mapped to routes, is [contracts/navigation.md](contracts/navigation.md) §4. The stack tests are §5. The pay step, the Payments page and the payment page are routes; Set fee and Mark paid are in-screen sheets; the Undo is a confirm dialog.

Register → pay step decision (`RegisterForm`, Mobile-A): after success, if the link page (already loaded) has `fee !== null && fee.cardPayments`, push the pay step over the child page; else land on the child page as today. The pay step itself reads the child's registrations and shows its error box if the fee is no longer owed.

Pay step states (`usePayStep`): `ready` → (Pay) `starting` → (start route) `sheet` → `confirming` (poll every 2 s, up to 10 s; unmeasured) → `paid` | `sent`; `ready` again after cancel or decline; `error` (refusal sentences, contracts/api.md §7). The attempt id is made when the step mounts.

## Implementation lanes (stage 5)

| Lane | Files (single owner) | Depends on |
|---|---|---|
| **Contracts + domain** | `packages/contracts/src/**` (**owns** `api/index.ts`, `api/fees.ts`, `PERMISSION_KEYS`, `ORG_AUDIT_ACTIONS`, `OrgActivityItem`, errors, `links.ts`); `packages/domain/src/{fees.ts,orgActivity.ts,index.ts}`; their tests and pins P1–P7 | none; lands first, verbatim from contracts/api.md |
| **DB** | migrations 76–78; every pgTAP file of data-model §7 (moved from `supabase/tests/pending-013/`); **owns** `00001_helpers.sql`; pins P8–P15 | none (the enum and SM lists match the contracts commit). Last step: create the marker `.claude/hooks/.state/handoff-013/db.done` (012's convention, git-ignored) |
| **API-B (payments plumbing)** | `apps/api/src/payments/**`, `routes/stripe.ts`, **owns** `src/config.ts`, `src/deps.ts`, `src/index.ts`, `apps/api/package.json`, `test/integration/setup.ts`; `fees-webhooks.test.ts`, the three unit tests; pin P22 | contracts commit. **First commit**: `payments/gateway.ts` (verbatim, contracts/api.md §3), `deps.ts`, `config.ts`, the fake gateway and `setup.ts` injecting it; then creates `handoff-013/gateway.done` |
| **API-A (fee routes, reads, activity)** | `routes/fees.ts`, **owns** `src/app.ts` (mounts `feesRoutes` in `v1` after `chatLiveRoutes`, and `stripeRoutes(deps)` on the root app after `linksRoutes`), `routes/withConflict.ts`, `db/queries/{fees.ts,registrations.ts,admin.ts}`, `db/errors.ts`; `fees-admin`, `fees-guardian-pay`, `fees-isolation`, `fees-activity` tests, `_fees-util.ts`; pin P16 | contracts commit; imports `PaymentsGateway` (read only); integration needs `db.done` and `gateway.done` |
| **Mobile-A (guardian side + SDK)** | `features/fees/{PayStep,usePayStep,paymentSheet,paymentSheet.e2e,ChildFeeLine,SignUpFeeCard,wording}`, `app/(tabs)/kids/[childId]/pay.tsx`, `features/registration/{SignUpPage,RegisterForm,SeasonsCard,registrationApi}`, **`app/(tabs)/kids/[childId]/index.tsx`** (the child page's focus targets, M8), **owns** `apps/mobile/package.json`, `app.config.ts`, `metro.e2e-alias.js`, `+native-intent.tsx`, `scripts/checks/{no-secrets-in-mobile,no-e2e-in-release}.sh`; `test/fake-api/{fees-guardian,registrations}.ts`, the guardian screen tests, `fees-stack.test.tsx`; pins P17, P18, P21 | contracts commit |
| **Mobile-B (admin side)** | `features/fees/{FeesCard,SetFeeSheet,PaymentsPage,PaymentPage,MarkPaidSheet,useFeesQueries,feesApi,openOnboarding,adminWording}`, the two payments routes, `features/seasons/SeasonPage.tsx`, the season `index.tsx` route (`focus=fees`), **owns** `src/api/keys.ts` and `test/fake-api/index.ts` (registers Mobile-A's `fees-guardian.ts` with the line below); `test/fake-api/fees-admin.ts`, the admin screen tests, `fees-admin-stack.test.tsx`, the org-activity text test | contracts commit |
| **E2E** | `e2e/flows/fees-013-*.yaml`, `e2e/runner/{plans-013,plans,run}.ts` (`STRIPE_MODE: "fake"`, `STRIPE_RETURN_BASE_URL`), `e2e/selection/areas.ts` (area `fees` and its rules), `e2e/flows/TESTIDS.md`, the stage-4 temporary test-id allowlist; pin P20 | test ids from contracts/navigation.md §6 and the component tests |
| **Docs** | ADR 0024 status, amendments to 0015 and 0007; `docs/release-blockers.md` at wrap-up | plan approval |

Order:
1. The contracts and domain commit lands first.
2. Then **DB ∥ API-B ∥ API-A ∥ Mobile-A ∥ Mobile-B ∥ E2E**.
3. API-A's integration tests run once `db.done` and `gateway.done` exist (`.claude/hooks/.state/handoff-013/`; a `contracts.done` marker gates every other lane, as 012). Each lane polls for its markers; the lane that finishes creates its own marker (feature skill stage 5).

Sequential inside the DB lane: 76 → 77 → 78; `00001_helpers.sql` with 77.

### Shared interfaces (verbatim; full schemas in contracts/api.md)

```ts
// apps/api/src/payments/gateway.ts (API-B owns): PaymentsGateway, PaymentSnapshot, PaymentsEvent, AccountsEvent (contracts/api.md §3)
// apps/api/src/deps.ts (API-B owns): AppDeps gains
  /** null when STRIPE_MODE=off (ADR 0024). */
  payments: PaymentsGateway | null;
// apps/api/src/payments/fake-gateway.ts (API-B owns)
export class FakeStripeGateway implements PaymentsGateway {
  constructor(opts: { publishableKey: string; paymentsSecret: string; accountsSecret: string; returnBaseUrl: string });
  /** Set after createApp: where signed events are delivered (app.fetch). */
  attach(fetchFn: (req: Request) => Promise<Response>): void;
  setAccountState(accountId: string, s: Partial<AccountState>): void;
  succeed(paymentIntentId: string): Promise<void>;    // delivers payment_intent.succeeded
  fail(paymentIntentId: string): Promise<void>;       // delivers payment_intent.payment_failed
  refund(paymentIntentId: string, cents: number): Promise<void>; // delivers charge.refunded
  /** Builds a signed request for a hand-made event (tests: replay, reverse order, bad signature). */
  signedRequest(endpoint: "payments" | "accounts", event: object, secret?: string): Request;
  readonly requests: { method: string; args: unknown }[];
}

// apps/mobile/src/features/fees/paymentSheet.tsx (Mobile-A owns; aliased to paymentSheet.e2e.tsx in the e2e build)
export type SheetResult = { kind: "completed" } | { kind: "canceled" } | { kind: "failed"; message: string };
export function PaymentProvider(props: { stripe: StartPaymentResponse["stripe"] | null; children: React.ReactNode }): React.ReactElement;
export function usePresentPayment(): (stripe: StartPaymentResponse["stripe"]) => Promise<SheetResult>;
export function handlePaymentRedirect(url: string): Promise<boolean>;

// apps/mobile/src/features/fees/openOnboarding.ts (Mobile-B owns)
export async function openOnboarding(url: string): Promise<{ result: "done" | "refresh" | "closed" }>;

// apps/mobile/src/api/keys.ts additions (Mobile-B owns; Mobile-A uses the existing childRegistrations and registrationLink keys)
seasonFees: (orgId: string, seasonId: string) => ["admin", "orgs", orgId, "seasons", seasonId, "fees"] as const,
seasonPayments: (orgId: string, seasonId: string) => ["admin", "orgs", orgId, "seasons", seasonId, "payments"] as const,
registrationPayment: (orgId: string, seasonId: string, registrationId: string) =>
  ["admin", "orgs", orgId, "seasons", seasonId, "payments", registrationId] as const,

// apps/mobile/test/fake-api/index.ts (Mobile-B owns): the file lists installX(t: RouteTable) functions in its AREAS array;
// Mobile-A's fees-guardian.ts exports installFeesGuardian, Mobile-B's fees-admin.ts installFeesAdmin; both are added to AREAS
import { installFeesGuardian } from "./fees-guardian";
import { installFeesAdmin } from "./fees-admin";
```

After a mark, undo or fee change, Mobile-B invalidates `seasonFees`, `seasonPayments` and `registrationPayment`. After a payment, Mobile-A invalidates `childRegistrations(childId)` and the `["admin", "orgs"]` prefix is left alone (guardians aren't admins; an admin who is also the guardian refetches on focus).

### Tests-first (stage 4, tester in write mode)

- **pgTAP** → `supabase/tests/pending-013/`: `103`–`108`, plus `helpers-013.sql` (matrix rows 47–51 and their expectations, `tests.seed_fees()`), and patch notes for the eight changed files.
- **Vitest**:
  - contracts: `ChildRegistrationFee`, `LinkFee`, `SeasonFees`, `SeasonPayments`, `RegistrationPayment` round trips; `StartPaymentResponse` refuses a non-`acct_` id; the two link kinds (`sportsmgmt://stripe-return?o=<uuid>&s=<uuid>&r=refresh`, bad UUIDs → unknown, the https form → home);
  - domain: `formatMoney` (100, 15000, 15050, 615000), `parseMoneyInput` ("150", "150.5", "$150.50", "150.505" refused, "0.99" refused, "2000.01" refused, "" → null), `paymentSummary`, the fee lines, the six sentences;
  - API integration files tagged with FR/SC ids, excluded with `TEMPORARY (stage 4 → 6)` until their modules land. `fees-webhooks.test.ts` holds SC-002: for a payment with a success and a partial and a full refund, deliver the three events once in order, three times each, and reversed. The final row equals Stripe's state in all three cases (0 differences). It also covers a bad signature (400, nothing stored), an unknown account and an unknown payment (200, `ignored`), and a Stripe fetch failure (503, nothing stored, a later retry applies).
- **jest-expo**: the screen tests, `fees-stack.test.tsx` and `fees-admin-stack.test.tsx` (navigation.md §5), the fake API, `paymentSheet` mocked by the tests.
- **E2E**: the seven flows plus a temporary test-id allowlist; ids from navigation.md §6.

## Phone flows (e2e, fake Stripe)

Tagged `tags: [fees]` (and `registration` where the sign-up page is used). Run at stage 5 with `scripts/verify --flows fees-013` if `uptime` allows (memory: check load first, one blocker per session).

1. `fees-013-us1-connect-and-fee`: Dana → Fall 2027 → Fees card first-time text → **Connect Stripe** → the auth session opens the fake onboarding and returns → "Connected" (focus on it) → **Set fee** → "0.50" → the error → "150" → "$150", "0 of N paid".
2. `fees-013-us1-register-and-pay`: Priya opens the link → "Season fee", "$150", "Per child, paid to Boerne Youth Chargers in the app." → registers Leo → the pay step (heading focused) → **Pay $150** → the fake sheet → **Pay** → "Paid. Thank you." → **Done** → Leo's row "Registered", "Paid", "Paid $150 on …".
3. `fees-013-us1-pay-later-and-decline`: register Sofia → **Pay later** → Sofia's row "Unpaid", "Season fee $150, not paid yet." → **Pay $150** → fake sheet **Decline** → back on the pay step, still Unpaid → as Sam (session link), Sofia's row shows the same **Pay $150**, which opens the pay step headed "Pay Sofia's Fall 2027 fee" (AS-11).
4. `fees-013-us1-who-has-paid`: Dana → **Who has paid** → summary → Unpaid filter → a row → payment page → **Mark as paid** → Cheque, "Cheque 1042" → Paid, history line → **Undo mark paid** → Unpaid. SC-005's taps counted on screen.
5. `fees-013-us1-refund-shows`: runner pays then refunds 5000 through `/stripe/fake/refund` → Leo's row "Refunded $50 of $150"; refunds the rest → "Refunded", "Boerne Youth Chargers refunded $150 on …", no Pay button.
6. `fees-013-nav-01-stripe-return-link`: open `sportsmgmt://stripe-return?o=…&s=…` signed in as Dana → the season page, Fees heading focused; Back → the root.
7. `fees-013-a11y`: the pay step, the child row, the Fees card, the Payments page and the payment page at the largest text on iPhone SE, and in dark mode.

Existing flows that touch changed screens (stage 3 confirms; run with `--flows` in stage 5): `reg-009-us1-open-register`, `reg-009-us3-withdraw-close`, `reg-009-nav-01-link-signed-out`, `home-016-01-needs-you-sign-up`, `nav-03-child-back-to-kids`, `nav-018-01-child-switch-more`, `admin-seasons-*` (the season page). None of their seeds set a fee, so each should be unchanged.

### What e2e covers, and what only the live smoke test covers

| Covered by e2e (fake) | Only by the stage-6 live smoke test (Stripe test mode) |
|---|---|
| every new screen, its states and navigation; the auth session opening and returning | real v2 account creation and Stripe's hosted onboarding |
| the webhook route with signed events, the event table, the re-fetch rule | real webhook delivery (`stripe listen`), real event shapes, the `account` field |
| pay-start, idempotent replay, refusals | the real Payment Sheet: `4242…`, a decline, 3-D Secure (the return URL keeps the pay step on top) |
| marks, undo, refunds as the fake reports them | Dashboard refunds (full, partial), refund state from a real charge |
| the `stripe_return` link | SC-006: the charge is on the connected account for exactly the fee, no application fee; SC-001 timed on a phone |
| — | Apple Pay: on a real device only (simulator support open until the in-app smoke test (T123, release blocker 37(e))); otherwise release blocker 37(c) |

## Selection areas (ADR 0012)

- `e2e/selection/areas.ts`: add `"fees"` to `AREAS`, and this rule block right after the 015 block (before `schedules`, so it wins over `${ADMIN}/*/seasons/**` and `${T}/kids/**`):

```ts
  // fees (013)
  ...rules(
    area("fees"),
    "registration fees and payments",
    `${T}/kids/*/pay.tsx`,
    `${ADMIN}/*/seasons/*/payments/**`,
    `${M}/features/fees/**`,
    `${API}/routes/{fees,stripe}.ts`,
    `${API}/payments/**`,
    `${Q}/fees.ts`,
    "packages/contracts/src/api/fees.ts",
    "packages/domain/src/fees.ts",
    `${MIG}/*_{76,77,78}_*.sql`,
  ),
```

- Integration files' line 1:
  - `fees-admin.test.ts` → `// areas: fees`;
  - `fees-guardian-pay.test.ts` → `// areas: fees, registration`;
  - `fees-webhooks.test.ts` → `// areas: fees`;
  - `fees-isolation.test.ts` → `// areas: fees`;
  - `fees-activity.test.ts` → `// areas: fees, admin`.
  `_fees-util.ts` is a helper (not a test file).
- **PR check cost**: shared-area files change (`apps/mobile/package.json`, `pnpm-lock.yaml`, `app.config.ts`, `metro.e2e-alias.js`, `+native-intent.tsx`, `packages/contracts/src/links.ts`, `apps/api/src/{app,config,deps,index}.ts`), so the PR check selects every iPhone 15 flow. About 3½ h by 015's measurement (not re-measured). One full run after the review fixes; then failed flows alone (owner's rule).

## Measured and unmeasured

Nothing in this plan is measured yet. Each item is measured in this feature or stays marked unmeasured:

| What | Status |
|---|---|
| SC-001 register + pay < 2 min | target; measured at stage 6 on a phone in Stripe test mode, second run only (feature skill 2e) |
| pay step poll: every 2 s, up to 10 s | **unmeasured**; stage 6 records how long `stripe listen` delivery takes locally |
| webhook handling time (lock + Stripe re-fetch + apply) and connection hold | **unmeasured**; stage 6 logs it once from the live smoke test |
| account link lifetime ("minutes") | Stripe's statement, **unmeasured** here |
| Stripe live retries "up to 3 days" | Stripe's statement, not measured |
| pgTAP `supabase test db` time with `seed_fees` | **unmeasured**; stage 3 compares before and after (feature skill stage 3 rule 2) |
| PR check ≈ 3½ h | 015's measurement, not re-measured |
| `$1`–`$2,000` | a spec sanity bound, not a measurement |

## Release blockers (added at wrap-up)

**New 37** (first release to real users), with the spec's five items:
- (a) counsel: direct charges with no application fee keep the platform outside money transmission; the onboarding terms and what families are told; no wording reads as a surcharge (Texas 604A.0021);
- (b) Stripe live mode: platform profile and Connect review; the Accounts v2 configuration confirmed for live; onboarding branding; the two live webhook endpoints (`/stripe/webhooks/payments` connected-accounts scope, `/stripe/webhooks/accounts` thin events) and their signing secrets in the secret store; `STRIPE_RETURN_BASE_URL` on the https links host;
- (c) payment methods on connected accounts (cards, Apple Pay, Google Pay); Apple Pay merchant ID, the Stripe certificate and the capability in the release build (`APPLE_MERCHANT_ID` at build time, read by `app.config.ts` into the plugin's `merchantIdentifier`; research R22); per-account Apple Pay registration if the spike says it's needed; statement descriptor; receipts;
- (d) store privacy labels: payment information handled by Stripe;
- (e) the seven `fees-013-*` flows on both phones and the screen-reader pass of the new screens, if not run at stage 6;
- (f) Android: Google Pay and the `stripe_return` delivery through Custom Tabs, never run in this feature;
- (g) retention of `stripe_event`, `card_payment` and `fee_mark` rows and of the mark notes in audit (Principle III-style deletion with receipts);
- (h) disputes: a disputed payment stays Paid in the app (spec edge case); the org handles it in Stripe.

## Risks

| # | Risk | Likelihood / impact | Mitigation |
|---|---|---|---|
| R1 | `@stripe/stripe-react-native` 0.81.0 (SDK 58's pin) doesn't build on RN 0.88, or 0.87.0 conflicts with Expo's checks | Medium / high | spike build check before the gate; fallback ADR 0024: Stripe Checkout in the auth session |
| R2 | 3-D Secure's return URL goes through `+native-intent` and sends the app Home, dropping the pay step | Medium / medium | spike; `payment_redirect` link kind handled without navigation (navigation.md §2); a live smoke step with `4000002500003155` |
| R3 | Accounts v2 with `full` dashboard and Stripe-owned fees and losses is preview in live mode | Low / high | spike; release blocker 37(b); v1 Standard accounts as the fallback (ADR 0024 alternatives) |
| R4 | A webhook holds a pooled connection during the Stripe re-fetch; a burst of events exhausts the pool | Low / medium | events are few per registration; a 10 s timeout on gateway calls; measured once at stage 6; if needed, a dedicated small pool for webhooks |
| R5 | The narrowed `audit_entry_select` is written wrong and hides or leaks entries | Low / high | `106` checks admin, `activity.read`-only and guardian personas; pin P13 updated with the exact text |
| R6 | `ops.define_role` for the org admin fails `assert_role_definitions` (the new rules) or writes a second `role.changed` that a pin counts | Low / medium | grant both keys in one call; `024`, `044` pins (P8, P15) |
| R7 | Two quick Connect taps create two Stripe accounts if v2 ignores the idempotency key | Low / low | `record_org_stripe_account` keeps the first; the second is logged; spike checks the key |
| R8 | The pay step shows "Payment sent" every time locally because `stripe listen` is slow | Medium / low | correct behaviour (the page updates later); the poll window is tuned at stage 6 from a measurement |
| R9 | The auth session shows the iOS "wants to use … to sign in" prompt in e2e despite `preferEphemeralSession` | Medium / low | spike; the flow taps "Continue" if it appears (an optional step) |
| R10 | Whole-list pins (permissions, audit actions, SM codes, matrix size, read columns) go red in lanes that don't own them | High / low | contracts/api.md §6 assigns each; stage 3 re-greps |
| R11 | The PR check runs every flow (≈3½ h) | Certain / medium | one run after review fixes; failed flows alone after |
| R12 | A fee change between the link page loading and Register makes the pay step open for a fee no longer owed, or not open for a new one | Low / low | the pay step reads the child's registrations and shows its error; the child row is always right |
| R13 | A mark's free-text note holds a family's personal data and is copied into the audit entry | Medium / low | entries readable only by `fees.read`; never logged; retention in blocker 37(g) |

## ADRs

- **New 0024** (Proposed): Stripe Connect direct charges on Accounts v2, the Payment Sheet, hosted onboarding through the auth session, webhooks as the record (idempotent, re-fetched under a lock), what Stripe receives, secrets and `STRIPE_MODE`.
- **Amendment to 0015** (after the gate): `fees.read` / `fees.manage`, org admin only, the 013 role rules, column-limited reads, and the `fee.%` condition on `audit_entry_select`.
- **Amendment to 0007** (after the gate): fee entries carry no `child_id` (kept off guardians' activity), and Stripe-reported changes use actor `system` named "Stripe".

## Complexity Tracking

| Violation | Why needed | Simpler alternative rejected because |
|---|---|---|
| Principles XI and XIII, **conditional**: if stage 6 can't run simulators (load, or one blocker per session), the screen-reader pass and the seven flows move to release blocker 37(e) | The laptop is shared; the owner's rule is to check load and run one blocker per session | Flows run under load fail for load, not bugs; jest a11y checks and the stack tests still run in every `scripts/verify` |

## Spec points (readings, and where the spec looks thin)

These are decided here and listed for the gate. No change to spec.md was made.
1. **Payments-page totals (AS-15)** aren't defined. Paid total = Σ card payments net of refunds + standing marks at the fee when marked; Unpaid owed = count × current fee; Refunded total = Σ refunds of rows in status Refunded only (M13, research R23).
2. **Refunded rows' second line** isn't given: "Refunded · Jul 20".
3. **Marks only on active registrations, and only when Unpaid.** AS-16 shows Mark as paid for Unpaid rows only; a withdrawn registration can't be marked.
4. **A withdrawn or removed child's paid fee isn't on the child page.** `my_child_registrations` lists active registrations only (009); the org sees it on the Payments page (AS-18). The spec is silent on the guardian's side.
5. **AS-2's "left before starting → the first-time card again"** needs a Stripe field that may not exist in v2 (gate Q4).
6. **"Paid $150 on Jun 2"** with more than one card payment shows the first.
7. **FR-012's org activity** includes card payments and refunds (gate Q2).
8. **Edit conflicts on the fee** use ADR 0014's version check; the spec doesn't mention two admins changing the fee at once.
9. **`STRIPE_MODE=off`** shows admins "Card payments aren't set up on this server." This sentence isn't in the spec, and it never appears in production.
10. **A closed or rejected Stripe account** (M11): the Fees card shows the first-time **Connect Stripe** again; connecting replaces the org's account row, audited with the old and new ids (spec "Changed after approval" 9).
11. **FR-003's "opaque registration reference"** is our payment row's UUID (`metadata.sm_payment`), which maps to the registration only in our database (L2; spec "Changed after approval" 10).

## Measurements

| Row | Value |
|---|---|
| pgTAP baseline, `pnpm exec supabase test db` at `main` 56b924b (migrations through 75), T002 | not measured: load 37.8 (1 min) at 18:08 on 2026-12-13; the owner's rule is no timing under load. A fresh baseline would need migrations 76-78 moved aside, so it was not taken afterwards either |
| pgTAP after 013 (migrations through 78, 83 files, 12600 assertions), T058 | not measured: load 48 (1 min) at 18:17 on 2026-12-13. For the record only (not a measurement): 99 s and 162 s wall under that load |
