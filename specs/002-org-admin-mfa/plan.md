# Implementation Plan: Org admin with MFA

**Branch**: `002-org-admin-mfa` | **Date**: 2026-11-30 | **Spec**: [spec.md](spec.md) (approved 2026-11-30)

**Plan approval**: 2026-12-01 by the orchestrator under the user's explicit delegation (2026-11-30: "use your best judgement and i trust your recommendations on any questions"). The user confirms or reverses SI-1–SI-11 and D1–D9 at their next review; ADRs 0010/0011 stay Proposed until then.

> **Changed 2026-12-01 (user, option A): recovery codes are dropped.** Everything below about recovery codes (D5, SI-2, the `mfa_recovery_code` table, `POST /v1/mfa/recovery` and `/recovery-codes`, `recovery-codes.ts`, `RecoveryCodes.tsx`, the `mfa-recovery` tests, `admin-us3-01-recovery-code.yaml`, "recovery codes share the counter") no longer applies. Lost phone = synced passkey, co-admin reset, or the operator reset for a sole admin; the org page prompts a sole admin to add a backup admin (spec FR-011). The authenticator button shows only when a passkey can't be saved (flow step 4 below, as written). See spec.md "Changed after approval" and tasks T065–T069.

**Input**: Feature specification from `specs/002-org-admin-mfa/spec.md`

**Artifacts**:
- [research.md](research.md) (R1–R15, spike S1 results, spikes S2–S4)
- [data-model.md](data-model.md) (binding DDL, functions, error codes, pgTAP world)
- [contracts/api.md](contracts/api.md) · [contracts/links.md](contracts/links.md) · [contracts/push.md](contracts/push.md)
- [quickstart.md](quickstart.md) (run, operator commands, manual checks)
- ADRs [0010](../../docs/adr/0010-scopes-and-admin-memberships.md) (scopes, memberships, authz; extends 0002) and [0011](../../docs/adr/0011-admin-mfa.md) (admin MFA; extends 0004), status Proposed

## Summary

The operator (founders, from a CLI) creates a league, an organization under it, and a first-admin invite link. The invitee signs in on the phone as in 001, accepts, and must set up a **second sign-in step** before any admin screen opens: a passkey (Face ID / fingerprint) by default, an authenticator app as fallback, plus 10 recovery codes. Admins invite, confirm, remove and reset each other; everything is audited and every other admin is notified. A lost phone is recovered on a phone with a recovery code or a co-admin reset; the operator is the last resort.

How:
- **Data**: typed `app.league` / `app.organization`, admin roles in `app.membership`, admin invites mirroring 001's guardian invites, our MFA records (`app.mfa_factor`, recovery-code hashes, per-session checks, failures). No secret factor material stored by us.
- **MFA**: Supabase Auth (gotrue) native factors, **WebAuthn** and **TOTP**, verified by gotrue (spike S1 proved both locally), always called **through our API**, which enforces the per-admin lockout, writes audit and notices, and records the check.
- **Authorization**: every admin read (RLS) and write (commands) requires an active membership **and** `authz.mfa_fresh()`, a database check of this session's passed check within 7 days with a still-trusted factor. Resets cut access at once. The JWT's `aal` isn't trusted for authorization.
- **Operator**: `ops.*` SQL functions callable only by a dedicated login role `sm_operator`, driven by `pnpm --filter @sm/api operator …`.
- **Phone**: a new Admin tab (admins only) behind an in-place MFA gate; native passkeys via `react-native-passkey`; the e2e build swaps in a software authenticator behind the same interface, so Maestro drives the full server-verified path.

## Technical Context

**Language/Version**: unchanged from 001 (TypeScript ~6.0.3, Node 22.23.5, SQL/PL/pgSQL on Postgres 17.12).

**Primary Dependencies** (new; npm `latest` measured 2026-11-30):

| Area | Packages |
|---|---|
| Mobile | `react-native-passkey ~3.6.2` (native passkeys; spike S2 confirms the RN 0.88 build, else `react-native-passkeys 0.4.2`) |
| Shared (new package `@sm/test-authenticator`) | `@noble/curves ^2.4.0`, `@noble/hashes ^2.4.0` (pure JS ES256 + SHA for the software authenticator and TOTP; Hermes and Node) |
| API | none new (gotrue REST via `fetch`; Admin API via the existing `@supabase/supabase-js`) |
| Config | `supabase/config.jsonc`: `auth.mfa.totp` and `auth.mfa.web_authn` enabled, `auth.webauthn` RP settings (already applied by the coordinator for S1) |

**Storage**: Supabase Postgres; 9 new tables (`app`: league, organization, membership, admin_invite, admin_invite_contact, mfa_factor, mfa_recovery_code, mfa_check, mfa_failure), 1 new view, new schema `ops` (functions only). gotrue keeps passkey public keys and TOTP secrets in `auth.mfa_factors`. Phone: SecureStore adds `pendingInvite.kind`, `adminPushPromptAnswered:<adultId>`, `pushAdminConsentAdult`, and (e2e only) `e2eSoftPasskey`.

**Testing**: as 001 (pgTAP, Vitest unit + integration against local gotrue, jest-expo + RNTL, Maestro). New: the software authenticator package is used by API integration tests and the e2e harness to pass real gotrue WebAuthn verification.

**Target Platform**: unchanged (iOS 16.4+, Android 7+ for the app; passkeys need iOS 15+ / Android 9 (API 28)+; Android 7–8 admins use the authenticator fallback).

**Project Type**: mobile app + API + database, monorepo (unchanged).

**Performance Goals**: SC-001 (< 4 min first admin to org page), SC-002 (< 1 / < 2 / < 1 min), SC-003 (< 5 min recovery). Measured by stopwatch in the recorded pass. **Nothing measured yet**; no number from 001 is reused. Authz now adds one indexed lookup into `app.membership`, `app.mfa_check`, `auth.mfa_factors` and `auth.mfa_amr_claims` per admin statement; its cost is unmeasured (pilot scale: a handful of orgs). The 04 §4 item 3 RLS benchmark stays open (risk R6).

**Constraints**: as 001, plus: no secret MFA material in our DB, logs or audit; admin screens online-only; the real OS passkey sheet can't be tested until the domain and Apple Developer Program exist.

**Scale/Scope**: about 13 new phone screens/states (6 gate states, 7 routes), 22 new API routes, 9 tables, 15 notice kinds, 21 audit actions, 12 operator commands.

## Constitution Check

*GATE: checked before Phase 0 and re-checked after Phase 1 (below). Result: **PASS**, no violations.*

