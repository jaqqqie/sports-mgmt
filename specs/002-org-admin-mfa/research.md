# Research: Org admin with MFA (002)

**Date**: 2026-11-30 (spike S1 run 2026-12-01) · **Plan**: [plan.md](plan.md) · **Spec**: [spec.md](spec.md)

Decision / Rationale / Alternatives, as in 001. Facts carry a source (§Sources) or a measurement. Anything not confirmed is **UNVERIFIED** with the spike that settles it. The user delegated every open decision to the planning session (2026-11-30); each one is recorded here with what it gives up.

Stack facts reused from 001 research (measured 2026-11-29): Supabase CLI 3.4.0, Postgres 17.12, GoTrue v2.198.0, Kong 2.8.1, supabase-js / auth-js 2.119.2, Expo 58.1, RN 0.88.1, Maestro 2.13.0.

---

## R1. Structure: typed tables, org-level memberships, no closure table

- **Decision**:
  - `app.league(id, name)` and `app.organization(id, league_id not null, name)` as ordinary typed tables. Slice 003 adds `app.team(id, organization_id not null, …)` the same way.
  - Roles held inside an org live in **`app.membership(organization_id not null, adult_id, role, status, …)`**. 004's team-scoped roles (coach) add a nullable `team_id` with a composite FK `(team_id, organization_id) → app.team(id, organization_id)`, so every membership row still names its org.
  - League-level roles (005) go in a **separate** `app.league_membership`, not in `app.membership`.
  - No polymorphic `scope` table and no ancestor closure table.
- **Rationale**:
  - Constitution I says access across organizations, "a league seeing member orgs" included, must go through explicit, scoped, expiring grants; shared league membership is not enough. So the tree never grants access downward from league to org. The only inheritance left is org → team, and `team.organization_id` answers that with one indexed column. A closure table would compute an inheritance the constitution forbids.
  - Keeping `organization_id not null` on every membership makes every org-data policy the same shape: `organization_id in (select authz.my_admin_org_ids_mfa())`.
  - Typed FKs give real referential integrity; a polymorphic `scope_id` can't say "this must be an org".
