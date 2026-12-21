# 0011. Admin MFA: passkey by default, TOTP fallback, resets instead of recovery codes, DB-enforced freshness

- Status: Superseded by [0026](0026-no-admin-second-sign-in-step.md) (2026-12-20); was Accepted (2026-12-02, with the 006 spec)
- Date: 2026-11-30 (spike S1 measured 2026-12-01)
- Feature: specs/002-org-admin-mfa
- Extends: [0004](0004-authentication.md) (its "Admin MFA" bullet: "TOTP, or passkeys if Supabase supports them … enforced with `aal2` checks in `authz`"). This ADR replaces that bullet: enforcement reads the database, not the JWT's `aal`.

## Context

- Additional Constraints: org admin and treasurer roles must use MFA that works entirely on a phone, including recovery after a lost phone.
- 002 spec: passkey (Face ID / fingerprint, saved to the phone's password manager) by default; authenticator app only when a passkey can't be saved; no SMS; one factor per adult; check once per sign-in session and again every 7 days; co-admin reset; operator as last resort (recovery codes were in the first draft and were dropped 2026-12-01); 5 wrong tries in 15 minutes lock for 15 minutes and notify co-admins; every admin read and write refused by the service without a fresh check.
- Spike S1 (local GoTrue v2.198.0): WebAuthn and TOTP MFA both work through gotrue's `/factors` endpoints with a software ES256 authenticator (`none` attestation, origin `https://{rp_id}`); verify upgrades the same session to aal2; amr methods are `mfa/webauthn` and `totp`; a re-verify in the same session moves `auth.mfa_amr_claims.updated_at`; the Admin API deletes factors. gotrue needs `auth.webauthn` RP settings. Supabase's own recovery codes exist in auth-js but are hidden ("not yet publicly available"); we use none.
- React Native has no `navigator.credentials`; a native library produces the WebAuthn JSON.
- No domain and no Apple Developer Program yet: the real OS passkey sheet can't be exercised locally.

## Decision

- **Factors are gotrue's**: `webauthn` (passkey) and `totp`. gotrue stores the passkey public key and TOTP secret; we store no secret factor material.
- **Our API proxies every MFA call** (`/v1/mfa/enroll|challenge|verify`). It uses the caller's own token, supplies RP settings from config, checks a **database lockout** before verify, records failures, and on success records the check as `api_service` and returns gotrue's aal2 session to the app. The app never calls gotrue's `/factors` endpoints.
- **Freshness is decided in the database** by `authz.mfa_fresh()`, true only when: the session is live; the adult's active `app.mfa_factor` points at a verified `auth.mfa_factors` row; `app.mfa_check` holds a row for this session and factor passed within 7 days (proof the check went through our API); and `auth.mfa_amr_claims` has an `mfa/webauthn` or `totp` row for this session updated within 7 days and after the factor was created (gotrue's own proof). JWT `aal`/`amr` are not used for authorization.
- **No recovery codes (decision 2026-12-01)**: the first draft had ten single-use codes (80 bits, SHA-256, `/v1/mfa/recovery`). The user dropped them: a lost phone is fixed by a co-admin reset, or by the operator reset for a sole admin. Fewer secrets to show, store and leak; the cost is that a sole admin who loses their phone waits for the operator.
- **Resets** (co-admin, operator) mark our factor removed in one audited transaction (all sessions lose freshness at once) **and end the adult's sessions** (their `auth.sessions` rows are deleted: all of them, then delete the gotrue factor through the Admin API; a failed delete is harmless (untrusted) and cleaned up at the next enrolment. Ending the sessions matters: a stolen session left alive could enrol a factor of its own and be an admin again.
- **Enrolment adopts only its own factor**: the gotrue factor must be the adult's only one, created within the last hour and after their last factor removal or reset (`app.mfa_enrollable_factor`), so a leftover from before a reset is never adopted.
- **Lockout** (`app.mfa_failure`): 5 failures in 15 minutes lock for 15 minutes **from the 5th**, per adult, shared across API instances; the failure that locks is audited and notifies the adult and co-admins exactly once per lockout. Attempts are serialized per adult with an advisory lock and **reserved before gotrue is asked**, then settled or released, so parallel tries cannot overshoot the limit.
- **Passkeys on the phone**: `react-native-passkey` behind a `PasskeyClient` interface. RP ID = the links host (`LINKS_HOST`); iOS `webcredentials:` associated domain and AASA `webcredentials`; Android assetlinks `get_login_creds` and the `android:apk-key-hash:` origin in `rp_origins`.
- **e2e**: the e2e app variant swaps in a software authenticator (`@sm/test-authenticator`) through a Metro alias, so the whole server-verified path runs in Maestro; TOTP codes are computed by the runner. The real OS sheet is a manual, recorded check and a release blocker.
- **Wording**: "second sign-in step" on screen; the passkey prompt is "Confirm it's you for Admin", distinct from 001's biometric "Unlock", which never counts as a check.

