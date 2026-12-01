# Research: Sign-in and family profiles (001)

**Date**: 2026-11-28 · **Plan**: [plan.md](plan.md) · **Spec**: [spec.md](spec.md)

Each item is laid out as Decision / Rationale / Alternatives. Facts carry a source (§S at the end) or a measurement from this machine. Anything not confirmed from an official source or a measurement is marked **UNVERIFIED**. When one of those is resolved in the spikes (plan.md §Sequencing, phase 1), update this file.

Measured on this machine on 2026-11-28: macOS 26.6.2 arm64; node v22.15.0; npm 10.9.2; corepack 0.32.0; Xcode 26.6 with iOS 26.5 and 17.0 simulator runtimes (iPhone 15, 15 Pro, 15 Pro Max, 15 Plus, SE 3rd gen); CocoaPods at /opt/homebrew/bin/pod; openjdk@17 at /opt/homebrew/opt/openjdk@17; jq at /usr/bin/jq; /bin/bash 3.2.57; Docker Desktop installed with the daemon not running; Android Studio installed, `~/Library/Android/sdk` has build-tools 34/36 and cmdline-tools, with `adb` and `emulator` not on PATH. Not installed: pnpm, Supabase CLI, psql, Maestro, eas-cli, shellcheck.

---

## R1. Client platform: Expo SDK 58 + Expo Router

- **Decision**: Expo SDK 58 (`expo ~58.1.0`, `expo-router ~58.0.33`, React Native 0.88.1, React 19.3.0, TypeScript ~6.0.3). Development builds and local release builds are used, not Expo Go. The app lives in `apps/mobile/src/app/` (Expo Router file routes).
- **Rationale**:
  - SDK 58 is the current stable SDK. npm `expo` latest is 58.1.0, and 58.0.0 was published 2026-09-29 (npm registry, measured). The changelog post is dated 2026-10-15 [S1].
  - The SDK 58 default template pins `typescript ~6.0.3`, `react-native 0.88.1` and `react 19.3.0` (`npm view expo-template-default@sdk-58`, measured).
  - Minimums are Xcode 26.4+ (26.6 installed), iOS 16.4+, Android compileSdk 37 / targetSdk 36, and Node 22.13+ [S2].
  - 04 §2.1 recommended SDK 57. SDK 58 has shipped since then, and 05 §7 requires Expo Router as the only client, so start on 58.
  - Expo Go is not used, because Face ID needs a development build [S3] and push needs a build with a projectId [S7].
- **Alternatives**:
  - SDK 57: older, and would need an upgrade within months.
  - Bare React Native: loses Continuous Native Generation (CNG), config plugins and the Router.
  - A separate Next.js web app: rejected by 05 §7. A later web target comes through Expo Router web.
- **Notes**:
  - SDK 58 reworked the Router navigation core and "removed most of the forked React Navigation API" [S1]. The tab re-press, scroll-to-top and scroll-restoration hooks the focus contract needs (FR-031) are **UNVERIFIED** on 58. Spike S3 covers them.
  - Foreground notifications now show by default unless `setNotificationHandler` says otherwise [S1].
  - TypeScript 7.0.2 is npm `latest`, but Expo's template and `typescript-eslint` (peer `typescript <6.1.0`) are on 6.0. The whole repo pins `~6.0.3`.

## R2. Backend shape: standalone TypeScript API + Supabase (Postgres, Auth)

- **Decision**:
  - `apps/api` is a Node 22 service on Hono 4 (`hono ^4.13`, `@hono/node-server ^2.1`).
  - It verifies Supabase access tokens and talks to Postgres directly with postgres.js (`postgres ^3.4.9`), running every user request inside a transaction as role `authenticated` with the caller's JWT claims set, so RLS applies.
  - **In this slice the mobile app uses Supabase only for Auth.** It never reads or writes tables through PostgREST. Every read and write goes through `apps/api`.
  - The app tables live in schemas (`app`, `audit`, `authz`) that PostgREST does not expose.
- **Rationale**:
  - **One surface to secure and test.** The API contract is the only data contract. RLS stays on every table as the second line, enforced because the API runs as the user, and the pgTAP matrix tests it directly.
  - Some operations need server-side code anyway:
    - invite token generation and hashing;
    - the Expo push access token (a secret);
    - deleting the auth user of someone who says they are under 18 (needs the Supabase secret key);
    - per-adult rate limiting and log redaction (FR-029).
  - Hono gives Web-standard `Request`/`Response` and `app.request()` for in-process integration tests, and runs on Node now or on another runtime later.
  - postgres.js gives real multi-statement transactions with `set_config('role', …, true)` and `set_config('request.jwt.claims', …, true)`, which is how Supabase's `auth.uid()` reads the caller.
  - postgres.js 4.0.0 was published 2026-10-29 (npm, measured). 3.4.9 is the mature line, so pin `^3.4.9` and revisit.
