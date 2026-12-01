# API contract: `apps/api` v1 (001)

The source of truth in code is `packages/contracts/src/api/*.ts`: zod 4 schemas for every request and response, exported both as types and as runtime validators. The API validates requests with them. The mobile client validates responses with them in dev and test builds only, to catch drift without production cost. This document is the human-readable mirror. If the two disagree, fix the code to match this document, or amend this document in a reviewed change.

## Conventions

- Base URL: `API_BASE_URL` (local: `http://127.0.0.1:8787`). JSON only, UTF-8. All paths are prefixed `/v1` except the link host routes (see [links.md](links.md)) and `/healthz`.
- **Auth**: `Authorization: Bearer <Supabase access token>`. Every `/v1` route requires it.
  - The token is verified as in research R7.
  - Missing or invalid token: `401 unauthenticated`. A revoked session (signed out everywhere) is also `401`, because `authz.current_adult_id()` returns null and the API maps "valid JWT but no live session" to 401.
- **Profile gate**: every route except `GET /v1/me`, `POST /v1/me/profile` and `POST /v1/me/age-declined` returns `409 profile_required` when the caller has no `app.adult` row.
- **Request id**: the API generates `X-Request-Id` (uuid v4) for every request, echoes it in the response, and sets it as `app.request_id` in the DB transaction.
- **Field naming**: camelCase in JSON. Ids are uuid strings. Times are ISO-8601 UTC strings. Dates (DOB) are `YYYY-MM-DD`.
- **No personal data in URLs.** Ids only. Tokens are sent in bodies.
- **Errors**: `{ "error": { "code": "<code>", "message": "<developer text, never personal data>", "fields"?: { "<field>": "<issue code>" } } }`. Error codes:

| HTTP | code | When |
|---|---|---|
| 400 | `bad_request` | malformed JSON |
| 401 | `unauthenticated` | no, invalid or expired token, or session revoked |
| 403 | `not_managing` | caller is a guardian of the child but not managing (SM002) |
| 404 | `not_found` | resource absent **or caller has no access** (SM001). Existence is never revealed. |
| 409 | `profile_required`, `guardian_limit`, `must_hand_off_first`, `last_guardian`, `cannot_accept_own_invite`, `not_eligible_target`, `profile_exists` | |
| 410 | `invite_invalid` | accept/decline on an invalid invite (SM007) |
| 422 | `validation_failed` (with `fields`), `invalid_dob` (`fields.dateOfBirth = "future" \| "too_old"`) | |
| 429 | `rate_limited` | see the limits below; includes a `Retry-After` header |
| 500 | `internal` | anything else. The log has the request id only. |

- **Rate limits** (in-memory per process, keyed by adult id, or by IP for unauthenticated routes):
  - The unauthenticated key is the **socket address**. `X-Forwarded-For` is client-supplied and is ignored unless `TRUST_PROXY_HOPS=N` (integer >= 0, default 0) is set; with N > 0 the Nth address from the right is used (the entry added by the outermost trusted proxy). Set it to the number of reverse proxies in front of the API, and only then.
  - The limiter holds at most 50,000 keys (the oldest-inserted are evicted) and drops a key once its newest hit is outside the longest window it was checked with.
  - `POST /v1/invites/lookup|accept|decline`: 10/min and 50/day per adult.
  - `POST /v1/children/{id}/invites` and `POST /v1/invites/{id}/reshare`: 20/day per adult.
  - Everything else: 120/min per adult.
- **Logging (FR-029)**: pino with a fixed allowlist: `requestId`, `method`, `route` (the **pattern**, e.g. `/v1/children/:childId`, never the raw path), `status`, `durationMs`, `adultId` (uuid), and the `error.code` field.
  - Bodies, headers, query strings and SQL parameters are never logged.
  - A Vitest test drives every route with personal-data payloads and asserts that no log line contains them.

## Schemas (shared)

```ts
Relationship = 'mother'|'father'|'parent'|'step_parent'|'grandparent'|'legal_guardian'|'other'
Name         = string, trimmed, 1..100 chars
PhoneE164    = string matching /^\+[1-9]\d{7,14}$/   // the client normalises with libphonenumber-js (default region US)
IsoDate      = string /^\d{4}-\d{2}-\d{2}$/
GuardianRole = 'managing' | 'guardian'
InviteStatus = 'pending'|'awaiting_confirmation'|'confirmed'|'rejected'|'declined'|'revoked'|'expired'  // effective status
```

## Account

### `GET /v1/me`
`200 { "authUserId": uuid, "email": string, "profile": null | { "firstName", "lastName", "phone": PhoneE164, "ageConfirmedAt": iso } }`

### `POST /v1/me/profile` (FR-006, US1-1, US1-7)
- Body: `{ "firstName": Name, "lastName": Name, "phone": PhoneE164, "isAdult": true, "ageAttestationVersion": "age18.v1" }`
- `isAdult` must be the literal `true`. A client that sends anything else gets 422. The under-18 path is the separate endpoint below.
- `201 { profile }` · `409 profile_exists`

