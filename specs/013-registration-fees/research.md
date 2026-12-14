# Research: 013, registration fees

**Date**: 2026-12-13 | **Spec**: [spec.md](spec.md) | **Plan**: [plan.md](plan.md)

Three parts:
- **F** facts read in the code at `main` 56b924b (migrations through 75). No database was started for this plan: every "live body" below is the **latest migration that defines the function**, named with its file. Stage 3 re-checks each with `pg_get_functiondef` on a fresh reset before the DB lane edits it (feature skill 5b).
- **S** facts about Stripe, from the web-research agent's report (Stripe docs read 2026-12-13). Anything that report marked unconfirmed, and anything this plan adds that only a real call can show, carries **[PENDING SPIKE]**. The test-mode spike (a real test payment and webhook) settles them before the plan gate.
- **R** decisions, each with the alternatives considered.

## F. Facts in the code

- **F1. Permission keys.** `app.permission_key` has 23 labels; the last is `own_team_chat.moderate` (migration 70). `PERMISSION_KEYS` in `packages/contracts/src/api/staff.ts:11-35` mirrors it in order. New labels go in their own migration (`_61_enums_009.sql`, `_70_enums_012.sql` pattern): a label can't be used in the transaction that adds it.
- **F2. Permission rows and role rules.** Permission rows are inserted in the schema migration (`_71_chat_schema.sql:25`). `app.permission` has CHECKs `area in ('admin','teams','league')` and `area not in ('admin','league') or needs_mfa` (`_59_league_admin_schema.sql:8-10`). `app.assert_role_definitions()` was last re-created in `_71_chat_schema.sql:35-113`; it holds 009's rule "registrations.* needs season_setup.read" and 010–012's pairs. Role grants are made with `ops.define_role(...)` appending to the role's current array (`_71_chat_schema.sql:333-342`), which writes a `role.changed` audit entry.
- **F3. Functions that branch on a permission key or area** (latest definitions):
  - `app.assert_role_definitions` (`_71`): per-key rules; **changes** (R9).
  - `authz.my_admin_area_org_ids`, `authz.my_admin_area_org_ids_mfa` (`_41_authz_006.sql:37-55`), `authz.my_admin_area_league_ids_mfa` (`_59:299`), `authz.my_league_area_ids` (`_59:289`): select by `p.area`. Two new `admin`-area keys held only by `org_admin`, who already holds admin-area keys: **no behaviour change**.
  - `app.role_is_admin` (`_41:105`): keyed on `staff.manage`. Unaffected.
  - `_60_league_admin_commands.sql:341` (`league_admins.read`), `_69_schedule_commands.sql:188,895` (`own_team_schedules.read`), `_72_chat_commands.sql:26` (`own_team_chat.participate`): fixed keys. Unaffected.
  - The policy `audit_entry_select` on `audit.entry` (`_63_registration_commands.sql:742-747`): the org branch excludes `registration%` actions unless `registrations.read`. **Changes** (R12): fee actions also need `fees.read`.
  - `app.notice_purpose` (`_57_standalone_orgs.sql`): branches on `notice_kind`, not on permissions. This feature adds **no** notice kind (spec: no payment notices), so it is unaffected.
  - API: `permissionsIn` (`apps/api/src/db/queries/authz.ts:44-49`) and `leagues.ts:141` filter by `PERMISSION_KEYS`: a key missing from the contracts list is **silently dropped**. `requireAdminArea` selects by area. `listOrgActivity` (`admin.ts:839-852`) filters registration and schedule actions by permission and drops any action not in `ORG_AUDIT_ACTIONS`.
  - App: `OrgPage.tsx:116`, `manage/OrgSection.tsx:66`, `manage/todoRows.ts:37`, `manage/useManageData.ts:84` test single keys; none falls through on an unknown key.