- **Alternatives**:
  - **Direct client reads through PostgREST + API for writes** (04 §2.2): fewer API endpoints, but two data paths, two contracts and a larger exposed surface. Revisit when offline sync (PowerSync) or realtime arrives.
  - **Fastify**: mature, but heavier. Its JSON-schema-first style duplicates zod.
  - **Supabase Edge Functions**: 2 s CPU limit and Deno (04 §2.1). Rejected for business logic.
  - **PostgREST RPC from the client for commands**: works, but puts the token secret, push secret and rate limiting nowhere.
- **Worker**: none in this slice. Push dispatch and receipt checks run as an in-process loop in `apps/api` (R9). It is safe with more than one instance because it claims rows with `FOR UPDATE SKIP LOCKED`. A separate `apps/worker` arrives with the first heavy or scheduled job (imports, document retention, report generation).

## R3. Sign-in: email OTP + magic link in one email

- **Decision**:
  - Supabase Auth `signInWithOtp({ email, options: { shouldCreateUser: true } })`.
  - One customised **Magic Link** email template carries both the 6-digit code (`{{ .Token }}`) and a link built on our links domain: `https://{LINKS_HOST}/auth/confirm#th={{ .TokenHash }}`.
  - The app signs in with `verifyOtp({ email, token, type: 'email' })` for the code, or `verifyOtp({ token_hash, type: 'email' })` for the link.
  - Config: `auth.email.otp_length = 6`, `auth.email.otp_expiry = 600` (FR-002: 10 minutes), `auth.email.max_frequency = "1m"`, `auth.rate_limit.token_verifications = 30` (per 5 minutes per IP).
- **Rationale**:
  - The two methods differ only in email content, and OTP is enabled by putting `{{ .Token }}` in the Magic Link template [S4].
  - The token-hash link with `verifyOtp({ token_hash, type: 'email' })` is the documented pattern for PKCE magic links [S4].
  - Config keys and defaults: `otp_length` is 6–10 with default 6, `otp_expiry` defaults to 3600, `max_frequency` defaults to "1m", and `token_verifications` defaults to 30 per 5 minutes per IP [S5].
  - Building the link ourselves avoids a redirect hop through Supabase's verify endpoint. It also lets the token sit in a URL **fragment**, which browsers never send to a server, so it can't land in our host's or a CDN's access logs (FR-029).
- **Alternatives**:
  - Supabase's documented Expo example uses a custom scheme and `setSession` from URL query params [S6]. That puts tokens in the URL query and depends on the Supabase redirect, so it is rejected.
  - The PKCE `exchangeCodeForSession` redirect flow: ties the link to the requesting device's code verifier. Stronger against forwarded links, but it needs a Supabase redirect and breaks when the email is opened on another phone. Not needed given the 10-minute single-use expiry.
- **UNVERIFIED (spike S1)**:
  - (a) Both `{{ .Token }}` and `{{ .TokenHash }}` in one email are valid at the same time, and using one invalidates the other.
  - (b) `verifyOtp({ token_hash, type: 'email' })` works from supabase-js on React Native without a PKCE verifier.
  - (c) The `otp_expiry` setting also changes other email links (invites, confirmations) [S4]. We use none of those.
- **Rate limiting (FR-002)**:
  - Supabase documents only per-IP verification limits [S5]. A per-email attempt cap is **UNVERIFIED**.
  - Mitigations: 10-minute expiry, single use, 60-second resend spacing. The residual risk is in plan.md §Risks.

## R4. Sessions, sign out everywhere, 30-day inactivity

- **Decision**:
  - Access token (JWT) expiry stays at the 1-hour default. Refresh-token rotation stays on (default reuse interval 10 s).
  - `auth.sessions.inactivity_timeout = "720h"` (30 days) in `supabase/config.jsonc`. The hosted project needs the Pro plan for this.
  - The client also keeps `lastActiveAt` in SecureStore and signs out locally if more than 30 days have passed.
  - "Sign out everywhere" = `DELETE /v1/push-registrations` (all mine), then `supabase.auth.signOut({ scope: 'global' })`.
  - **Every DB request checks that the JWT's `session_id` still exists in `auth.sessions`** (inside `authz.current_adult_id()`), so a revoked session loses data access at once rather than at token expiry.
- **Rationale**:
  - Supabase: refresh tokens never expire but are single-use, and the access token default is 1 h. Time-box, inactivity timeout and single-session controls are "only available on Pro Plans and up" [S8].
  - "There is no way to revoke a user's access token jwt until it expires" [S9]. Supabase suggests checking the session row: "When a user signs out, the sessions affected by the sign-out are removed from the database entirely" [S8].
  - `signOut` scopes are `global` (default), `local` and `others` [S9].
- **Alternatives**: a 5-minute JWT expiry. That means more refresh traffic, and it still leaves a 5-minute window. The DB session check gives zero window at one indexed lookup per statement.
- **UNVERIFIED**:
  - The access token carries a `session_id` claim that matches `auth.sessions.id`.
  - The `auth.sessions` columns used (`id`, `user_id`, `not_after`) are stable. They are GoTrue internals, so pgTAP `has_column` tests guard them (plan.md §Risks R1).
  - The local CLI enforces `inactivity_timeout`.

## R5. Deep links: universal/app links on our domain + custom scheme

