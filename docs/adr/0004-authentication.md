# 0004. Authentication: email OTP and magic link, biometric unlock, sessions

- Status: Accepted (2026-11-29)
- Date: 2026-11-28
- Feature: specs/001-family-profiles

## Context

- FR-001 to FR-006:
  - passwordless email sign-in by 6-digit code or magic link;
  - codes expire in 10 minutes, are single-use, and are rate-limited;
  - biometric unlock of an existing session only;
  - sessions end after 30 days without use;
  - sign out on this phone and sign out everywhere;
  - 18+ confirmation.
- The constitution's admin-MFA constraint applies from slice 002, when admin roles exist.
- Supabase facts:
  - Magic link and OTP differ only in the email template.
  - `otp_length` is 6–10 and `otp_expiry` is configurable.
  - Verification is limited per IP (30 per 5 minutes by default).
  - Refresh tokens are single-use. Access tokens default to 1 h and can't be revoked before they expire.
  - Session time-box and inactivity timeout are Pro-plan features.
  - Asymmetric signing (ES256) is recommended, with a JWKS endpoint.
- SMS sign-in would need an SMS provider and consent work, so it's out of scope.

## Decision

- **Sign-in**:
  - `signInWithOtp({ email, shouldCreateUser: true })`.
  - One Magic Link email template carries the code (`{{ .Token }}`) and a link to `https://{LINKS_HOST}/auth/confirm#th={{ .TokenHash }}`, with the token in the fragment so it never reaches server logs.
  - The app verifies with `verifyOtp({ email, token, type: 'email' })` or `verifyOtp({ token_hash, type: 'email' })`.
  - Config: `otp_length = 6`, `otp_expiry = 600`, `max_frequency = "1m"`, `rate_limit.token_verifications = 30`.
  - Deep links use universal links and App Links on our domain, plus the `sportsmgmt://` custom scheme as a fallback (contract in `specs/001-family-profiles/contracts/links.md`).
- **Token storage**: the supabase-js session is stored in `expo-secure-store` with `WHEN_UNLOCKED_THIS_DEVICE_ONLY`, chunked over 2 KB. On the first launch after install, leftover keychain items are cleared. There's no AsyncStorage for secrets.
- **Biometric unlock is a UI gate over an existing session.**
  - It uses `expo-local-authentication` with `disableDeviceFallback: true`.
  - It locks at cold start and after more than 5 minutes in the background. Only AppState `background` counts; `inactive` (the Face ID sheet, Control Center) never locks, though the privacy cover does show on `inactive`.
  - It is offered on the first sign-in on each phone (installation) when biometrics are available and not yet enabled, not only after profile setup.
  - After 3 failures, or when biometrics are unavailable, the user is offered email sign-in, which signs out locally first.
  - A privacy cover hides content whenever the app is inactive.
  - It never replaces sign-in. It is not a SecureStore `requireAuthentication` key: Android invalidates those keys when biometrics change, and they prompt on every read.
- **Sessions**:
  - JWT expiry stays at 1 h, with refresh rotation on.
  - `auth.sessions.inactivity_timeout = "720h"` (30 days). This needs the Pro plan when hosted.
  - The client also enforces 30 days through a `lastActiveAt` value.
  - **Every database statement checks that the token's `session_id` is still in `auth.sessions`** (`authz.current_adult_id()`). Sign-out-everywhere (`signOut({ scope: 'global' })`) therefore cuts database access on every other phone at once, not at token expiry.
- **The API trusts Supabase JWTs.** It verifies them against the JWKS with jose, checking issuer, audience `authenticated`, and that `sub` and `session_id` are present. It runs queries as the user, so RLS applies (ADR 0001).
- **18+**: the profile-setup step records `age_confirmed_at` and `age_attestation_version`. An under-18 answer deletes the auth user through the Admin API and stores nothing else.
- **Admin MFA** is not in this slice. Slice 002 adds TOTP, or passkeys if Supabase supports them, which was unverified in 04, for admin and treasurer roles. It is enforced with `aal2` checks in `authz` and must work entirely on a phone, including recovery after a lost phone. That slice extends or supersedes this ADR.

## Alternatives considered

- **PKCE redirect magic links** (`exchangeCodeForSession`): the link is bound to the requesting device. They need a Supabase redirect hop and break when the email is opened on a different phone. The 10-minute single-use token makes the added binding low value.
- **Supabase's documented Expo example** (custom scheme plus `setSession` from URL query parameters): puts tokens in URL queries.
- **A short JWT (5 min) instead of the session check**: still leaves a revocation window, and adds refresh traffic.
- **SMS OTP**: cost, 10DLC registration and consent work (04 §2.1). Deferred.
- **Passkeys**: deferred. Supabase support was unverified.

## Consequences

- `authz.current_adult_id()` depends on GoTrue's internal `auth.sessions` table and the `session_id` claim. pgTAP `has_column` guards catch schema drift on CLI upgrades. Spike S1 closed the risk that motivated a fallback (a 5-minute `jwt_expiry` without the check): sign-out deletes the session rows and the check refuses the old token at once.
- Brute-force protection on codes is per IP only. Revisit with `otp_length = 8` if abuse appears.
- Hosted environments need a custom SMTP provider for Auth emails. That's a third-party data flow and a later ADR (Principle IX). Locally, Mailpit receives them.
- A links domain is needed for universal links (plan decision D1). Until then, only the custom scheme works.

## Amendment (2026-11-29)

Spike S1 confirmed the per-statement `auth.sessions` check works, so the planned fallback (drop the check, `jwt_expiry = 300`) was dropped and plan risk R1 closed. No change to the decision itself.

## Amendment (2026-12-20, specs/026-no-second-sign-in)

- The "Admin MFA" bullet and the constitution's admin-MFA constraint no longer apply: admins sign in like everyone else (ADR 0026).