- **Alternatives**:
  - **Polymorphic `app.scope(id, kind, parent_id)` + `scope_ancestor` closure** (ADR 0002's sketch, 04 §2.2): generic `has_scope_role(scope, roles)`, but it invites implicit league → org access, every policy needs a join through the scope table, and integrity is by trigger. Rejected; ADR 0010 supersedes that bullet of ADR 0002.
  - **One membership table with a nullable typed column per level** (`league_id | organization_id | team_id`, exactly one set): one table, but org policies must handle the league rows, and the "league sees nothing implicitly" rule becomes a per-policy discipline. Rejected for 005's separate table.
- **Gives up**: a generic "roles at any level" query; 005 writes its own league policies.

## R2. Admin memberships and invites mirror 001's guardianship and invites

- **Decision**: `app.membership` mirrors `app.guardianship` (status `active/removed/left`, `ended_by`, history rows kept, re-adding makes a new row). `app.admin_invite` mirrors `app.guardian_invite`: hashed 256-bit token, contact in a separate table (`app.admin_invite_contact`, readable only by MFA-fresh admins of the org), the same `app.invite_status` values, 7-day link expiry, 7-day acceptance expiry, lazy expiry through `app.invite_effective_status`, Share again rotates the token, share sheet only (FR-013: no texts).
  - New: `inviter_kind` (`adult`|`operator`). An operator invite goes `pending → confirmed` on accept (US1-2); an adult invite goes `pending → awaiting_confirmation → confirmed|rejected` (FR-016).
  - All admins are equal (FR-012): every admin command checks "active admin of this org with a fresh check", never a primary.
- **Rationale**: one pattern for the team to learn; 001's invariants (state machine trigger, limit trigger, audit coverage) are proven by tests and carry over with small changes.
- **Alternatives**: one generic invite table for guardians and admins (`target_kind`): saves one table but mixes two sensitivity tiers (child-scoped vs org-scoped contacts) under one policy. Rejected.

## R3. Operator commands: `ops` schema + `sm_operator` login role + a CLI in `apps/api`

- **Decision**:
  - SQL functions in a new schema **`ops`**, `SECURITY DEFINER`, executable **only by the login role `sm_operator`**. `authenticated`, `api_service`, `anon` and `service_role` have no `usage` on `ops` and no `execute` on its functions; `api_service` is not a member of `sm_operator` (catalog guards, pgTAP 010).
  - Each `ops.*` function starts with `ops.require_operator()` (`pg_has_role(session_user, 'sm_operator', 'MEMBER')`, else 42501) and sets the transaction-local GUC `app.actor = 'operator'`, which the last-admin backstop trigger honours only together with that membership check (data-model §5.2).
  - A CLI, `pnpm --filter @sm/api operator <command>` (`apps/api/src/operator/cli.ts`, run with `tsx`), connects with `OPERATOR_DATABASE_URL` as `sm_operator`, generates invite tokens (same code as 001's invites), prints links, and calls the Auth Admin API (secret key) to delete gotrue factors after `ops.reset_mfa`. Commands are listed in [quickstart.md](quickstart.md) §4.
  - Audit `actor_kind = 'operator'`, `actor_display_name = 'Sports app team'` (FR-015's wording). The founders' names are not recorded (Principle II): which founder ran a command is not product data. Reset and restore require `--identity-checked` on the command line and record `after.identityChecked = true` (FR-004).
- **Rationale**: the role boundary is enforced by Postgres, not by API code paths: the app's DB connection (`api_service`/`authenticated`) cannot reach `ops` even if the API were compromised. `session_user` can't be changed by SQL the API runs. A CLI reuses the API's token, link and admin-client modules, so no second implementation.
- **Alternatives**:
  - **Raw SQL by the founders in the dashboard**: no token generation, easy to skip the audit or notices, typos on production. Rejected.
  - **Operator HTTP endpoints in the API behind a separate key**: puts a superuser path on the internet-facing service. Rejected.
  - **`service_role` for operator SQL**: ADR 0002 forbids `service_role` for SQL.
- **Gives up**: the operator needs direct DB access to the hosted project (connection string with the `sm_operator` password) on a founder's machine. Recorded as a release blocker (how that access is secured when hosted).
- **Spec exception**: FR-003 names this as the Principle XIII exception (no phone screens for the operator).

## R4. MFA provider: Supabase Auth (gotrue) native factors, WebAuthn default, TOTP fallback, called through our API

- **Decision**:
  - Use gotrue's MFA factors: **`webauthn`** for the passkey (default) and **`totp`** for the authenticator-app fallback. gotrue stores the passkey public key and the TOTP secret; **we store no secret material** (FR-021, FR-025; Principle II).
  - The **API proxies every MFA call** (`/v1/mfa/enroll|challenge|verify`): it calls gotrue's user endpoints with the caller's own bearer token and the publishable key, supplies the RP settings from its config, checks the per-adult lockout before verify, records failures, and on success records the check in our DB as `api_service` (data-model §6.3), then returns gotrue's new aal2 session to the app (`supabase.auth.setSession`).
  - The app never calls gotrue's `/factors` endpoints directly. On React Native there is no `navigator.credentials`; the app passes the API's options to the native passkey library and posts the library's standard WebAuthn JSON back (coordinator note from auth-js 2.119.2 source: the JS client serialises DOM credentials into the same `RegistrationResponseJSON`/`AuthenticationResponseJSON`).
- **Rationale**:
  - **Spike S1 (measured 2026-12-01)**: local gotrue v2.198.0 accepts WebAuthn MFA with a software ES256 authenticator and `none` attestation, and TOTP. Details in §Spike S1 below.
  - Proxying is required for FR-008 (per-admin lockout and co-admin notices) and FR-019/FR-021 (audit and notices for "MFA set up") and FR-011 (codes created atomically with the factor). gotrue's own limits are per IP.
  - auth-js 2.119.2 exposes `FactorType` `totp | phone | webauthn | recovery_code` and AMR methods `mfa/totp`, `mfa/webauthn`, `mfa/recovery_code` (coordinator read of `node_modules/@supabase/auth-js/dist/main`); the server's actual TOTP amr method is `totp` (S1), so the DB check lists both strings that matter: `('mfa/webauthn','totp')`.
- **Alternatives**:
  - **Our own WebAuthn and TOTP verification in the API** (`@simplewebauthn/server`, an RFC 6238 implementation): full control, no gotrue dependency. But we would store TOTP secrets (needs an encryption key and rotation) and credential records, and own a security-critical verifier. Kept as the **fallback** if gotrue's WebAuthn MFA regresses on a CLI upgrade: the API's `MfaVerifier` interface (`apps/api/src/mfa/verifier.ts`) has one implementation (`GotrueMfaVerifier`) so a second can drop in without touching the DB contract.
  - **App calls gotrue directly, API only records**: the API can't count failures it never sees; FR-008 would rest on the client's honesty. Rejected.
  - **gotrue's MFA verification attempt hook** (Postgres hook that can reject attempts): would enforce the lockout even for direct gotrue calls, but hosted it's a Team/Enterprise feature (**UNVERIFIED** plan tier) and its transaction semantics on reject are unclear. Noted as a later hardening (risk R3 in plan).
- **Residual risk**: a client holding the victim's email session can call gotrue's verify directly, bypassing our per-adult limit (only gotrue's per-IP limit applies). It still can't get a **fresh check** in our DB (clause 3 of data-model §5.1 needs our API's record), but a guessed TOTP code could then be replayed through our API within its 30-second window (gotrue TOTP replay behaviour **UNVERIFIED**). Passkeys aren't guessable. Plan risk R3.

## R5. MFA freshness lives in the database, per session

- **Decision**: `authz.mfa_fresh()` is true only when (data-model §5.1): the session is live; the adult's **active** `app.mfa_factor` points at a **verified** `auth.mfa_factors` row; an **`app.mfa_check`** row for this `session_id` and that factor has `passed_at` within 7 days; and **`auth.mfa_amr_claims`** has a row for this session with method `mfa/webauthn` or `totp`, `updated_at` within 7 days and not older than the gotrue factor's `created_at`. Every admin read (RLS) and admin command calls it. The JWT's `aal`/`amr` are not used for authorization.
- **Rationale**:
  - "Once per sign-in session and again after 7 days" (FR-007) is exactly "a row keyed by session id with a timestamp".
  - Resets take effect **at once** (FR-010, FR-017): marking our factor `removed` fails clause 2 on every phone, including one whose JWT still says aal2 for up to an hour (S1: refresh drops to aal1 only on the next refresh).
  - S1 measured that a second verify in the same session moves `auth.mfa_amr_claims.updated_at` forward, so a re-check after 7 days needs no sign-out.
  - pgTAP can drive every clause by inserting rows; no JWT forging is needed (`tests.pass_mfa`).
  - Passing a check is not audited (it isn't a change to roles, Principle IV); failures that lock are.
- **Alternatives**:
  - **JWT `amr` timestamp** (the user's first hypothesis): needs no table, but a reset doesn't revoke an aal2 token until it expires, and pgTAP must forge claims. Rejected.
  - **`auth.mfa_amr_claims` alone** (coordinator's S1 suggestion): live and simple, but counts checks done directly against gotrue, skipping our lockout and our "MFA check passed through the API" guarantee. We keep it as clause 4 (gotrue's own truth) and add clause 3.
- **Dependency**: reads two gotrue tables (`auth.mfa_factors`: `id, user_id, factor_type, status, created_at`; `auth.mfa_amr_claims`: `session_id, authentication_method, updated_at`). pgTAP 010 adds `has_column` GUARD tests, as 001 did for `auth.sessions`. The function owner needs `select` on both (spike S3).

## R6. Recovery codes are ours: 10 codes, 80 bits each, SHA-256 (REMOVED 2026-12-01)

> **Removed 2026-12-01.** The user decided there are no recovery codes: no table, no functions, no routes, no screen. A lost phone is fixed by a co-admin reset or the operator reset. The text below is kept only to explain what was considered; none of it is built.

- **Decision**:
  - At enrolment the API generates 10 codes, each 16 characters of Crockford base32 (`0-9A-HJKMNP-TV-Z`, 80 bits from `crypto.randomBytes(10)`), shown as `XXXX-XXXX-XXXX-XXXX`. The DB stores `sha256(normalised code)` only (`app.mfa_recovery_code.code_hash`, no grant to any role).
  - Input normalisation: upper-case, strip spaces and dashes, Crockford aliases `O→0`, `I→1`, `L→1`.
  - Using a code removes the factor and every other code (FR-010); a new factor gets a new set (FR-011). If the codes screen is left before "I've saved them", the gate offers "Get new recovery codes" (needs a fresh check) instead of ever showing the old set again (SI-2).
- **Rationale**: with 80 bits of entropy, a fast hash is safe even against an offline attacker holding the table (2^80 guesses per code), the same reasoning as 001's 256-bit invite tokens stored as SHA-256. A unique index on the hash makes the check one lookup, and no bcrypt/argon2 dependency is needed in Postgres or Node.
- **Alternatives**:
  - **pgcrypto `crypt()` with bcrypt** over short 8-10 character codes: friendlier codes, but each attempt checks up to 10 slow hashes (about 1 s at cost 10), and the extension must be allowed hosted. Rejected; 16 characters with copy/paste and share-to-password-manager is acceptable on a phone.
  - **Supabase's own recovery-code factor**: present in auth-js 2.119.2 as factor type `recovery_code`, but documented there as "@hidden Recovery codes are not yet publicly available to projects" (coordinator read). Not relied on. **Possible later swap** once public; our API boundary (`/v1/mfa/recovery`) would not change.

## R7. Resets (co-admin, operator) and the Admin API

- **Decision**:
  - Each reset is one DB transaction (factor → `removed` with reason and who, audit, notices) that **returns the gotrue factor id**; after commit, the API (or the operator CLI) deletes it with `DELETE /auth/v1/admin/users/{uid}/factors/{fid}` (S1: works with the secret key; the user's next refresh drops to aal1).
  - The Admin API calls live in `apps/api/src/admin/auth-admin.ts` (extended with `listFactors(userId)` and `deleteFactor(userId, factorId)`), keeping 001's rule that this module is the only user of `SUPABASE_SECRET_KEY` in the server.
  - **If the delete fails**, nothing is unsafe: our factor is already `removed`, so `authz.mfa_fresh()` is false and the leftover gotrue factor is untrusted. `POST /v1/mfa/enroll` first deletes every gotrue factor of the adult that isn't the trusted one (`app.mfa_trusted_auth_factor_ids`), so a leftover (or an abandoned unverified enrolment) never blocks a new enrolment. Without this, gotrue would demand aal2 to enrol a second factor.
  - A co-admin reset gives the resetter no access to the other account (US3-3): it only removes a factor; getting back in still needs the person's own email sign-in.
  - **Sessions end with the reset (review F1)**: a reset that left the adult's sessions alive would let a stolen session enrol a factor of its own and be an admin again. So the reset transaction also runs `app.end_adult_sessions`: it deletes the adult's `auth.sessions` rows (all of them for a co-admin or operator reset; recovery codes, which kept the current one, were removed 2026-12-01) and their `mfa_check` rows. That is exactly what gotrue's own sign-out does (the test harness's `signOutEverywhere` relies on it); `auth.refresh_tokens` and `auth.mfa_amr_claims` cascade. Measured on the local stack: the old refresh token then fails (HTTP 4xx), the old access token gets `401` from our API (the JWT verifier checks the session row), and `POST /v1/mfa/enroll` with it gets `401`. gotrue's admin API has no "sign out user by id" call (its sign-out needs the user's own JWT), so SQL is the reliable way. Hosted `postgres` privileges on `auth.sessions` are the same unverified dependency as the read in R5 (pgTAP `063` guards `delete` on it).
- **Alternatives**: delete gotrue **factor** rows by SQL from a definer function: `auth.mfa_factors` belongs to `supabase_auth_admin`, and writing gotrue's factor tables behind its back is fragile; the factor goes through the Admin API. Rejected. (Sessions are different: deleting the row is gotrue's own sign-out.)

## R8. Lockout (FR-008) in the database

- **Decision**: `app.mfa_failure` rows; 5 failures within 15 minutes lock the adult for 15 minutes **from the moment of lockout** (the 5th failure; review 3c: counting from the first failure would lift the lock early, and the count window alone would lift it when the first failure ages out, so the 5th failure's row is marked `caused_lockout` and the lock is `failed_at + 15 min` of that row). Wrong TOTP codes, rejected passkey responses (gotrue 4xx on verify) and wrong recovery codes all count; a cancelled OS sheet never reaches the server and doesn't count. The failure that reaches 5 writes `admin.mfa_locked_out` and notifies the adult and their co-admins. `app.mfa_record_failure` and `app.mfa_use_recovery_code` return a result instead of raising, so the failure row commits.
- **Serialization (review F2, 3a, 3b)**: checking the count and recording the failure were separate steps around a gotrue call, so parallel verifies could all pass the check first. Every attempt now **reserves** a slot under `pg_advisory_xact_lock` on a key derived from the adult id (`app.mfa_reserve_attempt`: refused when the count, pending attempts included, is 5; else a `pending` failure row is inserted and committed) **before** gotrue is asked, then settles it as a failure or releases it (right answer, or gotrue trouble). At most 5 attempts are ever in flight or counted, so the lock engages at exactly the limit. The lockout audit entry and notices are written by the settle that makes the 5th **settled** failure, under the same lock and only when no lockout marker is in the 15-minute window: exactly one per lockout window, never zero (a right answer racing the wrong ones deletes its row, and the next wrong try can still be the 5th) and never two. A crashed request leaves a pending row that counts until it ages out (15 minutes in the count, 24 hours until cleanup): a safe failure. Advisory lock rather than `SELECT … FOR UPDATE` on a row because an adult with no failure yet has no row to lock.
- **Enrolment adopts only its own factor (review F4)**: `app.mfa_enrollable_factor`: the gotrue factor is the adult's only one, created within the last hour and after the adult's last `app.mfa_factor.removed_at`. The API asks before it calls gotrue (so a stale factor never upgrades the session) and the attestation asks again. This closes: a verified factor whose gotrue delete failed at a reset being verified again and adopted as a "new" enrolment, and an unverified factor from before the reset being completed.
- **Rationale**: per adult and correct with several API instances (001's in-memory limiter is per process, its risk R8). Defaults kept from the spec (5 / 15 min / 15 min): long enough to stop guessing (5 tries per 15 minutes against a 10^6 TOTP space), short enough that a fumbling admin is back within the quarter hour.
- **Alternatives**: in-memory limiter keyed by adult: not shared across instances and lost on restart. Rejected for a security control.

## R9. Native passkeys on the phone: `react-native-passkey` 3.6.x

- **Decision**: `react-native-passkey` (f-23) **~3.6.2** (npm latest, modified 2026-09-08, measured) behind a small interface `PasskeyClient` in `apps/mobile/src/mfa/passkey/`:
  ```ts
  export interface PasskeyClient {
    isSupported(): Promise<boolean>;
    create(options: PublicKeyCredentialCreationOptionsJSON): Promise<RegistrationResponseJSON>;
    get(options: PublicKeyCredentialRequestOptionsJSON): Promise<AuthenticationResponseJSON>;
  }
  // errors: PasskeyError { code: 'cancelled' | 'not_supported' | 'failed' }
  ```
  `native.ts` wraps the library (`Passkey.create(json)`, `Passkey.get(json)`, `Passkey.isSupported()`); `software.ts` is the e2e authenticator (R10). Metro picks one by `APP_VARIANT` (R10).
  - iOS: `ios.associatedDomains` adds `webcredentials:{LINKS_HOST}`; the API's AASA adds `webcredentials.apps`. iOS 15+ (the app's floor is 16.4).
  - Android: API 28+; `assetlinks.json` adds `delegate_permission/common.get_login_creds`. Android Credential Manager reports the origin as `android:apk-key-hash:<base64url SHA-256 of the signing certificate>`, so that string must be in `rp_origins` (gotrue config and `WEBAUTHN_RP_ORIGINS`) (**UNVERIFIED** exact format; manual device check, release blocker).
  - The library documents creation from a server request JSON and returning the attestation/assertion; its README mentions standard WebAuthn JSON for extensions [S2]. That it returns base64url fields gotrue accepts unchanged is **UNVERIFIED** until a device test; the `native.ts` adapter is the one place to fix field shapes.
- **Rationale**: the most-used, actively released RN passkey library (3.x line, iOS + Android, PRF/largeBlob support) [S1, S2]; works in development builds (the project already avoids Expo Go).
- **Alternatives**:
  - `react-native-passkeys` (Peter Ferguson) 0.4.2, an Expo module mirroring the WebAuthn JSON API (npm, modified 2026-08-05): closer to the browser API, but pre-1.0. Second choice if 3.6.x doesn't build on RN 0.88 (spike S2).
  - `expo-passkey` 0.3.15: tied to better-auth peers. Rejected.
- **UNVERIFIED (spike S2)**: `react-native-passkey` 3.6.2 builds in our Release simulator build on RN 0.88.1 / Expo 58 (New Architecture), and `isSupported()` doesn't crash on the simulator. If it fails to build, switch to `react-native-passkeys`.
- **Not testable tonight**: the real OS passkey sheet needs a domain serving AASA/assetlinks over HTTPS and an Apple Developer Program team (release blockers 1 and 3). The real-OS flow is a **recorded manual check** and a new release blocker.

## R10. e2e: a software authenticator behind the same interface; TOTP computed by the runner

- **Decision**:
  - New workspace package **`packages/test-authenticator`** (`@sm/test-authenticator`, pure TypeScript, deps `@noble/curves ^2.4` and `@noble/hashes ^2.4`, which run on Hermes and Node): `createSoftAuthenticator({ rpId, origin, store })` with `create(options)` / `get(options)` producing ES256, `fmt: 'none'` WebAuthn JSON (the algorithm is spike S1's authenticator, plan Appendix A), and `totpCode(secretBase32, atMs)` (RFC 6238, SHA-1, 6 digits, 30 s). Used by the mobile `e2e` variant, the e2e harness and API integration tests.
  - Mobile: `apps/mobile/metro.config.js` resolves `@/mfa/passkey/impl` to `software.ts` when `APP_VARIANT=e2e` and to `native.ts` otherwise, so the software authenticator is **never in a non-e2e bundle**. `scripts/checks/no-secrets-in-mobile.sh` is not the right place; instead a mobile unit test asserts the resolver mapping, and the e2e build's Info.plist name suffix `(e2e)` already marks it.
  - The software authenticator keeps its key pair in SecureStore (`e2eSoftPasskey`), origin `https://{LINKS_HOST}`, and obeys the e2e-only link `sportsmgmt://e2e/passkey?mode=unsupported|supported|forget` ([contracts/links.md](contracts/links.md)). The 001 "first launch after install clears keychain leftovers" list includes this key, so a reinstall is also a "new phone".
  - **TOTP in Maestro**: the setup screen shows the setup key with "Copy setup key" (`expo-clipboard`, like 001's "Copy link"). The runner reads it with `xcrun simctl pbpaste` and serves `GET http://127.0.0.1:{E2E_HELPER_PORT}/totp` (current code) from a tiny HTTP helper inside the runner; the flow calls `runScript: _lib/totp.js`, which uses Maestro's `http.get` and sets `output.totp`, then `inputText: ${output.totp}`. Fallback if `runScript` http isn't usable: the runner computes the code at a segment boundary and passes it as `-e TOTP=…` (accepting a ~20 s segment start inside the ±1-step window). **UNVERIFIED (spike S2)**: Maestro 2.13 `runScript` + `http.get` to localhost from the iOS simulator.
- **Rationale**: like 001's fake push sender, the e2e build exercises the whole server-verified path (gotrue verify of a real signature) without the OS sheet. TOTP is fully real in e2e.
- **Alternatives**: driving the real OS passkey sheet in Maestro: needs associated domains on a real domain and a signed build; not possible locally. A test-only API bypass: would test nothing of the verify path. Rejected.

## R11. RP ID

- **Decision**: RP ID = `LINKS_HOST` (now the placeholder `links.example.invalid`), origins `https://{LINKS_HOST}` (+ the Android apk-key-hash origin when Android is real). Configured in `supabase/config.jsonc` `auth.webauthn` (already edited by the coordinator for S1), API `WEBAUTHN_RP_ID` / `WEBAUTHN_RP_ORIGINS`, and the app's `webcredentials:` associated domain. The API refuses to start when `WEBAUTHN_RP_ID ≠ LINKS_HOST`.
- **Rationale**: the passkey domain must serve AASA and assetlinks; the links host already does (001). One domain, one decision (D1).
- **Consequence**: passkeys are bound to the RP ID. Moving from the placeholder to the real domain is free now (no real users), but **after** real admins enrol, changing it orphans every passkey. Release blocker: choose the real domain before the first real admin enrols.

## R12. "Admin notices" consent purpose and dispatch

- **Decision**: enum value `admin_notices`; `app.notice_purpose(kind)`; `app.dispatch_claim` replaced to check consent for the notice's purpose; `POST /v1/consent` widened to admin purpose yes/no; an admin pre-prompt after first setup; a second Account switch. Details in [contracts/push.md](contracts/push.md).
- **Rationale**: FR-020 and Principle VII (per purpose). Replacing `dispatch_claim` keeps the dispatcher code unchanged.
- **Alternatives**: one consent covering both: violates "per purpose". Rejected.

## R13. Notices and audit for orgs

- **Decision**: `app.notice` gains `organization_id` and `admin_invite_id`; admin notices snapshot `orgName`, `leagueName`, names and `method` in `params` (Activity stays readable after removal, as 001). `audit.entry` gains `organization_ids uuid[]` (GIN-indexed), `league_id`, `membership_id`; one entry per event; MFA events (which concern an adult across orgs) list the subject's orgs at that moment, so each org's activity shows them (FR-022) with exactly one entry (SC-006).
- **Rationale**: an array keeps "one entry per event" for multi-org MFA events and league renames; RLS is one `&&` test. Notices about orgs work like 001's child notices: target computed at read time.
- **Alternatives**: one audit entry per affected org: breaks "exactly one entry" (SC-006). A separate `audit.entry_org` link table: another append-only table for no gain. Rejected.
- **Org names in notices without an MFA check**: an admin's own notices (Activity tab) may name the org, as 001's notices name the child; push stays content-free. Recorded as SI-6.

## R14. Mobile: the Admin tab and an in-place MFA gate

- **Decision**:
  - Tabs become Kids, Activity, Account, **Admin**; Admin uses `href: null` (hidden) unless `GET /v1/me` → `admin.orgCount > 0`. It is refetched on focus (001's focus manager) and after any admin-invite accept.
  - `(tabs)/admin/_layout.tsx` renders `<AdminGate>` around the Admin `Stack`. The gate reads `GET /v1/mfa` and shows, in place of the stack: **MFA setup** (Face ID first; "Use an authenticator app instead" when `isSupported()` is false or `create` failed with `not_supported`/`failed`), **authenticator setup**, (the recovery-codes screen was removed 2026-12-01) **admin notifications pre-prompt** (once), **MFA check** (passkey prompt starts at once; TOTP: 6-digit field with one-time-code autofill), **can't use it** ("ask another admin" text; operator note; the recovery-code entry was removed 2026-12-01). Cancel in setup asks "Stop setting up?" and in check returns to the previous tab (`router.back()` with 001's `backBehavior="history"`).
  - Because gate screens aren't routes, every Admin destination, including a deep link from a notice, sits behind the gate, and the stack keeps its state (spec: "Shown before the link's admin destination").
  - Any `403 mfa_required` inside Admin invalidates the `mfa` query (the gate reappears); any `404` on an org route invalidates `me` and `adminOrgs`, announces "You're no longer an admin of <org name>." and navigates to Kids (spec: losing access while open).
  - The MFA client (`apps/mobile/src/mfa/client.ts`) pauses supabase-js auto refresh during `POST /v1/mfa/verify` and calls `supabase.auth.setSession(session)` with the returned tokens, then resumes; this avoids a refresh racing the token rotation.
  - Wording: "second sign-in step" on screen; "Confirm it's you for Admin" for the passkey prompt; 001's biometric lock stays "Unlock" (spec edge case).
- **Rationale**: fewer routes, one place that decides; matches the spec's navigation rows (MFA check "covers the Admin tab").
- **Alternatives**: MFA screens as modal routes pushed by a guard: deep links would need a redirect dance and Back would be ambiguous. Rejected.

## R15. Limits and timings

- **Kept from the spec**: 7-day invite and acceptance expiry, 10 admins + invites per org, 5 tries / 15 minutes / 15-minute lock, 7-day recheck (10 recovery codes were kept here and removed 2026-12-01). No reason found to change them (Assumptions allowed it).
- **Timings**: nothing in this slice is measured yet; SC-001..SC-003 are measured by stopwatch in the recorded pass (simulator with the software authenticator, plus the manual real-device passkey check when available). No times are copied from 001. The new e2e flows' run time is **unmeasured**.

---

## Spike S1: gotrue WebAuthn and TOTP MFA (2026-12-01, measured by the coordinator)

Local stack: Supabase CLI 3.4.0, GoTrue v2.198.0. Scripts: `s1.mjs`, `s1b.mjs` in the session scratchpad (not committed); the authenticator part is copied in plan Appendix A.

1. **Config**: `auth.mfa.totp.{enroll_enabled,verify_enabled} = true`, `auth.mfa.web_authn.{enroll_enabled,verify_enabled} = true`, and `auth.webauthn = { rp_display_name: "Sports app", rp_id: "links.example.invalid", rp_origins: ["https://links.example.invalid"] }`. **Already applied to `supabase/config.jsonc`**; the DB lane keeps it. Without `auth.webauthn`, the challenge returns 500 ("GOTRUE_WEBAUTHN_RP_ID is required" / "must provide at least one value to RPOrigins").
2. **WebAuthn MFA works** with a software ES256 authenticator, attestation `fmt: 'none'`, `clientDataJSON.origin = https://links.example.invalid`:
   - enrol `POST /auth/v1/factors {factor_type:'webauthn'}`;
   - `POST /factors/{id}/challenge {webauthn:{rp_id, rp_origins}}` → `{id, type, expires_at, webauthn:{type:'create'|'request', credential_options:{publicKey:…}}}`;
   - `POST /factors/{id}/verify {challenge_id, webauthn:{rp_id, rp_origins, type, credential_response}}` (standard WebAuthn JSON, base64url fields) → a new session at **aal2**.
   Works for `create` (enrolment) and `request` (a later check in a fresh session).
3. **amr after verify**: `[{method:"password"|"otp"…, timestamp}, {method:"mfa/webauthn", timestamp}]`; **TOTP's method is `"totp"`** (not `"mfa/totp"`). Refresh keeps aal2 and the timestamps. A second verify in the **same** session moves the MFA timestamp forward (a re-check works without signing out).
4. **DB**: `auth.mfa_amr_claims(session_id, authentication_method, created_at, updated_at)` (`updated_at` moves on re-verify); `auth.mfa_factors(user_id, factor_type 'webauthn'|'totp', status 'verified'|'unverified', web_authn_credential jsonb, secret, …)`.
5. **Admin API**: `DELETE /auth/v1/admin/users/{uid}/factors/{fid}` with the secret key works; the user's next refresh drops to aal1 with only the first-factor amr.
6. **TOTP**: `POST /factors {factor_type:'totp', issuer:'Sports app'}` → `totp.secret`, `totp.uri` (`otpauth://totp/Sports%20app:<email>…`); `challenge {}` then `verify {challenge_id, code}`.
- **Still UNVERIFIED** (manual, release blocker): the real iOS and Android OS passkey sheets against a hosted AASA/assetlinks on a real domain.
- Consequence for the plan: R4's provider choice holds; R5 uses (4).

## Spike S5: gotrue's per-IP MFA verify rate limit (2026-12-01, review F3; measured, local stack)

Local GoTrue v2.198.0 behind Kong, one client IP (the API process, which is also how production calls it: every user's MFA call comes from the one server IP). One adult with a TOTP factor; loop of `POST /auth/v1/factors/{id}/challenge` then `POST /factors/{id}/verify` with a wrong code, with the adult's own bearer token and the publishable key.

- **Result: no rate limit was hit locally.** 3000 challenge+verify pairs (6000 requests) in 16.2 s (about 185 pairs/s) from one IP: every challenge answered `200` and every verify `422 mfa_verification_failed`; **no `429` at any point**, and a probe right after still got `200`. So: **0 verifies refused per window; the window is not measurable because nothing refuses.**
- The container's environment has `GOTRUE_RATE_LIMIT_VERIFY=30`, `_OTP=30`, `_TOKEN_REFRESH=150`, `_ANONYMOUS_USERS=30`, `_SMS_SENT=30`, `_WEB3=30` (the `auth.rate_limit` keys in `supabase/config.jsonc`) and **no MFA-specific variable**; the `token_verifications` limit applies to the OTP/magic-link `/verify` endpoint, not to `/factors/{id}/verify`.
- So the earlier statement (research R4, the ADR and release blocker 11) that a direct verify against gotrue "is limited per IP" holds **for nothing we could measure locally**: gotrue itself does not slow down a client that holds the admin's email session and guesses TOTP codes directly. Our database lockout only covers attempts through our API. That is the residual risk of R4/R3 (release blocker 11), now with a measured basis.
- **Hosted is unmeasured.** Hosted Supabase may apply its own MFA rate limit (it documents one for MFA challenge and verify per IP; the numbers are not confirmed here). If it does, **every API call comes from the one server IP, so the limit is shared by every user**: a burst of admins checking in (for example after a deploy invalidates sessions, or an attacker spamming wrong codes with a stolen session) could make everyone's check fail with `429`, which our API passes on as `500 internal` (not counted). Our own limits are deliberately **not** lowered to compensate. This is release blocker 14.

## Remaining spikes

- **S2 (mobile/e2e lane): RAN 2026-11-30**, throwaway worktree (removed), iPhone SE (3rd gen) simulator, iOS 26.5, Maestro 2.13.0, Node 22.23.5. The spike diff (not committed) is in the session scratchpad `s2-spike.patch`; screenshots `s2-passkey-signin.png` and `s2-tabs-axxxl.png` are in the same folder (not committed).
  - **(a) Passkey library: `react-native-passkey@~3.6.2` (resolved 3.6.2) works; no need for `react-native-passkeys`.** `pnpm add react-native-passkey@~3.6.2` in `apps/mobile` (hoisted to the root `node_modules`); `expo prebuild --platform ios --clean` autolinks it (Podfile.lock `react-native-passkey (3.6.2)`), no config plugin needed or provided. The same `xcodebuild -configuration Release -sdk iphonesimulator -derivedDataPath <own dir>` as `e2e/runner/build-ios.sh` (APP_VARIANT=e2e, dummy `EXPO_PUBLIC_*`) succeeded, rc=0, cold build about 7 min (incremental JS-only rebuild about 25 s). Installed and launched: no crash; `Passkey.isSupported()` (synchronous, returns `boolean`) returned **`true`** on the simulator (iOS >= 15 check only; it does not prove a create/get will work). Not tested: `Passkey.create/get`, which need a real associated domain.
    - Entitlements: the library adds none. The `e2e` variant already carries `com.apple.developer.associated-domains = applinks:links.example.invalid` (from `ios.associatedDomains` in `app.config.ts`) and the simulator build installs and runs with it (no paid team needed on the simulator, as in 001). For real passkeys the entry `webcredentials:<rpId>` must be added to `associatedDomains` for the non-`personal` variants (the `personal` variant strips associated-domains, so it cannot do passkeys; its passkey path is untestable on a free team). The `e2e` variant uses the soft authenticator and never calls the native module.
  - **(b) Maestro `runScript` + `http.get` works** on the iOS simulator. Server: any `http.createServer` on `127.0.0.1:<port>` answering `/totp` with JSON `{"totp":"123456"}`. `totp.js`:
    ```js
    const res = http.get("http://127.0.0.1:18931/totp");
    output.totp = json(res.body).totp;
    ```
    Flow: `- runScript: totp.js`, `- tapOn: {id: sign-in-email}`, `- inputText: ${output.totp}`, `- assertVisible: "123456"` all COMPLETED, and the server logged the `/totp` request. Note `res.body` is a string: use `json(res.body)` (a plain-text body would be used as is). Maestro prints harmless JDK `sun.misc.Unsafe` warnings on 2.13/JDK 25 stdout.
  - **(c) 4 tabs (Kids, Activity, Account, Admin) at `accessibility-extra-extra-extra-large` on the iPhone SE: all four labels fit** with 001's settings (`numberOfLines={1}`, `adjustsFontSizeToFit`, `minimumFontScale 0.7`, `maxFontSizeMultiplier 2`); none is clipped or truncated with an ellipsis (`s2-tabs-axxxl.png`). "Activity" and "Account" shrink to about the 0.7 floor, "Kids" and the focused "Admin" stay larger, so label sizes differ across the bar and baselines are slightly uneven: acceptable, but the e2e a11y flow should assert on the tab testIDs, not on size. Little headroom: a longer label than "Activity" would not fit. (Method: temporarily made the Stack.Protected guards and `index.tsx` open and added a stub `admin` tab, since the app has no backend here.) The simulator was already at this content size when I started and was left there.
- **S3 (DB lane): RAN 2026-11-30**, local Postgres (the `supabase_db` container), as `postgres` (not a superuser; `rolinherit` true). Scripts in the session scratchpad `spike/s3a.sql`, `s3b.sql`, `s3c*.sql`, `s3d.mjs` (not committed); everything was in rolled-back transactions, and the (d) user was deleted via the Admin API.
  - **(a) Reads**: 001's `authz.*` and `app.*` definer functions are owned by `postgres` (`prosecdef`, `search_path=''`). `auth.mfa_factors`, `auth.mfa_amr_claims` and `auth.sessions` are owned by `supabase_auth_admin`; `postgres` already holds `SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER` on both (information_schema), `authenticated` and `api_service` hold nothing. A `security definer` function owned by `postgres` reads both and works when called as `authenticated` (`set local role authenticated; select * from public.s3_probe();` returned the rows), while a direct `select` as `authenticated` fails `permission denied for table mfa_factors`. **No extra grant is needed locally**; hosted `postgres` privileges are **UNVERIFIED**, so the pgTAP GUARD test (`has_table_privilege('postgres','auth.mfa_factors','SELECT')`, same for `mfa_amr_claims`) stays, and a migration must not `grant` on `auth` tables (not the owner).
  - **(b) Fixtures** (owner can insert into both). Required columns: `auth.mfa_factors (id, user_id, factor_type, status, created_at, updated_at)` (**`id`, `created_at`, `updated_at` have no default**; omitting `created_at` fails `not null`); `auth.mfa_amr_claims (id, session_id, created_at, updated_at, authentication_method)` (**`id` has no default**, unique `(session_id, authentication_method)`, `session_id` FK to `auth.sessions`). `auth.factor_type` = `totp, webauthn, phone, recovery_code`; `auth.factor_status` = `unverified, verified` (no `active`); `auth.aal_level` = `aal1, aal2, aal3`. `authentication_method` is plain `text`; values seen in real rows here: `password`, `otp`, `mfa/webauthn` (and `totp` per S1). Also `mfa_factors.last_challenged_at` has a UNIQUE constraint (leave it null in fixtures). Worked SQL:
    ```sql
    insert into auth.mfa_factors (id,user_id,factor_type,status,created_at,updated_at)
      values (gen_random_uuid(), :uid, 'totp', 'verified', now(), now());
    insert into auth.mfa_amr_claims (id,session_id,created_at,updated_at,authentication_method)
      values (gen_random_uuid(), :sid, now(), now(), 'totp');   -- or 'mfa/webauthn'
    ```
    (preceded by the 001 helpers' `auth.users` and `auth.sessions` inserts, `auth.sessions` with `aal` `'aal2'` accepted.)
  - **(c) `sm_operator` pattern**: 001's `seed-roles.sql` does `alter role api_service password :'api_service_password'; grant api_service to postgres with set true;`; the role itself comes from a guarded `create role ... login noinherit nobypassrls nocreatedb nocreaterole` in migration 01. Same works for `sm_operator`. Measured with a temp role: before the grant `set role` fails `permission denied to set role`; after `grant r to postgres with set true`, `set role r` works, `session_user` stays `postgres`, `current_user` = `r`, and `pg_has_role(session_user, 'r', 'MEMBER')` is **true**. Inside a `security definer` function `current_user` is the owner (`postgres`) and `session_user` is the login role; `current_setting('role')` shows the caller's `SET ROLE` value (`authenticated`, `r`, or `none`). A role set via `set role r` with `noinherit` has only its own grants (`create table public.x` fails, schema `public` denied). `pg_has_role('authenticated'|'api_service', 'r', 'MEMBER')` is false. Consequence: in pgTAP (session_user is always `postgres`, a member) the check `pg_has_role(session_user,'sm_operator','MEMBER')` is true **even after `set role authenticated`**, so it can't distinguish roles there; in production (session_user = `api_service` or `sm_operator`) it does. See Correction below.
  - **(d) TOTP window** (gotrue v2.198.0, local; code computed for `now - 30 s`, `now + 30 s`, +-60 s, each in a fresh session): previous 30-s step **accepted**, next step **accepted**, +-60 s **rejected** (`422 mfa_verification_failed`, `Invalid TOTP code entered`), and the **same current code accepted twice** (no replay protection). So clock skew of one step either way is tolerated; the API's `mfa-verify.test.ts` asserts exactly this, and our lockout (R8) is the only guard against code guessing (the effective space is 3 valid codes per moment).
  - **Correction** (applied to data-model §1/§5/§6.4/§9): (1) the operator check must be `pg_has_role(session_user,'sm_operator','MEMBER') and current_setting('role') in ('sm_operator','none')`, otherwise a pgTAP test that does `set role authenticated` would pass it; `execute` grants remain the primary guard and `ops.*` is never granted to `authenticated`. (2) Fixture helpers must supply `id` (and `created_at`, `updated_at`) explicitly.
- **S4 (manual, needs Apple Developer Program + domain; release blocker)**: real passkey create/get on an iPhone and an Android phone through `react-native-passkey`, gotrue verify accepting the native JSON unchanged, Android origin string, and iCloud Keychain / Google Password Manager sync to a second device (spec edge case "new phone, same account").

## Sources (accessed 2026-11-30)

- [S1] react-native-passkey on GitHub: https://github.com/f-23/react-native-passkey (README: `Passkey.create`/`get`, iOS 15+/Android 28+, AASA `webcredentials`, assetlinks `get_login_creds`)
- [S2] Third-party overview, "React Native Passkeys with Expo (2026)": https://reactnativerelay.com/article/react-native-passkeys-expo-webauthn-2026 (secondary; used only for "dev build required")
- [S3] npm registry, measured 2026-11-30: `react-native-passkey` 3.6.2 (modified 2026-09-08), `react-native-passkeys` 0.4.2 (2026-08-05), `expo-passkey` 0.3.15, `@noble/curves` 2.4.0, `@noble/hashes` 2.4.0
- [S4] `@supabase/auth-js` 2.119.2 installed source (`node_modules/@supabase/auth-js/dist/main`), read by the coordinator: factor types, AMR methods, WebAuthn MFA client flow, hidden recovery codes
- [S5] Spike S1 (above), local GoTrue v2.198.0
- Supabase docs pages were not needed beyond S1's measurements; MFA verification hook plan tier is **UNVERIFIED**.