- **Decision**:
  - Production links are `https://{LINKS_HOST}/i#t=<token>` (invite) and `https://{LINKS_HOST}/auth/confirm#th=<token_hash>` (magic link). They are iOS universal links and Android App Links (`autoVerify`).
  - The app also registers the custom scheme `sportsmgmt://` with the same paths. It is used by e2e tests, by the fallback page's "Open in app" button, and in local development.
  - `apps/api` serves `/.well-known/apple-app-site-association`, `/.well-known/assetlinks.json` and the two fallback HTML pages on `LINKS_HOST`.
  - `src/app/+native-intent.tsx` rewrites every incoming link to internal routes. The full contract is in [contracts/links.md](contracts/links.md).
- **Rationale**:
  - `https` links are reliably tappable in Messages, WhatsApp and email. Custom-scheme links often aren't. [UNVERIFIED per app; this is common knowledge, not cited.]
  - iOS needs `ios.associatedDomains: ["applinks:HOST"]` and an AASA file over HTTPS. The AASA is fetched at install or update and "does not refresh frequently" [S10].
  - Android needs intent filters with `autoVerify: true` and `assetlinks.json` served as `application/json` with the signing cert's SHA-256 [S11].
  - `+native-intent` exports `redirectSystemPath({ path, initial })`, runs outside app context, and must not throw [S12].
  - Fragments keep tokens out of server and CDN logs. The fallback page reads `location.hash` client-side only.
- **Alternatives**:
  - Custom scheme only: simplest, needs no domain. But links in shared messages may not be tappable, and there is no "open on your phone" page for computers (spec edge case).
  - Firebase Dynamic Links: shut down (common knowledge, UNVERIFIED date). Branch: a third party receiving link data, and against Principle IX minimalism.
- **UNVERIFIED (spikes S1/S2)**:
  - (a) `redirectSystemPath` receives the URL fragment intact.
  - (b) Universal links open the app on the iOS Simulator. A community report says they don't [S13], so e2e uses the custom scheme.
  - (c) The behaviour of links tapped inside in-app browsers (e.g. the Gmail app). The fallback page's "Open in app" button covers it.
- **Needs a user decision**: the links domain and the app identifiers (plan.md §Decisions D1).

## R6. Biometric unlock and token storage

- **Decision**:
  - Supabase session storage adapter on `expo-secure-store` (`~58.0.3`) with `keychainAccessible: WHEN_UNLOCKED_THIS_DEVICE_ONLY`. Values over 2 KB are chunked across keys.
  - Biometric unlock is a **UI gate** (`LockGate`) using `expo-local-authentication` (`~58.0.3`): `authenticateAsync({ promptMessage, disableDeviceFallback: true, fallbackLabel: '', cancelLabel })`.
  - The lock engages at cold start and after more than 5 minutes in background.
  - Three failed or cancelled attempts, or `not_enrolled` / `not_available` / `lockout`, show "Sign in with email instead". That signs out locally, clears the in-memory query cache, and goes to email sign-in.
  - A privacy cover renders whenever `AppState` is not `active` and the lock is enabled.
- **Rationale**:
  - FR-004: biometrics unlock an existing session and never replace sign-in. A UI gate over a session stored in the keychain does exactly that.
  - `requireAuthentication` on SecureStore was considered and rejected. On Android "keys are invalidated by the system when biometrics change", it prompts on every read [S14], and supabase-js reads storage on each refresh.
  - `disableDeviceFallback` and the error codes (`user_cancel`, `lockout`, `not_enrolled`, `not_available`, …) are from [S3].
  - Face ID needs `NSFaceIDUsageDescription` through the `faceIDPermission` plugin, and Face ID is unsupported in Expo Go [S3].
  - SecureStore enforces no size limit, but some older iOS versions rejected values over about 2048 bytes [S14]. Chunking avoids that.
  - On iOS, SecureStore data may survive an uninstall [S14]. On first launch after install (no `installationId` marker), the app clears stored sessions.
