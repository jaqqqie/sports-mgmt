# API contract additions: `apps/api` v1 (002)

Extends [001 contracts/api.md](../../001-family-profiles/contracts/api.md); every convention there holds (auth, profile gate, request id, camelCase, error body, no personal data in URLs, log allowlist). Source of truth in code: `packages/contracts/src/api/{admin,mfa}.ts` plus the edits listed per section. zod schema names below are **binding** for the contracts, API and mobile lanes.

## Errors (additions)

| HTTP | code | When | SM |
|---|---|---|---|
| 403 | `mfa_required` | caller is an active admin of the org but the session has no fresh MFA check (or no factor) | SM016 |
| 403 | `not_admin` | MFA endpoints called by an adult with no active admin role | SM019 |
| 409 | `admin_limit` | 10 admins plus open invites reached (FR-018) | SM017 |
| 409 | `last_admin` | leaving or removing would leave the org without an admin (US2-7) | SM018 |
| 409 | `mfa_already_enrolled` | enrolment while an active factor exists | SM020 |
| 422 | `mfa_invalid` | gotrue rejected the code or the passkey response, **including a passkey answer gotrue cannot validate, which gotrue reports as HTTP 500 `unexpected_failure`** (all count toward the limit); also a `factorId` that is not the adult's active factor, or (no active factor) not a factor this enrolment created after the adult's last reset | API |
| 429 | `mfa_locked` | 5 wrong tries in 15 minutes (FR-008): refused for 15 minutes **from the 5th**; `Retry-After` header in seconds | API (from `app.mfa_reserve_attempt` / `app.mfa_lock_state`) |
| 404 | `not_found` | also: caller is not an active admin of that org (existence never revealed) | SM001 |

`packages/contracts/src/errors.ts`: append `SM016`…`SM021` to `SM_CODES` (length 21) with the `SM_MAPPING` rows above (`SM021` → `internal` 500), and append `mfa_required`, `not_admin`, `admin_limit`, `last_admin`, `mfa_already_enrolled`, `mfa_invalid`, `mfa_locked` (`recovery_code_invalid` was in the first draft and was removed 2026-12-01 with the recovery codes) to `API_ERROR_CODES` and `HTTP_STATUS_BY_ERROR_CODE`. `apps/api/src/db/errors.ts` `ERROR_MESSAGES` gets fixed developer strings for each.

**Order of refusals on admin routes**: not an active admin of that org → `404 not_found`; admin without a fresh check → `403 mfa_required`; then the action's own errors. The app treats `403 mfa_required` anywhere under Admin as "show the MFA check" (or setup, per `GET /v1/mfa`).

## Rate limits (additions; in-memory per process as 001, plus the DB lockout)

- `POST /v1/admin-invites/lookup|accept|decline`: 10/min and 50/day per adult (bucket `admin-invite-lookup`, rules = 001 `INVITE_LOOKUP_RULES`).
- `POST /v1/admin/orgs/{orgId}/invites`, `POST /v1/admin/invites/{inviteId}/reshare`: 20/day per adult (`INVITE_CREATE_RULES`).
- `POST /v1/mfa/enroll`: 10/hour per adult (new `MFA_ENROLL_RULES = [{limit: 10, windowMs: 60 * MINUTE_MS}]`).
- `POST /v1/mfa/verify`: governed by the **database lockout** (FR-008: 5 wrong in 15 minutes → 15 minutes refused; per adult, so it holds across API instances), plus the default 120/min.

## Logging (FR-025, extends 001 FR-029)

Never logged, in addition to 001's list: request and response bodies of every `/v1/mfa/*` route (WebAuthn options and credentials, TOTP `secret`/`uri`, codes, the session tokens returned by verify), the gotrue factor id, admin-invite tokens and URLs. The unit test `log-redaction.test.ts` drives each new route with marker values and asserts none appears in captured output. Upstream gotrue errors are logged as `{ upstream: 'gotrue', status }` only.

## Account (edit)

### `GET /v1/me` (edit `MeResponse` in `account.ts`)
Adds `"admin": { "orgCount": number }`: the number of orgs where the caller holds an active admin role, without an MFA check (from `authz.my_admin_org_ids()`). `0` when there's no profile. The app shows the Admin tab iff `orgCount > 0` (spec: navigation). No org names here.

## MFA (`packages/contracts/src/api/mfa.ts`, `apps/api/src/routes/mfa.ts`)

All require a profile; all except `GET /v1/mfa` require an active admin role (`403 not_admin`). The API talks to gotrue on the caller's behalf with the caller's own bearer token and the publishable key (research R4); the app never calls gotrue's `/factors` endpoints itself.

