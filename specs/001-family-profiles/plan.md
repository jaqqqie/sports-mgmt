# Implementation Plan: Sign-in and family profiles

**Branch**: `001-family-profiles` | **Date**: 2026-11-28 | **Spec**: [spec.md](spec.md) (approved 2026-11-28)

**Input**: Feature specification from `specs/001-family-profiles/spec.md`

**Artifacts**:
- [research.md](research.md)
- [data-model.md](data-model.md)
- [contracts/api.md](contracts/api.md)
- [contracts/links.md](contracts/links.md)
- [contracts/push.md](contracts/push.md)
- [contracts/theme-tokens.md](contracts/theme-tokens.md)
- [quickstart.md](quickstart.md)
- ADRs [0001](../../docs/adr/0001-backend-shape-and-client-db-access.md)–[0009](../../docs/adr/0009-consent-records.md), all status Proposed

## Summary

Parents sign in on the phone with an email code or magic link, unlock with biometrics, keep adult and child records, and share a child equally with other guardians through invites. The managing guardian confirms each acceptance. Every change is audited, and the other guardians get an in-app notice plus a push that carries no personal data.

This is the first feature, so the plan also fixes the stack:
- **Expo SDK 58 + Expo Router** is the only client.
- A standalone **Node 22 + Hono** API is the only data path from the app. It verifies Supabase JWTs and runs each request in Postgres as `authenticated` with the caller's claims, so RLS applies.
- **Supabase** provides Postgres and Auth.
- Authorization is the **guardianship relationship table** plus `authz.*` `SECURITY DEFINER` functions, used by RLS and by the `app.*` command functions.
- Every write goes through a command function that enforces the invariants and writes exactly one audit entry, the notices and the push outbox in one transaction.
- The repo is a pnpm + Turborepo monorepo, tested with pgTAP, Vitest, jest-expo and Maestro.

## Technical Context

**Language/Version**: TypeScript ~6.0.3 everywhere (the version the Expo SDK 58 template pins; TS 7 is out but Expo and typescript-eslint are on 6.0, research R1). Node 22 LTS (≥22.13; 22.15.0 installed). SQL/PL/pgSQL on the Postgres version that Supabase CLI 3.4.0 ships (**UNVERIFIED** major; recorded at scaffold time).

**Primary Dependencies** (npm `latest` measured 2026-11-28; pin with `~`/`^` as shown):

| Area | Packages |
|---|---|
| Mobile | `expo ~58.1.0`, `expo-router ~58.0.33`, `react-native 0.88.1`, `react 19.3.0`, `expo-secure-store ~58.0.3`, `expo-local-authentication ~58.0.3`, `expo-notifications ~58.1.10`, `expo-linking ~58.0.17`, `expo-constants ~58.0.16`, `expo-dev-client ~58.0.22`, `@supabase/supabase-js ^2.119` (Auth only), `@tanstack/react-query ^5.108`, `libphonenumber-js ^1.13`, `react-native-safe-area-context ~5.11.1` |
| API | `hono ^4.13`, `@hono/node-server ^2.1`, `postgres ^3.4.9` (postgres.js; 4.0 is a month old, research R2), `jose ^6.2`, `zod ^4.6`, `pino ^10.4`, `expo-server-sdk ^8.0.0`, `@supabase/supabase-js ^2.119` (Admin API in `admin/` only) |
| Shared | `zod ^4.6` (`packages/contracts`) |
| Tooling | `pnpm 12.23.0` (corepack), `turbo ^2.11`, `@biomejs/biome ^2.6`, `eslint ^9.39` + `@typescript-eslint/parser ^8.74` + `eslint-plugin-react-hooks ^7.1`, `supabase ^3.4.0` (CLI as devDependency), `vitest ^5.1`, `jest ^30` + `jest-expo ~58.0.16` + `@testing-library/react-native ^14.1` + `test-renderer ^1.3`, `tsx ^4.23` |
| External CLIs | Maestro CLI (Homebrew), Xcode 26.6 + iOS 26.5 simulators (present), CocoaPods (present), Docker Desktop (present, daemon off), Android Studio SDK Platform 37 + an API 34 Google Play emulator image (to install) |

**Storage**:
- Supabase Postgres. Schemas `app`, `authz` and `audit` are not exposed through PostgREST ([data-model.md](data-model.md)).
- On the phone, only SecureStore holds anything: the session, `installationId`, the biometric flag, `lastActiveAt` and `pendingInvite`. No persisted query cache.

**Testing**:
- pgTAP via `supabase test db`, with Basejump helpers 0.0.6 vendored;
- Vitest for packages, API unit tests and API integration tests against the local stack;
- jest-expo + RNTL for mobile components and screens;
- ESLint RuleTester (in Vitest) for the lint rules;
- Maestro for e2e on an iPhone-sized simulator, using a local Release build.

**Target Platform**: iOS 16.4+ and Android 7+ (SDK 58 minimums [research S2]). Development and acceptance run on the iOS Simulator (iPhone SE 3rd gen for small screens, iPhone 15 for standard). The API runs on Linux/macOS Node 22.

**Project Type**: mobile app + API service + database, in a monorepo.

**Performance Goals**:
- SC-001: under 3 minutes for sign-in, profile and add child.
- SC-002: invite under 1 min, accept under 2 min, confirm from push under 30 s.

These are user-task times, measured by stopwatch in the recorded manual pass, with Maestro run times reported alongside. There are no server throughput targets for this slice, and no latency target is claimed because nothing has been measured. The RLS performance spike (04 §4 item 3) belongs to slice 002, when org-scale data exists.

**Constraints**:
- Phone-first.
- WCAG 2.1 AA.
- No personal data in logs or push.
- The mobile bundle holds only public keys.
- `--fast` verify within about 2 s per edited file (ESLint timing **UNVERIFIED**, spike S4).
- Online-only screens: no offline queue (spec edge case).

**Scale/Scope**:
- About 16 screens and 20 API routes ([contracts/api.md](contracts/api.md)).
- 13 tables (11 in `app`, 2 in `audit`).
- Pilot scale is about 500 adult users (04 §2.10). The design doesn't depend on that number.

## Constitution Check

*GATE: checked before Phase 0 and re-checked after Phase 1 design (below). Result: **PASS**, with no violations. N/A items are stated with a reason.*