| Principle / constraint | How this plan complies | Check evidence |
|---|---|---|
| **I. Tenant isolation** | RLS on all 9 new tables (secret ones with no policy). Org-data policies call `authz.my_admin_org_ids_mfa()`. Writes only through `app.*` commands (and `ops.*` for the operator), which call the same `authz` functions. **No cross-org access**: league membership gives nothing (research R1); no grants needed yet. Admin-only routes go through the API. | pgTAP `010` (RLS on 22 tables, no DML grants, matrix covers every table), `030`/`031` persona matrix and named checks over **3 orgs in 2 leagues** (two sharing a league) plus an admin-and-guardian persona (SC-004); API `org-isolation.test.ts`. |
| **II. Data minimization, sensitivity split** | Every new field has a purpose and tier (data-model §3). Invitee contact split into `admin_invite_contact`; recovery codes hashed, no grant; no passkey or TOTP secrets stored by us (gotrue holds them). Sign-in email shown only at confirmation (FR-016/FR-024). Founders' identities not recorded (actor "Sports app team"). Logs: MFA bodies, codes, tokens, factor ids never logged. | `010` column checks; `031` admin-only persona reads zero family rows; `041` no secrets in audit; `log-redaction.test.ts`. |
| **III. Two-tier documents** | N/A: no documents. | none |
| **IV. Append-only audit** | One `audit.entry` per event (data-model §3.11, 21 actions incl. league/org creation), written by the command in the same transaction; coverage trigger extended to the 7 audited new tables; actor `operator` for CLI actions. Role changes (membership add/remove/leave/restore) and MFA changes audited; checks passed are not (not a change). | `041_audit_002.sql` (exactly one entry per command; no secrets), `sc006-admin-events.test.ts`. |
| **V. Guardians** | Unchanged. Being an org admin grants nothing on children, guardians or households (FR-005); admin review of guardians is slice 006. | `031`: admin-only persona sees no family rows; dana (guardian + admin) sees exactly her 001 rows plus O2. |
| **VI. Safe adult-to-minor communication** | No minor accounts; no messaging channels added. Notices are platform notices to adults. | none new |
| **VII. Consent is data** | New operational purpose `admin_notices` with its own wording version and pre-prompt; dispatch checks consent for the notice's own purpose; opt-out per purpose in Account. | `061_admin_consent.sql`; `admin-consent.test.ts` (admin notice with only guardian consent → `skipped_no_consent`, and the reverse). |
| **VIII. No card data or funds** | N/A. | security review |
| **IX. No child data to third parties** | New outbound flows: **none to new third parties**. gotrue is Supabase (ADR 0001): it now also holds passkey public keys and TOTP secrets for admins (no child data). Push payload unchanged (ADR 0008). Apple/Google password managers hold the passkey on the user's own device and account (user-chosen; no data from us beyond the RP ID and the user's sign-in email as the passkey's user name, research R9). | security review; `push-message.test.ts` admin case. |
| **X. League rules versioned** | N/A: leagues have only a name in this slice. | none |
| **XI. Accessibility** | Every new screen uses 001 primitives and tokens; `expectAccessible()` in light and dark at phone and iPad widths; focus contract per spec table; Maestro `a11y-02-admin-tour` in dark and largest text; the manual VoiceOver/TalkBack pass stays release blocker 2 (deferred by the user). | screen tests; `a11y-02-admin-tour.yaml`. |
| **XII. Background checks** | N/A. | none |
| **XIII. Mobile-first** | Every org-admin capability is a phone flow (setup, check, recovery, invite, confirm, remove, reset, leave, activity). **Exception** named in the spec (FR-003): operator commands have no phone screens (the operator is the founders). | Maestro `admin-*` flows on iPhone 15 and SE. |
| Secrets | Server-only: `SUPABASE_SECRET_KEY` (Admin API: delete user, list/delete factors), `sm_operator` password (CLI only). App gets only public values (publishable key, RP ID through config). TOTP secret and recovery codes exist only in one response each and on the user's screen. | `no-secrets-in-mobile.sh`; logging test. |
| **Admin authentication (MFA)** | **This slice implements it**: MFA on the phone only (passkey or authenticator app on the same phone), recovery on a phone (recovery code or co-admin reset), operator as last resort; refused by the database, not only by the app. | `032_mfa_gate.sql` (SC-005), `sc005-admin-gate.test.ts`, Maestro US1/US3 flows. |
| Offline sideline work | N/A (admin screens online-only, spec). | offline banner test reused |
| Law follows the user | No SMS (codes are never texted, FR-009); TCPA not touched. | none |
| Outbound requests | API → gotrue (same Supabase project) with the user's own token and the publishable key; no new providers; no personal data in headers or URLs (factor ids only in paths). | security review |

**Post-design re-check (after Phase 1)**: **PASS** with the two deviations in Complexity Tracking.

## Spec issues (the plan uses the stated default; the orchestrator raises them with the user)