- **F4. The guardian's registrations read.** `app.my_child_registrations(p_child)` was last re-created in `_66_roster_commands.sql:628-670`: security definer, stable, 11 columns, active registrations only. Its exact column list is pinned in `083_registration_reads.sql:34` and `088_roster_reads.sql:29`. The API maps it in `apps/api/src/db/queries/registrations.ts:161-188` to `ChildRegistration` (`packages/contracts/src/api/registrations.ts:107-121`).
- **F5. The link page read.** `app.registration_link(p_code)` (`_63:487`) returns state, ids, names, dates, divisions; its columns are pinned in `083_registration_reads.sql:28`. The API's `lookupRegistrationLink` builds `RegistrationLinkPage` (`registrations.ts:52-95`).
- **F6. Audit.** `audit.entry` has `organization_ids`, `season_id`, `division_id`, `child_id`, `team_id`, `league_ids`, `team_event_ids`, `before`, `after`; `actor_kind in ('adult','system','operator')`. The action CHECK was last re-created in `_71_chat_schema.sql:306-327`. Registration entries are written by `app.write_registration_audit` (`_63:35`) **with `child_id`**, so guardians read them through the policy's first branch and the child's Activity page lists them (`apps/api/src/db/queries/activity.ts`). Rows are append-only (`audit.forbid_mutation`).
- **F7. Org activity.** `ORG_AUDIT_ACTIONS` (55 entries, `packages/contracts/src/api/admin.ts:110-166`) and `OrgActivityItem` (`admin.ts:199-278`) drive the admin's Activity. Sentences are in `packages/domain/src/orgActivity.ts:454-487` ("Dana Whitfield opened registration for Fall 2027", "… placed Leo Ortega in 3rd–4th"). Guardian-made registration entries (`registration.created`) **are** listed there, so by FR-012 card payments are listed too (R13).
- **F8. Service role.** `api_service` is NOINHERIT and has no table DML; `asService` (`apps/api/src/db/as-service.ts`) runs a transaction as `api_service` with `app.request_id`. Precedent for service-only definer functions: `app.dispatch_claim(integer)` and `app.chat_viewer_sweep()` granted `to api_service` only (`_72_chat_commands.sql:1164,1267`).
- **F9. Unauthenticated routes.** `healthRoutes` and `linksRoutes` are mounted on the root app before `/v1` (`apps/api/src/app.ts:47-48`); `/v1` adds auth, rate limit and profile gate. The links routes serve `/.well-known/*` and plain 404s for `/i`, `/a`, `/r`, `/auth/confirm` on `LINKS_HOST`.
- **F10. Config.** `apps/api/src/config.ts`: zod schema over `process.env`, errors name the variable only, production refusals for fakes (`PUSH_SENDER=fake`). `index.ts` builds real deps; `test/integration/setup.ts` builds the test app in process with `PUSH_SENDER: "fake"` and injected fakes. Nothing loads a dotenv file (001 quickstart §3: the shell snippet exports variables).
- **F11. Mobile config.** `apps/mobile/src/config.ts` reads only `EXPO_PUBLIC_*` through literal `process.env.EXPO_PUBLIC_X`; `e2e/runner/build-ios.sh:17-24` exports them for the e2e build; `scripts/checks/no-secrets-in-mobile.sh` greps `apps/mobile` for `sb_secret_|service_role|EXPO_ACCESS_TOKEN|DATABASE_URL`.
- **F12. E2E-only modules.** `apps/mobile/metro.e2e-alias.js` swaps a specifier to a `.e2e` file in the `e2e` variant only (`@/mfa/passkey/impl`, `@/e2e/session-link`, `@/ui/timePickerBody`); `scripts/checks/no-e2e-in-release.sh` greps a release export for markers.
- **F13. Links.** `packages/contracts/src/links.ts`: `InternalRoute` kinds `invite`, `admin_invite`, `registration`, `magic_link`, `home`; `parseIncomingUrl` maps `/r#c=` to `/kids/sign-up?c=`. `+native-intent.tsx` sends unknown links to `/`.
- **F14. Register → child page.** `RegisterForm.tsx:114-122`: after a 201/200 the form calls `router.dismissTo("/(tabs)/kids")` then pushes `/(tabs)/kids/[childId]` with `registered=<id>`; the child page shows the after-Register card (`child-registered-card`). The Seasons rows are `features/registration/SeasonsCard.tsx` (`child-season-row`).
- **F15. Season page.** `features/seasons/SeasonPage.tsx` shows the Registration card when `SeasonDetail.registration` is non-null and the Schedule card after it. Permissions fold into `can` flags in the API (`seasons.ts:421`); the app also reads `OrgDetail.permissions` (usable keys, `PERMISSION_KEYS` order) to hide cards (`OrgPage.tsx:81`).
- **F16. Isolation matrix.** `tests.matrix_tables()` (`00001_helpers.sql:2226-2251`) lists 46 relations; `030_isolation_matrix.sql:85` pins 4784 cells (26 personas × 46 × 4); `010_catalog_guards.sql:95,119,393` name "46 relations".
- **F17. Selection areas.** `e2e/selection/areas.ts`: `apps/mobile/{app.config.ts,metro*.js,package.json}`, `pnpm-lock.yaml`, `apps/mobile/src/config.ts`, `+native-intent.tsx`, `packages/contracts/src/links.ts`, and `apps/api/src/{app,index,config,deps}.ts` are **shared** (every iPhone 15 flow runs). This feature must touch several of them (R20), so its PR check selects every flow.
- **F18. Errors.** `SM_CODES` end at `SM053`; `API_ERROR_CODES` end at `chat_already_reported` (`packages/contracts/src/errors.ts`). DB codes map to public codes through `SM_MAPPING` and `apps/api/src/db/errors.ts`.
- **F19. Dependencies.** `apps/mobile/package.json` has no `expo-web-browser` and no Stripe SDK; Expo SDK `~58.1.0`, RN `0.88.1`. `apps/api/package.json` has no `stripe`.
- **F20. Org-local dates.** `app.org_today(p_org, p_at timestamptz default now())` gives the org-local date of an instant (ADR 0013 and its 012 amendment: instants shown to people are converted in SQL).

## S. Stripe facts (research agent, 2026-12-13)