## Alternatives considered

- **Our own WebAuthn/TOTP verification** (`@simplewebauthn/server`, RFC 6238): full control, but we'd store and protect TOTP secrets and own a security-critical verifier. Kept as the fallback behind the API's `MfaVerifier` interface if gotrue's WebAuthn MFA regresses.
- **App calls gotrue directly; API only records**: the per-admin lockout would depend on the client reporting its own failures.
- **Freshness from the JWT `amr` timestamp**: a reset wouldn't revoke an aal2 token until expiry, and tests would have to forge claims.
- **Freshness from `auth.mfa_amr_claims` alone**: counts checks done directly against gotrue, skipping our lockout.
- **Recovery codes** (ours, or Supabase's hidden ones; first draft): dropped 2026-12-01, see Decision.
- **SMS codes**: excluded by the spec (FR-009) and would bring SMS consent and TCPA work.

## Consequences

- gotrue answers a passkey assertion or attestation it cannot validate (a credential the adult doesn't own, a challenge it didn't issue, a bad signature) with **HTTP 500 `unexpected_failure`**, not a 4xx. For passkey answers the API treats that as a refusal and counts it as a wrong try (`apps/api/src/mfa/verifier.ts`, contracts/api.md); any other 5xx is not counted. If gotrue starts returning a proper 4xx this stays correct.

- authz depends on three gotrue tables (`auth.mfa_factors`, `auth.mfa_amr_claims`, `auth.sessions`, the last also written by resets); pgTAP GUARD tests pin their columns and the owner's read access, like `auth.sessions` in 0004.
- Residual risk: a holder of the admin's email session can try TOTP codes directly against gotrue. Measured on the local stack (research S5), gotrue applies **no** MFA verify rate limit (3000 tries in 16 s); hosted behaviour is unmeasured, and since every API call comes from one server IP a hosted per-IP limit would be shared by all users (release blockers 11 and 14). They still can't obtain a fresh check without our API. Hardening options: gotrue's MFA verification attempt hook (hosted plan tier unverified) or our own TOTP verifier.
- The RP ID is the links domain: choosing the real domain (decision D1) must happen before real admins enrol, because changing it orphans every passkey.
- Hosted projects must enable WebAuthn and TOTP MFA and set the RP settings in the dashboard (release blocker; plan availability unverified).
- Treasurer (004) and league admin (005) reuse this unchanged through `app.role_requires_mfa`.

## Amendment (2026-12-03, specs/007-office-staff)

- **One factor per person serves every club.** Registrar and treasurer need the second step too (007). A person's factor serves every org where they hold a role that needs MFA, so any of those orgs' admins with `admin_mfa.manage` may reset it (unchanged from 002, where an admin of two orgs already worked so), and the reset signs the person out everywhere.
- **The acting admin's name stays in the acting org.** MFA notices and activity in an org where the acting admin never held a membership read "An admin of another organization reset the second sign-in step for Tom Becker". The other orgs are still told, so their audit trail of who lost access stays complete (`app.notify_subject_orgs_admins`, migration 55; the org activity query). User ruling on the 007 security review.

## Amendment (2026-12-04, specs/008b-league-admin; takes effect when 008b merges)

- **One factor serves orgs and leagues.** Anyone holding an active role that needs MFA, org- or league-scoped, may enrol (`app.mfa_record_enrollment`); `app.my_mfa_status()` reports `admin_league_count` beside `admin_org_count`; the API refuses `not_admin` only when both are 0.
- **MFA audit names leagues too**: enrolment, lockout and reset entries carry the subject's leagues in `league_ids`, so league activity shows them. Notices are unchanged (org admins only; none to league admins until 008e).
- **A league-only admin's factor is reset only by the operator** (`mfa:reset`) until 008e adds league co-admin reset; org admins' `admin_mfa.manage` still covers org role holders only.