| Principle / constraint | How this plan complies | Check evidence (where it's tested) |
|---|---|---|
| **I. Tenant isolation** | RLS is enabled on **every** table in `app` and `audit`, including `push_outbox` and `audit.entry_sensitive`, which have no app-role policy. Policies call `authz.*`. No cross-org access exists yet. Every write goes through the API, which calls `app.*` commands that check `authz.*`. | pgTAP `010_catalog_guards.sql` (every table has RLS; no DML grants to app roles; views are `security_invoker`); `030_isolation_matrix.sql`, a persona × table × operation matrix over 2 households including a split household (SC-004). **N/A note**: the constitution says "multi-tenant tests use at least two organizations". There are no orgs in this slice, so households and children are the isolation boundary here. Slice 002 adds orgs to the same matrix. |
| **II. Data minimization, sensitivity split** | No SSN. Every personal field has a purpose and tier ([data-model.md](data-model.md) §3). The sensitive tier is split out:<br>- DOB in `app.child_sensitive`;<br>- adult phone in `app.adult_private` (self only);<br>- invitee contact in `app.guardian_invite_contact` (managing only);<br>- sensitive audit values in `audit.entry_sensitive` (no app-role read).<br>Email is not copied out of `auth.users`. Under-18 and abandoned sign-ups are deleted. Logs use an allowlist (FR-029). | Matrix rows for the sensitive tables. API log-redaction test (contracts/api.md §Logging). **N/A note**: there is no coach role yet. The persona matrix already lists `child_sensitive` and `entry_sensitive` rows, and slice 003 adds the coach persona to them. |
| **III. Two-tier documents** | N/A: no documents in this slice. | none |
| **IV. Append-only audit** | One audit entry per event (§3.13). Append-only through revoked privileges plus mutation triggers. The deferred trigger `audit.require_entry` fails any covered change that has no audit entry. No FKs from audit. | pgTAP `040_audit.sql`: each command writes exactly one entry; UPDATE/DELETE/TRUNCATE by `anon`/`authenticated`/`service_role`/`api_service` fails with 42501, and by the owner with SM014. API integration test for SC-005. |
| **V. Guardians: soft primary, equal access** | The creator becomes managing. All active guardians have the same read and edit access (`authz.my_active_child_ids`). Only the managing guardian invites, revokes, removes, hands off and confirms (§5.2). Removal and leaving notify and audit. A removed guardian gets a notice that persists. Admin review and restore and custody restrictions are slice 004, as stated in the spec. | pgTAP `050_commands_*.sql` per role. API integration tests for US2/US3. Maestro flows. |
| **VI. Safe adult-to-minor communication** | No minor accounts: 18+ attestation is recorded, and an under-18 answer deletes the auth user. No messaging channels between users. | Maestro US1-7, API integration. |
| **VII. Consent is data** | Push is a channel, so `app.consent_event` records per adult, channel `push`, purpose `guardian_notices` (operational), installation, wording version and timestamp. The dispatcher sends only on the latest granted consent, and opting out takes effect before the next send, including for rows already queued. No marketing purpose exists. (Spec issue SI-1: the spec didn't list this entity.) | API integration: no send without consent; opt-out then a new notice gives `skipped_no_consent`. pgTAP: consent_event append-only. ADR 0009. |
| **VIII. No card data or funds** | N/A: no payments. | Security review confirms no card fields. |
| **IX. No child data to third parties** | Third parties: **Supabase** (hosting, DB, Auth: all data, as processor; ADR 0001) and **Expo push service, APNs and FCM** (device push token plus a constant title and body plus an opaque notice uuid; ADR 0008). Local email is Mailpit only. **A transactional email provider is needed before any hosted environment sends sign-in codes; it is a later ADR, see the list below.** No analytics, error-reporting SDK or AI. | `push-message.test.ts` (payload has no personal data). Security review of outbound calls. |
| **X. League rules are versioned settings** | N/A: no league rules. The "under 19" DOB bound is a platform-wide sanity check from FR-010, not a league rule. League age rules arrive as versioned settings in later slices. | none |
| **XI. Accessibility** | Theme tokens with contrast tests, primitives with required labels, lint rules, a per-screen RNTL a11y helper, Maestro runs in light, dark and largest Dynamic Type, and a recorded VoiceOver pass on a physical iPhone plus a TalkBack pass (research R13). | `packages/theme` contrast test; screen tests; `specs/001-family-profiles/verification/a11y-pass.md`. |
| **XII. Background checks** | N/A. | none |
| **XIII. Mobile-first** | Every capability is a phone screen. There's no web UI; the only browser surface is a static "open this on your phone" page. Acceptance runs on iPhone-sized simulators (SE 3rd gen and 15). | Maestro flows per acceptance scenario (§Testing). |
| Secrets | The mobile app holds only `EXPO_PUBLIC_*` public values: Supabase URL, publishable key, API base URL and links host. The API reads `DATABASE_URL` (role `api_service`), `SUPABASE_SECRET_KEY` and `EXPO_ACCESS_TOKEN` from the environment. `.env*` is gitignored and agent-unreadable. Local test credentials come from `supabase status -o env` at run time, and a random `api_service` password is set per run. | `scripts/checks/no-secrets-in-mobile.sh` in `--quick`. Logging test. |
| Admin authentication (MFA) | N/A: there are no admin or treasurer roles in this slice. MFA lands in slice 002 (spec Assumptions). ADR 0004 records that it is pending. | none |
| Offline sideline work | N/A: no sideline features. Screens show an offline banner and a retry button. | Component test of the offline banner. |
| Law follows the user | No SMS (so TCPA doesn't apply). The Texas SB 2420 age-signal work must ship before store distribution; it is out of scope per the spec. | none |
| Outbound requests | Only Expo push (ADR 0008) and Supabase Auth (ADR 0001). No user identifiers in headers or URLs. | Security review. |

**Post-design re-check (after Phase 1)**: unchanged. **PASS.** No item in Complexity Tracking.

## Spec issues (for the orchestrator to raise; the plan uses the stated default until answered)

| # | Issue | Plan default | Alternative |
|---|---|---|---|
| SI-1 | **Principle VII needs a push consent record**, which the spec's Key Entities don't list. | Add a notifications pre-prompt screen (consent wording `push.guardian_notices.v1`, copy to be approved) and `app.consent_event`. Account gets a "Notifications on this phone" switch that records an opt-out. | Constitution amendment that treats the OS permission as consent. Not recommended. |
| SI-2 | **The creator's relationship to the child is never asked** (US1-5 lists only the child's fields), but FR-020 shows each guardian's relationship. | Add-a-child gets an optional "Your relationship" picker. If it's blank, the guardian list shows "Guardian". | Make it required, or always show "Guardian" for the creator. |
| SI-3 | **No way to resend an invite** if the share sheet is cancelled or the message is lost. | "Share again" on a pending invite rotates the token (the old link dies) and resets the 7 days. | Revoke and create a new invite (counts against the 8 until revoked). |
| SI-4 | **"Invite revoked" isn't in FR-024's list**, but Principle V says every add, removal and edit notifies the other guardians. | Notify the other guardians (`invite_revoked`) and audit it. | Audit only. |
| SI-5 | **Duplicate-child notice timing**: the edge case says it shows "when an invitee accepts". At that point the accepter has no access (FR-018), and matching on last name and DOB would reveal more than FR-017 allows. | Show `possible_duplicate_child` to the new guardian **after confirmation**. | Show it at acceptance with no details beyond "you may already have this child". |
| SI-6 | **The navigation and focus contract has no rows** for Edit child, Notice detail, Edit my profile (Account), the biometric offer or the notifications pre-prompt. | Edit child: focus on the first field; Back asks to discard if anything was typed, then returns to the child profile at its prior scroll; not linkable. Notice detail: focus on the notice sentence; Back returns to Activity at its prior scroll; from push, lock first. Edit my profile: like Edit child, returning to Account. Biometric offer and notifications pre-prompt: focus on the explanation heading; no Back (Skip / Not now instead). | The designer specifies them. |
| SI-7 | **Where the child's activity (FR-027) lives**: the tabs are Kids / Activity / Account, and the Activity tab holds the user's notices. | The child profile has an "Activity" section (latest 5, then "See all", a stack screen inside Kids). The Activity tab = my notices. | One merged feed in the Activity tab. |
| SI-8 | **FR-002 "repeated wrong codes rate-limited"**: Supabase documents only per-IP verification limits (30 per 5 min) [research R3]. | Accept per-IP limits with 10-minute single-use codes, and record the residual risk. | Per-account lockout would need a custom verification proxy or a longer code (`otp_length` up to 10). |
| SI-9 | **Under-18 answer**: the spec says "no profile is created". The sign-in step has already created an auth user holding the email. | Delete the auth user immediately (data minimization). | Keep it, blocked, to stop retries. That stores a minor's email. |

## Decisions the user needs to make

| # | Decision | Options and what each gives up | Plan default |
|---|---|---|---|
| D1 | **Links domain and app identifiers** (display name, iOS bundle id, Android package, URL scheme) | (a) **Pick a domain now** (e.g. a `links.` subdomain of the product domain): universal links and the "open on your phone" page work as specified once the API is hosted on it. Gives up: needs a domain and API hosting before any real-device link test. (b) **Custom scheme only for 001**: everything works on the simulator. Gives up: shared links may not be tappable in some apps, and the computer fallback page (spec edge case) can't exist until a domain is added. | Placeholders `links.example.invalid` / `com.example.sportsmgmt` / `sportsmgmt` in config. The code supports both forms, so (b) can be shipped and switched to (a) by config. |
| D2 | **Is the Maestro e2e suite part of the full `scripts/verify`?** | (a) **Yes, Turbo-cached on source inputs** (proposed body below). Full verify is the complete proof, and a cached pass costs nothing when mobile, API and DB are unchanged. Gives up: a full run after mobile/API/DB changes includes an iOS Release build plus flows; that time is **unmeasured** (spike S2). (b) **A separate `scripts/verify --e2e` mode**, required at `/feature` stage 6 and before the PR. Gives up: the "only green" check no longer proves the acceptance scenarios on every commit. | (a) |
| D3 | **The app uses the API only (no PostgREST)**. This differs from 04 §2.2, which allowed direct client reads. | (a) **API only**: one contract, one surface, RLS still enforced underneath. Gives up: about 8 read endpoints to write, plus one network hop. (b) **Direct RLS reads + API writes**: less API code. Gives up: two data paths, and the PostgREST surface must be secured and tested too. | (a), ADR 0001 |
| D4 | **Apple Developer Program ($99/yr) and Expo account timing** | (a) **Enroll now**: real push on iOS devices, universal links on devices, TestFlight. (b) **Later**: the simulator covers this slice's acceptance. The **VoiceOver pass (SC-006) needs a physical iPhone**. It can use a personal-team device build without push or associated-domains entitlements (**UNVERIFIED** that the build signs without them; spike S2 tries it). | Ask. A free Expo account is needed anyway for the push `projectId` before the first device push test. |
| D5 | **Hosted Supabase plan when a hosted environment arrives** | Pro ($25/mo, 04 §2.10) enforces the 30-day inactivity timeout server-side [research R4]. On Free, only the client enforces it. | Pro when hosting starts (not in this slice). |
| D6 | Answers to SI-1 … SI-9 | | defaults as listed |

### Resolved by the user (2026-11-29)

- **D1:** placeholders and the custom scheme for 001; a real domain is a config switch later. The computer fallback page waits for the domain (recorded as a follow-up in spec Out of Scope).
- **D2:** (a) Maestro e2e is part of the full `scripts/verify`, Turbo-cached. Amended 2026-11-29 (user, after measuring ~2 h 05 min): full verify runs the core set; `scripts/verify --e2e-all` runs everything, before a PR.
- **D3:** (a) API only, no PostgREST from the app (ADR 0001).
- **D4:** (b) Apple Developer Program later; simulator for acceptance, VoiceOver pass on a free personal-team device build (unverified, spike S2).
- **D5:** Supabase Pro when hosting starts; not in this slice.
- **iPad readiness (added 2026-11-29 at the user's request):** `ios.supportsTablet: true`; `layout` tokens (`maxContentWidth`, `tabletMinWidth`) and a `Screen` primitive that centres one column on wide windows; no fixed widths (lint: `width`/`minWidth`/`maxWidth` literals are caught by the existing size-literal rule). Screen tests render each screen at a phone and an iPad width; Maestro adds one smoke flow on an iPad simulator (time unmeasured). Two-pane tablet layouts are out of scope. ADR 0005 updated; Flutter added to its alternatives.
- **D6:** SI-1 to SI-9 accepted with the defaults above and written into spec.md (Clarifications, session 2026-11-29).

## Architecture

### Components and data flow

```
Phone (apps/mobile, Expo SDK 58)
  ├─ supabase-js (Auth only): signInWithOtp / verifyOtp / refresh / signOut ─────▶ Supabase Auth (GoTrue)
  └─ fetch + TanStack Query, Bearer <access token> ─▶ apps/api (Hono, Node 22)
                                                       ├─ verify JWT (jose, JWKS)
                                                       ├─ BEGIN; set_config('role','authenticated',true);
                                                       │   set_config('request.jwt.claims', <claims>, true);
                                                       │   set_config('app.request_id', <uuid>, true);
                                                       │   SELECT … (RLS) | SELECT app.<command>(…) ; COMMIT
                                                       ├─ push dispatcher loop (role api_service, no user claims) ─▶ Expo push ─▶ APNs / FCM
                                                       ├─ admin/auth-admin.ts (sb_secret key) ─▶ Auth Admin API (delete user only)
                                                       └─ links host: AASA, assetlinks, fallback HTML
Postgres: app (tables, commands), authz (functions), audit (append-only). RLS on all tables.
```

- **Reads**: plain SELECTs run as `authenticated`, filtered by RLS. The API adds no authorization filter of its own for list contents. It does call `authz.is_active_guardian` / `is_managing_guardian` to choose between 404 and 403.
- **Writes**: always `select app.<command>(…)`. There are no INSERT/UPDATE/DELETE grants for app roles.
- **Why API-only (D3)**: see research R2 and ADR 0001.
- **No worker process**: the dispatcher and the daily maintenance (deleting abandoned sign-ups) are loops inside `apps/api`. Rows are claimed with `skip locked`, so they're safe with several instances. A worker app is introduced with the first heavy or scheduled job.

### Sign-in, session, 18+ (FR-001..FR-006)

1. **Email screen**: `signInWithOtp({ email, options: { shouldCreateUser: true } })`. The email is kept when Back is pressed (navigation contract). Resend is enabled after 60 s (`max_frequency`).
2. **Code screen**: 6 boxes with `textContentType="oneTimeCode"` / `autoComplete="sms-otp"` (autofill), then `verifyOtp({ email, token, type: 'email' })`.
   - Errors: Supabase returns the same `otp_expired` error for a wrong and an expired code (mobile foundation lane, 2026-11-29), so both show "That code is wrong or has expired" with the field cleared, focus back on digit 1, and a "Send a new code" button. 429 → "Too many tries. Wait a few minutes."
3. **Magic link**: `+native-intent` routes `/auth/confirm#th=…` to the handler, which calls `verifyOtp({ token_hash, type: 'email' })` ([contracts/links.md](contracts/links.md)).
4. **After sign-in**:
   - `GET /v1/me`. If there's no profile → **Profile setup**: first name, last name, phone (normalised to E.164 with libphonenumber-js, default region US), and an 18+ choice with two buttons: "I'm 18 or older" and "I'm under 18".
   - "I'm under 18" → `POST /v1/me/age-declined`, then local sign-out, then a "You need to be 18 or older to use this app" screen with no way forward.
   - Then, the first time only: **biometric offer** (if `hasHardwareAsync && isEnrolledAsync`), then the **notifications pre-prompt** (SI-1), then Kids.
5. **Session storage**: the supabase-js `auth.storage` adapter (`apps/mobile/src/auth/secure-storage.ts`) on SecureStore with `WHEN_UNLOCKED_THIS_DEVICE_ONLY`, chunking values over 2,000 bytes into `key.0..n` with a `key.count`. Other options: `autoRefreshToken: true`; `startAutoRefresh` / `stopAutoRefresh` on AppState changes; `detectSessionInUrl: false`; `persistSession: true`.
   - On the first launch after install (no `installationId` in SecureStore), the app clears any leftover keys, because iOS keychain items can survive an uninstall [research S14].
6. **Session lifetime (FR-005)**:
   - `config.jsonc [auth.sessions] inactivity_timeout = "720h"`.
   - The client keeps `lastActiveAt`, updated on each foreground while unlocked. At launch, if more than 30 days have passed, it signs out locally.
   - **Sign out**: unregister this installation's push, then `signOut({ scope: 'local' })`. **Sign out everywhere**: `DELETE /v1/push-registrations`, then `signOut({ scope: 'global' })`. Other phones lose DB access on their next request, because `authz.current_adult_id()` checks the session row.
   - Any 401 after one refresh attempt → local sign-out → sign-in screen.
7. **Lost phone**: sign in again by email on the new phone, then use Account → Sign out everywhere.

### Biometric lock (FR-003, FR-004)

- `apps/mobile/src/lock/machine.ts` is a pure reducer with no React Native imports, unit-tested with jest. It has states `disabled | unlocked | locked | fallback` and events `COLD_START`, `BACKGROUND(at)`, `FOREGROUND(at)`, `AUTH_OK`, `AUTH_FAIL(code)`, `USE_EMAIL`, `DISABLE`, `ENABLE`.
- Transitions:
  - `COLD_START` while enabled → `locked`.
  - `FOREGROUND(now)` with `now - backgroundedAt > 300_000` ms, or `now < backgroundedAt` (clock moved back) → `locked`.
  - `AUTH_FAIL` with codes `authentication_failed`, `user_cancel`, `system_cancel` or `app_cancel` increments a counter. At 3 → `fallback`.
  - `AUTH_FAIL` with `not_enrolled`, `not_available`, `passcode_not_set` or `lockout` → `fallback` immediately.
- `LockGate` (in `src/app/_layout.tsx`) renders `LockScreen` above the navigator whenever the state is `locked` or `fallback`.
  - The navigator stays mounted, so the stacks and scroll positions survive. Its content is hidden: `accessibilityElementsHidden` / `importantForAccessibility="no-hide-descendants"`, and it isn't rendered visibly.
  - `LockScreen` starts `authenticateAsync({ promptMessage: 'Unlock <App>', disableDeviceFallback: true, fallbackLabel: '', cancelLabel: 'Cancel' })` on mount (contract: "prompt starts at once; focus on Unlock").
- `fallback` shows "Sign in with email instead". It signs out locally, clears the TanStack Query cache, and goes to the email screen. FR-004 holds: no data is shown until the user signs in again.
- **Privacy cover**: when `AppState !== 'active'` and the lock is enabled, render an opaque cover so the app-switcher snapshot shows no data (**UNVERIFIED** that it is captured in time, spike S3).
- The biometric flag lives in SecureStore (`biometricEnabled`). It can be toggled in Account; turning it on requires one successful `authenticateAsync`. App config: plugin `expo-local-authentication` with `faceIDPermission`.

### Authorization and invariants

[data-model.md](data-model.md) §4–§6 are binding. In short:
- `authz.current_adult_id()` checks the role, a live `auth.sessions` row and that an adult row exists.
- Set-returning functions serve the policies.
- `SECURITY DEFINER` commands are the only writers.
- Invariants are DB-enforced: exactly one managing guardian (unique partial index plus a deferred constraint trigger), at most 8 guardians plus open invites (locking trigger), the invite state machine, the DOB rule, audit coverage, and append-only audit.

### Invites (FR-015..FR-018, FR-023)

- **Token**: `crypto.randomBytes(32)` → base64url (43 chars, 256 bits). Only `sha256` is stored (`token_hash bytea`, column-revoked). The raw token exists only in the create and reshare response and the inviter's share message.
  - **Single use**: the first `accept` or `decline` moves the invite out of `pending`, and every later lookup returns `{state:'invalid'}`. Expiry is 7 days from creation (and from reshare). Revocation works immediately.
- **Share sheet**: React Native's built-in `Share.share({ message: shareMessage })` opens the system share sheet. The platform sends no texts (FR-015). `expo-sharing` shares files only and isn't used.
- **Accept flow**:
  1. Open the link → (lock) → (sign in, then profile) → `/invite/accept`.
  2. `POST /v1/invites/lookup` shows "<inviterFirstName> invited you to be <childFirstName>'s <relationship>" (FR-017). Focus goes to that sentence.
  3. Accept → `awaiting_confirmation`. The screen shows "Waiting for <inviterFirstName> to confirm" and closes to Kids.
  4. The managing guardian gets the `acceptance_awaiting_confirmation` notice and a push. **Confirm acceptance** shows "<Accepter First Last> (<accepter email>) accepted your invite for <invitee name> (<relationship>, sent to <intended contact>)" with Confirm and Reject (FR-018).
  5. The acceptance expires 7 days after it was made. A handoff in the meantime makes the **current** managing guardian the confirmer.
- **Edge cases**:
  - Already a guardian → the accept screen says so and the invite closes (`revoked` + `close_reason='already_guardian'`).
  - Own invite → "This is your own invite".
  - Inviter removed or handed off → still valid, and the current managing guardian is notified.
  - Limit → the invite button is disabled with "A child can have up to 8 guardians and pending invites" (`limits` in ChildDetail).

### Notices and push (FR-024, FR-025)

- Recipient rules are in [data-model.md](data-model.md) §3.13. Notices snapshot display names, so a removed guardian can still read theirs.
- Push has a constant title and body and `data: {v:1, noticeId}` only ([contracts/push.md](contracts/push.md), ADR 0008). The dispatcher checks consent at send time (ADR 0009).
- Opening a notice: `GET /v1/notices/{id}` returns `target`, which is computed now, so a child the user lost access to opens nothing (spec navigation rules).

### Audit and activity (FR-026, FR-027)

- One entry per event, with the sensitive split (`entry_sensitive`).
- The API returns activity items with DOB changes as `{field:'dateOfBirth', changed:true}`. `packages/domain/src/activity.ts` renders plain-language strings, e.g. "Jane changed Sam's date of birth" and "Jane changed first name from Sam to Samuel". These are unit-tested, including that a DOB value never appears.

### Theme tokens and accessibility (FR-030, FR-032)

- [contracts/theme-tokens.md](contracts/theme-tokens.md) and research R12/R13 are binding.
- The **literal check** runs on every edit (`--fast` → ESLint on mobile files) and in `--quick` and full.
- Automated a11y checks: contrast pairs (Vitest); `expectAccessible()` in every screen test, rendered light and dark; Maestro passes in dark and at the largest content size.
- Manual and recorded: an Accessibility Inspector audit per screen; a VoiceOver pass on a physical iPhone; a TalkBack pass on an Android emulator with a Play image. Results go in `specs/001-family-profiles/verification/a11y-pass.md`, a per-screen checklist covering labels, focus order, the focus contract, Dynamic Type at max, contrast in both themes and tap targets.

### Navigation and focus contract (FR-031)

- **Tabs**: Kids, Activity and Account, using Expo Router Tabs (`src/app/(tabs)/_layout.tsx`). Each tab has its own Stack.
- **Initial focus**: `useInitialFocus(ref, { keyboard?: boolean })` (`src/a11y/focus.ts`). On screen focus it calls `AccessibilityInfo.setAccessibilityFocus(findNodeHandle(ref))` and, for fields, `ref.focus()` to raise the keyboard.
- **Scroll restore**: stack screens stay mounted, so lists keep their offset. Tab switching keeps each stack.
- **Current-tab press**: pops to the root and scrolls to the top; pressed again on the root, it scrolls to the top.
- **Discard confirmation** on Add child, Edit child and Invite, when any field is dirty.
- The hooks for tab re-press, scroll-to-top and prevent-remove on SDK 58's reworked Router are **UNVERIFIED** (spike S3). If the Router lacks them, use `navigation.addListener('tabPress')` through `useNavigation()` from `expo-router`.
- Component tests assert which element receives initial focus; the screen-reader pass verifies it on a device.

### Errors, offline, removal while open

- TanStack Query with `networkMode: 'online'`, `retry: 1` for queries and 0 for mutations. No persistence.
- A network failure shows `Banner` "You're offline. Check your connection." with Retry (spec edge case). Nothing is queued.
- A `404` on a child-scoped request → remove the child from the cache, navigate to Kids, and announce "You no longer have access to <first name>" with `AccessibilityInfo.announceForAccessibility`. Kids and child queries refetch on app foreground and screen focus (`refetchOnWindowFocus` via a `focusManager` wired to AppState). This satisfies SC-003 "next time any screen loads".

### Configuration and secrets

`apps/api/.env.example` (names only; values come from the environment):

```
NODE_ENV, PORT=8787, LOG_LEVEL=info,
DATABASE_URL (role api_service), SUPABASE_URL, SUPABASE_SECRET_KEY,
SUPABASE_JWT_SECRET (local HS256 fallback only; startup refuses it when NODE_ENV=production),
LINKS_HOST, APP_SCHEME, LINKS_FORM=scheme|https (startup refuses scheme when NODE_ENV=production), APP_DISPLAY_NAME, APPLE_TEAM_ID, IOS_BUNDLE_ID, ANDROID_PACKAGE, ANDROID_SHA256_FINGERPRINTS,
PUSH_SENDER=fake|expo, EXPO_ACCESS_TOKEN,
TRUST_PROXY_HOPS=0 (X-Forwarded-For hops to trust for the per-IP limit; 0 uses the socket address)
```

`apps/mobile/.env.example`:

```
EXPO_PUBLIC_SUPABASE_URL, EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY, EXPO_PUBLIC_API_BASE_URL, EXPO_PUBLIC_LINKS_HOST
```

`app.config.ts` also reads `APP_VARIANT=dev|e2e|prod` and `EAS_PROJECT_ID`.

- Config is validated with zod at startup. A missing value is a fatal error naming the variable, never its value.
- The local `api_service` password is random per test or e2e run. It is set by the harness through the local superuser URL from `supabase status -o env`, and never committed.

## Project Structure

### Documentation (this feature)

```text
specs/001-family-profiles/
├── spec.md · plan.md · research.md · data-model.md · quickstart.md
├── contracts/ api.md · links.md · push.md · theme-tokens.md
├── checklists/requirements.md
├── verification/            # created during stage 6: a11y-pass.md, timings.md
└── tasks.md                 # /speckit-tasks
```

### Source Code (repository root)

```text
package.json                 # private root; packageManager "pnpm@12.23.0"; engines node ">=22.13 <23 || >=24.3"
pnpm-workspace.yaml          # packages: apps/*, packages/*, e2e, supabase; nodeLinker: hoisted; allowBuilds
turbo.json                   # tasks: build, typecheck, lint, test:unit, test:integration, e2e:ios
biome.json                   # format + lint; ignores apps/mobile/{ios,android}, **/dist, supabase/.temp
tsconfig.base.json           # strict, noUncheckedIndexedAccess, exactOptionalPropertyTypes
scripts/
├── verify                   # proposed body below
└── checks/
    ├── sql-static.sh        # every CREATE TABLE has ENABLE RLS; no DML grants to anon/authenticated/service_role;
    │                        # every SECURITY DEFINER has SET search_path = ''; every CREATE VIEW has security_invoker
    └── no-secrets-in-mobile.sh  # fails on sb_secret_|service_role|EXPO_ACCESS_TOKEN|DATABASE_URL under apps/mobile
apps/
├── mobile/                  # @sm/mobile — Expo SDK 58
│   ├── app.config.ts        # scheme, ios.supportsTablet: true, ios.associatedDomains, android.intentFilters(autoVerify), plugins
│   ├── src/app/             # Expo Router routes (contracts/links.md §Internal routes) + +native-intent.tsx + _layout.tsx
│   ├── src/ui/              # primitives + ThemeProvider (only place raw RN Text/Pressable/TextInput allowed)
│   ├── src/api/             # typed client over packages/contracts; query keys; error mapping
│   ├── src/auth/            # supabase client (auth only), secure-storage adapter, session hooks, pendingInvite
│   ├── src/lock/            # machine.ts (pure), LockGate.tsx, LockScreen.tsx, PrivacyCover.tsx
│   ├── src/push/            # registration, handlers, channel setup
│   ├── src/a11y/            # focus helpers, announce
│   ├── test/                # jest-expo tests; test/a11y.ts (expectAccessible); test/fake-api.ts (contract-typed fake)
│   └── eslint.config.mjs    # parser + react-hooks + local plugin
├── api/                     # @sm/api — Hono on Node 22
│   ├── src/index.ts · src/app.ts (factory with injected deps) · src/config.ts
│   ├── src/auth/verify-jwt.ts · src/middleware/{request-id,auth,profile-gate,rate-limit,errors,logging}.ts
│   ├── src/db/{pool.ts,as-user.ts,errors.ts (SQLSTATE SMxxx → HTTP)} · src/db/queries/*.ts
│   ├── src/routes/{me,children,activity,invites,guardians,notices,push-registrations,links,health}.ts
│   ├── src/push/{dispatcher.ts,build-message.ts,expo-sender.ts,fake-sender.ts}
│   ├── src/admin/auth-admin.ts   # the ONLY use of SUPABASE_SECRET_KEY
│   ├── src/links/{aasa.ts,assetlinks.ts}   # fallback page deferred (D1)
│   └── test/{unit,integration}/  # integration: real local GoTrue + Postgres
packages/
├── contracts/               # @sm/contracts — zod: api/*, links.ts, push.ts, errors.ts
├── domain/                  # @sm/domain — dob.ts, phone.ts, relationship.ts, activity.ts (pure, Vitest)
├── theme/                   # @sm/theme — tokens light/dark, contrast.ts (Vitest)
└── eslint-plugin-local/     # @sm/eslint-plugin-local — rules + RuleTester tests (Vitest)
supabase/                    # not a workspace package (name clashes with the hoisted CLI); Turbo hashes it via e2e:ios inputs
├── config.jsonc · templates/magic_link.html · seed.sql (empty: tests and the e2e runner build their own data)
├── migrations/              # data-model.md §8 order
└── tests/database/          # 00000_supabase_test_helpers.sql (vendored 0.0.6) · 00001_helpers.sql · 010…060 *.sql
e2e/                         # @sm/e2e — Maestro flows + runner
├── flows/us1-*.yaml us2-*.yaml us3-*.yaml edge-*.yaml a11y-*.yaml
├── payloads/*.apns
└── runner/{run.ts,build-ios.sh,mailpit.ts,harness.ts}   # harness = other actors via the API
```

**Structure Decision**:
- Two apps (`mobile`, `api`), the `supabase` DB package, four small packages and an `e2e` package.
- There is no `apps/worker`, `apps/web` or `packages/db`. The API owns its SQL, and generated PostgREST types are irrelevant because PostgREST isn't used.
- The `e2e` package lets Turbo hash mobile, API and DB as dependencies for the cached e2e task (D2).

## Testing strategy

**Tests first** (constitution): the `/feature` tests stage writes the pgTAP files, the API integration tests and the Maestro flows from this plan and the spec, tagged `[FR-xxx]` / `[USn-m]` in test names. They must fail for the right reason before implementation starts.

### pgTAP (`supabase/tests/database/`, needs Docker)

| File | Covers |
|---|---|
| `00000_supabase_test_helpers.sql` | Basejump 0.0.6 vendored (MIT) |
| `00001_helpers.sql` | `tests.authenticate_as_adult(identifier)`: creates or reuses an `auth.sessions` row and sets claims `{sub, role:'authenticated', session_id, aal:'aal1'}`. `tests.revoke_session(identifier)`. Fixture builder `tests.seed_households()`. |
| `010_catalog_guards.sql` | RLS enabled on every table in `app` and `audit`; no INSERT/UPDATE/DELETE privilege for `anon`, `authenticated` or `service_role` on any `app`/`audit` table; `api_service` only on the dispatcher tables; every view `security_invoker`; every `SECURITY DEFINER` function in `app`/`authz` has `search_path=''`; `has_column('auth','sessions',…)` for the columns `authz` uses; `public` has no tables; `pg_graphql` absent; **every table in `app`/`audit` appears in the matrix table** (a new table without a matrix row fails) |
| `020_invariants.sql` | exactly one managing (direct inserts as owner fail at commit); limit 8 (9th invite fails, and an expired invite doesn't count); invite transitions; DOB future / 19+ / boundaries; audit coverage (a covered change without an entry fails) |
| `030_isolation_matrix.sql` | Fixtures. **Household 1 (split)**: Alice is managing for C1 and C2; Bob is a guardian of C1 only (not the sibling C2); Gus was removed from C1. **Household 2**: Dana is managing for C3; Evan holds a pending invite for C3; Fay accepted, awaiting confirmation for C3. **Outsiders**: Olga (profile, no children); Nina (auth user, no profile); anon; Alice with a revoked session. Matrix: each persona × each table × SELECT (expected visible row count) / INSERT / UPDATE / DELETE (expected 42501) as rows in `tests.matrix(persona, tbl, op, expect)`, looped by a plpgsql test (SC-004). Bob sees C1 and not C2. Fay and Evan see nothing of C3. Gus sees nothing of C1 except his own notices. The revoked session sees nothing. |
| `040_audit.sql` | each command → exactly one `audit.entry` (+ `entry_sensitive` exactly when DOB, phone or contact changed); DOB values never in `audit.entry`; UPDATE/DELETE/TRUNCATE denied for all app roles (42501) and for the owner (SM014) |
| `050_commands_child.sql`, `051_commands_invites.sql`, `052_commands_guardians.sql`, `053_commands_push.sql` | every command as each persona: success path, error codes SM001–SM015, notices and outbox rows created with the right recipients and audiences, and `params` never containing denied keys |
| `060_consent.sql` | consent_event append-only; `dispatch_claim` marks rows without consent as `skipped_no_consent` |

### API (Vitest, `apps/api/test`)

- **Unit** (no Docker): JWT verify (good, expired, wrong issuer, missing session_id); SQLSTATE → HTTP mapping; push message builder (no personal data, strict schema); link paths in a browser return 404 with no token echo; config validation; rate limiter; log redaction (drive routes with personal data, assert it's absent from the captured pino output).
- **Integration** (Docker, `test:integration`):
  - Boots the Hono app in-process against the local stack with `PUSH_SENDER=fake`. Personas get real sessions (admin `generateLink`, then `verifyOtp` with the token hash).
  - Covers every route in [contracts/api.md](contracts/api.md), plus a table-driven **SC-005** test: for each FR-024 event, exactly one audit entry and exactly the expected notices and fake-push messages.
  - Also **SC-003**: after removal, every child-scoped route for the removed guardian returns 404 and lists exclude the child. Sign-out-everywhere returns 401 on the next request from another session. Consent opt-out stops sends.

### Mobile (jest-expo + RNTL, `apps/mobile/test`, no Docker)

- Lock machine (all transitions, 5-minute boundary at 299,999 and 300,001 ms, clock skew, three failures, unavailable codes).
- `parseIncomingUrl` / native-intent mapping (also in contracts).
- The secure-storage chunking adapter.
- Every screen rendered with `test/fake-api.ts`, in light and dark, with `expectAccessible()`, initial-focus assertions, managing vs non-managing controls (US2-10), the offline banner, and 404 handling.

### Packages (Vitest, no Docker)

- theme contrast;
- domain DOB boundaries (including leap day and today), phone normalisation, activity rendering (DOB values never rendered);
- contracts schema round-trips;
- ESLint rule tests.

### Maestro e2e (`e2e/flows`, Docker + Xcode)

- **Build**: a local Release build for the iPhone simulator with `APP_VARIANT=e2e` (API `http://127.0.0.1:8787`, local Supabase, custom scheme links).
- **The runner `e2e/runner/run.ts`**:
  - resets the DB and starts the API with the fake push sender;
  - boots the "iPhone 15" and "iPhone SE (3rd generation)" simulators and installs the app;
  - per flow, provides env (`-e`) values: email codes and magic-link fragments read from Mailpit, and invite URLs read with `xcrun simctl pbpaste` after the flow taps **Copy** in the share sheet;
  - drives "other actors" through `e2e/runner/harness.ts`, which calls the API as a second user. One simulator plays each user in turn (sign out and in). The spec's "second device" independent test for US2 is also run manually on two simulators and recorded in `verification/`.
- Runs the whole suite in light mode, then a smoke subset (`a11y-*.yaml`) in dark and at max content size.

### Acceptance scenario → test location

| Scenario | pgTAP | API integration | Mobile unit | Maestro flow |
|---|---|---|---|---|
| US1-1 code sign-in, then name and phone | none | none | code screen | `us1-01-signin-code.yaml` |
| US1-2 magic link | none | none | link parser | `us1-02-magic-link.yaml` |
| US1-3 biometric lock after interval | none | none | lock machine | `us1-03-biometric-lock.yaml` (simctl biometric match; S2) |
| US1-4 3 failures → email | none | none | lock machine | `us1-04-biometric-fallback.yaml` |
| US1-5 add child → managing | 050 | children POST | add-child screen | `us1-05-add-child.yaml` |
| US1-6 DOB 19+ / future refused | 020 | children POST 422 | domain dob | `us1-06-dob-invalid.yaml` |
| US1-7 18+ confirmation | none | me/profile, age-declined | profile screen | `us1-07-age-gate.yaml` |
| US2-1 create invite → share sheet, pending | 051 | invites POST | invite screen | `us2-01-invite-share.yaml` |
| US2-2 link while signed out → sign in → accept screen | none | lookup | native-intent, pendingInvite | `us2-02-link-signed-out.yaml` |
| US2-3 accept → waiting; managing confirms with name and email | 051 | accept, acceptance, confirm | confirm screen | `us2-03-accept-confirm.yaml` |
| US2-4 reject | 051 | reject | none | `us2-04-reject.yaml` |
| US2-5 decline | 051 | decline | accept screen | `us2-05-decline.yaml` |
| US2-6 used, declined, revoked or expired link; acceptance expiry | 020, 051 | lookup and accept for each state (expiry by moving `expires_at` back) | none | `us2-06-invalid-link.yaml` |
| US2-7 revoke stops the link | 051 | revoke, then lookup | none | `us2-07-revoke.yaml` |
| US2-8 Share again rotates the link (SI-3) | 051 | reshare, then lookup old/new | invite screen | `us2-08-share-again.yaml` |
| US2-9 both edit; activity shows who and when | 050, 040 | PATCH + activity | activity render | `us2-09-coedit.yaml` |
| US2-10 non-managing sees no controls | none | `can.*` | child profile (role) | `us2-10-non-managing.yaml` |
| US3-1 remove → loses access, notified | 052 | remove + SC-003 | none | `us3-01-remove.yaml` |
| US3-2 removed opens app | 030 | notices after removal | 404 handling | `us3-02-removed-view.yaml` |
| US3-3 hand off | 052 | hand-off | none | `us3-03-handoff.yaml` |
| US3-4 leave | 052 | leave | none | `us3-04-leave.yaml` |
| US3-5 managing must hand off first | 020, 052 | leave 409 | dialog | `us3-05-managing-leave.yaml` |
| US3-6 only guardian can't remove self | 020, 052 | leave 409 last_guardian | none | none (API and DB only) |
| US3-7 non-managing refused "by any means" | 030, 052 | remove, hand-off, invite, confirm as Bob → 403 | none | none (direct calls are API-level) |
| Edge: duplicate child, already guardian, inviter removed, limit 8, sign out everywhere, concurrent field edits (link on a computer: deferred, D1) | 020/051 | each | none | `edge-limit.yaml`, `edge-already-guardian.yaml`, `edge-signout-everywhere.yaml` |
| SC-004 | 030 | | | |
| SC-005 | 040 | table-driven events | | |
| SC-006 | | | screen a11y tests | `a11y-*.yaml` + recorded manual passes |

## Proposed `scripts/verify` body

To apply after the user approves, in the scaffold task. It targets bash 3.2, the macOS `/bin/bash`, so there are no `;;&` patterns and no associative arrays, and empty arrays are never expanded under `set -u`.

```bash
#!/usr/bin/env bash
# The single verification entrypoint for this repo. Humans, agents, and hooks
# all call this — never a stack-specific command directly — so "is it green?"
# has exactly one answer.
#
#   scripts/verify                 full check: everything, incl. DB tests, API integration, e2e. The only green.
#   scripts/verify --quick         the working check: static checks, typecheck, unit tests; pgTAP if the
#                                  local stack is already up. Never green.
#   scripts/verify --fast FILE...  per-file format + lint (PostToolUse hook). Target < ~2 s.
#
# Needs Docker: pgTAP, db lint/advisors, API integration, e2e (full always; quick only if already running).
# Needs Xcode + Maestro: e2e (full). Exit 0 = green. Non-zero = red; failures go to stderr.
# Env: VERIFY_E2E=0 skips e2e (exit 4: NOT green). VERIFY_FORCE=1 bypasses the Turbo cache.

set -euo pipefail
cd "$(dirname "$0")/.."
ROOT=$PWD
shopt -s nullglob

die() { echo "verify: $*" >&2; exit 1; }
have_deps() {
  [[ -x node_modules/.bin/biome && -x node_modules/.bin/turbo ]] \
    || die "dependencies not installed — run: pnpm install   (setup: specs/001-family-profiles/quickstart.md)"
}
docker_up() { docker info >/dev/null 2>&1; }
db_up() { pnpm exec supabase status >/dev/null 2>&1; }
turbo() { local force=(); [[ "${VERIFY_FORCE:-0}" == 1 ]] && force=(--force)
          node_modules/.bin/turbo run "$@" --output-logs=errors-only ${force[@]+"${force[@]}"}; }

guard_cases() {
  .claude/hooks/test-guard.sh >/dev/null || { echo "verify: .claude/hooks/test-guard.sh failed" >&2; .claude/hooks/test-guard.sh >&2; return 1; }
}

fast() {
  local js=() mobile=() sql=() f rel
  for f in "$@"; do
    [[ -f "$f" ]] || continue
    rel=${f#"$ROOT"/}
    case "$rel" in apps/mobile/ios/*|apps/mobile/android/*|*/node_modules/*|*/dist/*) continue ;; esac
    case "$rel" in *.ts|*.tsx|*.js|*.mjs|*.cjs|*.json|*.jsonc) js+=("$rel") ;; esac
    case "$rel" in
      apps/mobile/src/*.ts|apps/mobile/src/*.tsx) mobile+=("$rel") ;;
      supabase/migrations/*.sql) sql+=("$rel") ;;
    esac
  done
  if [[ ${#js[@]} -gt 0 || ${#mobile[@]} -gt 0 ]]; then have_deps; fi
  if [[ ${#js[@]} -gt 0 ]]; then
    node_modules/.bin/biome check --write --no-errors-on-unmatched --files-ignore-unknown=true "${js[@]}"
  fi
  if [[ ${#mobile[@]} -gt 0 ]]; then   # theme-token literal check + a11y lint (FR-032)
    node_modules/.bin/eslint --config apps/mobile/eslint.config.mjs --cache \
      --cache-location node_modules/.cache/eslint/ --max-warnings 0 "${mobile[@]}"
  fi
  if [[ ${#sql[@]} -gt 0 ]]; then
    scripts/checks/sql-static.sh supabase/migrations/*.sql
  fi
}

static_checks() {
  node_modules/.bin/biome ci --no-errors-on-unmatched .
  local migs=(supabase/migrations/*.sql)
  if [[ ${#migs[@]} -gt 0 ]]; then scripts/checks/sql-static.sh "${migs[@]}"; fi
  scripts/checks/no-secrets-in-mobile.sh
}

quick() {
  guard_cases
  have_deps
  static_checks
  turbo typecheck lint test:unit
  if docker_up && db_up; then
    pnpm exec supabase test db
  else
    echo "verify --quick: local Supabase not running — pgTAP skipped (needs Docker). Full verify runs it." >&2
  fi
}

full() {
  guard_cases
  have_deps
  docker_up || die "Docker daemon not running — start Docker Desktop (open -a Docker). Full verify needs the local Supabase stack."
  static_checks
  turbo typecheck lint test:unit build
  db_up || pnpm exec supabase start -x studio,imgproxy,storage-api,realtime,edge-runtime,logflare,vector,supavisor,postgrest,postgres-meta
  pnpm exec supabase db reset            # re-applies migrations + seed.sql; wipes local data
  pnpm exec supabase test db
  pnpm exec supabase db lint --schema app,authz,audit --fail-on warning
  pnpm exec supabase db advisors --type security --fail-on warn
  turbo test:integration --concurrency=1
  if [[ "${VERIFY_E2E:-1}" == 1 ]]; then
    turbo e2e:ios                        # cached on mobile/api/db/e2e inputs (decision D2)
  else
    echo "verify: e2e skipped (VERIFY_E2E=0) — this run is NOT green" >&2
    return 4
  fi
}

case "${1:-}" in
  --fast) shift; fast "$@" ;;
  --quick) quick ;;
  "") full ;;
  *) echo "verify: unknown option '$1'" >&2; exit 2 ;;
esac
```

Notes:
- If decision D2 picks option (b), move the `e2e:ios` block into a `--e2e` case and drop it from `full`.
- The `-x` exclude list is checked in spike S1. PostgREST and postgres-meta are excluded too (spike S1): `api.schemas = []` falls back to exposing `public`, so not running PostgREST is the local guard; Auth works through Kong without it.
- **`.claude/hooks/stop-verify.sh` addition**: add `e2e/flows/*` as `verify_needed=1`. It's already covered by the default branch, so no change is required. `specs/*/quickstart.md` already triggers verify; the quickstart isn't executed by tests in this slice.
- **Timings**: none are claimed. Spike S4 measures `--fast`, and the first green full run records the `--quick` and full times in `verification/timings.md`.

## Proposed CLAUDE.md "Stack" section text

```markdown
## Stack

Chosen in `specs/001-family-profiles/plan.md`; ADRs 0001–0009 in `docs/adr/`.

- **Mobile (the only client):** Expo SDK 58 + Expo Router, React Native 0.88, TypeScript ~6.0 — `apps/mobile`. Development/Release builds, not Expo Go. Every colour/size comes from `packages/theme` tokens (lint-enforced).
- **API:** Node 22 + Hono 4 — `apps/api`. Verifies Supabase JWTs and runs each request in Postgres as `authenticated` with the caller's claims, so RLS applies. The app never calls PostgREST; all reads and writes go through the API.
- **Database/Auth:** Supabase (Postgres + Auth: email OTP/magic link). Schemas `app`/`authz`/`audit`, RLS on every table, writes only via `app.*` command functions — `supabase/migrations/`; pgTAP tests in `supabase/tests/database/`.
- **Shared:** `packages/contracts` (zod API/link/push contracts), `packages/domain`, `packages/theme`, `packages/eslint-plugin-local`.
- **Tooling:** pnpm 12 workspaces (via corepack) + Turborepo; Biome (format/lint); ESLint only for the mobile token/a11y rules; Vitest; jest-expo for RN components; Maestro for e2e.

Key commands (run from the repo root):
- `pnpm install` — install everything (Supabase CLI included, as a devDependency)
- `pnpm exec supabase start` / `stop` — local Postgres + Auth + Mailpit (**needs Docker running**)
- `pnpm --filter @sm/api dev` — API on :8787 · `pnpm --filter @sm/mobile ios` — app on the iOS simulator
- `scripts/verify --fast <files>` (no Docker) · `scripts/verify --quick` (no Docker; runs pgTAP only if the stack is up) · `scripts/verify` (needs Docker, Xcode, Maestro)
```

## Local toolchain setup

The user runs these; nothing was installed by this plan. Commands to paste are in [quickstart.md](quickstart.md) §1:
- corepack pnpm;
- Docker Desktop daemon;
- Maestro via Homebrew, with `JAVA_HOME` set to openjdk@17;
- optional `libpq` for `psql`;
- Android Studio SDK Platform 37 + platform-tools + an API 34 Google Play emulator;
- `xcodebuild -runFirstLaunch`.

The Supabase CLI comes in through `pnpm install`. `eas-cli` isn't needed in this slice; later it's `pnpm dlx eas-cli`.

What needs Docker: pgTAP, `db lint` / `db advisors`, API integration tests, e2e. What doesn't: Biome, ESLint, typecheck, Vitest unit tests, jest-expo tests, the SQL static check, the secrets check.

## CI (proposal; not built in this slice)

- GitHub Actions on `ubuntu-latest`: pnpm and Node 22, `pnpm install`, `pnpm exec supabase start`, then `scripts/verify` with `VERIFY_E2E=0`. A pass there is not green by the contract, because e2e was skipped.
- e2e on a macOS runner or EAS Workflows (Maestro jobs exist there [research S29]) nightly and on PRs that touch mobile, API or DB.
- **All CI timings are unknown.** They are not estimated from the laptop. Recording them is part of the CI feature.

## Sequencing and parallelism

Each task below is sized for one implementer agent. "→" marks a hard dependency.

**Phase 0 (sequential, one agent): scaffold.**
- **T00 Scaffold.** Contents:
  - root `package.json`, `pnpm-workspace.yaml`, `turbo.json`, `biome.json`, `tsconfig.base.json`;
  - empty packages with `test:unit` scripts;
  - `apps/api` with only `/healthz`;
  - `apps/mobile` from the SDK 58 default template, pruned to one screen;
  - `supabase init` + config per research R3/R4/R15;
  - `scripts/checks/*`, `scripts/verify` (body above), `.env.example` files;
  - CLAUDE.md Stack text.
- **Gate**: `scripts/verify --quick` green without Docker, and `scripts/verify --fast` on a `.tsx` file works.

**Phase 1 (parallel after T00): spikes, timeboxed to 1 day each. Each one updates research.md (UNVERIFIED → verified or changed).**
- **S1 Auth and links**: one email with code and link; `verifyOtp` with the token hash on RN; ES256 signing key locally and JWKS; `session_id` claim; `auth.sessions` columns; `[api] schemas = []`; `+native-intent` receives the fragment; `supabase status -o env` names; the `-x` list.
- **S2 e2e harness**: Release simulator build time; Maestro on iOS 26.5; Mailpit API; `simctl pbpaste` after the share-sheet Copy; `simctl ui` appearance and content_size; biometric match/nomatch via notifyutil; `simctl push` reaching expo-notifications; a personal-team device build for VoiceOver (D4).
- **S3 Navigation and lock**: tab re-press, scroll-to-top, prevent-remove on SDK 58; `setAccessibilityFocus` timing; the privacy cover in the app-switcher snapshot.
- **S4 Lint performance**: ESLint per-file time; if it's over budget, try `eslint_d`-style caching or move the literal rules into Biome GritQL.

**Phase 2 (parallel after T00; the spikes can still be running):**
- **T10 DB schema**: migrations 1–9 (data-model §8). → T00
- **T11 pgTAP tests-first**: helpers, 010, 020, 030, 040 against the data model (they fail until T10/T12). → T00
- **T12 `packages/contracts`**: zod API schemas, `links.ts` + tests, `push.ts`. → T00
- **T13 `packages/domain`**: dob, phone, relationship, activity rendering + tests. → T00
- **T14 `packages/theme`**: tokens + contrast tests. → T00
- **T15 `packages/eslint-plugin-local`**: rules + RuleTester tests, wired into `apps/mobile/eslint.config.mjs`. → T00

**Phase 3:**
- **T20 DB commands**: migration 10 plus pgTAP 050–060 passing. → T10, T11
- **T21 API core**: config, JWT verify, as-user transaction helper, SQLSTATE mapping, logging and redaction, rate limit, profile gate, the links-host routes and fallback page, plus their unit tests. → T12, S1
- **T22 Mobile UI kit**: ThemeProvider, primitives, `expectAccessible`, `fake-api.ts`, focus helpers. → T14, T15, T12

**Phase 4 (parallel):**
- **T30 API routes**: me, children, activity, invites, guardians, notices, push-registrations, with integration tests, including SC-003 and SC-005. → T20, T21
- **T31 API push dispatcher**: builder, senders, dispatcher loop, receipts, cleanup, consent check, with tests. → T20, T21
- **T32 API admin**: age-declined and the abandoned-sign-up sweep. → T21
- **T33 Mobile auth**: supabase client, secure storage, sign-in, code, magic-link handler, `+native-intent`, `pendingInvite`, profile setup and the 18+ gate. → T22, S1
- **T34 Mobile lock**: machine, LockGate, LockScreen, PrivacyCover, biometric offer, Account toggle. → T22, S3

**Phase 5 (parallel; each uses `fake-api.ts`, so none waits for T30):**
- **T40 Mobile Kids**: Kids list, Add child, Child profile (details, guardians, open invites, activity section), Edit child, remove, hand off and leave dialogs. → T22, T13
- **T41 Mobile invites**: Invite form and share sheet, Share again and Revoke, Accept invite, Confirm acceptance. → T22, T33
- **T42 Mobile Activity and Account**: Activity, Notice detail and target routing, Account (edit profile, notifications pre-prompt and switch, sign out, sign out everywhere), push registration client. → T22, T33

**Phase 6:**
- **T50 Maestro flows and runner**: flows written tests-first in the tests stage, made green here. → S2, T30–T42
- **T51 Recorded a11y and timing passes**: VoiceOver on a physical iPhone, TalkBack, Accessibility Inspector, SC-001/002 stopwatch, written to `verification/`. → T50
- **T52 Docs**: flip ADRs 0001–0009 to Accepted (after user approval), and check the CLAUDE.md Stack text against reality.

**Parallel groups**:
- {S1, S2, S3, S4, T10, T11, T12, T13, T14, T15}
- {T20, T21, T22}
- {T30, T31, T32, T33, T34}
- {T40, T41, T42}

**Strictly sequential chains**:
- T00 → everything
- T10 → T20 → T30
- T12 → T21 / T22
- S2 → T50 → T51

## Risks

| # | Risk | Likelihood / impact | Mitigation |
|---|---|---|---|
| R1 | `authz.current_adult_id()` depends on GoTrue's internal `auth.sessions` table and the `session_id` claim (**UNVERIFIED**). | Medium / high: if either is missing, sign-out-everywhere loses its immediate effect. | pgTAP `has_column` guards catch drift on CLI upgrades. Fallback: drop the session check and set `jwt_expiry = 300`, accepting a 5-minute window. Record it in ADR 0004. |
| R2 | Expo SDK 58 is about 2 months old, and the Router navigation core was reworked [S1]. The focus and scroll contract (FR-031) may need workarounds. | Medium / medium | Spike S3 runs first. Fallback is the React Navigation listeners through `useNavigation()`. |
| R3 | e2e build and run time is unmeasured. Simulator biometrics, Mailpit and pbpaste steps are unverified. Maestro's iOS 26.5 support is unverified. | Medium / medium: flaky e2e stalls the verify contract. | Spike S2. Turbo-cache the e2e task. The harness drives other actors through the API instead of UI. Decision D2 option (b) is the fallback. |
| R4 | OTP guessing is limited only per IP (SI-8). | Low / high | 10-minute single-use codes and 60-second resend. Revisit with `otp_length` 8 if abuse shows up. |
| R5 | Universal links don't fire from some in-app browsers (e.g. mail apps). | Medium / low | The fallback page's custom-scheme "Open in app" button. The 6-digit code works regardless. |
| R6 | No confirmed Expo DPA or push subprocessor schedule [S18]. | Medium / medium (counsel) | The payload carries no personal data. Direct APNs/FCM is the documented alternative [S17]. ADR 0008 names the trigger to switch. |
| R7 | ESLint per-file time exceeds the `--fast` budget. | Medium / low | Spike S4. Biome GritQL plugin or a lint daemon as fallbacks. |
| R8 | In-memory rate limits and dispatcher kicks assume a single API instance. | Low / low for the pilot | `skip locked` makes dispatch multi-instance safe. Move rate limits to Postgres when scaling out. |
| R9 | Two JS test runners (Vitest and Jest). | Certain / low | Jest only in `apps/mobile`. Shared logic lives in Vitest-tested packages. |
| R10 | Expiry is lazy, so stored `status` can say `pending` after expiry. | Certain / low | Every read goes through `guardian_invite_v.effective_status`. Reporting later must too (noted in data-model §3.6). |
| R11 | A hosted transaction pooler with postgres.js. | Medium / medium (later) | Use `prepare: false`. `set_config(…, true)` is transaction-local, so it's safe in transaction mode. Verified when hosting is chosen. |
| R12 | Basejump helpers 0.0.6 vs the Postgres version CLI 3.4 ships. | Low / low | Vendored, and our own helper covers sessions. Fix locally if needed. |

## Later ADRs (not decided by this slice)

- Payments and Connect configuration
- Platform monetization
- Sideline data model and offline sync (PowerSync spike)
- Sensitive documents pipeline and retention
- SMS/10DLC and messaging channels
- **Transactional email provider for Auth emails** (required before any hosted environment sends sign-in codes; Principle IX)
- API hosting and environments (staging/production, region)
- Error reporting and observability with personal-data scrubbing
- App-store release and OTA update policy
- Public registration link flow (app vs web)
- Admin MFA (slice 002, extends 0004)
- Scopes, memberships and cross-org grants (slices 002/003, extends 0002)
- Custody restrictions (slice 004)
- Retention periods
- AI assistant data boundaries

## Complexity Tracking

No constitution violations. Nothing to justify.