- **Alternatives**:
  - Passcode fallback (device PIN): the spec names biometrics or email only, so it is disabled.
  - AsyncStorage with an AES key in SecureStore (Supabase's "LargeSecureStore" pattern): an extra dependency for no gain once values are chunked.
- **UNVERIFIED**:
  - The privacy cover actually hides content in the iOS app-switcher snapshot (spike S3).
  - Simulating Face ID match/no-match on the iOS 26.5 simulator via `xcrun simctl spawn booted notifyutil -p com.apple.BiometricKit_Sim.pearl.match` / `.nomatch` (spike S2).

## R7. API authentication of requests

- **Decision**:
  - The API verifies `Authorization: Bearer <access token>` with `jose` (`^6.2`): `createRemoteJWKSet(new URL(SUPABASE_URL + '/auth/v1/.well-known/jwks.json'))`, then `jwtVerify(token, jwks, { issuer: SUPABASE_URL + '/auth/v1', audience: 'authenticated' })`.
  - It requires `sub`, `role = 'authenticated'` and `session_id`.
  - The verified claims are passed to Postgres with `set_config('request.jwt.claims', <json>, true)`.
  - The local stack is configured with an ES256 signing key (`supabase gen signing-key`, then `auth.signing_keys_path`). If S1 finds the local CLI can't, the fallback is HS256 with the local JWT secret, allowed only when `NODE_ENV !== 'production'`.
- **Rationale**: Supabase recommends asymmetric keys (ES256 preferred). The JWKS endpoint is `/auth/v1/.well-known/jwks.json`, cached 10 min at the edge [S15]. Legacy `anon` / `service_role` JWT keys are "no longer recommended", and the new publishable (`sb_publishable_…`) and secret (`sb_secret_…`) keys are independent of JWT signing [S15].
- **UNVERIFIED (S1)**: `supabase gen signing-key` and `signing_keys_path` on CLI 3.4.0. The config page I fetched doesn't list them [S5].

## R8. Authorization model in Postgres

- **Decision**:
  - Relationship table `app.guardianship` plus `authz.*` functions declared `STABLE SECURITY DEFINER` with `set search_path = ''`.
  - RLS SELECT policies call them in set form, for example `child_id in (select authz.my_active_child_ids())`, so they are evaluated once per statement.
  - No INSERT/UPDATE/DELETE grants to `anon`, `authenticated` or `service_role` on any app table. Every write goes through `app.*` command functions (`SECURITY DEFINER`). Those functions check `authz.*`, enforce state rules, and write the audit entry, notices and push outbox rows in the same transaction.
  - Invariants are enforced by constraints and triggers independent of the command functions ([data-model.md](data-model.md) §5).
- **Rationale**: this follows 04 §2.2 and Supabase's RLS guidance: wrap function calls in `(select …)`, use `SECURITY DEFINER` with an empty `search_path` for cross-table checks, avoid mutually referencing policies (42P17), and don't put role grants in JWT claims (04 §2.1). With no claim caching, removal takes effect on the next statement (FR-021, SC-003).
- **Alternatives**:
  - RLS write policies (INSERT/UPDATE WITH CHECK): state transitions that touch two rows (handoff) and the "exactly one audit entry per event" rule (SC-005) are awkward to express.
  - OpenFGA / Cerbos: a second source of truth (04 §2.2).

## R9. Push notifications: Expo push service

- **Decision**:
  - Expo push service through `expo-server-sdk` (`^8.0.0`, Node ≥22.12) from the in-process dispatcher in `apps/api`.
  - Enhanced push security is on (`EXPO_ACCESS_TOKEN`).
  - The payload carries a fixed generic title and body and `data: { v: 1, noticeId }` only ([contracts/push.md](contracts/push.md)).
  - Receipts are checked about 15 minutes after send. `DeviceNotRegistered` deletes the registration.
- **Rationale**:
  - Free, with 600 notifications/s per project, 100 messages per request and a 4096-byte payload limit. Receipts are cleared after 24 h, and the recommendation is to check them after 15 min [S16].
  - "Expo doesn't store the contents of push notifications any longer than it takes to deliver them … stored only in memory and in message queues, not in databases" [S17].
  - Tokens never expire but can change, for example on an Android reinstall [S17].
  - Sending directly via FCM/APNs is possible with `getDevicePushTokenAsync` [S17].
  - `getExpoPushTokenAsync` needs the EAS `projectId`. iOS credentials need a paid Apple Developer account [S7].
- **Alternatives**:
  - Direct APNs + FCM: one less processor (Expo), but we'd own two provider integrations and credentials. Revisit if Expo's terms don't satisfy counsel.
  - OneSignal: free mobile push capped at 1,000 MAU from Sept/Oct 2026 (04 §2.4). It also adds analytics we don't want (Principle IX).
- **UNVERIFIED**:
  - A standard Expo DPA and push subprocessor list. Search results show Expo's privacy pages but no clear push subprocessor schedule; get it from Expo [S18].
  - Whether an iOS Simulator can obtain an Expo push token without APNs credentials. Not needed: e2e uses a fake sender plus `xcrun simctl push` to simulate taps.

## R10. Consent for push (Principle VII)

- **Decision**:
  - Before the OS permission prompt, the app shows a pre-prompt screen with versioned wording (`push.guardian_notices.v1`).
  - Turning push on records an `app.consent_event` (adult, channel `push`, purpose `guardian_notices`, granted, wording version, installation). Turning it off in Account → "Notifications on this phone" records a revoking event and deletes that installation's push registration in the same transaction.
  - The dispatcher sends only when the latest consent event for (adult, push, guardian_notices, installation) is `granted`.
- **Rationale**: Principle VII requires consent per guardian, per channel and per purpose, with timestamp and wording version, and opt-out before the next send. The spec's entity list doesn't name consent (plan.md §Spec issues SI-1).
- **Alternatives**: treat the OS permission as consent. That records no wording version or timestamp, so it fails the Principle VII check.

## R11. Audit log

- **Decision**:
  - `audit.entry` holds guardian-visible before/after values, and `audit.entry_sensitive` holds sensitive ones (DOB, phone, an invitee's intended contact). No app role can read `entry_sensitive` in this slice.
  - Append-only by three layers:
    - no UPDATE/DELETE/TRUNCATE privilege for any app role;
    - BEFORE UPDATE/DELETE row triggers and a BEFORE TRUNCATE statement trigger that raise;
    - no FKs *from* audit tables, so cascades can't try to update them.
  - A deferred constraint trigger on every covered table fails the transaction if no audit entry was written in that transaction (`txid_current()`).
- **Rationale**: Principle IV and FR-026/027. The split keeps Principle II (sensitive values in separate tables) while still recording before/after values. Activity shows "date of birth changed" and never the values.
- **Alternatives**:
  - Generic row triggers writing one entry per row: violates "exactly one audit entry per event" (SC-005) for multi-row events such as handoff.
  - pgaudit: logs statements rather than domain events, and writes them to server logs, where personal data must not go.

## R12. Theme tokens and the literal check (FR-032)

- **Decision**:
  - `packages/theme` holds tokens by role for light and dark ([contracts/theme-tokens.md](contracts/theme-tokens.md)).
  - Screens use primitives from `apps/mobile/src/ui/` plus `useTheme()`.
  - A local ESLint plugin (`packages/eslint-plugin-local`) fails on:
    - colour literals;
    - numeric or string literals for colour, font, type size, spacing and radius style properties;
    - importing raw `Text`, `Pressable`, `TextInput` or `Touchable*` from `react-native` outside `src/ui/`;
    - `allowFontScaling={false}`.
  - ESLint 9.39 flat config with `@typescript-eslint/parser 8.74` (no type-aware rules, to keep it fast) and `eslint-plugin-react-hooks 7.1`. ESLint runs only on `apps/mobile/src/**`. Biome 2.6 does formatting and general lint everywhere.
- **Rationale**:
  - Biome is fast enough for the per-edit hook (04 §2.9).
  - The token rules need AST selectors and a rule tester. ESLint's local-plugin model is mature, and Biome's GritQL plugins are **UNVERIFIED** for these patterns.
  - `eslint-plugin-react-native-a11y` 3.5.1 declares peer `eslint ^3–^8` (npm, measured), so it is not used. Our rules cover the a11y basics we need.
  - `eslint-config-expo` 58 pulls `eslint-plugin-import` / `eslint-plugin-react`, which slows startup. Not used.
- **UNVERIFIED (spike S4)**: ESLint per-file time on one `.tsx` within the ~2 s `--fast` budget.

## R13. Accessibility checks (FR-030, SC-006)

- **Decision**: automated checks at four levels, plus recorded manual passes.
  1. Types and lint: primitives require an accessible label (`label: string` is required, not optional), and the lint rules from R12 apply.
  2. Token contrast test (Vitest, `packages/theme`): every declared foreground/background pair meets WCAG 2.1 AA in light and dark. That is 4.5:1 for body text, and 3:1 for large text and UI components and focus indicators.
  3. Component tests (jest-expo + `@testing-library/react-native` 14.1). A shared `expectAccessible(screen)` helper walks the host tree and checks:
     - every pressable has a role and an accessible name;
     - every `TextInput` has a label;
     - images are labelled or hidden;
     - each screen has exactly one `header`-role title;
     - no element sets `allowFontScaling={false}`;
     - every pressable's `minHeight` and `minWidth` come from `size.minTapTarget` (44).
     Each screen is rendered in light and dark.
  4. Maestro flows run once in light and once in dark appearance (`xcrun simctl ui booted appearance dark`), and once at the largest Dynamic Type size (`xcrun simctl ui booted content_size accessibility-extra-extra-extra-large`, **UNVERIFIED** value names, spike S2). Key controls must be visible and tappable by accessibility label.
  5. Manual, recorded in `specs/001-family-profiles/verification/a11y-pass.md`:
     - Xcode Accessibility Inspector audit per screen on the simulator;
     - a **VoiceOver pass on a physical iPhone**, because VoiceOver isn't available in the iOS Simulator (Apple forum [S19]);
     - a TalkBack pass on an Android emulator with a Google Play image, or on a device.
- **Rationale**: no maintained axe-style runtime engine for React Native was confirmed. `react-native-accessibility-engine` 3.2.0 targets react-test-renderer on React <18 [S20], and Deque's axe DevTools Mobile is commercial [S20]. Contrast is checkable exactly because screens can only use tokens.
- **Alternatives**: Deque axe DevTools Mobile (paid, Appium/XCUI). Revisit before a public-entity sale that needs a VPAT (03 §3.11).

## R14. Tests and tooling

- **Decision**:
  - **pgTAP**: `supabase test db`. It runs `pg_prove` in a container, each file in its own rolled-back transaction, and needs the local stack [S21].
  - **Basejump `supabase_test_helpers` 0.0.6** (MIT) is vendored into `supabase/tests/database/00000_supabase_test_helpers.sql` (manual install), not fetched through dbdev at test time [S22]. Tests stay hermetic and offline.
  - Our helper `tests.authenticate_as_adult(identifier)` also inserts an `auth.sessions` row and sets `session_id` in the claims. Basejump's `authenticate_as` doesn't set `session_id` [S22].
  - **Vitest 5.1** for packages and the API. API integration tests use real local GoTrue sessions, minted by admin `generateLink` and then `verifyOtp` with the token hash.
  - **Jest 30 + jest-expo ~58.0.16 + RNTL 14.1** for mobile components. Vitest can't run React Native faithfully.
  - **Maestro CLI** for e2e against a local **Release** simulator build (`expo prebuild` + `xcodebuild`), so no Metro or dev launcher is involved. Community reports say `launchApp` on a dev build lands on the dev launcher [S23].
- **Supabase CLI 3.4.0** (published 2026-11-24) is a root devDependency, so no global install is needed. `supabase db lint --fail-on warning` and `supabase db advisors --fail-on warn` are available [S24]. `supabase start -x <services>` excludes containers [S24]. Flags deprecated in v3 (`--local`, `--db-url`, `--linked`) are not used [S21].
- **Maestro**: install via Homebrew (`brew tap mobile-dev-inc/tap`, `brew trust --formula mobile-dev-inc/tap/maestro`, `brew install mobile-dev-inc/tap/maestro`) or the curl script. Needs Java 17+ [S25].
  - Maestro's docs list Android API levels 29, 30, 31, 33 and 34, with 35/36 "arriving in Q2 2026" [S26]. The TalkBack emulator uses API 34.
  - Maestro's iOS 26.5 runtime support is **UNVERIFIED** (S2).
- **Mailpit** (local email, `[local_smtp]`, web port 54324 [S5]): the e2e runner reads codes and links from its REST API (`/api/v1/messages`, **UNVERIFIED** path, S2).
- **pnpm 12.23.0** through corepack (`packageManager` field). `nodeLinker: hoisted` goes in `pnpm-workspace.yaml`: Expo recommends disabling isolated deps for pnpm [S27], and pnpm puts linker settings only in `pnpm-workspace.yaml` [S28]. Build-script approval is `allowBuilds` in `pnpm-workspace.yaml` [S28] (syntax **UNVERIFIED**; use `pnpm approve-builds`).
- **Turborepo 2.11** for task graph and caching.

## R15. Data API exposure

- **Decision**: `supabase/config.jsonc` sets `[api] schemas = []` and `extra_search_path = []` (PostgREST exposes no schema), and the `pg_graphql` extension is dropped. Tables are not added to the `supabase_realtime` publication.
- **Rationale**: follows from R2. The app tables are unreachable except through the API's DB connection. **UNVERIFIED (S1)**: an empty `schemas` list is accepted. Fallback: expose only an empty `public` schema with `revoke all` from `anon` and `authenticated`.

---

## Sources (accessed 2026-11-28)

Several Supabase pages contained text addressed to AI agents asking them to file feedback reports. It was ignored as page content.

- [S1] Expo SDK 58 changelog: https://expo.dev/changelog/sdk-58
- [S2] Expo SDK versions/compatibility: https://docs.expo.dev/versions/latest/
- [S3] expo-local-authentication: https://docs.expo.dev/versions/latest/sdk/local-authentication/
- [S4] Supabase passwordless email: https://supabase.com/docs/guides/auth/auth-email-passwordless
- [S5] Supabase CLI config reference: https://supabase.com/docs/guides/local-development/cli/config
- [S6] Supabase native mobile deep linking: https://supabase.com/docs/guides/auth/native-mobile-deep-linking
- [S7] Expo push setup: https://docs.expo.dev/push-notifications/push-notifications-setup/
- [S8] Supabase sessions: https://supabase.com/docs/guides/auth/sessions
- [S9] supabase-js signOut: https://supabase.com/docs/reference/javascript/auth-signout
- [S10] Expo iOS universal links: https://docs.expo.dev/linking/ios-universal-links/
- [S11] Expo Android App Links: https://docs.expo.dev/linking/android-app-links/
- [S12] Expo Router +native-intent: https://docs.expo.dev/router/advanced/native-intent/
- [S13] Expo forum, universal links in the iOS simulator: https://forums.expo.dev/t/universal-deep-links-without-a-custom-scheme-in-ios-simulator/37585
- [S14] expo-secure-store: https://docs.expo.dev/versions/latest/sdk/securestore/
- [S15] Supabase JWT signing keys: https://supabase.com/docs/guides/auth/signing-keys
- [S16] Expo sending notifications: https://docs.expo.dev/push-notifications/sending-notifications/
- [S17] Expo push FAQ: https://docs.expo.dev/push-notifications/faq/
- [S18] Expo privacy (search results only, not fetched in full): https://expo.dev/privacy-explained · https://expo.dev/privacy · https://expo.dev/privacy/subprocessors · https://expo.dev/trust
- [S19] Apple Developer Forums, VoiceOver in the Simulator: https://developer.apple.com/forums/thread/83458
- [S20] RN a11y tooling: https://app.unpkg.com/react-native-accessibility-engine@3.2.0/files/README.md · https://www.deque.com/axe/devtools/mobile-accessibility/react-native/
- [S21] `supabase test db`: https://supabase.com/docs/reference/cli/supabase-test-db · https://supabase.com/docs/guides/database/testing
- [S22] Basejump test helpers: https://github.com/usebasejump/supabase-test-helpers · https://supabase.com/docs/guides/local-development/testing/pgtap-extended
- [S23] Maestro + Expo dev builds (blog, community): https://maestro.dev/blog/running-maestro-ui-tests-in-an-expo-development-builds
- [S24] `supabase db lint` / `db advisors` / `start -x`: https://supabase.com/docs/reference/cli/supabase-db-lint
- [S25] Maestro CLI install: https://docs.maestro.dev/maestro-cli/how-to-install-maestro-cli
- [S26] Maestro getting started: https://docs.maestro.dev/getting-started/installing-maestro
- [S27] Expo monorepos: https://docs.expo.dev/guides/monorepos/
- [S28] pnpm settings: https://pnpm.io/settings
- [S29] Expo EAS e2e with Maestro: https://docs.expo.dev/eas/workflows/examples/e2e-tests/
- npm registry versions: measured with `npm view <pkg> version` on 2026-11-28. Values are listed in plan.md §Technical Context.

## Spike S4: lint performance (2026-11-29, measured)

- **Method:** `scripts/verify --fast` (Biome `check --write` + ESLint `--cache`, syntax-only rules, no type info) on 1, 5 and 20 throwaway ~50-line `.tsx` screens; cache deleted for cold runs. Apple Silicon Mac, Node 22.15, ESLint 9.39.
- **Results:** 1 file: 1.08 s cold / 0.54 s warm / 0.58 s after one edit. 5 files: 0.64 / 0.63 / 0.66 s. 20 files: 0.88 / 1.08 / 0.74 s. ESLint alone on 20 files without cache: 0.70 s.
- **Verdict:** within the ~2 s budget at every size (worst ≈1.1 s). **Risk R7 retired**; no Biome GritQL plugin or lint daemon needed. Re-measure if type-aware rules are added.
- **Rule names as built:** `local/no-color-literal`, `local/no-style-literal`, `local/no-raw-rn-primitives`, `local/no-disable-font-scaling` (contract updated from `no-font-scaling-off`). `local/pressable-needs-label` moves to T032. Known gap: style objects built outside `StyleSheet.create`, `makeStyles` or `style`/`*Style` props (e.g. `const s: ViewStyle = {...}`) aren't checked.

## Spike S1: auth, links and the local stack (2026-11-29, measured)

Stack: Supabase CLI 3.4.0, Docker 24.0.6, Postgres 17.12, GoTrue v2.198.0, PostgREST v16.6, Kong 2.8.1, Mailpit v1.31.3, supabase-js 2.119, jose 6.2.

- **`supabase start`: Verified.** Works on Docker 24.0.6. Exclude list now `studio,imgproxy,storage-api,realtime,edge-runtime,logflare,vector,supavisor,postgrest,postgres-meta`; Auth, Kong, Postgres and Mailpit run. Cold start ≈3 min (image pulls incl. excluded services, ECR rate-limit retries); warm ≈18–20 s. `stop` keeps a DB backup; clean runs use `db reset` or `stop --no-backup`. Non-TTY `start`/`status` stdout prints keys and the DB password: never log it (`scripts/verify` sends it to /dev/null).
- **R15 `api.schemas = []`: Changed.** PostgREST falls back to exposing `public` (probe table readable with the publishable key). Guard = PostgREST not running locally; Data API off when hosted; nothing in `public` (ADR 0001 updated). `extra_search_path = []` had no observable effect.
- **R3 email OTP: Verified.** One email (custom `magic_link.html`, `content_path` resolves) carries the 6-digit code and `https://<links host>/auth/confirm#th=<56 hex>`. `verifyOtp({email, token, type:'email'})` and `verifyOtp({token_hash, type:'email'})` both work (Node; RN not tested). Code and link are one single-use token: using either invalidates the other (both orders checked). Local `rate_limit.email_sent` is ignored (CLI sets 360000); `max_frequency` 60 s applies per address; `GOTRUE_RATE_LIMIT_OTP=30`. Per-account attempt cap still unverified.
- **Mailpit API:** `MAILPIT_URL` (port 54324). `GET /api/v1/messages` → `{total, …, messages:[{ID, To:[{Address}], Subject, Created, …}]}`, newest first; `GET /api/v1/message/{ID}` → `{…, Text, HTML}`.
- **R7 JWT: Verified.** Local Auth signs ES256 with no extra config; JWKS at `API_URL + '/auth/v1/.well-known/jwks.json'`; issuer `API_URL + '/auth/v1'`, audience `authenticated`. Claims include `sub, role, aal, amr, session_id`. The HS256 fallback isn't needed locally.
- **R1 `auth.sessions`: Verified, risk closed.** Columns include `id, user_id, not_after, refreshed_at, aal`. Global sign-out deletes the user's session rows (and refresh tokens); the data-model §6.1 `exists(...)` check flips true → false at once. `not_after` is NULL locally (only time-boxed Pro sessions set it); keep the check. Inactivity timeout (`720h`) reaches GoTrue and bites at refresh only (row stays); with a 1 h access token, an idle session can't be used more than 1 h past its last refresh. Hosted Pro enforcement still unverified.
- **`supabase status -o env` names:** `ANON_KEY, API_URL, DB_URL, JWT_SECRET, MAILPIT_URL, PUBLISHABLE_KEY, SECRET_KEY, SERVICE_ROLE_KEY` (no `REST_URL`/`GRAPHQL_URL` with PostgREST excluded). Stopped-services notice goes to stderr.
- **Personas: Verified.** `admin.generateLink({type:'magiclink', email})` with `SECRET_KEY` → `properties.hashed_token`; `verifyOtp({token_hash, type:'email'})` → full session with a real `auth.sessions` row. Sends no email; not subject to `max_frequency`; creates the user if missing.
- **Basejump 0.0.6 with `supabase test db`: Changed.** Drop the first two lines (`\echo`/`\quit`) and append a one-test plan, or pg_prove fails ("No plan found"). Then it passes on Postgres 17.12 (≈3 s). The helpers' `tests` schema persists in the dev DB between runs.
- **Links:** email href matches contracts/links.md exactly.
- **Unexplored option:** the CLI's `experimental.stack` mode (one stack per worktree, no fixed ports) could let parallel lanes each run a DB; not tried.

## Spikes S2 (e2e harness) and S3 (navigation and lock) (2026-11-29, measured)

Expo 58.1, expo-router 58.0.33, RN 0.88.1, Xcode 26.6, iOS 26.5, Maestro 2.13.0.

**S2**
- **Release simulator build: Verified.** Use `expo prebuild` + `xcodebuild -workspace ios/<App>.xcworkspace -scheme <App> -configuration Release -sdk iphonesimulator -destination 'id=<udid>' -derivedDataPath <dir>` + `xcrun simctl install`. Not `expo run:ios` (its Simulator-open step needs Accessibility permission and exits 1), and not `generic/platform=iOS Simulator` (builds two architectures). Times: first ever 743 s (incl. prebuild, pods, RN/Hermes downloads); clean 329 s; warm no change 25 s; warm one-line JS change 17 s. Android release APK cold on JDK 21: 436 s.
- **Maestro on iOS 26.5: Verified.** iPhone 15 and SE (3rd gen) aren't preinstalled on the 26.5 runtime; the runner creates them with `xcrun simctl create`. ~20 s fixed cost per `maestro test` process; batched directories run ~9–18 s per flow. Flakes seen (a lost alert on a fresh SE, a dropped XCTest connection after Face ID): runner needs a warm-up flow and retry. Set `MAESTRO_CLI_NO_ANALYTICS=1` and `MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED=true`.
- **Biometrics: Verified.** `xcrun simctl spawn <udid> notifyutil -s com.apple.BiometricKit.enrollmentChanged 1` then `-p com.apple.BiometricKit.enrollmentChanged`; match `-p com.apple.BiometricKit_Sim.pearl.match`; non-match `…pearl.nomatch` (Cancel → `user_cancel`). Send only after the prompt is on screen (~1.5 s). Maestro can't run shell: the runner sends these (between segments, or via a local helper hit by `runScript`). **AppState goes `inactive` (not `background`) while the Face ID sheet is up.**
- **Share sheet: Changed.** Maestro can't tap the sheet's Copy by text or id (only by screen point, device-specific). The invite screen gets an in-app "Copy link" (`expo-clipboard`); the runner reads it with `xcrun simctl pbpaste`. The share sheet stays a manual check.
- **Appearance / content size: Changed.** `simctl ui appearance dark` applies live; `content_size` applies only after the app relaunches. JS tab bar labels didn't scale with Dynamic Type (risk for FR-030).
- **`simctl push`: Verified.** Reaches expo-notifications in a Release build. In simulator `.apns` fixtures the data must sit under `"body"` (`{"aps":{…},"body":{"v":1,"noticeId":"…"}}`) to appear as `content.data`. Tapping the banner isn't automatable (SpringBoard); cover the response path with `simctl openurl` to the notice route plus a unit test. The response listener belongs at the root layout.
- **Personal-team device build (D4): still unverified; needs the user's Apple ID in Xcode.** `expo-notifications` adds `aps-environment` automatically; a `withEntitlementsPlist` plugin that deletes it (and no `associatedDomains`) yields an empty entitlements file for a `personal` variant, which must not request a push token.
- **JDK: Verified.** Maestro runs on JDK 17, 21 and 27; the Android Gradle release build works on JDK 21.

**S3**
- **Tab re-press: Verified.** `Tabs` from `expo-router/js-tabs` (the root `Tabs` export is deprecated in SDK 58) plus `useScrollToTop(ref)`: first press on the current tab pops to the root (offset kept), second press scrolls to the top. Matches the spec contract ("pressed again on the root scrolls to the top"). `expo-router/native-tabs` not tried; it may fix the tab-label Dynamic Type issue.
- **Discard confirmation: Changed.** `usePreventRemove(dirty, cb)`; call `repeat()` from the callback's `{ data, repeat }` to leave. `navigation.dispatch(data.action)` loops in SDK 58. Swipe-back untested.
- **Initial focus: partly measured.** `findNodeHandle(ref)` is non-null at +0 ms in `useFocusEffect`; whether VoiceOver/TalkBack moves needs the device passes.
- **Scroll restore: Verified** (Back and tab switching keep offsets, default native stack).
- **Privacy cover: Verified on the simulator** (read from the SplashBoard snapshot; shows on `inactive`). Device and Android recents untested.