| # | Issue | Plan default | Alternative |
|---|---|---|---|
| SI-1 | **Authenticator fallback on Android may need an app.** FR-009 says setup "MUST NOT require installing another app". iOS 17+/18's built-in password manager accepts `otpauth://` links; Google Password Manager has no TOTP. | The fallback is offered only when a passkey can't be saved (as FR-009 says). On a phone with no built-in TOTP store, the screen says an authenticator app is needed. Record it as a known limit. | Offer no fallback on such phones (operator or co-admin only). |
| SI-2 | **Recovery codes can be lost before "I've saved them"** (app killed, phone dies): FR-011 says they're never shown again. | Codes are generated at enrolment; if the gate sees a factor whose codes weren't confirmed on this phone (local flag), it offers "Get new recovery codes" (needs the check; `POST /v1/mfa/recovery-codes` replaces the set; audited, no notice). The old set is never shown again. | Accept the loss (co-admin reset remains). |
| SI-3 | **Clock skew** "one 30-second step either side" is gotrue's TOTP window, not ours. | Assert whatever gotrue does (spike S3); if it's narrower, record it in the spec. | Verify TOTP ourselves (research R4 fallback). |
| SI-4 | **Lockout notices can be used to annoy co-admins** (someone with the admin's email session triggering lockouts). | Accept: at most one lockout notice per 15 minutes per admin. | Notify co-admins only from the second lockout in a day. |
| SI-5 | **Operator invites to an org that already has admins**: FR-003 / FR-004 speak of "first admin" and "an org that has none". | `ops.create_admin_invite` refuses when the org has an active admin (admins invite co-admins; the operator restores or resets instead). | Allow with a flag; it would skip the co-admin confirmation. |
| SI-6 | **Org names in notices without an MFA check**: an admin's own notices (Activity tab, no MFA per US1-8) carry the org name snapshot. | Allowed: they're the admin's own notices (as 001 notices name the child); push stays content-free. | Generic text ("an organization you help run") until the check. |
| SI-7 | **Wrong-try counting for passkeys**: FR-008 says "wrong MFA and recovery codes". | A rejected passkey response (server-side) counts; a cancelled OS sheet never reaches the server and doesn't. | Count only codes. |
| SI-8 | **Admin list content**: the spec lists names and "pending" invites. | Also show "Second sign-in step not set up yet" for admins without a factor (helps a co-admin nudge or reset). | Names only. |
| SI-9 | **Leaving needs the MFA check** (FR-006 "every admin action"). An admin who can't pass the check can't leave until recovered. | Require it. | Allow leave without MFA (it only reduces access). |
| SI-10 | **Navigation contract has no rows** for "authenticator setup" and "admin notifications pre-prompt". | Authenticator setup: focus on the heading; Back returns to MFA setup; nothing saved. Pre-prompt: focus on the heading; no Back ("Not now" instead), as 001's pre-prompt. | The designer specifies them. |
| SI-11 | **US1-1 says the accept screen names "the organization and its league and nothing more"**, while FR-015 also requires the inviter and "that the role needs MFA". | Show org, league, inviter ("Sports app team" for the operator) and one sentence that the role needs a second sign-in step. | Org and league only. |

## Decisions taken for the user (asleep; delegated 2026-11-30)

Each is recorded with alternatives in research.md; the user can reverse any at plan review.

| # | Decision | Default taken | What it gives up |
|---|---|---|---|
| D1 | Scope structure | Typed tables, org-level memberships, no closure table; league roles get their own table in 005 (R1; ADR 0010 supersedes ADR 0002's "scopes + closure" bullet) | a generic any-level role query |
| D2 | Operator mechanism | `ops` schema + `sm_operator` login role + CLI in `apps/api` (R3) | hosted needs a founder-held DB credential |
| D3 | MFA provider | gotrue native WebAuthn + TOTP, proxied by our API (R4); own verifier as fallback | per-adult lockout can be bypassed against gotrue directly for TOTP (risk R3) |
| D4 | Freshness source | DB: our per-session check + gotrue's `mfa_amr_claims` + trusted factor (R5) | depends on two gotrue internal tables (guarded by pgTAP) |
| D5 | Recovery codes | ours, 16-char Crockford base32 (80 bits), SHA-256 (R6) | codes are longer than the usual 8–10 characters |
| D6 | Passkey library | `react-native-passkey ~3.6.2` (R9) | a native dependency to keep in step with RN |
| D7 | RP ID | `LINKS_HOST` (placeholder now) (R11) | must pick the real domain before real admins enrol |
| D8 | e2e passkeys | software authenticator package swapped in by Metro for the e2e variant (R10) | the real OS sheet is a manual check |
| D9 | Mobile gate | in-place `AdminGate` in the Admin tab layout (R14) | gate screens aren't deep-linkable (they don't need to be) |

## Architecture

### Components and data flow (additions to 001's diagram)

```
Phone (apps/mobile)
  ├─ Admin tab: AdminGate ─▶ GET /v1/mfa ─┬─ setup:  POST /v1/mfa/enroll ─▶ PasskeyClient.create | TOTP setup ─▶ POST /v1/mfa/verify
  │                                       ├─ check:  POST /v1/mfa/challenge ─▶ PasskeyClient.get | 6 digits ─▶ POST /v1/mfa/verify
  │                                       └─ recover: POST /v1/mfa/recovery
  │   PasskeyClient = native.ts (react-native-passkey) | software.ts (@sm/test-authenticator, e2e variant only; Metro alias)
  └─ admin screens ─▶ /v1/admin/* (RLS + commands demand membership AND authz.mfa_fresh())
apps/api
  ├─ src/mfa/gotrue-mfa.ts ── user bearer + publishable key ─▶ gotrue /auth/v1/factors[/{id}/challenge|/verify]
  ├─ src/mfa/service.ts: lock check → verify → app.mfa_record_* (as api_service, no user claims)
  ├─ src/admin/auth-admin.ts (secret key): deleteUser, listUsers, listFactors, deleteFactor
  └─ src/operator/cli.ts (separate entry, tsx) ── OPERATOR_DATABASE_URL as sm_operator ─▶ ops.*  (+ auth-admin for factor deletes)
Postgres: app (new tables, commands, mfa_* attestation functions), authz (mfa_fresh, my_admin_org_ids[_mfa], …), ops (operator), audit
gotrue: auth.mfa_factors (passkey public keys, TOTP secrets), auth.mfa_amr_claims (per-session MFA timestamps)
```

### Flow: first admin (US1)

1. Operator: `league:create`, `org:create`, `admin:invite --org … --name … --email …` → the CLI generates a 43-char token, calls `ops.create_admin_invite(…, sha256(token))`, prints `sportsmgmt://a#t=…` (or `https://{LINKS_HOST}/a#t=…`) and the expiry. The founder sends it by their own means.
2. Invitee opens the link → (lock) → sign-in / profile (001) → `/admin-invite/accept` → `POST /v1/admin-invites/lookup` shows "Sports app team invited you to help run **Chargers** (HCYFL). This role needs a second sign-in step." → Accept → `{state:'admin'}` → the app refetches `/v1/me` (Admin tab appears) and opens the Admin tab.
3. `AdminGate`: `GET /v1/mfa` → no factor → **MFA setup** ("Use Face ID" / fingerprint wording by platform) → `POST /v1/mfa/enroll {kind:'passkey'}` → `PasskeyClient.create(creationOptions)` → `POST /v1/mfa/verify {passkey:{type:'create', credential}}` → `setSession` → **recovery codes** (copy, share sheet; "I've saved them" required) → **admin notifications pre-prompt** (once) → org page.
4. If `isSupported()` is false or `create` fails (not a cancel): "Use an authenticator app instead" → `POST /v1/mfa/enroll {kind:'totp'}` → **authenticator setup** ("Add to authenticator" opens the `otpauth://` link with `Linking.openURL`; "Copy setup key") → 6-digit field → `POST /v1/mfa/verify {code}` → codes → same.

### Flow: MFA check (US1-6, FR-007)

New sign-in session, or 7 days since the last check: `GET /v1/mfa` → `check.fresh = false` → **MFA check**: passkey → `POST /v1/mfa/challenge` → `PasskeyClient.get(requestOptions)` (prompt starts at once; "Confirm it's you for Admin") → `POST /v1/mfa/verify {passkey:{type:'request', credential}}`; TOTP → 6 digits (one-time-code autofill) → `verify {code}`. Wrong: "That didn't work. Try again." with tries left unspecified; `429 mfa_locked` → "Too many tries. Wait a few minutes." "I can't use this" → **can't use** screen.

### Flow: recovery (US3)

- Recovery code: "can't use" screen → enter code → `POST /v1/mfa/recovery` → `{state:'factor_removed'}` → gate shows setup (new factor, new codes). Co-admins and the adult are notified (`admin_mfa_reset`, method `recovery_code`).
- Co-admin reset: an MFA-checked admin → org page → admin row → Admin detail → "Reset second sign-in step" → confirm dialog ("They'll set up a new one next time they open Admin. This doesn't give you access to their account.") → `POST …/reset-mfa` → the target's next Admin visit shows setup.
- Operator: `mfa:reset --adult <id> --identity-checked`.
- Sign out everywhere (US3-4) is 001's, unchanged; it also ends every `app.mfa_check` (sessions gone → clause 1 fails).

### Flow: co-admins (US2)

Invite (share sheet + in-app "Copy link" for e2e, as 001) → invitee accepts (`awaiting_confirmation`, "Waiting for an admin to confirm") → every admin gets `admin_acceptance_awaiting_confirmation` + push → any admin: notice → (lock) → MFA check → **Confirm admin acceptance** ("<First Last> (<email>) accepted your invite for <invitee name>, sent to <contact>") → Confirm / Reject. Revoke / Share again on the invite row (action sheet). Remove and Leave on Admin detail with confirmation; leave or remove that would leave no admin → `409 last_admin` → "An organization needs at least one admin. Ask the Sports app team for help."

### Authorization (data-model §4–§6 are binding)

- Reads are plain SELECTs under RLS. Org-data policies need `authz.my_admin_org_ids_mfa()`; the API adds no filtering of its own, except choosing 404 (`not authz.is_org_admin(org)`) vs 403 `mfa_required` (`not authz.mfa_fresh()`) before running the query, so an admin without a check gets a clear 403 rather than an empty page.
- Writes are `select app.<command>(…)` as the user; MFA attestation is `select app.mfa_*(…)` as `api_service`.
- Removal takes effect on the next statement (nothing cached).

### Audit, notices, activity

As data-model §3.11. Org activity rendering lives in `packages/domain/src/orgActivity.ts` (`orgActivitySentence(item, { orgName })`, pure, unit-tested; never renders contact values). Notice sentences for the new kinds go in `apps/mobile/src/features/notices/noticeText.ts`, e.g. `admin_removed` subject: "<actor> removed you as an admin of <orgName>."; `admin_mfa_reset` subject with method `co_admin`: "<actor> reset your second sign-in step for Admin. You'll set up a new one next time you open Admin."

### Navigation and focus

The spec's table is binding (plus SI-10's two rows). Implementation notes:
- Tabs (`(tabs)/_layout.tsx`): `TABS` gains `{ name: 'admin', title: 'Admin', testID: 'tab-admin' }` last; `href: null` when `me.admin.orgCount === 0`. Re-press behaviour is 001's (pop to root, then scroll to top).
- Admin root: one org → render the org page as the root (focus org name heading); several → org list (focus title).
- Focus via 001's `useInitialFocus`; gate screens call it on mount. The MFA check's TOTP field gets keyboard focus (`{ keyboard: true }`).
- Discard confirmation (`usePreventRemove`) on Invite a co-admin; "Stop setting up?" on setup Cancel.
- Removed while open: 404 → invalidate `me`/`adminOrgs`, `announce("You're no longer an admin of <org>.")`, `router.navigate('/(tabs)/kids')`.