### `PATCH /v1/me` (FR-012)
Body: any of `{ firstName, lastName, phone }`. Returns `200 { profile }`.

### `POST /v1/me/age-declined` (US1-7)
- No body.
- Allowed only when the caller has no profile; otherwise `409 profile_exists`.
- The API writes the system audit event, deletes the auth user (Admin API), and returns `204`. The client then clears its local session.

## Children

### `GET /v1/children` (Kids tab)
`200 { "children": [ { "id", "firstName", "lastName", "preferredName": string|null, "myRole": GuardianRole } ] }`, sorted by firstName then lastName. Only children where the caller is an active guardian (RLS).

### `POST /v1/children` (FR-007, FR-013, US1-5, US1-6)
- Body: `{ "firstName": Name, "lastName": Name, "preferredName"?: Name|null, "dateOfBirth": IsoDate, "myRelationship"?: Relationship|null }`. `myRelationship` exists pending SI-2.
- `201 { child: ChildDetail }` · `422 invalid_dob`

### `GET /v1/children/{childId}` (FR-019, FR-020, US2-9)
Response `200 ChildDetail`:
```json
{
  "id": "…", "firstName": "…", "lastName": "…", "preferredName": null,
  "dateOfBirth": "2016-04-02",
  "myRole": "managing",
  "guardians": [ { "guardianshipId": "…", "adultId": "…", "firstName": "…", "lastName": "…",
                   "relationship": "mother", "role": "managing", "isMe": true } ],
  "openInvites": [ { "inviteId": "…", "inviteeName": "…", "relationship": "father",
                     "status": "pending" | "awaiting_confirmation", "expiresAt": "…" } ],
  "limits": { "maxGuardiansAndInvites": 8, "used": 3 },
  "can": { "invite": true, "removeGuardians": true, "handOff": true, "leave": false }
}
```
- `can.*` is computed server-side from the role and the invariants. The client shows controls only when they're true (US2-9).
- No phone or email of anyone appears (FR-020). `404` when there's no access.

### `PATCH /v1/children/{childId}` (FR-011, US2-8)
- Body: any of `{ firstName, lastName, preferredName (null clears), dateOfBirth }`. Only the keys sent are updated (per-field last write wins).
- `200 ChildDetail` · `422 invalid_dob` · `404`

### `GET /v1/children/{childId}/activity?cursor=<opaque>&limit=<1..50, default 30>` (FR-027)
Response:
```json
{ "items": [ { "id": "123", "at": "…", "actor": { "kind": "adult", "name": "Jane Doe", "isMe": false } | { "kind": "system" },
               "action": "child.updated",
               "changes": [ { "field": "firstName", "before": "Sam", "after": "Samuel" },
                            { "field": "dateOfBirth", "changed": true } ],
               "subject": { "name": "Bob Roe" } | null } ],
  "nextCursor": "…" | null }
```
- Newest first.
- `dateOfBirth` changes **never carry values**: the API reads only `audit.entry`, which never holds them.
- Contact fields never appear.
- Plain-language rendering is done on the phone by `packages/domain/src/activity.ts`.

## Invites

### `POST /v1/children/{childId}/invites` (FR-015, FR-016, FR-023, US2-1)
- Body: `{ "inviteeName": Name, "relationship": Relationship, "contact": { "kind": "email", "value": string } | { "kind": "phone", "value": PhoneE164 } }`
- The API generates `token = base64url(crypto.randomBytes(32))` (43 chars, 256 bits) and stores `sha256(token)`.
- `201 { "invite": { inviteId, inviteeName, relationship, status: "pending", expiresAt }, "inviteUrl": string, "shareMessage": string }`
  - `inviteUrl` depends on `LINKS_FORM`: `https://{LINKS_HOST}/i#t=<token>` (`https`, plan D1) or `{APP_SCHEME}://i#t=<token>`, e.g. `sportsmgmt://i#t=<token>` (`scheme`). **`scheme` is the 001 default.** In both forms the token is in the fragment, so it is never sent to a server.
  - **Production requires `LINKS_FORM=https`.** A custom scheme can be claimed by any app installed on the phone, so the API refuses to start with `LINKS_FORM=scheme` when `NODE_ENV=production` (a `ConfigError` naming `LINKS_FORM`, never the value). Because the default is `scheme`, a production deployment must set `LINKS_FORM=https` explicitly.
  - `shareMessage` = `"<inviter first name> invited you to be a guardian on <APP_NAME>. Open this link on your phone: <inviteUrl>"`. No child name: the message can be forwarded, and FR-017 shows the child's first name only after sign-in.
  - This is the **only** response that ever contains the raw token. It is never logged or stored.
- `403 not_managing` · `409 guardian_limit` · `404`

### `POST /v1/invites/{inviteId}/reshare` (SI-3)
Managing only, status pending. Rotates the token and resets the 7-day expiry. `200 { inviteUrl, shareMessage, expiresAt }`.

### `POST /v1/invites/{inviteId}/revoke` (US2-7)
Managing only, status pending. `204`. The link is invalid from the next lookup.