### `GET /v1/mfa` → `200 MfaStatus`
```json
{ "adminOrgCount": 1,
  "factor": null | { "kind": "passkey" | "totp" },
  "check": { "fresh": true, "expiresAt": "…" } | { "fresh": false, "expiresAt": null },
  "lockedUntil": null | "…" }
```
`MfaKind = z.enum(['passkey','totp'])`. The app's Admin gate reads this: no factor → setup; factor and not fresh → check; fresh → org pages.

### `POST /v1/mfa/enroll` (FR-009, US1-4, US1-4b) — body `MfaEnrollRequest`
`{ "kind": "passkey" | "totp" }`
1. `409 mfa_already_enrolled` if an active factor exists.
2. The API deletes the caller's gotrue factors that aren't the trusted one (`app.mfa_trusted_auth_factor_ids`) through the Admin API: stale ones after a reset whose delete failed, and abandoned unverified enrolments (research R7).
3. gotrue `POST /auth/v1/factors` (`factor_type` `webauthn` or `totp`, `friendly_name` "Face ID / fingerprint" or "Authenticator app", TOTP `issuer` = `MFA_TOTP_ISSUER`), then `POST /factors/{id}/challenge` (`webauthn: { rp_id, rp_origins }` for passkeys; `{}` for TOTP).

`200 MfaEnrollResponse`, one of:
```json
{ "kind": "passkey", "factorId": "…", "challengeId": "…", "creationOptions": { …WebAuthn PublicKeyCredentialCreationOptionsJSON… } }
{ "kind": "totp", "factorId": "…", "challengeId": "…", "totp": { "uri": "otpauth://totp/…", "secret": "BASE32…" } }
```
`creationOptions` is gotrue's `credential_options.publicKey` passed through unchanged (spike S1). The TOTP `secret`/`uri` exist only in this response (FR-025).

### `POST /v1/mfa/challenge` (FR-007, US1-6) — no body
For the caller's active factor (`app.mfa_active_auth_factor`). `404 not_found` if none. `429 mfa_locked` if locked.
`200 MfaChallengeResponse`: `{ "kind": "passkey", "factorId", "challengeId", "requestOptions": {…PublicKeyCredentialRequestOptionsJSON…} }` or `{ "kind": "totp", "factorId", "challengeId" }`.

### `POST /v1/mfa/verify` (FR-007, FR-008, FR-009, FR-011) — body `MfaVerifyRequest`
```json
{ "factorId": "…", "challengeId": "…",
  "passkey": { "type": "create" | "request", "credential": { …RegistrationResponseJSON | AuthenticationResponseJSON… } } }
{ "factorId": "…", "challengeId": "…", "code": "123456" }
```
Exactly one of `passkey` / `code` (`code` = `/^\d{6}$/`).
1. `app.mfa_reserve_attempt(adult, 'mfa')` → `429 mfa_locked` (with `Retry-After`) when locked; gotrue is not called. Otherwise one attempt is **reserved** (a pending failure) under the adult's advisory lock, so parallel verifies cannot overshoot the limit: at most 5 are ever in flight or counted. Every later step settles or releases it.
2. The factor must be the adult's active factor; with none active, `app.mfa_enrollable_factor` must accept it (the adult's only gotrue factor, created within the hour and after their last reset). Otherwise `app.mfa_settle_attempt` (counted) and `422 mfa_invalid`; gotrue is not called.
3. gotrue `POST /auth/v1/factors/{factorId}/verify` with `challenge_id` and either `code` or `webauthn: { rp_id, rp_origins, type, credential_response }`.
4. gotrue 4xx (not 429) → `app.mfa_settle_attempt` (the failure is counted); `422 mfa_invalid`, or `429 mfa_locked` if that failure locked the adult. **A passkey answer gotrue cannot validate** (a credential the adult doesn't own, a challenge it didn't issue, a bad signature) comes back from gotrue as **HTTP 500 `unexpected_failure`**, not a 4xx, with no other way to tell it from a crash; for passkey answers the API treats that as a refusal and counts it as a wrong try. Any other gotrue 5xx, a 429 or a network failure → `app.mfa_release_attempt` (not counted) and `500 internal`. A right answer also releases the attempt.
5. Success, enrolment (no active factor): `app.mfa_record_enrollment(adult, sessionId, factorId, kind)`.
   Success, check: `app.mfa_record_check(adult, sessionId, factorId)`.
   Both run as `api_service` (data-model §6.3), in one transaction with `app.request_id` set. The session id is the caller's JWT `session_id`; spike S1 measured that verify upgrades the same session.

`200 MfaVerifyResponse`:
```json
{ "session": { "accessToken": "…", "refreshToken": "…", "expiresAt": 1767225600 } }
```
The app hands `session` to `supabase.auth.setSession` (aal2 tokens from gotrue). Enrolment and a check answer the same way.