- **S1. Accounts v2.** `POST /v2/core/accounts` is Stripe's recommendation for new platforms; legacy account types are deprecated. API version `2026-11-18.endive`, pinned by `stripe` (node) **23.3.0**. Configuration for this plan: `dashboard: "full"`, `defaults.responsibilities: { fees_collector: "stripe", losses_collector: "stripe" }` (Express can't use Stripe-owned fees and losses; dashboard and responsibilities can't change after creation), `identity.country: "us"`, `configuration.merchant.capabilities.card_payments.requested: true`, `defaults.currency: "usd"`.
  - Whether `full` + Stripe-owned fees and losses is GA or still preview: **[PENDING SPIKE]** (the GA API reference's example uses it; spec release blocker 2 asks for live confirmation anyway).
  - Whether `identity.entity_type` can be left for the org to choose in onboarding (youth leagues are often non-profits), or must be sent at creation: **[PENDING SPIKE]**.
- **S2. Onboarding.** `POST /v2/core/account_links` with `use_case.type = "account_onboarding"`, `return_url`, `refresh_url`.
  - Live mode requires HTTPS URLs; a custom scheme is undocumented, so it is treated as unsupported. Whether test mode accepts `http://127.0.0.1:8787/...` for local work: **[PENDING SPIKE]**.
  - Links are single-use and expire in minutes; `refresh_url` is hit when the link is stale and must lead to a new link.
  - Reaching `return_url` doesn't mean onboarding is complete: retrieve the account. It can take card payments when `configuration.merchant.capabilities.card_payments.status == "active"` (else `pending`, `restricted`, `unsupported`).
  - Which v2 field says "the org never submitted anything" (v1's `details_submitted`), so the Fees card can show the first-time card rather than "Stripe needs more details" (AS-2): **[PENDING SPIKE]**.
  - Hosted onboarding isn't supported in embedded web views. Use `expo-web-browser` `openAuthSessionAsync(url, redirectUrl)` (ASWebAuthenticationSession on iOS), redirecting to the app scheme.
  - Whether ASWebAuthenticationSession completes on an HTTP 302 from our HTTPS page to `sportsmgmt://…` (rather than needing an HTML page that sets `location`), and whether `preferEphemeralSession: true` removes the iOS "wants to use … to sign in" prompt and still lets Stripe onboarding run: **[PENDING SPIKE]**.
- **S3. Direct charges.** A PaymentIntent created with the `Stripe-Account: acct_…` header, `automatic_payment_methods.enabled: true`, and no `application_fee_amount`. A Customer or CustomerSession is optional when cards aren't saved, so the client needs only the client secret.
  - Client: `StripeProvider` with `publishableKey` + `stripeAccountId` (required for direct charges) + `urlScheme` + `merchantIdentifier`; `initPaymentSheet({ merchantDisplayName, paymentIntentClientSecret, applePay: { merchantCountryCode: "US" }, returnURL })`. `returnURL` uses the custom scheme: Stripe doesn't support universal links for the 3-D Secure return.
  - stripe-node's per-request `stripeAccount` option: **[PENDING SPIKE]**.
  - Apple Pay on iOS: one platform Apple Merchant ID, a Stripe-issued certificate and the Xcode capability (release blocker 4). Whether each connected account needs its own native Apple Pay registration: **[PENDING SPIKE]**.
  - How the 3-D Secure return URL (`sportsmgmt://stripe-redirect`) must be handled under Expo Router so the pay step stays on screen (`+native-intent` must not send it home; the SDK's `handleURLCallback`): **[PENDING SPIKE]**.
- **S4. Webhooks: two endpoints.**
  - (a) **Connected accounts** scope, snapshot (v1) events: `payment_intent.succeeded`, `payment_intent.payment_failed`, `charge.refunded`, `refund.updated`, `refund.failed` (`charge.refund.updated` is deprecated). Verified with `stripe.webhooks.constructEvent(rawBody, signature, secret)` on the raw body. Whether the event's top-level `account` field carries the connected account id: **[PENDING SPIKE]**.
  - (b) **Your account** scope, thin v2 events: `v2.core.account[configuration.merchant].capability_status_updated`, `v2.core.account[requirements].updated`, `v2.core.account.updated`, `v2.core.account.closed`; `related_object.id` is the account. Parsed with the thin-event parser; its stripe-node method name: **[PENDING SPIKE]**.
  - One URL can't take both formats: two routes, two signing secrets. Whether `stripe listen` locally gives one secret for both: **[PENDING SPIKE]**.
  - Duplicates happen; order isn't guaranteed; live retries run for up to 3 days.
- **S5. Order independence.** On each payment or refund event, re-fetch the PaymentIntent (with `latest_charge`) on the connected account and store `amount` and `amount_refunded` (`refunded` is false on a partial refund). Refunds can be pending, failed or cancelled (cancellable in the Dashboard within 30 minutes), so state comes from the re-fetched charge, never from event order. Processing fees aren't returned on refund (the org's cost).
  - Whether `charge.amount_refunded` counts pending refunds, and how to read the latest succeeded refund's date (`refunds.list({ payment_intent })` on the connected account): **[PENDING SPIKE]**.
  - Whether v2 account creation honours an `Idempotency-Key` (a double tap on Connect Stripe must not create two accounts): **[PENDING SPIKE]**. R6 also guards it in our database.
- **S6. Libraries.** `stripe` 23.3.0 on npm. `@stripe/stripe-react-native`: npm latest 0.87.0 (peer `expo >= 58`, RN >= 0.87, New Architecture, iOS 15+, SPM), but Expo SDK 58's `bundledNativeModules` pins **0.81.0**. Plan: `npx expo install @stripe/stripe-react-native` (0.81.0) unless it fails to build on RN 0.88. **Build check (T004, 2026-12-13): 0.81.0 builds and links on RN 0.88.1 / Expo SDK 58.1** (0.87.0 was not needed). Installed by `expo install`: `@stripe/stripe-react-native` 0.81.0, `expo-web-browser` 58.1.0, `react-native-webview` 14.0.1. One setting was needed: 0.81.0 resolves the Stripe iOS SDK (26.13.0) through Swift Package Manager, which needs dynamic frameworks, and the app builds static libraries, so `pod install` stopped with "Resolving the Stripe iOS SDK through Swift Package Manager requires dynamic frameworks". `app.config.ts` carries a small inline config plugin (`withStripeFromCocoaPods`) that puts `$StripeDisableSPM = true` at the top of the Podfile, so Stripe comes through CocoaPods. Stripe marks that flag deprecated ("future versions will not support this option"); the supported alternative is `useFrameworks: "dynamic"` (expo-build-properties), which changes how every pod links and was not tried. Revisit when the SDK is upgraded (release blockers). Result: `e2e/runner/build-ios.sh` (prebuild --clean, pod install, Release xcodebuild for the iPhone 15 simulator) succeeded: **1,505 s (25 min) for the first build** with the machine under heavy load (load average 40 to 60, other lanes running); the first attempt without the flag failed at `pod install` after 72 s. No Apple Pay entitlement is added when `APPLE_MERCHANT_ID` is unset (the plugin gets no `merchantIdentifier`; `extra.appleMerchantId` is undefined). Config plugin `["@stripe/stripe-react-native", { merchantIdentifier, enableGooglePay }]`. `expo-web-browser ~58.1.0`.
- **S7. Testing.** Test v2 accounts need a sandbox; for `full` dashboard accounts the platform can't accept the ToS for the account, so a real hosted-onboarding click-through is needed once (test values: address `address_full_match`, ID `000000000`, DOB 1901-01-01, phone `0000000000`, SMS code `000-000`, routing `110000000`, account `000999999991`). Test cards: `4242…` (success), `4000000000000002` (decline), `4000002500003155` (3-D Secure), `4000000000000259` (dispute), `4000000000005126` (refund fails). Apple Pay can't use test cards in the wallet; whether the simulator shows Apple Pay in the sheet: **[PENDING SPIKE]**. So e2e must not depend on the Payment Sheet: it uses a fake (R16).
- **S8. Pricing.** With `fees_collector: "stripe"`, Stripe bills the connected account for processing and dispute fees; the platform pays no Connect fees. This matches "no platform fee".

## R. Decisions

### R1. Direct charges on Accounts v2, full dashboard, Stripe-owned fees and losses (ADR 0024)
The org is the merchant of record (Principle VIII), so charges are made **on** the org's account, with no application fee. *Alternatives*: destination charges with Express accounts (the platform would be the merchant of record and liable for refunds and disputes: rejected by the owner's brief and Principle VIII); a platform Stripe account only (the platform would hold families' money: forbidden). Full dashboard lets the org refund in Stripe (spec: refunds happen in Stripe).

### R2. The Payment Sheet, not Checkout or Payment Links
Spec P3 chose Stripe's payment sheet (Apple Pay and card, drawn by Stripe). *Alternatives*: Stripe Checkout in a browser (leaves the app, a second return link; card entry still Stripe's) and Payment Links (no per-registration reference without metadata tricks; amounts fixed per link, so a fee change means new links). Both kept as fallbacks in ADR 0024 if the SDK can't be built on RN 0.88.

### R3. The phone gets the publishable key from the API, not from `EXPO_PUBLIC_*`
The pay-start response carries `publishableKey` and `stripeAccountId` with the client secret (Stripe's own pattern of fetching keys from the server). *Why*: the key must match the API's mode (test or live) anyway; no change to `apps/mobile/src/config.ts`, the e2e build script or the shell snippet; a build without a key can't drift from the server. The key is public (constitution Secrets: "the mobile app holds only public keys"). *Alternative*: `EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY` read in `config.ts` with a literal `process.env` access and exported by `e2e/runner/build-ios.sh`. It works, but it adds a shared-area file change and a second place to keep test and live keys in step. `no-secrets-in-mobile.sh` gains `sk_live_|sk_test_|rk_live_|rk_test_|whsec_|STRIPE_SECRET_KEY|STRIPE_WEBHOOK_SECRET|STRIPE_ACCOUNTS_WEBHOOK_SECRET` either way.

### R4. API configuration: `STRIPE_MODE` = `off` | `fake` | `stripe`
New variables in `apps/api/src/config.ts`:

| Variable | Type | Default | Rule |
|---|---|---|---|
| `STRIPE_MODE` | `off` \| `fake` \| `stripe` | `off` | `fake` refused in production |
| `STRIPE_SECRET_KEY` | text | none | required when `stripe` |
| `STRIPE_PUBLISHABLE_KEY` | text | none | required when `stripe` |
| `STRIPE_WEBHOOK_SECRET` | text | none | payments endpoint; required when `stripe`; in `fake` defaults to the constant `whsec_sm_fake_payments` |
| `STRIPE_ACCOUNTS_WEBHOOK_SECRET` | text | none | accounts endpoint; required when `stripe`; in `fake` defaults to `whsec_sm_fake_accounts`. **[PENDING SPIKE]**: whether `stripe listen` gives one secret for both, in which case local dev sets both to it |
| `STRIPE_RETURN_BASE_URL` | URL | `https://${LINKS_HOST}` | where the onboarding return and refresh pages are served; must be `https://` in production |

- `off`: the API boots with no Stripe values (tests, e2e of other features, the dev loop before the owner adds keys). Fees, the Payments page and org marks work; the Fees card shows **Connect Stripe** disabled with "Card payments aren't set up on this server." (a server-config sentence, never shown in production because production requires `stripe`); pay-start answers 409 `card_payments_unavailable`; the webhook routes answer 404.
- `fake`: an in-process fake gateway (R15) for e2e; the routes under `/stripe/fake/*` exist only in this mode.
- `stripe`: the real gateway (stripe-node). In production `STRIPE_MODE` must be `stripe` (the config refuses `off` and `fake` when `NODE_ENV=production`).
- Errors name the variable only, as today. The secret key never appears in logs: the gateway is built with it and nothing else reads `config.stripeSecretKey`.

### R5. Local `.env`: sourced by the shell, never read by an agent
The owner keeps Stripe test keys in a repo-root `.env` (git-ignored; agents are blocked from reading `.env*` by `.claude/hooks/guard.sh`). Minimal loader: none in code. The 001 shell snippet gains one line before its `export`s:

```bash
[ -f .env ] && { set -a; . ./.env; set +a; }   # Stripe test keys etc.; prints nothing
```

`pnpm --filter @sm/api dev` then inherits them, as it inherits the snippet's other values. *Alternative*: `tsx watch --env-file-if-exists=../../.env src/index.ts` in the API's `dev` script (Node 22's built-in loader; unverified whether `tsx watch` passes the flag through, so not chosen). *Not chosen*: a `dotenv` dependency or a loader in `src/index.ts` (production must not read files). Nothing prints a value: the config error names only, and the quickstart's checks print `set`/`missing`.

### R6. One Stripe account per org, created on first Connect, recorded by a command
`POST /v1/admin/orgs/{orgId}/stripe/connect` (fees.manage):
1. as the caller: `app.org_stripe_connection(org)` (definer read, fees.read) gives the stored account, if any;
2. none → create the v2 account with `Idempotency-Key: sm-acct-<orgId>` (S5 pending) → record it with `app.record_org_stripe_account(org, account)` (fees.manage; `insert … on conflict (organization_id) do nothing` and returns the stored id, so two racing taps keep the first account and the second's Stripe account is left unused; the race is logged `stripe_account_race` with ids only);
2b. the stored account is `closed` (Stripe closed or rejected it) → the Fees card shows the first-time card again; connecting creates a new account (`Idempotency-Key: sm-acct-<orgId>-after-<oldAccountId>`) and `record_org_stripe_account` **replaces** the row, audited `fee.stripe_connected` with the old and new ids (M11; spec "Changed after approval" 9). Past payments keep their own account id, so their late events still apply;
3. create an account link for the stored account with the return and refresh URLs (R7);
4. answer `{ url }`.
Stripe calls happen outside any database transaction.

### R7. Onboarding return: an HTTPS page on our host that hands off to the app scheme
`return_url = {STRIPE_RETURN_BASE_URL}/stripe/return?o=<orgId>&s=<seasonId>` and `refresh_url = …/stripe/refresh?o=…&s=…`. Both `GET` routes (outside `/v1`, no auth) validate `o` and `s` as UUIDs (else a plain 404, as `/r`) and answer **302** to `sportsmgmt://stripe-return?o=<orgId>&s=<seasonId>&r=done` (or `r=refresh`), with `Cache-Control: no-store`. If S2's spike shows the session needs an HTML page, the body becomes a minimal page whose script sets `location` to the same URL, with a visible "Back to the app" link. They carry no secret and do nothing else.
- The app opens onboarding with `WebBrowser.openAuthSessionAsync(url, "sportsmgmt://stripe-return", { preferEphemeralSession: true })`. On `type: "success"`:
  - `r=done`: call `POST …/stripe/sync` (the route checks `fees.manage` as the caller, then stores only what the gateway's `retrieveAccount` returned, through the `api_service`-only `app.stripe_account_store`: M2), refetch the Fees card, focus **Connect Stripe** / **Finish Stripe setup** or the Connected line;
  - `r=refresh`: the link went stale: call connect again (a fresh link, under the admin's own session and MFA check) and reopen the browser once.
  On `cancel` or `dismiss` (the in-app browser's Done): sync and refetch the same way (the spec's "returns to the season page with focus on Connect Stripe / Finish Stripe setup").
- *Why not mint a new link on the refresh page itself*, as Stripe suggests: that page has no session. It would need a bearer token in the URL that lets anyone holding it continue the org's onboarding. Sending the refresh back through the signed-in app keeps every link minted under the admin's session and MFA.
- On Android, Custom Tabs deliver the scheme URL to the app's linking, so the new link kind `stripe_return` (contracts/navigation.md) opens the season page. On iOS, the auth session catches it before the router does; the same kind also serves a cold start.

### R8. Fee status is derived, never stored
FR-008's rule is computed by one SQL function, `app.registration_fee_state(p_registration uuid)` (internal, stable), from `season_fee`, `card_payment` and `fee_mark`. Every read (guardian, Payments page, payment page, Fees card counts) calls it or a set-based twin over a season (`app.season_fee_states(p_season)`), so there is one rule. *Alternative*: a stored `fee_status` column kept by triggers. That's a second copy of the rule, which goes stale when the fee changes (spec: unpaid owe the **current** fee).

### R9. Two permissions, `fees.read` and `fees.manage`; org admin only
Area `admin`, `needs_mfa = true` (the CHECK requires it for the admin area). `assert_role_definitions` gains 013's rules: `fees.manage` needs `fees.read`; `fees.read` needs `season_setup.read` (the routes check the season through `requireSeasonInOrg`, which reads `app.season` under RLS, and `season_setup.read` is what gives that). Granted to `org_admin` with `ops.define_role` (one `role.changed` audit entry). The treasurer's description stays as it is ("Payments and reports come later" remains true: the treasurer holds neither key).

### R10. Column-limited definer reads for the new reader
`fees.read` holders read through three definer functions that return exactly FR-014's columns: `app.season_fee_card`, `app.season_payment_rows`, `app.registration_payment_detail` (data-model §3). No existing policy gains a branch. The five new tables have RLS on, **no policy and no grant**: no app role reads them directly (rule 5c), and the matrix proves 0 rows for every persona.

### R11. The guardian's read gains fee columns, appended
`app.my_child_registrations` is dropped and re-created with nine columns appended after `team_staff` (data-model §3.4; the ninth, `first_card_paid_cents`, gives "Paid $150 on <first date>" the first payment's amount: H2): the existing 11 keep their order, as 010 did. Guardians never see the mark's note, the marking admin, or another family's anything.

### R12. Audit: six `fee.*` actions, no `child_id`, gated by `fees.read`
Actions `fee.amount_changed`, `fee.stripe_connected`, `fee.marked_paid`, `fee.mark_undone`, `fee.card_paid`, `fee.card_refunded`. They are written with `organization_ids`, `season_id`, `division_id` and **no `child_id`**:
- with a `child_id`, the policy's guardian branch and the child's Activity page would show guardians the admin's name and the mark's note (FR-016 forbids both);
- the `fee.` prefix keeps them out of 009's `registration%` gate.
`audit_entry_select` is re-created with one more condition on the org branch: `action not like 'fee.%' or organization_ids && array(select authz.my_org_ids_with('fees.read'))`. This **narrows** an existing policy, so no reader gains rows; it isn't a new access branch (rule 5c). The `before`/`after` payloads hold amounts, method, the note (for mark entries), child first and last name snapshots, season and division names, and Stripe's payment and refund ids (no card data exists to leak).

### R13. Org activity lists the fee actions to `fees.read` holders
FR-012: registration actions, guardian-made ones included, are listed in org activity (F7), so all six fee actions are too. The API filters them with `fees.read` (as it does `registrations.read`), and `OrgActivityItem` gains `fee`. Sentences (in the style of `orgActivity.ts:454-487`):
- `fee.amount_changed`: "Dana Whitfield set the Fall 2027 fee to $150" · "… changed the Fall 2027 fee from $150 to $175" · "… removed the Fall 2027 fee";
- `fee.stripe_connected`: "Dana Whitfield connected Boerne Youth Chargers to Stripe";
- `fee.marked_paid`: "Dana Whitfield marked Leo Ortega's Fall 2027 fee paid (cash)" / "(cheque)";
- `fee.mark_undone`: "Dana Whitfield undid the paid mark on Leo Ortega's Fall 2027 fee";
- `fee.card_paid` (actor system, shown without an actor): "Card payment of $150 for Leo Ortega's Fall 2027 fee";
- `fee.card_refunded`: "Refund of $50 on Leo Ortega's Fall 2027 fee".

### R14. Webhooks are verified, deduplicated, re-fetched under a lock, applied by service functions
For each event on `POST /stripe/webhooks/payments`:
1. read the raw body (`await c.req.text()`, at most 256 KB) and verify the signature with `STRIPE_WEBHOOK_SECRET`; failure → 400, nothing recorded;
2. outside our types (S4a list) → record `ignored` / `unhandled_type`, 200;
3. find the PaymentIntent id (`data.object.id` for `payment_intent.*`, `data.object.payment_intent` for `charge.*` and `refund.*`) and the account (`event.account`, S4 pending; when null, `stripe_payment_begin` uses the `card_payment` row's own account, found by PaymentIntent id: L3);
4. `asService`: `app.stripe_payment_begin(event_id, type, account, pi)` → `duplicate` (seen before: 200, done), `unknown` (records `ignored` with a reason: 200, done) or `known`. On `known` it takes a transaction-scoped advisory lock on the PaymentIntent id;
5. **inside that transaction**, re-fetch the PaymentIntent (`expand: ['latest_charge']`) and its refunds from Stripe;
6. `app.stripe_payment_apply(event_id, type, account, pi, snapshot jsonb)` stores Stripe's state, writes `fee.card_paid` / `fee.card_refunded` audit entries on change, and records the event as `applied`; commit; 200.
A Stripe fetch failure rolls back: the handler answers 503 itself (not through `ApiProblem`, whose `payment_provider_failed` is 502 for the app's routes: M3), and Stripe retries. Holding the lock across the fetch serialises two events for one payment, so the later commit always carries the later Stripe state (order independence, FR-006, SC-002). *Alternatives*: compare event `created` times (Stripe's clock, one-second resolution, and still the payload of a past moment); apply the event payload without re-fetching (order dependent; rejected by S5). Cost: one pooled connection held for one Stripe round trip per event (unmeasured; the volume is a few per registration).

`POST /stripe/webhooks/accounts` (thin events): verify with `STRIPE_ACCOUNTS_WEBHOOK_SECRET` → `app.stripe_account_begin(event_id, type, account)` (duplicate / unknown / known + lock) → retrieve the account (v2, `include: ["configuration.merchant", "requirements"]`) → `app.stripe_account_apply(event_id, type, account, status, details_submitted)`.

The sync route's write uses a sixth, `app.stripe_account_store(account, status, details_submitted)` (M2). All six service functions are security definer, granted **only to `api_service`** (FR-017), and can write only Stripe-reported facts: the event row, the account status, and a known payment's amounts and state.

### R15. A payments gateway interface with a real and a fake implementation
`apps/api/src/payments/gateway.ts` declares `PaymentsGateway` (contracts/api.md "Gateway"); `stripe-gateway.ts` implements it with stripe-node; `fake-gateway.ts` keeps accounts and PaymentIntents in memory and can emit **correctly signed** events (stripe-node's `webhooks.generateTestHeaderString` with the configured secret) to the app's own webhook routes. `AppDeps` gains `payments: PaymentsGateway | null` (null when `off`).
- **Integration tests** inject the fake and post signed events through `app.fetch`, so the signature check, the event table and the re-fetch rule are all exercised: twice, three times, reversed, interleaved (SC-002).
- **Requests to Stripe** (SC-003, SC-006): a unit test builds `StripeGateway` with stripe-node's custom HTTP client (`Stripe.createFetchHttpClient(fakeFetch)`), calls each method and asserts the exact form fields sent: amount, `currency=usd`, `automatic_payment_methods[enabled]=true`, `description`, `metadata[sm_payment]`, the `Stripe-Account` header, the idempotency key, and **no** `application_fee_amount`, customer, email, or name. No network.
- *Alternative*: a fake HTTP server behind a `STRIPE_API_BASE` setting (stripe-node's `host`/`port`/`protocol`). That's a second fake to keep true to Stripe's wire format; the custom-HTTP-client unit test covers the wire format without it. Kept as a fallback if the spike shows behaviour the in-process fake can't model.

### R16. E2E: a fake payment sheet and the fake gateway; the live smoke test covers Stripe
- The e2e build swaps `@/features/fees/paymentSheet` for `paymentSheet.e2e.tsx` (metro alias table, F12): a plain in-app sheet titled "Test payment" with **Pay**, **Decline** and **Cancel**, marker string `E2E_FAKE_PAYMENT_SHEET_v1` (added to `no-e2e-in-release.sh`'s markers). **Pay** calls `POST {apiBase}/stripe/fake/pay` with the client secret. The fake gateway marks the PaymentIntent succeeded and delivers a signed `payment_intent.succeeded` to `/stripe/webhooks/payments` through `app.fetch`: the real webhook path runs. **Decline** returns Stripe's `Failed` result without calling the API.
- Onboarding in e2e uses the real `openAuthSessionAsync` against the fake: the account link is `http://127.0.0.1:8787/stripe/fake/onboard?a=<acct>&next=<return url>`, which marks the fake account active, emits a signed thin event to `/stripe/webhooks/accounts`, and redirects to the return page. With `preferEphemeralSession` there is no consent prompt for Maestro to tap (S2, pending).
- Refunds in e2e: the runner calls `POST /stripe/fake/refund` `{ paymentIntentId, amountCents }`.
- **What e2e proves**: every screen and its navigation, the pay step's states, the Fees card states, the Payments and payment pages, marks and undo, the return link, and the webhook path end to end with signed events.
- **What only the stage-6 live smoke test proves** (Stripe test mode, owner's sandbox): real v2 account creation and hosted onboarding; a real Payment Sheet with `4242…`, a decline, 3-D Secure (`4000002500003155`, which exercises the return URL), Apple Pay on a device if available; real webhook delivery through `stripe listen`; a full and a partial refund from the Dashboard; SC-006 (the charge on the connected account equals the fee, no application fee, checked in the Dashboard).

### R17. Pay attempts are idempotent per pay-step opening
The pay step makes an `attemptId` (uuid) when it opens (ADR 0014). `POST …/payments` with the same `attemptId` returns the same PaymentIntent: our `card_payment` row's id is the attempt id, and the Stripe idempotency key is `sm-pi-<attemptId>`. A replay retrieves the PaymentIntent to return its client secret; **client secrets are never stored**. A new opening of the pay step makes a new attempt (and may leave an unused PaymentIntent at Stripe, which expires unused: harmless, and never counts as paid).

### R18. "Paid" appears only after the webhook
After `presentPaymentSheet()` resolves without error, the pay step shows "Confirming…" and refetches the child's registrations every 2 s for up to 10 s (both unmeasured; chosen to stay inside SC-001's 2 minutes). Paid → "Paid. Thank you." and **Done**. Still unpaid → "Payment sent. It will show as Paid once Stripe confirms it." and back to the child page, whose rows refetch on focus.

### R19. Where things live
- Contracts: a new `packages/contracts/src/api/fees.ts` (owns `SeasonFees`, `SeasonPayments`, `RegistrationPayment`, requests) plus changes to `registrations.ts`, `admin.ts`, `staff.ts`, `errors.ts`, `links.ts`.
- Domain: a new `packages/domain/src/fees.ts` (money formatting `formatMoney(cents)` → "$150" / "$150.50", fee-status labels and tones, the guardian status lines) plus the `orgActivity.ts` sentences.
- API: `routes/fees.ts` (guardian pay-start + admin), `routes/stripe.ts` (webhooks, return pages, fake routes), `payments/{gateway,stripe-gateway,fake-gateway,webhooks}.ts`, `db/queries/fees.ts`.
- App: `features/fees/**` and three new route files.

### R20. Cost of the PR check
`apps/mobile/package.json`, `pnpm-lock.yaml`, `app.config.ts` (the Stripe plugin), `metro.e2e-alias.js`, `+native-intent.tsx`, `packages/contracts/src/links.ts` and `apps/api/src/{app,config,deps,index}.ts` are shared-area files (F17). The PR check will select **every iPhone 15 flow**: about 3½ h, as measured in 015 (not re-measured here). Splitting the SDK install into a separate earlier PR wouldn't reduce it (that PR would also be shared). Per the owner's rule, one full PR check, then failed flows alone.

### R21. Money is integer cents end to end
`amount_cents integer` in SQL, `z.number().int()` in contracts, formatted only in `@sm/domain` `formatMoney`. The fee field accepts "150", "150.5", "150.50", "$150" and refuses more than two decimals before any arithmetic (string parsing in `parseMoneyInput`, never `parseFloat` × 100).

### R22. Apple Pay's merchant id is a build-time setting, not a secret (L9)
`apps/mobile/app.config.ts` reads `process.env.APPLE_MERCHANT_ID` (not `EXPO_PUBLIC_*`: the config file runs at build time, not in the bundle) and passes it to the Stripe plugin's `merchantIdentifier` and to `extra.appleMerchantId`. `paymentSheet.tsx` reads `Constants.expoConfig?.extra?.appleMerchantId`: when set, `StripeProvider` gets `merchantIdentifier` and `initPaymentSheet` gets `applePay: { merchantCountryCode: "US" }`; when unset (development, e2e, CI builds), the plugin gets no Apple Pay entitlement and the sheet is card-only. The real merchant id, certificate and capability are release blocker 37(c). The id isn't a secret (it ships in the app's entitlements), so `no-secrets-in-mobile.sh` doesn't list it.

### R23. Payments-page totals (M13; spec "Changed after approval" 1)
`paymentSummary` (`@sm/domain`): **Paid** = count of rows in status `paid`, total = Σ `net_paid_cents` of those rows (card payments net of refunds + a standing mark at the fee when marked); **Unpaid** = count of rows in status `unpaid`, owed = count × the current fee; **Refunded** = count of rows in status `refunded`, total = Σ `refunded_cents` of **those rows only**. A partial refund on a Paid row lowers that row's Paid amount and isn't counted under Refunded.