### `POST /v1/invites/lookup` (FR-016, FR-017, US2-2)
- Body: `{ "token": string }`
- `200`, one of:
  - `{ "state": "valid", "inviteId", "inviterFirstName", "childFirstName", "relationship" }`
  - `{ "state": "invalid" }` (every non-valid case: unknown, used, declined, revoked, expired. Nothing else is revealed.)
  - `{ "state": "already_guardian" }`
  - `{ "state": "own_invite" }`

### `POST /v1/invites/accept` (FR-018, US2-3)
- Body: `{ "token": string }`
- `200 { "state": "awaiting_confirmation" }` · `200 { "state": "already_guardian" }` (the invite is closed) · `410 invite_invalid` · `409 cannot_accept_own_invite`

### `POST /v1/invites/decline` (US2-5)
Body `{ "token": string }`. Returns `204` · `410 invite_invalid`.

### `GET /v1/invites/{inviteId}/acceptance` (FR-018, US2-3)
- Current managing guardian only, and only while awaiting confirmation: a non-guardian gets `404`, a non-managing guardian `403`, and an invite that isn't awaiting confirmation `410 invite_invalid`.
- `200 { "inviteId", "inviteeName", "relationship", "intendedContact": { "kind", "value" }, "accepter": { "firstName", "lastName", "email" }, "acceptedAt", "expiresAt" }`

### `POST /v1/invites/{inviteId}/confirm` and `/reject` (FR-018, US2-3, US2-4)
Managing only. `confirm` returns `200 { child: ChildDetail }`; `reject` returns `204`. Both return `410 invite_invalid` if the acceptance expired.

## Guardians

### `POST /v1/children/{childId}/guardians/{guardianshipId}/remove` (FR-014, FR-021, US3-1, US3-7)
`204` · `403 not_managing` · `409 not_eligible_target` (self or the managing guardian) · `404`

### `POST /v1/children/{childId}/leave` (US3-4, US3-5, US3-6)
`204` · `409 must_hand_off_first` · `409 last_guardian`

### `POST /v1/children/{childId}/hand-off` (FR-022, US3-3)
Body `{ "toGuardianshipId": uuid }`. Returns `200 ChildDetail` · `403` · `409 not_eligible_target`.

## Notices (Activity tab)

### `GET /v1/notices?cursor&limit`
- `200 { "items": [ { "id", "kind", "audience", "createdAt", "readAt": iso|null, "childId": uuid|null, "inviteId": uuid|null, "params": { actorName?, childFirstName?, subjectName?, relationship?, changedFields? }, "target": Target } ], "nextCursor" }`
- `Target` is one of:
  - `{ "type": "confirm_acceptance", "inviteId" }`, only when the caller is currently managing and the acceptance is still awaiting;
  - `{ "type": "child", "childId" }`, only when the caller still has access;
  - `{ "type": "none" }`.
- The API computes `target` at read time, so a notice about a lost child opens nothing (spec: navigation, last bullet).

### `GET /v1/notices/{noticeId}`
Returns the same item shape. Used by push-open (push payload carries `noticeId` only).

### `POST /v1/notices/{noticeId}/read`
`204`

## Push registrations

### `PUT /v1/push-registrations/{installationId}` (FR-024, research R10)
- Body: `{ "expoPushToken": string, "platform": "ios"|"android", "consentWordingVersion"?: "push.guardian_notices.v1" }`
- `consentWordingVersion` is sent only on the call that follows the user accepting the pre-prompt. It records a `consent_event` (granted).
- Called on every app start while signed in and permitted (keeps `last_seen_at` fresh and the token current).
- `204`

### `POST /v1/consent` (FR-034, Principle VII)
- Body: `{ "installationId": uuid, "channel": "push", "purpose": "guardian_notices", "granted": false, "consentWordingVersion": "push.guardian_notices.v1" }`
- Records the user's "no" on the notifications pre-prompt as an append-only `consent_event` for this phone, with no push token and no registration (`app.record_consent`). `granted` is always `false` here; a yes is recorded by the `PUT` above.
- `204`. Validation failures `422 validation_failed`; no profile `409 profile_required`.

### `DELETE /v1/push-registrations/{installationId}?optOut=true|false`
- `optOut=true` is used when the user turns notifications off in Account. It records consent granted=false.
- `optOut=false` is used for sign out on this phone.
- `204`

### `DELETE /v1/push-registrations`
All of the caller's registrations. Called before global sign-out. `204`.

## Health

`GET /healthz` returns `200 { "ok": true, "db": "ok" }`. It runs no auth and no queries other than `select 1`.

## Mapping to requirements

| Route | FR / scenario |
|---|---|
| me/profile, me/age-declined | FR-006, US1-1, US1-7 |
| children POST/GET/PATCH | FR-007..FR-011, FR-013, US1-5, US1-6, US2-8, US2-9 |
| activity | FR-026, FR-027 |
| invites/* | FR-014..FR-018, FR-023, US2-1..US2-7, edge cases |
| guardians/* | FR-014, FR-021, FR-022, US3-1..US3-7 |
| notices | FR-024, FR-025, US3-2 |
| push-registrations | FR-024, FR-005 (sign out everywhere), Principle VII |
