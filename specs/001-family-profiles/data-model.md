# Data model: Sign-in and family profiles (001)

**Plan**: [plan.md](plan.md) · **Research**: [research.md](research.md) R2, R8, R10, R11

Postgres (Supabase). All timestamps are `timestamptz`. All ids are `uuid default gen_random_uuid()` unless noted. Migrations go in `supabase/migrations/<UTC timestamp>_<name>.sql`, applied in the order of §8.

The DDL below is the **contract**. Implementers write the migrations from it. Names, types, constraints and policy shapes are binding. Comments marked *impl* leave the exact SQL to the implementer.

## 1. Schemas and roles

| Schema | Holds | Exposed by PostgREST |
|---|---|---|
| `app` | domain tables and command functions | No (`[api] schemas = []`, research R15) |
| `authz` | authorization functions only | No |
| `audit` | `entry`, `entry_sensitive` | No |
| `tests` | pgTAP helpers (test DB only, created by the vendored helper file) | No |

`public` stays empty, and `pg_graphql` is dropped.

| Role | Kind | Used by | Can |
|---|---|---|---|
| `anon` | Supabase built-in | nobody in this slice | nothing: no grants on `app`/`authz`/`audit` |
| `authenticated` | Supabase built-in | the API, after `set_config('role','authenticated',true)` with the caller's verified claims | `usage` on `app`, `authz`, `audit`. `select` on the tables in §4 (RLS filters). `execute` on `authz.*` and on the `app.*` command functions in §6. **No INSERT/UPDATE/DELETE on any table.** |
| `api_service` | new LOGIN role, `NOINHERIT NOBYPASSRLS NOCREATEDB NOCREATEROLE`, password from env | the API's DB connection | `grant authenticated to api_service` (so it can switch role per request). As itself, with no user claims, it can only run the push dispatcher: `select, update, delete` on `app.push_outbox`, `select, delete` on `app.push_registration`, `select` on `app.consent_event`, plus `execute` on `app.dispatch_*` functions. RLS policies `to api_service` cover these. |
| `service_role` | Supabase built-in | **only** `apps/api/src/admin/auth-admin.ts`, through the Auth Admin HTTP API with the `sb_secret_…` key, to delete an auth user (§7.3). Never used for SQL. | no grants on `app`/`authz`/`audit` (explicitly revoked) |
| `postgres` | owner | migrations; owns tables and `SECURITY DEFINER` functions | owner (bypasses RLS as table owner). Still blocked by the audit mutation triggers. |

Default privileges:
- `alter default privileges in schema app, authz, audit revoke all on tables from public, anon, authenticated, service_role;`
- the same for functions: `revoke execute … from public`.

Every grant is explicit.

## 2. Enums (schema `app`)

```sql
create type app.relationship      as enum ('mother','father','parent','step_parent','grandparent','legal_guardian','other');
create type app.guardianship_status as enum ('active','removed','left');
create type app.invite_status     as enum ('pending','awaiting_confirmation','confirmed','rejected','declined','revoked','expired');
create type app.contact_kind      as enum ('email','phone');
create type app.notice_kind       as enum (
  'child_updated','invite_sent','invite_revoked','invite_accepted','invite_declined',
  'acceptance_awaiting_confirmation','acceptance_confirmed','acceptance_rejected',
  'guardian_removed','guardian_left','managing_handed_off','possible_duplicate_child');
create type app.notice_audience   as enum ('managing','guardian','subject');
create type app.push_platform     as enum ('ios','android');
create type app.push_status       as enum ('pending','sent','delivered','failed','undeliverable','skipped_no_consent');
create type app.consent_channel   as enum ('push');          -- 'sms','email' added by later features
create type app.consent_purpose   as enum ('guardian_notices'); -- operational; marketing purposes added later, never mixed
```

## 3. Tables

Each personal field lists its **Purpose** and **Sensitivity** (Principle II). The sensitivity tiers are:
- **std**: standard personal data. Readable by the person, and where stated by co-guardians.
- **self**: standard tier, but readable only by the person themselves in this slice.
- **sens**: sensitive tier, in a separate table.
- **secret**: never readable by any app role.
- **none**: not personal data.

### 3.1 `app.adult`: one per signed-in person with a completed profile (FR-007)

| Column | Type | Constraints | Purpose | Sensitivity |
|---|---|---|---|---|
| `id` | uuid | PK, `references auth.users(id) on delete cascade` (adult id = auth user id) | identity | none (internal id) |
| `first_name` | text | not null, `char_length(btrim(first_name)) between 1 and 100` | identify who did what to co-guardians (FR-020) | std, visible to co-guardians |
| `last_name` | text | same | same | std, visible to co-guardians |
| `created_at` | timestamptz | not null default now() | | none |
| `updated_at` | timestamptz | not null default now() | | none |

The sign-in email is **not copied**. It stays in `auth.users.email`, and only `SECURITY DEFINER` functions read it (§6: `app.get_acceptance`, `app.me`). Changing the email is out of scope.

### 3.2 `app.adult_private`: self-only details (FR-006, FR-012, FR-020)

| Column | Type | Constraints | Purpose | Sensitivity |
|---|---|---|---|---|
| `adult_id` | uuid | PK, FK `app.adult(id) on delete cascade` | | none |
| `phone_e164` | text | not null, `check (phone_e164 ~ '^\+[1-9][0-9]{7,14}$')` | contact by orgs in later slices. Not shown to co-guardians (FR-020). | self |
| `age_confirmed_at` | timestamptz | not null | proof of the 18+ confirmation and its date (FR-006, Principle VI) | self |
| `age_attestation_version` | text | not null, e.g. `'age18.v1'` | which wording was confirmed | none |
| `updated_at` | timestamptz | not null default now() | | none |