### Configuration and secrets

API env additions: `SUPABASE_PUBLISHABLE_KEY`, `WEBAUTHN_RP_ID`, `WEBAUTHN_RP_ORIGINS`, `MFA_TOTP_ISSUER` (contracts/api.md §Configuration). Operator CLI env: `OPERATOR_DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `LINKS_HOST`, `APP_SCHEME`, `LINKS_FORM`, `APP_DISPLAY_NAME`. Mobile: no new env; `app.config.ts` adds the `webcredentials:` domain and `react-native-passkey` needs no config plugin (associated domains are set by `ios.associatedDomains`). `apps/api/.env.example` lists the new names only.

## Project Structure

### Documentation (this feature)

```text
specs/002-org-admin-mfa/
├── spec.md · plan.md · research.md · data-model.md · quickstart.md
├── contracts/ api.md · links.md · push.md
├── checklists/requirements.md
├── verification/            # stage 6: timings.md, passkey-device-check.md (manual), a11y notes
└── tasks.md                 # /speckit-tasks
docs/adr/0010-scopes-and-admin-memberships.md · docs/adr/0011-admin-mfa.md
```

### Source code: files per lane (file boundaries are strict; a lane edits only its files)

**Lane DB** (migrations + pgTAP + config):
```text
supabase/migrations/20261201000014_14_enums_002.sql … 20261201000023_23_operator.sql   (data-model §8)
supabase/seed-roles.sql                      # + sm_operator password, grant sm_operator to postgres with set true
supabase/config.jsonc                        # keep the coordinator's S1 edits; nothing else
supabase/tests/database/00001_helpers.sql    # + tests.seed_orgs(), tests.enroll_mfa(), tests.pass_mfa(), tests.act_as for new personas,
                                             #   matrix_tables() + matrix rows (data-model §9)
supabase/tests/database/010_catalog_guards.sql   # pinned counts and lists (see "Pinned lists")
supabase/tests/database/021_org_invariants.sql   # last admin, limit 10, invite transitions, one active factor
supabase/tests/database/031_org_isolation.sql    # named SC-004 checks across O1/O2/O3, admin-and-guardian dana, FR-005
supabase/tests/database/032_mfa_gate.sql         # SC-005: every admin command and org table, refused for hal_nocheck, hal_stale,
                                                 #   after reset, after factor deleted in gotrue, jon (no factor)
supabase/tests/database/041_audit_002.sql        # one entry per action in data-model §3.11; no secrets; operator actor
supabase/tests/database/056_commands_admin_invites.sql
supabase/tests/database/057_commands_admins.sql  # remove, leave, reset_admin_mfa
supabase/tests/database/058_mfa_attestation.sql  # mfa_record_enrollment/check/failure, lockout at 5, recovery codes, cleanup
supabase/tests/database/059_operator.sql         # ops.* as sm_operator; not executable by authenticated/api_service/anon; last-admin removal
supabase/tests/database/061_admin_consent.sql    # notice_purpose, dispatch_claim per purpose, record_consent_for
```

**Lane CONTRACTS+PACKAGES**:
```text
packages/contracts/src/api/admin.ts          # new: AdminInviteLookupRequest/Response, AdminInviteAcceptResponse, OrgSummary, OrgsResponse,
                                             #   OrgDetail, AdminRow, AdminInviteRow, AdminDetail, OrgActivityItem, OrgActivityResponse,
                                             #   OrgAuditAction, AdminInviteCreateRequest/Response, AdminReshareResponse, AdminAcceptance,
                                             #   OrgIdParams, AdminInviteIdParams, MembershipParams
packages/contracts/src/api/mfa.ts            # new: MfaKind, MfaMethod, MfaStatus, MfaEnrollRequest/Response, MfaChallengeResponse,
                                             #   MfaVerifyRequest/Response, MfaRecoveryRequest/Response, MfaRecoveryCodesResponse,
                                             #   WebAuthn JSON schemas (loose objects: PublicKeyCredential*OptionsJSON, RegistrationResponseJSON,
                                             #   AuthenticationResponseJSON), RECOVERY_CODE_RE, normaliseRecoveryCode()