### `POST /v1/mfa/recovery` and `POST /v1/mfa/recovery-codes`: removed 2026-12-01
Recovery codes were dropped (spec "Changed after approval", 2026-12-01). Both paths are `404`. A lost phone is fixed by a co-admin reset (`POST /v1/admin/orgs/{orgId}/admins/{membershipId}/reset-mfa`) or, for a sole admin, the operator reset.

## Admin invite, invitee side (`packages/contracts/src/api/admin.ts`, `apps/api/src/routes/admin-invites.ts`)

No admin role or MFA needed (the invitee isn't an admin yet). Token handling exactly as 001 invites: raw token only in bodies, `sha256` passed to the DB.

### `POST /v1/admin-invites/lookup` — `{ "token": string }` → `200 AdminInviteLookupResponse`
- `{ "state": "valid", "inviteId", "inviter": { "kind": "operator" } | { "kind": "adult", "firstName" }, "orgName", "leagueName", "needsConfirmation": boolean }` (FR-015: the app shows "Sports app team" for the operator and that the role needs a second sign-in step)
- `{ "state": "invalid" }` · `{ "state": "already_admin" }` · `{ "state": "own_invite" }`

### `POST /v1/admin-invites/accept` — `{ "token" }`
`200 { "state": "admin" }` (operator invite: admin at once) · `200 { "state": "awaiting_confirmation" }` · `200 { "state": "already_admin" }` · `410 invite_invalid` · `409 cannot_accept_own_invite`

### `POST /v1/admin-invites/decline` — `{ "token" }` → `204` · `410 invite_invalid`

## Admin side (`apps/api/src/routes/admin.ts`; every route: active admin of that org **and** fresh MFA, enforced by RLS and the commands)

Shared shapes (`admin.ts`):
```ts
OrgSummary   = { id, name, league: { id, name } }
AdminRow     = { membershipId, adultId, firstName, lastName, isMe: boolean, since: iso,
                 secondStep: 'set_up' | 'not_set_up' }          // SI-8
AdminInviteRow = { inviteId, inviteeName, status: 'pending' | 'awaiting_confirmation', expiresAt: iso,
                   inviterName: string }                         // "Sports app team" for the operator
OrgActivityItem = { id: string, at: iso,
                    actor: { kind: 'adult', name, isMe } | { kind: 'operator' } | { kind: 'system' },
                    action: OrgAuditAction,                      // data-model §3.11 action strings
                    subject: { name } | null,
                    changes: [ { field: 'name', before, after } ],   // renames only
                    method: 'passkey'|'totp'|'co_admin'|'operator' | null }
```

### `GET /v1/admin/orgs` → `200 { "orgs": OrgSummary[] }`
Sorted by name. Empty array when MFA isn't fresh would be ambiguous, so: an admin without a fresh check gets `403 mfa_required` (the API checks `authz.mfa_fresh()` when `my_admin_org_ids()` is non-empty).

### `GET /v1/admin/orgs/{orgId}` → `200 OrgDetail` (org page 5A)
```json
{ "id", "name", "league": { "id", "name" },
  "admins": AdminRow[],           // active only, sorted firstName, lastName
  "openInvites": AdminInviteRow[],
  "limits": { "maxAdminsAndInvites": 10, "used": n },
  "activity": OrgActivityItem[],  // latest 5 (FR-022)
  "can": { "invite": used < 10, "leave": activeAdmins > 1 } }
```

### `GET /v1/admin/orgs/{orgId}/activity?cursor&limit` → `200 { "items": OrgActivityItem[], "nextCursor" }`
Newest first, keyset on `(occurred_at, id)` as 001 activity. Reads `audit.entry` only; contact values and secrets never appear.

### `POST /v1/admin/orgs/{orgId}/invites` (US2-1) — `AdminInviteCreateRequest`
`{ "inviteeName": Name, "contact": { "kind": "email", "value" } | { "kind": "phone", "value": PhoneE164 } }`
`201 { "invite": AdminInviteRow, "inviteUrl", "shareMessage" }`. `shareMessage` = `"<inviter first name> invited you to help run an organization on <APP_NAME>. Open this link on your phone: <inviteUrl>"` (no org name: forwardable). `409 admin_limit`.

### `POST /v1/admin/invites/{inviteId}/reshare` → `200 { inviteUrl, shareMessage, expiresAt }` · `POST /v1/admin/invites/{inviteId}/revoke` → `204` (US2-3)

### `GET /v1/admin/invites/{inviteId}/acceptance` (FR-016) → `200 AdminAcceptance`
`{ "inviteId", "organization": { "id", "name" }, "inviteeName", "intendedContact": { "kind", "value" }, "accepter": { "firstName", "lastName", "email" }, "acceptedAt", "expiresAt" }` · `410 invite_invalid`

### `POST /v1/admin/invites/{inviteId}/confirm` → `200 OrgDetail` · `/reject` → `204`

### `GET /v1/admin/orgs/{orgId}/admins/{membershipId}` → `200 AdminDetail`
`{ ...AdminRow, "can": { "remove": !isMe, "resetSecondStep": !isMe && secondStep === 'set_up', "leave": isMe && activeAdmins > 1 } }`

### `POST /v1/admin/orgs/{orgId}/admins/{membershipId}/remove` → `204` · `409 not_eligible_target` (self) · `409 last_admin`
### `POST /v1/admin/orgs/{orgId}/admins/{membershipId}/reset-mfa` → `204` (US3-3)
The API calls `app.reset_admin_mfa`, commits, then deletes the returned gotrue factor through the Admin API (logged failure is cleaned up at the target's next enrolment). The same transaction ends **every session of the target** (their old access tokens get `401`, their refresh tokens stop refreshing); they sign in again. The operator `mfa:reset` does the same (`ops.reset_mfa`).
### `POST /v1/admin/orgs/{orgId}/leave` → `204` · `409 last_admin`

## Notices (edits to `notices.ts`)

- `NOTICE_KINDS` gains the 15 kinds of data-model §2, in that order after the 001 kinds.
- `NoticeAudience` gains `'admin'`.
- `NoticeItem` gains `"organizationId": Uuid | null` and `"adminInviteId": Uuid | null`.
- `NoticeParams` (still strict) gains optional `orgName`, `leagueName`, `oldName`, `newName`, `method` (`MfaMethod = z.enum(['passkey','totp','co_admin','operator'])`), `actorKind` (`z.enum(['adult','operator'])`).
- `NoticeTarget` gains `{ "type": "admin_org", "organizationId" }` (caller is still an active admin of that org; no MFA needed to compute it) and `{ "type": "confirm_admin_acceptance", "organizationId", "inviteId" }` (kind `admin_acceptance_awaiting_confirmation`, audience `admin`, caller still an active admin, invite still effectively awaiting). The destination screens apply the MFA gate.

## Consent (edit `push-registrations.ts`)

`POST /v1/consent` body becomes `RecordConsentRequest = z.discriminatedUnion('purpose', [...])`:
- `{ installationId, channel: 'push', purpose: 'guardian_notices', granted: false, consentWordingVersion: 'push.guardian_notices.v1' }` (001, unchanged)
- `{ installationId, channel: 'push', purpose: 'admin_notices', granted: boolean, consentWordingVersion: 'push.admin_notices.v1' }` (new; `ADMIN_PUSH_CONSENT_WORDING_VERSION`)
Both call `app.record_consent_for`. `204`. A "yes" to admin notices on a phone without a registration is preceded by the app's `PUT /v1/push-registrations/{installationId}` without `consentWordingVersion`.

## Link host (edits)

`/.well-known/apple-app-site-association` adds `"webcredentials": { "apps": ["{APPLE_TEAM_ID}.{IOS_BUNDLE_ID}"] }` and the component `{ "/": "/a" }`. `/.well-known/assetlinks.json` adds the relation `"delegate_permission/common.get_login_creds"` to the existing entry. `GET /a` serves the same static fallback page as `/i`. See [links.md](links.md).

## Configuration (API env additions; zod in `config.ts`)

| Name | Example | Notes |
|---|---|---|
| `SUPABASE_PUBLISHABLE_KEY` | from `supabase status -o env` | `apikey` header on gotrue user calls (public value) |
| `WEBAUTHN_RP_ID` | `links.example.invalid` | must equal `auth.webauthn.rp_id` and `LINKS_HOST` (startup refuses a mismatch with `LINKS_HOST`) |
| `WEBAUTHN_RP_ORIGINS` | `https://links.example.invalid` | comma list; production adds `android:apk-key-hash:<base64url sha256 of the signing cert>` (research R9) |
| `MFA_TOTP_ISSUER` | `Sports app` | default `APP_DISPLAY_NAME` |

The operator CLI reads `OPERATOR_DATABASE_URL` (role `sm_operator`), `SUPABASE_URL`, `SUPABASE_SECRET_KEY` and the links variables through its own `loadOperatorConfig`; the server never reads `OPERATOR_DATABASE_URL`.

## Mapping to requirements

| Route | FR / scenario |
|---|---|
| `GET /v1/me` admin.orgCount | US1-9, navigation (Admin tab) |
| `/v1/mfa*` | FR-007..FR-011, US1-3..US1-6, US3-1, US3-2, US3-5 |
| `/v1/admin-invites/*` | FR-014, FR-015, US1-1, US1-2, US2-2, US2-4 |
| `/v1/admin/orgs*`, `/v1/admin/invites*` | FR-006, FR-012, FR-013, FR-016..FR-018, FR-022..FR-024, US1-7, US2-1..US2-8, US3-3 |
| notices edits | FR-019, navigation (notice → org page / confirm) |
| consent edit | FR-020 |