### 3.3 `app.child`: one per child, above any org (FR-007, FR-008)

| Column | Type | Constraints | Purpose | Sensitivity |
|---|---|---|---|---|
| `id` | uuid | PK | identity. Later org records (registrations, roster spots) hold `child_id` FKs to this. **There is no `org_id`.** | none |
| `first_name` | text | not null, 1..100 after trim | identify the child to guardians (and to orgs later). Shown in the invite preview (FR-017). | std |
| `last_name` | text | not null, 1..100 | identify the child | std |
| `preferred_name` | text | null, 1..100 when present | what the child is called | std |
| `created_at`, `updated_at` | timestamptz | not null default now() | | none |

### 3.4 `app.child_sensitive`: sensitive tier, 1:1 with child (FR-009, FR-010)

| Column | Type | Constraints | Purpose | Sensitivity |
|---|---|---|---|---|
| `child_id` | uuid | PK, FK `app.child(id) on delete cascade` | | none |
| `date_of_birth` | date | not null. Validated by trigger `app.check_child_dob` (§5.6): not in the future, and the child is under 19. | age-group placement at registration (slice 2+). Shown to the child's guardians only. **Never shown in activity text** (FR-027). | sens |
| `updated_at` | timestamptz | not null default now() | | none |

Future coach/registrar roles get **no** policy on this table unless a later spec names the need (Principle II).

### 3.5 `app.guardianship`: an adult's link to a child (FR-013, FR-019, FR-021, FR-022)

| Column | Type | Constraints | Purpose | Sensitivity |
|---|---|---|---|---|
| `id` | uuid | PK | | none |
| `child_id` | uuid | not null, FK `app.child(id) on delete restrict` | | none |
| `adult_id` | uuid | not null, FK `app.adult(id) on delete restrict` | | none |
| `relationship` | app.relationship | **null allowed** only for the creator's row (see plan.md §Spec issues SI-2); not null when created from an invite | shown to co-guardians (FR-020) | std |
| `is_managing` | boolean | not null default false | FR-013/014 | none |
| `status` | app.guardianship_status | not null default 'active' | | none |
| `started_at` | timestamptz | not null default now() | | none |
| `managing_since` | timestamptz | null; set whenever `is_managing` becomes true | display, audit | none |
| `ended_at` | timestamptz | null | | none |
| `ended_by_adult_id` | uuid | null, FK `app.adult(id)` | FR-025 "by whom" | none |
| `source_invite_id` | uuid | null, FK `app.guardian_invite(id)` | how they were added | none |

Constraints and indexes:
- `check ((status = 'active') = (ended_at is null))`
- `check (not is_managing or status = 'active')`
- `create unique index guardianship_one_active_per_adult on app.guardianship(child_id, adult_id) where status = 'active';`
- `create unique index guardianship_one_managing on app.guardianship(child_id) where is_managing;` gives **at most one** managing guardian per child.
- `create index guardianship_active_by_adult on app.guardianship(adult_id, child_id) where status = 'active';` is used by every authz lookup.
- `create index guardianship_active_by_child on app.guardianship(child_id) where status = 'active';`
- A removed guardian can be re-invited, which creates a **new** row. Old rows keep the history.

### 3.6 `app.guardian_invite` (FR-015..FR-018, FR-023)

| Column | Type | Constraints | Purpose | Sensitivity |
|---|---|---|---|---|
| `id` | uuid | PK | | none |
| `child_id` | uuid | not null, FK `app.child(id) on delete cascade` | | none |
| `invited_by_adult_id` | uuid | not null, FK `app.adult(id)` | FR-017: inviter's name shown to the invitee | none |
| `invitee_name` | text | not null, 1..100 | label for the "Invited, pending" row. Compared at confirmation (FR-018). | std (a third party's name, visible to the child's guardians) |
| `relationship` | app.relationship | not null | shown to the invitee (FR-017) and on the guardian row after confirmation | std |
| `status` | app.invite_status | not null default 'pending'. Transitions enforced by trigger §5.5. | | none |
| `token_hash` | bytea | not null, unique, `check (octet_length(token_hash) = 32)` (SHA-256 of the raw token) | match an opened link | **secret**: column privilege revoked from every app role. Only definer functions read it. |
| `created_at` | timestamptz | not null default now() | | none |
| `expires_at` | timestamptz | not null, `= created_at + interval '7 days'` (also reset on reshare, §6) | FR-016 | none |
| `accepted_by_adult_id` | uuid | null, FK `app.adult(id)` | FR-018 "who accepted" | none |
| `accepted_at` | timestamptz | null | | none |
| `acceptance_expires_at` | timestamptz | null, `= accepted_at + interval '7 days'` | FR-018 | none |
| `decided_by_adult_id` | uuid | null, FK `app.adult(id)` | "who confirmed or rejected" | none |
| `decided_at` | timestamptz | null | | none |
| `closed_by_adult_id` | uuid | null, FK `app.adult(id)` | who revoked or declined | none |
| `closed_at` | timestamptz | null | | none |
| `close_reason` | text | null, `check (close_reason in ('already_guardian'))` | the "already a guardian" edge case | none |
| `updated_at` | timestamptz | not null default now() | | none |