packages/contracts/src/api/{account,notices,push-registrations,index}.ts   # edits per contracts/api.md
packages/contracts/src/{errors,links}.ts     # SM016–SM021, new API codes; buildAdminInviteUrl, '/a' parsing
packages/contracts/test/*.test.ts            # schema round-trips; errors length 21; links rows
packages/domain/src/orgActivity.ts (+ test)  # plain-language org activity
packages/test-authenticator/                 # new package @sm/test-authenticator: src/{index,soft-authenticator,cbor,totp}.ts + tests
```

**Lane API**:
```text
apps/api/src/config.ts                       # new env (+ WEBAUTHN_RP_ID === LINKS_HOST check)
apps/api/src/mfa/{gotrue-mfa,verifier,service,recovery-codes}.ts
apps/api/src/admin/auth-admin.ts             # + listFactors, deleteFactor
apps/api/src/db/as-service.ts                # tx as api_service with app.request_id set
apps/api/src/db/queries/{admin,mfa}.ts · src/db/queries/{me,notices}.ts (edits)
apps/api/src/routes/{mfa,admin,admin-invites}.ts · routes/push-registrations.ts (consent edit) · app.ts (mount)
apps/api/src/middleware/rate-limit.ts        # + MFA_ENROLL_RULES
apps/api/src/db/errors.ts                    # messages for new codes
apps/api/src/links/{aasa,assetlinks}.ts · routes/links.ts ('/a')
apps/api/src/admin/maintenance.ts            # daily app.mfa_cleanup() (beside sweep.ts); index.ts starts it
apps/api/src/operator/{cli,commands,config}.ts   # + package.json script "operator": "tsx src/operator/cli.ts"
apps/api/.env.example
apps/api/test/unit/{mfa-recovery-codes,config,log-redaction,push-message,aasa}.test.ts (new/edited)
apps/api/test/integration/{mfa-enroll,mfa-verify,mfa-lockout,mfa-recovery,admin-invites,admins,org-isolation,
                           sc005-admin-gate,sc006-admin-events,admin-consent,operator-cli}.test.ts
apps/api/test/integration/_util.ts           # + admin personas via operator functions and the software authenticator
```

**Lane MOBILE**:
```text
apps/mobile/package.json                     # + react-native-passkey, @sm/test-authenticator (workspace)
apps/mobile/app.config.ts                    # webcredentials domain
apps/mobile/metro.config.js                  # alias @/mfa/passkey/impl by APP_VARIANT
apps/mobile/src/app/(tabs)/_layout.tsx       # Admin tab
apps/mobile/src/app/(tabs)/admin/{_layout,index}.tsx
apps/mobile/src/app/(tabs)/admin/[orgId]/{index,activity,invite}.tsx
apps/mobile/src/app/(tabs)/admin/[orgId]/admins/[membershipId].tsx
apps/mobile/src/app/(tabs)/admin/[orgId]/confirm/[inviteId].tsx
apps/mobile/src/app/admin-invite/accept.tsx · src/app/_layout.tsx (register the modal) · src/app/+native-intent.tsx (e2e link)
apps/mobile/src/features/admin/{AdminGate,MfaSetup,TotpSetup,RecoveryCodes,MfaCheck,CantUse,AdminNotificationsPrompt,
                               OrgPage,AdminsCard,ActivityCard,InviteRowActions,useAdminQueries}.tsx|ts
apps/mobile/src/mfa/{client.ts, passkey/{types,native,software,impl}.ts}
apps/mobile/src/auth/pendingInvite.ts · src/onboarding/captureInvite.ts (kind)
apps/mobile/src/features/notices/{noticeText,openNotice}.ts (new kinds and targets)
apps/mobile/src/push/registration.ts · src/app/(tabs)/account/index.tsx (admin consent switch)
apps/mobile/src/api/keys.ts (me, mfa, adminOrgs, org, orgActivity, adminDetail, adminAcceptance)
apps/mobile/test/screens/*.test.tsx (one per new screen/gate state) · test/fake-api/{admin,mfa}.ts · test/mfa/*.test.ts
```

**Lane E2E**:
```text
e2e/flows/admin-*.yaml, e2e/flows/a11y-02-admin-tour.yaml, e2e/flows/_lib/{mfa-passkey-setup,mfa-check,totp,operator-invite}.yaml|js
e2e/flows/TESTIDS.md                         # + Appendix B ids
e2e/runner/{plans,harness,run}.ts            # plans per flow; harness: operator + MFA helpers; MAIN regex, SE smoke, TOTP helper server
e2e/package.json                             # + @sm/test-authenticator
```

**Structure Decision**: same monorepo; one new package (`packages/test-authenticator`) because three consumers (mobile e2e variant, e2e harness, API integration tests) need the same authenticator; the operator CLI lives in `apps/api` because it reuses the API's token, link and Admin-API modules.

## Testing strategy

**Tests first** (constitution): the tests stage writes pgTAP files, API integration tests, mobile screen tests and Maestro flows from this plan, tagged `[FR-xxx]` / `[USn-m]` / `[SC-00x]`, failing for the right reason before implementation.

### pgTAP (Docker)

Files and coverage are listed under Lane DB above. Key properties:
- **SC-004** (`030` matrix + `031`): 3 orgs, 2 leagues; every persona × every relation × 4 operations; named checks: Hal (O1) sees nothing of O2/O3; Ida (O1+O3 across leagues) sees both, nothing of O2; Dana (guardian + O2 admin) sees her 001 rows and O2, nothing of O1/O3; an admin-only persona sees zero family rows (FR-005); league membership gives nothing (Hal sees nothing of O2 in the same league).
- **SC-005** (`032`): a table-driven test over every admin command in data-model §6.2 and every org-data relation, for each of: `hal_nocheck`, `hal_stale` (7 days + 1 min), `hal` after `ops.reset_mfa`, `hal` after his `auth.mfa_factors` row is deleted (gotrue-side removal), `hal` whose amr claim is older than his factor, `jon` (no factor). Every command raises SM016 (SM001 for non-admins); every relation returns zero org rows. Boundary: `passed_at = now() - 7 days + 1 s` is fresh.
- `010` catalog guards: `ops` reachable only by `sm_operator`; `sm_operator` has no usage on `app/authz/audit`; `api_service` is not a member of `sm_operator`; `app.mfa_*` attestation functions not executable by `authenticated`; GUARD `has_column` on `auth.mfa_factors(id,user_id,factor_type,status,created_at)` and `auth.mfa_amr_claims(session_id,authentication_method,updated_at)`; owner `select` privilege on both.

### API (Vitest)

- **Unit**: recovery-code generation and normalisation; config (`WEBAUTHN_RP_ID` must equal `LINKS_HOST`; production requires `https` origins); AASA/assetlinks shapes; log redaction for every new route; push message for an admin notice.
- **Integration** (real local gotrue, `PUSH_SENDER=fake`, software authenticator from `@sm/test-authenticator`):
  - `mfa-enroll` (passkey and TOTP enrol through the API, 10 codes returned once, stale-factor cleanup, `409 mfa_already_enrolled`, `403 not_admin`);
  - `mfa-verify` (check in a new session; 7-day expiry by back-dating `app.mfa_check` and `auth.mfa_amr_claims` as owner; TOTP previous-step code per S3);
  - `mfa-lockout` (5 wrong → `429 mfa_locked` with `Retry-After`; co-admins notified once; recovery codes share the counter);
  - `mfa-recovery` (code works once; factor deleted in gotrue; old passkey no longer passes; codes of a removed factor fail);
  - `admin-invites`, `admins` (all US2 rows, last admin, limit 10, reshare/revoke);
  - `org-isolation` (SC-004 via HTTP: 404 for other orgs' ids on every admin route);
  - `sc005-admin-gate` (every admin route × {no factor, no check, stale, reset} → `403 mfa_required`; non-admin → `404`);
  - `sc006-admin-events` (table-driven: each FR-019 event → exactly one audit entry and exactly the expected notices and fake pushes);
  - `admin-consent` (purpose-correct dispatch);
  - `operator-cli` (runs the CLI's command functions in-process against the stack: create league/org/invite prints a working link; reset deletes the gotrue factor; refused invite when the org has admins).

### Mobile (jest-expo + RNTL)

Each gate state and route rendered with the fake API, light and dark, phone and iPad widths, `expectAccessible()`, initial-focus assertions; `AdminGate` state machine unit test (no factor / not fresh / fresh / locked / codes unconfirmed); `mfa/client.ts` (pauses refresh, sets session); Metro alias test (e2e → software, else native); Admin tab hidden for `orgCount = 0`; notices for every new kind render a sentence without "undefined"; 404 → "no longer an admin" + Kids.

### Maestro e2e (e2e build, software authenticator)

| Flow | Covers |
|---|---|
| `admin-us1-01-first-admin-passkey.yaml` | US1-1, US1-2, US1-4, US1-5, US1-7, FR-015 |
| `admin-us1-02-totp-fallback.yaml` | US1-4b (runner opens `sportsmgmt://e2e/passkey?mode=unsupported`; TOTP via helper) |
| `admin-us1-03-mfa-check.yaml` | US1-6, FR-007 (sign out / in → check) |
| `admin-us1-04-guardian-unaffected.yaml` | US1-8, US1-9 |
| `admin-us1-05-gate-before-admin.yaml` | US1-3 (setup shown; Cancel → previous tab; nothing shown) |
| `admin-us2-01-invite-coadmin.yaml` | US2-1 |
| `admin-us2-02-accept-confirm.yaml` | US2-2 (harness accepts as B; A confirms from Activity → MFA check → confirm) |
| `admin-us2-03-revoke-reshare.yaml` | US2-3 |
| `admin-us2-04-invalid-link.yaml` | US2-4 |
| `admin-us2-05-remove.yaml` | US2-5 |
| `admin-us2-06-leave.yaml` | US2-6 |
| `admin-us2-07-last-admin.yaml` | US2-7 |
| `admin-us3-01-recovery-code.yaml` | US3-1, US3-2 (`mode=forget` = new phone) |
| `admin-us3-02-coadmin-reset.yaml` | US3-3 |
| `admin-us3-03-lockout.yaml` | US3-5 (TOTP wrong ×5) |
| `admin-nav-01-notice-to-confirm.yaml` | navigation: push/notice → lock → MFA check → confirm; Back |
| `admin-nav-02-removed-while-open.yaml` | navigation: removed elsewhere → message → Kids, tab gone |
| `admin-edge-limit.yaml`, `admin-edge-already-admin.yaml` | edge cases |
| `a11y-02-admin-tour.yaml` | FR-026 (dark, largest text passes) |

US2-8 and US3-4 are API/DB-level (`sc005-admin-gate`, 001's `edge-signout-everywhere`). Real-OS passkey: manual check S4 (`verification/passkey-device-check.md`), release blocker.

### Acceptance scenario → test location (summary)

| Scenario | pgTAP | API integration | Mobile unit | Maestro |
|---|---|---|---|---|
| US1-1/2 accept first-admin invite | 056 | admin-invites | accept screen | admin-us1-01 |
| US1-3 no MFA → refused | 032 | sc005-admin-gate | AdminGate | admin-us1-05 |
| US1-4/4b/5 setup, fallback, codes | 058 | mfa-enroll | MfaSetup, TotpSetup, RecoveryCodes | admin-us1-01/02 |
| US1-6/7 check, org page | 032, 058 | mfa-verify | MfaCheck, OrgPage | admin-us1-03 |
| US1-8/9 guardian unaffected, no tab | 031 | me | tabs | admin-us1-04 |
| US2-1..7 | 021, 056, 057 | admin-invites, admins | invite, confirm, detail | admin-us2-01..07 |
| US2-8 by any means | 031, 032 | org-isolation, sc005-admin-gate | none | none |
| US3-1/2 recovery code | 058 | mfa-recovery | CantUse | admin-us3-01 |
| US3-3 co-admin reset | 057 | admins | admin detail | admin-us3-02 |
| US3-4 sign out everywhere | 032 (session gone) | 001 tests | none | 001 edge flow |
| US3-5 lockout | 058 | mfa-lockout | MfaCheck locked | admin-us3-03 |
| SC-004 / SC-005 / SC-006 / SC-007 | 030+031 / 032 / 041 | org-isolation / sc005 / sc006 | screen a11y | a11y-02 |

## Pinned lists the new names will hit (each owned by one lane)

| Pinned list | File | Lane | Change |
|---|---|---|---|
| tables in `app` (11) and their RLS count (13 total) | `010_catalog_guards.sql` `tables_are`, `'13'` ×3, `'0/13'` ×2 | DB | 20 in `app`, 22 total |
| relation counts for privilege checks (14) | `010` `'0 of 168'`, `'0 of 84'`, `'0 of 14'` | DB | 24 relations → `'0 of 288'`, `'0 of 144'`, `'0 of 24'` |
| views count | `010` `'0 of 1'` | DB | `'0 of 2'` |
| `notice_kind`, `notice_audience`, `consent_purpose` labels | `010` `enum_has_labels` | DB | add values (data-model §2); new enums get their own checks |
| authz function count and list (7) | `010` `'0/7'` ×2, name list | DB | 15 |
| command function name lists (21 / 30) | `010` | DB | add §6.2 names; `app.mfa_*` in an api_service-only list |
| api_service privilege string | `010` | DB | unchanged (no table grants); assert it stays |
| persona × table matrix | `00001_helpers.sql` `matrix_tables()`, arrays; `030` plan count | DB | data-model §9 |
| audit actions check | migration 06's constraint (replaced in 17) | DB | 001 list + §3.11 |
| `SM_CODES` length 15, `API_ERROR_CODES` | `packages/contracts/test/errors.test.ts` | CONTRACTS | 21; new codes |
| `NOTICE_KINDS`, `NoticeParams`, `NoticeTarget` | `packages/contracts/src/api/notices.ts`, `test/api.test.ts` | CONTRACTS | per contracts/api.md |
| `RecordConsentRequest` purpose literal | `push-registrations.ts`, `test/api.test.ts` | CONTRACTS | discriminated union |
| `noticeSentence` switch (exhaustive) | `apps/mobile/src/features/notices/noticeText.ts`; `test/screens/notice-detail.test.tsx`; `test/fake-api/notices.ts` | MOBILE | new kinds and targets |
| `TABS` | `apps/mobile/src/app/(tabs)/_layout.tsx` | MOBILE | Admin tab |
| first-launch keychain clear list | `apps/mobile/src/auth/secure-storage.ts` (`SECURE_KEYS`) | MOBILE | + new keys |
| API route mounts | `apps/api/src/app.ts` | API | mfa, admin, admin-invites |
| SC-005 event table (001) | `apps/api/test/integration/sc005-events.test.ts` | API | unchanged; 002 events in `sc006-admin-events.test.ts` |
| dispatcher consent literal | `app.dispatch_claim` (migration 10) | DB | replaced in 22 |
| `MAIN` regex, `SE_SMOKE` | `e2e/runner/run.ts` | E2E | `MAIN = /^(us\d|edge|nav|admin-)/`; SE smoke + `admin-us1-01`, `admin-us2-02`, `admin-us3-01` |
| `PLANS` (throws on a missing flow) | `e2e/runner/plans.ts` | E2E | one entry per new flow |
| test ids | `e2e/flows/TESTIDS.md` | E2E (MOBILE uses them) | Appendix B |

## Lanes and sequencing

Each item is sized for one implementer agent. `→` is a hard dependency. Lanes never edit another lane's files; shared names come from this plan, data-model.md and contracts/*.md verbatim.

**Phase 0 (now, parallel, ~1 h)**
- **S2** (mobile/e2e, ½ day timebox): research.md §Remaining spikes S2.
- **S3** (DB, first hour): §S3.
- **C1 CONTRACTS** (`packages/contracts`, `packages/domain/orgActivity.ts`, `packages/test-authenticator`): all schemas and names in contracts/api.md, links.md; the authenticator from Appendix A ported to `@noble/curves` v2 (sign SHA-256(authenticatorData ‖ SHA-256(clientDataJSON)) with P-256 and emit a **DER** signature; noble v2's exact option names are checked in the package test, which verifies the output with `node:crypto.verify` the way gotrue will), CBOR encoder, `totpCode`. **Every other lane imports these; C1 lands first** (it's small).

**Phase 1 (parallel after C1; DB doesn't need C1)**
- **T-DB-1** migrations 14–20 + `00001_helpers` world + `010`, `021`, `030`, `031`. → S3
- **T-DB-2** migrations 21–23 + `032`, `041`, `056`–`059`, `061`. → T-DB-1 (same lane, sequential)
- **T-API-1** config, `gotrue-mfa`, `verifier`, `service`, recovery codes, `auth-admin` additions, `as-service`, routes `mfa`, unit tests. → C1
- **T-API-2** routes `admin`, `admin-invites`, queries, consent edit, links/AASA, maintenance; unit tests. → C1
- **T-API-3** operator CLI. → C1
- **T-MOB-1** passkey client (`native`, `software`, Metro alias), `mfa/client.ts`, `AdminGate` + gate screens, tests. → C1, S2(a)
- **T-MOB-2** Admin tab, org page, activity, invite, admin detail, confirm, accept-admin-invite, pendingInvite kind, notices text/targets, Account switch, tests. → C1
- **T-E2E-1** flows written (tests-first), runner `plans.ts`/`harness.ts`/`run.ts` changes, TOTP helper, `TESTIDS.md`. → C1, S2(b)

**Phase 2**
- **T-API-4** integration tests green. → T-DB-2, T-API-1..3
- **T-E2E-2** flows green on the e2e build. → T-API-4, T-MOB-1, T-MOB-2, T-E2E-1
- **T-DOC** release blockers, CLAUDE.md (operator command), ADR 0010/0011 to Accepted after the user approves. → T-E2E-2

**Parallel groups**: {S2, S3, C1} → {T-DB-1→T-DB-2, T-API-1, T-API-2, T-API-3, T-MOB-1, T-MOB-2, T-E2E-1} → {T-API-4} → {T-E2E-2} → {T-DOC}.

**Strictly sequential**: C1 → all TS lanes; T-DB-1 → T-DB-2 → T-API-4 → T-E2E-2.

**Shared local DB**: only one lane at a time may run `supabase db reset` / pgTAP / integration tests / e2e on the shared stack (another session's full verify also resets it). Lanes without Docker work run `scripts/verify --quick`; DB and integration runs are serialised by the orchestrator (or each lane uses the CLI's `experimental.stack` per-worktree mode, untried in 001).

## Risks

| # | Risk | Likelihood / impact | Mitigation |
|---|---|---|---|
| R1 | `react-native-passkey` 3.6.x doesn't build on RN 0.88/Expo 58 | Medium / medium | Spike S2(a); fallback `react-native-passkeys`; the `PasskeyClient` interface isolates it. |
| R2 | The native libraries' JSON differs from what gotrue accepts (base64url vs base64, missing fields) | Medium / high, only detectable on a device | `native.ts` is the single adapter; S4 manual check; release blocker. |
| R3 | Direct gotrue verify bypasses the per-admin lockout for TOTP (research R4) | Low / medium | Needs the victim's email session first; passkeys unaffected; our freshness still requires an API-recorded check. Later: gotrue MFA verification hook (hosted plan tier **UNVERIFIED**) or our own TOTP verifier. |
| R4 | authz depends on gotrue internals `auth.mfa_factors` / `auth.mfa_amr_claims` | Low / high | pgTAP GUARD `has_column` + privilege tests; CLI upgrades are lockfile changes and re-run them. |
| R5 | Deleting a gotrue factor fails after our reset committed | Low / low | Our factor is already untrusted; stale cleanup at next enrolment (research R7). |
| R6 | RLS cost of `mfa_fresh()` per statement | Low / low at pilot scale | One indexed lookup per table; the deferred 04 §4 item 3 benchmark (now relevant) stays open, noted as follow-up. |
| R7 | Maestro can't fetch a TOTP code in time | Medium / medium | runScript helper; fallback env per segment (research R10). |
| R8 | Four tabs at the SE's largest text size | Medium / low | S2(c); 001's shrink-to-fit labels. |
| R9 | The RP ID is a placeholder; real passkeys need the real domain | Certain / high before release | Release blocker; changing it later orphans passkeys (research R11). |
| R10 | Operator credentials on founders' machines (hosted) | Medium / high | Release blocker: decide how the hosted `sm_operator` credential is stored and rotated (e.g. password manager, IP allowlist). |
| R11 | Shared local DB contention between parallel lanes and another session's verify | High / medium (lost time) | Serialise DB runs (above). |

## Release blockers this slice adds (wrap-up writes them into `docs/release-blockers.md`)

1. Real-device passkey check (S4) on iPhone and Android with a real domain serving AASA `webcredentials` and assetlinks `get_login_creds`; Android `apk-key-hash` origin in `rp_origins`. Needs blockers 1 and 3 (domain, Apple Developer Program).
2. Choose the real RP ID (= links domain) before the first real admin enrols.
3. Hosted Supabase: enable WebAuthn and TOTP MFA and set `webauthn` RP settings in the dashboard (WebAuthn MFA availability on the hosted plan **UNVERIFIED**).
4. Hosted operator access: `sm_operator` password storage and rotation; who may run the CLI.
5. Admin push wording `push.admin_notices.v1` approved as product copy.

## Appendix A: software authenticator (from spike S1; basis for `@sm/test-authenticator`)

Spike S1's Node implementation, copied verbatim for the algorithm. The package re-implements it with `@noble/curves/p256` and `@noble/hashes/sha256` (Hermes has no `node:crypto`); keys are a P-256 private scalar stored by the caller's `store` (SecureStore in the app, memory in tests).

```js
// --- minimal CBOR encoder (maps with text/int keys, bytes, text, ints) ---
function cborHead(major, n) {
  if (n < 24) return Buffer.from([(major << 5) | n]);
  if (n < 256) return Buffer.from([(major << 5) | 24, n]);
  if (n < 65536) { const b = Buffer.alloc(3); b[0] = (major << 5) | 25; b.writeUInt16BE(n, 1); return b; }
  const b = Buffer.alloc(5); b[0] = (major << 5) | 26; b.writeUInt32BE(n, 1); return b;
}
function cbor(v) {
  if (Buffer.isBuffer(v) || v instanceof Uint8Array) return Buffer.concat([cborHead(2, v.length), Buffer.from(v)]);
  if (typeof v === "string") { const s = Buffer.from(v); return Buffer.concat([cborHead(3, s.length), s]); }
  if (typeof v === "number") return v >= 0 ? cborHead(0, v) : cborHead(1, -1 - v);
  if (v instanceof Map) {
    const parts = [cborHead(5, v.size)];
    for (const [k, val] of v) parts.push(cbor(k), cbor(val));
    return Buffer.concat(parts);
  }
  throw new Error("cbor: unsupported");
}

// --- software authenticator (ES256, 'none' attestation) ---
const keys = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" });
const jwk = keys.publicKey.export({ format: "jwk" });
const credId = crypto.randomBytes(32);
let signCount = 0;
const rpIdHash = () => crypto.createHash("sha256").update(RP_ID).digest();

function authData({ attested }) {
  signCount += 1;
  const flags = 0x01 | 0x04 | (attested ? 0x40 : 0); // UP | UV | AT
  const cnt = Buffer.alloc(4); cnt.writeUInt32BE(signCount);
  const parts = [rpIdHash(), Buffer.from([flags]), cnt];
  if (attested) {
    const cose = cbor(new Map([[1, 2], [3, -7], [-1, 1], [-2, fromB64u(jwk.x)], [-3, fromB64u(jwk.y)]]));
    const len = Buffer.alloc(2); len.writeUInt16BE(credId.length);
    parts.push(Buffer.alloc(16), len, credId, cose);
  }
  return Buffer.concat(parts);
}
function clientData(type, challenge) {
  return Buffer.from(JSON.stringify({ type, challenge, origin: ORIGIN, crossOrigin: false }));
}
function create(options) {
  const cd = clientData("webauthn.create", options.challenge);
  const att = cbor(new Map([["fmt", "none"], ["attStmt", new Map()], ["authData", authData({ attested: true })]]));
  return { id: b64u(credId), rawId: b64u(credId), type: "public-key",
    response: { clientDataJSON: b64u(cd), attestationObject: b64u(att), transports: ["internal"] },
    clientExtensionResults: {}, authenticatorAttachment: "platform" };
}
function get(options) {
  const cd = clientData("webauthn.get", options.challenge);
  const ad = authData({ attested: false });
  const sig = crypto.sign("sha256", Buffer.concat([ad, crypto.createHash("sha256").update(cd).digest()]), keys.privateKey);
  return { id: b64u(credId), rawId: b64u(credId), type: "public-key",
    response: { clientDataJSON: b64u(cd), authenticatorData: b64u(ad), signature: b64u(sig), userHandle: null },
    clientExtensionResults: {}, authenticatorAttachment: "platform" };
}

// --- TOTP ---
function totp(secretB32, t = Date.now()) {
  const alph = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"; let bits = "";
  for (const c of secretB32.replace(/=+$/, "").toUpperCase()) bits += alph.indexOf(c).toString(2).padStart(5, "0");
  const key = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
  const ctr = Buffer.alloc(8); ctr.writeBigUInt64BE(BigInt(Math.floor(t / 30000)));
  const h = crypto.createHmac("sha1", key).update(ctr).digest(); const o = h[19] & 15;
  return String(((h.readUInt32BE(o) & 0x7fffffff) % 1e6)).padStart(6, "0");
}
```

Notes for the port: `crypto.sign("sha256", …)` with an EC key returns a **DER** signature, which WebAuthn requires; with noble, sign the SHA-256 digest and DER-encode. `signCount` must persist with the key. `credId` (32 random bytes) persists too. `RP_ID` and `ORIGIN` come from the caller (`LINKS_HOST`, `https://{LINKS_HOST}`). The package exports:

```ts
export interface SoftAuthenticatorStore { load(): Promise<string | null>; save(v: string): Promise<void>; clear(): Promise<void>; }
export function createSoftAuthenticator(opts: { rpId: string; origin: string; store: SoftAuthenticatorStore }): {
  create(options: PublicKeyCredentialCreationOptionsJSON): Promise<RegistrationResponseJSON>;
  get(options: PublicKeyCredentialRequestOptionsJSON): Promise<AuthenticationResponseJSON>;
  forget(): Promise<void>;
};
export function totpCode(secretBase32: string, atMs?: number): string;
```

## Appendix B: test ids (shared by MOBILE and E2E; add to `e2e/flows/TESTIDS.md`)

`tab-admin` · accept: `admin-accept-sentence`, `admin-accept-button`, `admin-decline-button`, `admin-accept-waiting`, `admin-accept-invalid` · setup: `mfa-setup-heading`, `mfa-setup-passkey`, `mfa-setup-totp-link`, `mfa-setup-cancel`, `mfa-setup-stop-confirm` · TOTP: `mfa-totp-heading`, `mfa-totp-open-app`, `mfa-totp-copy-key`, `mfa-totp-code`, `mfa-totp-confirm` · codes: `recovery-codes-heading`, `recovery-codes-list`, `recovery-codes-copy`, `recovery-codes-share`, `recovery-codes-saved`, `recovery-codes-continue`, `recovery-codes-regenerate` · pre-prompt: `admin-push-allow`, `admin-push-later` · check: `mfa-check-heading`, `mfa-check-passkey`, `mfa-check-code`, `mfa-check-submit`, `mfa-check-error`, `mfa-check-cant-use`, `mfa-check-cancel` · recover: `mfa-recover-heading`, `mfa-recover-code`, `mfa-recover-submit`, `mfa-recover-ask-admin` · root/org: `admin-org-list`, `admin-org-row`, `org-name-heading`, `org-league`, `org-admins-card`, `org-admin-row`, `org-invite-row`, `org-invite-button`, `org-invite-limit`, `org-activity-card`, `org-activity-item`, `org-activity-see-all`, `org-activity-title` · invite: `admin-invite-name`, `admin-invite-kind-email`, `admin-invite-kind-phone`, `admin-invite-contact`, `admin-invite-submit`, `admin-invite-copy-link` · invite row actions: `org-invite-share-again`, `org-invite-revoke`, `org-invite-revoke-confirm` · confirm: `admin-confirm-sentence`, `admin-confirm-button`, `admin-reject-button` · detail: `admin-detail-name`, `admin-detail-second-step`, `admin-detail-reset`, `admin-detail-reset-confirm`, `admin-detail-remove`, `admin-detail-remove-confirm`, `admin-detail-leave`, `admin-detail-leave-confirm` · Account: `account-admin-notifications-switch`.

## Complexity Tracking

| Deviation | Why | Approved by |
|---|---|---|
| Principle XI: the recorded VoiceOver/TalkBack pass for 002's screens is deferred with 001's (release blocker 2); automated a11y checks and the a11y-02 Maestro tour still run | Same reason as 001's T070 | user, 2026-11-30 (001); extended by the orchestrator under delegation |
| FR-008 lockout covers checks made through our API only; a direct authenticator-code verify against gotrue is limited per IP, and gotrue accepted the same current code twice (S3 d: no replay protection) | gotrue has no per-user lockout hook in the local stack; passkeys are unaffected | release blocker (verification hook or our own TOTP verifier) |