Indexes:
- `unique(token_hash)`
- `create index invite_open_by_child on app.guardian_invite(child_id) where status in ('pending','awaiting_confirmation');`

**Effective status** (expiry is lazy; there's no sweeper in this slice): `app.invite_effective_status(status, expires_at, acceptance_expires_at) returns app.invite_status`, `immutable`, takes `now()` as an argument from callers:
- `pending` and `now >= expires_at` → `expired`
- `awaiting_confirmation` and `now >= acceptance_expires_at` → `expired`
- otherwise `status`

View `app.guardian_invite_v` (`with (security_invoker = true)`) selects every column except `token_hash`, plus `effective_status`. All reads go through the view. A row whose effective status is `expired` is treated as expired everywhere, including the limit count (§5.4).

### 3.7 `app.guardian_invite_contact`: managing guardian only (FR-015, FR-018, FR-020)

| Column | Type | Constraints | Purpose | Sensitivity |
|---|---|---|---|---|
| `invite_id` | uuid | PK, FK `app.guardian_invite(id) on delete cascade` | | none |
| `child_id` | uuid | not null, FK `app.child(id)` (denormalised for the policy) | | none |
| `contact_kind` | app.contact_kind | not null | | none |
| `contact_value` | text | not null. Email: lower-cased and trimmed, `~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'`. Phone: E.164 as in §3.2. | shown to the **managing guardian** when confirming, to check the right person accepted (FR-018). Never sent anywhere by the platform (FR-015: no texts). | self-tier for a third party: managing guardian only |

### 3.8 `app.notice`: per-recipient message (FR-024, FR-025)

| Column | Type | Constraints | Purpose | Sensitivity |
|---|---|---|---|---|
| `id` | uuid | PK | also the only identifier in the push payload | none |
| `recipient_adult_id` | uuid | not null, FK `app.adult(id) on delete cascade` | | none |
| `kind` | app.notice_kind | not null | | none |
| `audience` | app.notice_audience | not null | picks the wording ("You were removed…" vs "Bob was removed…") | none |
| `child_id` | uuid | null, FK `app.child(id) on delete set null` | navigation target. Access is re-checked when opened. | none |
| `invite_id` | uuid | null, FK `app.guardian_invite(id) on delete set null` | target of the confirm screen | none |
| `audit_entry_id` | bigint | null (**no FK**: see §3.11) | link to the event | none |
| `params` | jsonb | not null default '{}'. Denied keys enforced by `check (not (params ?| array['date_of_birth','dateOfBirth','email','phone','phone_e164','contact_value','token']))`. A pgTAP test proves every notice written by the commands uses only the allowed keys. | **snapshot** of display values, so the notice stays readable after the recipient loses access (FR-025). Allowed keys: `actorName`, `childFirstName`, `subjectName`, `relationship`, `changedFields` (array of field names, never values). | std (names only) |
| `created_at` | timestamptz | not null default now() | | none |
| `read_at` | timestamptz | null | | none |

Index: `(recipient_adult_id, created_at desc, id)`.

### 3.9 `app.push_registration`: one per (adult, app install) (FR-024)

| Column | Type | Constraints | Purpose | Sensitivity |
|---|---|---|---|---|
| `id` | uuid | PK | | none |
| `adult_id` | uuid | not null, FK `app.adult(id) on delete cascade` | | none |
| `installation_id` | uuid | not null. A random v4 the app generates on first launch and keeps in SecureStore. | tell this phone from the others | none (random) |
| `expo_push_token` | text | not null, **unique**, `check (expo_push_token ~ '^Expo(nent)?PushToken\[[A-Za-z0-9_-]+\]$')` | deliver notices to this phone | device identifier: never returned by the API, never logged |
| `platform` | app.push_platform | not null | | none |
| `created_at`, `last_seen_at` | timestamptz | not null default now() | | none |

Unique `(adult_id, installation_id)`. Registering a token that belongs to another adult (a phone handed over and signed in again) **moves** it: the other row is deleted in the same transaction.

### 3.10 `app.consent_event`: append-only (Principle VII, research R10)

| Column | Type | Constraints | Purpose | Sensitivity |
|---|---|---|---|---|
| `id` | bigint | identity PK | | none |
| `adult_id` | uuid | not null, FK `app.adult(id) on delete cascade` | | none |
| `channel` | app.consent_channel | not null | | none |
| `purpose` | app.consent_purpose | not null | | none |
| `installation_id` | uuid | not null for `push` | push consent is per phone | none |
| `granted` | boolean | not null | | none |
| `wording_version` | text | not null, e.g. `'push.guardian_notices.v1'` | which text the user saw | none |
| `recorded_at` | timestamptz | not null default now() | | none |

The current consent is the latest row per `(adult_id, channel, purpose, installation_id)`, served by index `(adult_id, channel, purpose, installation_id, recorded_at desc)`. The table has no UPDATE/DELETE grants, and the same mutation-forbidding trigger as audit (§5.8), except that it allows the cascade on adult deletion: the trigger checks `pg_trigger_depth() > 1`, *impl*.

### 3.11 `app.push_outbox`: dispatcher queue (research R9)

| Column | Type | Constraints | Purpose |
|---|---|---|---|
| `id` | bigint | identity PK | |
| `notice_id` | uuid | not null, FK `app.notice(id) on delete cascade` | |
| `push_registration_id` | uuid | nullable, FK `app.push_registration(id) on delete set null` | null once the registration is deleted (e.g. `DeviceNotRegistered`), so the row survives as `undeliverable` until cleanup (§7b) |
| `status` | app.push_status | not null default 'pending' | |
| `attempts` | int | not null default 0, `check (attempts between 0 and 10)` | |
| `next_attempt_at` | timestamptz | not null default now() | backoff schedule: 0 s, 30 s, 2 min, 10 min, then `failed` after 4 attempts |
| `ticket_id` | text | null | Expo ticket id |
| `sent_at`, `receipt_checked_at` | timestamptz | null | |
| `last_error_code` | text | null. Expo error **code** only (`DeviceNotRegistered`, `MessageRateExceeded`, …), never a message body. | |
| `created_at` | timestamptz | not null default now() | |

Index: `(status, next_attempt_at)`. Rows are deleted 24 h after reaching `delivered`, `failed`, `undeliverable` or `skipped_no_consent`. The dispatcher does this; receipts expire after 24 h anyway.

### 3.12 `audit.entry` and `audit.entry_sensitive` (FR-026, FR-027, Principle IV)

`audit.entry`:

| Column | Type | Constraints | Purpose | Sensitivity |
|---|---|---|---|---|
| `id` | bigint | `generated always as identity` PK | | none |
| `occurred_at` | timestamptz | not null default now() | "when" | none |
| `txid` | bigint | not null default `txid_current()` | coverage check (§5.7) | none |
| `request_id` | uuid | null; from `current_setting('app.request_id', true)` | correlate with API logs, which hold no personal data | none |
| `actor_kind` | text | not null, `check (actor_kind in ('adult','system'))` | | none |
| `actor_adult_id` | uuid | null (no FK) | "who" | none |
| `actor_display_name` | text | null; snapshot of "First Last" at write time | activity stays readable after the actor leaves | std |
| `action` | text | not null, `check (action in (…§3.13…))` | "what" | none |
| `child_id` | uuid | null (no FK) | activity filter | none |
| `subject_adult_id` | uuid | null (no FK) | the adult the event is about | none |
| `guardianship_id`, `invite_id` | uuid | null (no FK) | | none |
| `before`, `after` | jsonb | null. **Guardian-visible fields only**: names, preferred name, relationship, role, status, the invitee's name. | before/after values | std |

`audit.entry_sensitive`:

| Column | Type | Constraints | Purpose | Sensitivity |
|---|---|---|---|---|
| `entry_id` | bigint | PK, FK `audit.entry(id)` | | none |
| `before`, `after` | jsonb | null. Only: `date_of_birth`, `phone_e164`, `contact_kind`/`contact_value`. | the before/after values Principle IV requires, kept out of guardian-readable rows (Principle II) | sens: **no app role can read it in this slice** (RLS on, no policy) |

Audit tables have **no foreign keys to mutable tables**. An `on delete set null` would be an UPDATE, which the append-only trigger rejects. Index: `(child_id, occurred_at desc, id) where child_id is not null`.

### 3.13 Audit actions → notices (one audit entry per event; SC-005)

"Guardians" = the child's active guardians at commit time, **excluding the actor**. "Subject" = the adult the event concerns.

| Audit `action` | Written by | Notices (kind → recipients, audience) | Before/after (`entry` / `entry_sensitive`) |
|---|---|---|---|
| `adult.profile_created` | `app.create_adult_profile` | none | after: names / after: phone |
| `adult.profile_updated` | `app.update_adult_profile` | none | changed fields only |
| `child.created` | `app.create_child` | none (the creator is the only guardian) | after: names, plus the creator's guardianship (managing) / after: DOB |
| `child.updated` | `app.update_child` | `child_updated` → guardians (guardian); `params.changedFields` | changed non-DOB fields / DOB before/after if changed |
| `invite.created` | `app.create_invite` | `invite_sent` → guardians (guardian) | after: invitee name, relationship, status / after: contact |
| `invite.link_reissued` | `app.reshare_invite` | none | after: `expires_at` |
| `invite.revoked` | `app.revoke_invite` | `invite_revoked` → guardians (guardian) (SI-4) | status before/after |
| `invite.accepted` | `app.accept_invite` | `acceptance_awaiting_confirmation` → current managing guardian (managing) and accepter (subject). `invite_accepted` → other guardians (guardian). | status; accepter id |
| `invite.declined` | `app.decline_invite` | `invite_declined` → all active guardians (guardian) | status |
| `invite.closed_already_guardian` | `app.accept_invite` | none | status, close_reason |
| `invite.confirmed` | `app.confirm_acceptance` | `acceptance_confirmed` → new guardian (subject) and guardians (guardian). `possible_duplicate_child` → new guardian, if they have a child with the same first name, last name and DOB (SI-5). | invite status; new guardianship row |
| `invite.rejected` | `app.reject_acceptance` | `acceptance_rejected` → accepter (subject) and guardians (guardian) | status |
| `guardian.removed` | `app.remove_guardian` | `guardian_removed` → removed adult (subject; `actorName` and time are on the notice) and remaining guardians (guardian) | guardianship status, ended_by |
| `guardian.left` | `app.leave_child` | `guardian_left` → remaining guardians (guardian) | guardianship status |
| `guardian.managing_handed_off` | `app.hand_off_managing` | `managing_handed_off` → new managing guardian (subject) and other guardians (guardian) | both rows' `is_managing` |
| `account.age_declined` | API admin module, through `app.record_system_event` | none | nothing identifying (no ids, no email) |
| `account.abandoned_signups_deleted` | API maintenance loop through `app.record_system_event` | none | after: `{"count": n}` only |

Each notice row gets `push_outbox` rows for the recipient's registrations, written in the same transaction. Consent is checked at dispatch, not at insert, so an opt-out is honoured before the next send even for queued rows (Principle VII).

## 4. RLS policies (all tables: `enable row level security`; no table exempt)

Only `select` policies exist for `authenticated`. Every policy is `to authenticated` (or `to api_service`) and uses the set form so it is evaluated once per statement.

| Table | Policy (USING) |
|---|---|
| `app.adult` | `id = (select authz.current_adult_id()) or id in (select authz.my_co_guardian_adult_ids())` |
| `app.adult_private` | `adult_id = (select authz.current_adult_id())` |
| `app.child` | `id in (select authz.my_active_child_ids())` |
| `app.child_sensitive` | `child_id in (select authz.my_active_child_ids())` |
| `app.guardianship` | `status = 'active' and child_id in (select authz.my_active_child_ids())` |
| `app.guardian_invite` (select on all columns **except** `token_hash`, via column grants) | `child_id in (select authz.my_active_child_ids())` |
| `app.guardian_invite_contact` | `child_id in (select authz.my_managed_child_ids())` |
| `app.notice` | `recipient_adult_id = (select authz.current_adult_id())` |
| `app.push_registration` | authenticated: `adult_id = (select authz.current_adult_id())`. api_service: `true` (select, delete). |
| `app.consent_event` | authenticated: `adult_id = (select authz.current_adult_id())`. api_service: `true` (select). |
| `app.push_outbox` | api_service: `true` (select, update, delete). **No authenticated policy.** |
| `audit.entry` | `child_id in (select authz.my_active_child_ids())` |
| `audit.entry_sensitive` | **none** (no app role reads it) |

Views: `app.guardian_invite_v` is `security_invoker = true`. A pgTAP check fails on any view without it (ADR 0003).

## 5. Invariants enforced in the database

### 5.1 Exactly one managing guardian per child (FR-013)
- At most one: the unique partial index `guardianship_one_managing`.
- At least one: the deferred constraint trigger `app.assert_child_guardians()`, `after insert or update or delete on app.guardianship` and `after insert on app.child`, `deferrable initially deferred`. For each affected child, at commit: `count(*) filter (where status='active') >= 1` **and** `count(*) filter (where is_managing) = 1`. Otherwise it raises `SM012 child_guardian_invariant`.
- So a child can never be left without guardians or without a managing guardian. That covers "the only guardian can't remove themselves" (US3-6) and "managing can't leave while others remain" (US3-5) at the DB level, beyond the friendly checks in the commands.

### 5.2 Only the managing guardian invites, revokes, removes, hands off and confirms (FR-014, FR-018, US3-7)
- No DML grants on any table to `anon`, `authenticated`, `service_role` or `api_service` (except the dispatcher's outbox and registration rights). The only write path is the `app.*` command functions (§6).
- Each of `create_invite`, `reshare_invite`, `revoke_invite`, `get_acceptance`, `confirm_acceptance`, `reject_acceptance`, `remove_guardian` and `hand_off_managing` begins with `perform app.require_managing(child_id)`, which raises `SM002 not_managing` (or `SM001 not_found` when the caller isn't a guardian at all).
- pgTAP calls each command as a non-managing guardian and as an outsider and expects those codes.

### 5.3 Immediate loss of access (FR-021, SC-003)
- `authz.*` reads `app.guardianship` live on every statement. Nothing is cached in JWT claims.
- The API holds no authz cache. The next request after a removal returns 404 for that child.

### 5.4 At most 8 guardians plus open invites per child (FR-023)
- Trigger `app.enforce_guardian_limit()` runs `before insert or update of status on app.guardianship` and `before insert or update of status on app.guardian_invite`.
- It locks the child row (`select 1 from app.child where id = $1 for update`), then counts active guardianships plus invites whose **effective** status is `pending` or `awaiting_confirmation`. Above 8 it raises `SM003 guardian_limit`.
- Confirming an invite moves one unit from invite to guardianship, so it is net zero. The trigger counts the post-change state.

### 5.5 Invite state machine (trigger `app.enforce_invite_transition()`, before update of status)

| From → To | Allowed when | Set columns |
|---|---|---|
| pending → awaiting_confirmation | effective status is pending; accepter is not already an active guardian; accepter ≠ inviter | accepted_by, accepted_at, acceptance_expires_at = accepted_at + 7 d |
| pending → declined | effective pending | closed_by, closed_at |
| pending → revoked | effective pending | closed_by, closed_at |
| pending → revoked with `close_reason = 'already_guardian'` | the accepter is already an active guardian | closed_by = accepter, closed_at |
| awaiting_confirmation → confirmed | effective awaiting; acting adult is the *current* managing guardian | decided_by, decided_at |
| awaiting_confirmation → rejected | same | decided_by, decided_at |
| any → expired | not written in this slice (expiry is lazy, §3.6) | none |

Every other transition raises `SM007 invite_invalid`. Terminal states (`confirmed`, `rejected`, `declined`, `revoked`, `expired`) can't change.

### 5.6 DOB validity (FR-010)
Trigger `app.check_child_dob()` runs before insert or update on `app.child_sensitive`, with `today := (now() at time zone 'utc')::date`:
- reject if `date_of_birth > today + 1` (future; a one-day tolerance for time zones ahead of UTC);
- reject if `date_of_birth <= (today - interval '19 years')::date` (19 or older).
- It raises `SM006 invalid_dob` with `detail` `future` or `too_old`. The same rule lives in `packages/domain/src/dob.ts` for the client message, and that module has unit tests on the boundaries.

### 5.7 No unaudited change (Principle IV)
- A deferred constraint trigger `audit.require_entry()` runs on insert, update and delete for `app.adult`, `app.adult_private`, `app.child`, `app.child_sensitive`, `app.guardianship`, `app.guardian_invite` and `app.guardian_invite_contact`.
- At commit it requires `exists (select 1 from audit.entry where txid = txid_current())`, otherwise it raises `SM013 unaudited_change`.
- There are no exceptions. Auth-user deletions in this slice (§7.3) only target users with no `app.adult` row, so nothing covered cascades. The account-deletion feature (before the store release) must write its audit entry in the same transaction as its deletes.

### 5.8 Append-only audit
- `revoke update, delete, truncate on audit.entry, audit.entry_sensitive from public, anon, authenticated, service_role, api_service;`
- `audit.forbid_mutation()`: `before update or delete … for each row` and `before truncate … for each statement`, raises `SM014 audit_append_only`. This blocks the owner too.
- No UPDATE/DELETE path exists in any command.

## 6. Functions

### 6.1 `authz` (all `language sql` or `plpgsql`, `stable security definer set search_path = ''`; execute granted to `authenticated` and `api_service`, revoked from `public` and `anon`)

| Function | Returns | Definition |
|---|---|---|
| `authz.current_adult_id()` | uuid | `auth.uid()` if `auth.role() = 'authenticated'` **and** a live session exists: `exists(select 1 from auth.sessions s where s.id = (auth.jwt()->>'session_id')::uuid and s.user_id = auth.uid() and (s.not_after is null or s.not_after > now()))` **and** `exists(select 1 from app.adult where id = auth.uid())`. Otherwise null. |
| `authz.current_auth_user_id()` | uuid | the same session check without requiring an adult row (used by `create_adult_profile`) |
| `authz.my_active_child_ids()` | setof uuid | `select child_id from app.guardianship where adult_id = authz.current_adult_id() and status = 'active'` |
| `authz.my_managed_child_ids()` | setof uuid | the same, `and is_managing` |
| `authz.my_co_guardian_adult_ids()` | setof uuid | adults with an active guardianship on any of my active children |
| `authz.is_active_guardian(p_child uuid)` | boolean | `p_child in (select authz.my_active_child_ids())` |
| `authz.is_managing_guardian(p_child uuid)` | boolean | similar |

### 6.2 `app` command and read functions (`security definer set search_path = ''`, `volatile`; execute to `authenticated` only)

Each function:
1. resolves `v_actor := authz.current_adult_id()`, or raises `SM008 profile_required` (or `SM001`);
2. locks the child row `for update` when a child is involved;
3. checks authorization;
4. performs the writes;
5. inserts **exactly one** `audit.entry` (plus `entry_sensitive` when sensitive values changed);
6. calls `app.notify(...)` (internal, not granted), which inserts notices and outbox rows.

Errors use SQLSTATE class `SM`:

| Code | Name | HTTP (API maps) |
|---|---|---|
| SM001 | not_found (also "no access", so existence isn't revealed) | 404 |
| SM002 | not_managing | 403 |
| SM003 | guardian_limit | 409 |
| SM004 | must_hand_off_first | 409 |
| SM005 | last_guardian | 409 |
| SM006 | invalid_dob | 422 |
| SM007 | invite_invalid | 410 (lookup returns 200 `{state:'invalid'}` instead, see contracts) |
| SM008 | profile_required | 409 |
| SM009 | validation_failed | 422 |
| SM010 | cannot_accept_own_invite | 409 |
| SM011 | already_guardian | 200 `{state:'already_guardian'}` |
| SM012 | child_guardian_invariant | 500 (bug: an invariant was hit) |
| SM013 | unaudited_change | 500 (bug) |
| SM014 | audit_append_only | 500 (bug) |
| SM015 | not_eligible_target (handoff target isn't an active non-managing guardian; remove target is self or the managing guardian) | 409 |

| Function (args) | Returns | Notes |
|---|---|---|
| `app.me()` | table(adult_id, first_name, last_name, phone_e164, email, has_profile) | email from `auth.users` for self only |
| `app.create_adult_profile(p_first text, p_last text, p_phone text, p_age_version text)` | uuid | uses `authz.current_auth_user_id()`. Inserts `adult` and `adult_private`. Audit `adult.profile_created`. Raises SM009 if a profile already exists. |
| `app.update_adult_profile(p_patch jsonb)` | void | keys: firstName, lastName, phone |
| `app.create_child(p_first, p_last, p_preferred text, p_dob date, p_relationship app.relationship default null)` | uuid | inserts child, child_sensitive and the managing guardianship (`relationship = p_relationship`, nullable per SI-2). Audit `child.created`. |
| `app.update_child(p_child uuid, p_patch jsonb)` | void | any active guardian. Keys: firstName, lastName, preferredName (null clears it), dateOfBirth. Only the given keys are updated, so the last save wins **per field**. A no-op patch writes no audit. |
| `app.create_invite(p_child, p_name, p_relationship, p_contact_kind, p_contact_value, p_token_hash bytea)` | uuid | managing only. The limit trigger applies. |
| `app.reshare_invite(p_invite, p_token_hash bytea)` | void | managing only, effective status pending. Replaces the hash and resets `expires_at = now() + 7 d`. The old link stops working. |
| `app.revoke_invite(p_invite)` | void | managing only, effective pending |
| `app.lookup_invite(p_token_hash bytea)` | table(state text, invite_id uuid, inviter_first_name text, child_first_name text, relationship app.relationship) | any authenticated adult **with a profile**. `state ∈ {'valid','invalid','already_guardian','own_invite'}`. For anything but `valid`, all other columns are null (FR-016). |
| `app.accept_invite(p_token_hash)` | text state | `'awaiting_confirmation'`, `'already_guardian'` (the invite closes per §5.5), or raises SM007 / SM010 |
| `app.decline_invite(p_token_hash)` | void | |
| `app.get_acceptance(p_invite)` | table(invite_id, invitee_name, relationship, contact_kind, contact_value, accepter_first_name, accepter_last_name, accepter_email, accepted_at, acceptance_expires_at) | **current** managing guardian only, invite effectively awaiting. This is the only place an adult's sign-in email is shown to someone else (FR-020 exception). |
| `app.confirm_acceptance(p_invite)` | uuid (new guardianship id) | Inserts guardianship (relationship from the invite, not managing, `source_invite_id`). Then the duplicate check (SI-5). |
| `app.reject_acceptance(p_invite)` | void | |
| `app.remove_guardian(p_guardianship uuid)` | void | managing only. Target is active and not self (SM015). Status → removed, ended_by = actor. |
| `app.leave_child(p_child)` | void | active guardian. If managing and other active guardians exist: SM004. If the only guardian: SM005. |
| `app.hand_off_managing(p_child, p_to_guardianship uuid)` | void | managing only. Target is an active non-managing guardian of the same child (SM015). Clear the actor's `is_managing` first, then set the target's, so the unique index is never violated mid-statement. |
| `app.register_push(p_installation uuid, p_token text, p_platform app.push_platform, p_consent_wording text)` | void | upsert. Moves the token from another adult if needed. Inserts a `consent_event` (granted) when `p_consent_wording` is not null. |
| `app.unregister_push(p_installation uuid, p_record_opt_out boolean)` | void | deletes the row. If `p_record_opt_out`, inserts `consent_event` granted=false. |
| `app.unregister_all_push()` | void | sign out everywhere |
| `app.mark_notice_read(p_notice uuid)` | void | recipient only (the read flag isn't audited) |
| `app.record_system_event(p_action text, p_after jsonb default null)` | void | **execute granted to `api_service` only**. `p_action` must be `account.age_declined` or `account.abandoned_signups_deleted`. Writes an `actor_kind='system'` audit entry with no ids, where `p_after` may hold only `{"count": int}`. |
| `app.dispatch_claim(p_limit int)` / `app.dispatch_mark(...)` | | **api_service only**. They claim `push_outbox` rows with `for update skip locked`, join registration and latest consent, and return `(outbox_id, expo_push_token, notice_id, consent_granted)`. |

Read queries the API runs as `authenticated` under RLS (plain SQL in `apps/api/src/db/queries/*.ts`): children list, child detail (child + sensitive + active guardians joined to adult names + open invites from `guardian_invite_v`), activity (`audit.entry` by child, keyset-paginated on `(occurred_at, id)`), notices, my push registrations.

**Session check, measured (spike S1, 2026-11-29):** global sign-out deletes `auth.sessions` rows, so the check above ends access at once. `not_after` is NULL except for time-boxed (Pro) sessions; inactivity expiry is enforced by GoTrue at refresh, not by deleting the row. Keep the `not_after` clause for forward compatibility.

## 7. Lifecycle notes

### 7.1 Child
Created with its managing guardianship in one transaction. There is no delete in this slice (spec: a later feature).

### 7.2 Invite states
Diagram: `pending → {awaiting_confirmation → {confirmed | rejected | expired*}, declined, revoked, expired*}`. `*` means lazy, by time.

### 7.3 Auth user without a profile
- **Under 18**: `POST /v1/me/age-declined`. The API checks the caller has no `app.adult` row, calls `app.record_system_event('account.age_declined')`, then deletes the auth user through the Auth Admin API (`sb_secret_…`). Nothing else is stored.
- **Abandoned sign-ups**: auth users more than 7 days old with no `app.adult` row are deleted by the same admin module, from the in-process maintenance loop every 24 h. It writes one `account.abandoned_signups_deleted` system entry holding the count only (§3.13). Principle II: we don't keep emails we don't use.

### 7.4 Removed guardian
Their `notice` rows stay (RLS is by recipient). Activity and child rows disappear through RLS.

## 7b. Decisions from the tests-first stage (2026-11-29, orchestrator; binding for migrations and API)

1. **`invite_accepted` recipients:** at acceptance, the current managing guardian gets only `acceptance_awaiting_confirmation`; the other guardians get `invite_accepted`. On confirm, everyone (incl. the new guardian) gets `acceptance_confirmed`.
2. **`app.invite_effective_status(status, expires_at, acceptance_expires_at, at timestamptz)`:** four arguments; `immutable`; callers pass `now()`. `app.guardian_invite_v` passes `now()`.
3. **Error codes for callers without a usable identity:** no live session (signed out, revoked, wrong role) → `SM001` (API 401). Live session but no adult profile → `SM008` (API 409 `profile_required`, per contracts/api.md). This applies to every command and read function, including `lookup_invite`, `get_acceptance` and `register_push`.
4. **Validation failures** (blank name, malformed phone/email, malformed push token, `record_system_event` params other than `{"count": n}`) → `SM009`.
5. **`possible_duplicate_child`:** recipient is the newly confirmed guardian only; audience `guardian`.
6. **`audit.entry_sensitive` and `app.push_outbox`:** no privileges at all for `authenticated` or `anon` (reads fail with 42501). `api_service` gets only what the dispatcher needs on `push_outbox`.
7. **Sole guardian:** `can.handOff = false` and `can.leave = false` (US3-6).
8. **Outbox cleanup:** rows are deleted 24 h after `coalesce(receipt_checked_at, sent_at, created_at)`.
10. **`push_outbox.push_registration_id`:** nullable, `on delete set null` (§3.11), so a terminal row outlives its deleted registration. The dispatcher marks the row before deleting the registration.
11. **Audit shape for edits** (`child.updated`, `adult.profile_updated`): `audit.entry.before`/`after` hold changed non-sensitive values (camelCase keys); `after.changedFields` lists every changed field name, including `dateOfBirth` (never its value); DOB and phone values go to `audit.entry_sensitive` as `date_of_birth` / `phone_e164`. The API renders `{field:'dateOfBirth', changed:true}` from `changedFields`.
12. **Reads:** only `app.me()` is a function; Kids, child detail, activity and notices are plain SELECTs under RLS.
13. **Internal helpers** (no role grants; later migrations reuse them): `app.require_actor`, `require_guardian`, `require_managing`, `display_name`, `valid_name`, `write_audit(action, …, p_actor default caller) → entry id`, `notify(recipient, kind, audience, child, invite, audit_entry_id, params)` (params keys limited to `actorName, childFirstName, subjectName, relationship, changedFields`, else SM009), `notify_guardians`.
14. **Invite transitions:** callers set `accepted_by_adult_id` / `closed_by_adult_id` / `decided_by_adult_id`; the trigger stamps times, checks the decider is the current managing guardian, and raises SM010 (accept own invite) or SM007. `confirm_acceptance` marks the invite `confirmed` before inserting the guardianship, so the limit trigger stays net zero.
15. **Dispatcher:** `dispatch_claim(p_limit)` returns sendable rows only, leases them by moving `next_attempt_at` 5 min ahead, and marks rows without a granted latest consent `skipped_no_consent`; `dispatch_mark(outbox_id, status, ticket_id, error_code, retry_in)`.
16. **Invite lookup and accept (as built in migration 11):** `lookup_invite` returns `invalid` (unknown, used, expired), then for a pending invite `own_invite` (caller is the inviter), `already_guardian`, or `valid` with inviter first name, child first name and relationship. `accept_invite` raises SM010 for the inviter; for an existing guardian it returns `already_guardian` and closes the invite silently. At accept the accepter also gets `acceptance_awaiting_confirmation` (audience subject). `get_acceptance`: SM001 non-guardian, SM002 non-managing, SM007 not awaiting. `revoke`/`reshare` need an effectively pending invite (SM007); reshare sends no notice. `leave_child` checks SM005 (no other guardian) before SM004 (managing). Creation timestamps use `clock_timestamp()` so ordering within one transaction is deterministic.
9. **`SM011 already_guardian`:** not raised; `accept_invite` returns state `already_guardian` and closes the invite (`revoked`, `close_reason='already_guardian'`), as plan "Invites → Edge cases" says.

## 8. Migration order (each a separate file; later files depend on earlier ones)

1. `…_01_schemas_roles.sql`: schemas, `api_service` role (password set out-of-band: `alter role api_service password …` from `supabase/seed-roles.sql` locally, and the dashboard or SQL editor in hosted), default-privilege revokes, drop `pg_graphql`.
2. `…_02_enums.sql`
3. `…_03_people.sql`: adult, adult_private, child, child_sensitive (+ DOB trigger)
4. `…_04_guardianship_invites.sql`: guardianship, guardian_invite, guardian_invite_contact, effective-status function, view
5. `…_05_notices_push_consent.sql`: notice, push_registration, consent_event, push_outbox
6. `…_06_audit.sql`: audit tables, append-only triggers
7. `…_07_authz.sql`: authz functions (they reference tables 3–5 and `auth.sessions`)
8. `…_08_rls.sql`: enable RLS on every table, policies, column grants
9. `…_09_invariants.sql`: child-guardians constraint trigger, limit trigger, invite transition trigger, audit-coverage trigger
10. `…_10_commands_core.sql`: `app.notify`, profile, child, push-registration and consent commands, read functions, grants.
11. `…_11_commands_invites.sql`: invite commands (US2).
12. `…_12_commands_guardians.sql`: remove, leave, hand-off (US3).

(Split per story at task generation, 2026-11-29, so each migration has one owner; content unchanged from §6.2.)

**Compat / migration concerns**: this is the first schema, so there's no existing data. Rules from now on:
- migrations are forward-only, and a pushed migration is never edited;
- enum values are added with `alter type … add value` in their own migration;
- `audit.*` and `app.consent_event` are never rewritten. A column change on them is an additive migration.

Later org-scoped tables reference `app.child(id)` with `on delete restrict`.
