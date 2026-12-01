# Data model: Org admin with MFA (002)

**Plan**: [plan.md](plan.md) · **Research**: [research.md](research.md) R1–R8, R12, R13 · **Extends**: [001 data-model](../001-family-profiles/data-model.md) (everything there still holds unless this file says otherwise)

Postgres (Supabase). Same conventions as 001: `timestamptz` everywhere, `uuid default gen_random_uuid()` ids, forward-only migrations, every `SECURITY DEFINER` function has `set search_path = ''` and schema-qualified names, every grant explicit.

The DDL and signatures below are the **contract**. Names, types, enum labels, constraint semantics, error codes and function signatures are binding for the DB, API and test lanes. Comments marked *impl* leave the exact SQL to the implementer.

## 1. Schemas and roles (additions)

| Schema | Holds | Exposed by PostgREST |
|---|---|---|
| `ops` (new) | operator command functions only (no tables) | No |

| Role | Kind | Used by | Can |
|---|---|---|---|
| `sm_operator` (new) | LOGIN role, `NOINHERIT NOBYPASSRLS NOCREATEDB NOCREATEROLE`, password set out of band (like `api_service`) | the operator CLI only (`pnpm --filter @sm/api operator …`, research R3) | `usage` on schema `ops`; `execute` on `ops.*`. **Nothing else**: no `usage` on `app`/`authz`/`audit`, no table grants, not a member of `authenticated` or `api_service`. |
| `api_service` | unchanged role | API | additionally `execute` on the `app.mfa_*` attestation functions (§6.3) and the replaced `app.dispatch_claim`. Still no table DML except the 001 dispatcher rights. |
| `authenticated` | unchanged | API per request | additionally `select` on the new tables per §4 and `execute` on the new commands in §6.2. Never `execute` on `ops.*` or `app.mfa_*`. |
| `postgres` | owner | migrations | owns new tables and definer functions. **Needs `select` on `auth.mfa_factors` and `auth.mfa_amr_claims`** (read by `authz.mfa_fresh()`); spike S3 (2026-11-30): `postgres` already holds full privileges on both tables locally, no grant needed; hosted is unverified; a pgTAP GUARD test pins it. |

`supabase/seed-roles.sql` (local only) gains `alter role sm_operator password :'sm_operator_password';` and `grant sm_operator to postgres with set true;` (pgTAP uses `set role sm_operator` to call `ops.*`, research R3). The harness and quickstart pass a random password per run, as for `api_service`.

## 2. Enums

New (migration 14):

```sql
create type app.membership_role   as enum ('org_admin');          -- 004 adds 'registrar','treasurer','coach'
create type app.membership_status as enum ('active','removed','left');
create type app.admin_inviter_kind as enum ('adult','operator');
create type app.mfa_kind          as enum ('passkey','totp');     -- gotrue factor_type 'webauthn' | 'totp'
create type app.mfa_factor_status as enum ('active','removed');
create type app.mfa_removal_reason as enum ('co_admin_reset','operator_reset');
```

Added values (migration 14, `alter type … add value`, each committed before use; nothing in migration 14 uses them):

```sql
alter type app.notice_kind add value 'admin_invite_sent';
alter type app.notice_kind add value 'admin_invite_revoked';
alter type app.notice_kind add value 'admin_invite_declined';
alter type app.notice_kind add value 'admin_acceptance_awaiting_confirmation';
alter type app.notice_kind add value 'admin_acceptance_confirmed';
alter type app.notice_kind add value 'admin_acceptance_rejected';
alter type app.notice_kind add value 'admin_joined';
alter type app.notice_kind add value 'admin_removed';
alter type app.notice_kind add value 'admin_left';
alter type app.notice_kind add value 'admin_restored';
alter type app.notice_kind add value 'admin_mfa_enrolled';
alter type app.notice_kind add value 'admin_mfa_reset';
alter type app.notice_kind add value 'admin_mfa_locked_out';
alter type app.notice_kind add value 'org_renamed';
alter type app.notice_kind add value 'league_renamed';
alter type app.notice_audience add value 'admin';            -- "another admin of the org" (001's 'guardian' analogue)
alter type app.consent_purpose add value 'admin_notices';    -- operational, separate from guardian_notices (FR-020)
```

The existing `app.invite_status` (pending … expired) and `app.contact_kind` are reused for admin invites.

## 3. Tables

Sensitivity tiers as in 001 (**none**, **std**, **self**, **sens**, **secret**), plus **admin**: readable only by MFA-fresh active admins of the row's organization.

### 3.1 `app.league` (FR-001)

| Column | Type | Constraints | Purpose | Sensitivity |
|---|---|---|---|---|
| `id` | uuid | PK | | none |
| `name` | text | not null, `char_length(btrim(name)) between 1 and 100` | show which league an org belongs to (FR-001, FR-015) | none (organisation name, not personal) |
| `created_at`, `updated_at` | timestamptz | not null default now() | | none |

Names need not be unique (FR-001). No members, admins or settings in this slice.

### 3.2 `app.organization` (FR-001, FR-002)

| Column | Type | Constraints | Purpose | Sensitivity |
|---|---|---|---|---|
| `id` | uuid | PK | the tenant every org-scoped row hangs off | none |
| `league_id` | uuid | not null, FK `app.league(id) on delete restrict` | FR-001; fixed in this slice (no command changes it) | none |
| `name` | text | not null, 1..100 after trim | shown to admins and invitees | none |
| `created_at`, `updated_at` | timestamptz | not null default now() | | none |

Index `organization_by_league (league_id)`. Teams (slice 003) get `app.team(id, organization_id not null …)`; no closure table (research R1).

### 3.3 `app.membership`: an adult's role in an org (FR-005, FR-012, FR-017)

| Column | Type | Constraints | Purpose | Sensitivity |
|---|---|---|---|---|
| `id` | uuid | PK | | none |
| `organization_id` | uuid | not null, FK `app.organization(id) on delete restrict` | | none |
| `adult_id` | uuid | not null, FK `app.adult(id) on delete restrict` | | none |
| `role` | app.membership_role | not null default 'org_admin' | FR-005; later roles reuse the row shape | admin |
| `status` | app.membership_status | not null default 'active' | | admin |
| `started_at` | timestamptz | not null default now() | "admin since" on the admin detail | admin |
| `ended_at` | timestamptz | null | | admin |
| `ended_by_kind` | app.admin_inviter_kind | null | `adult` or `operator` ended it | admin |
| `ended_by_adult_id` | uuid | null, FK `app.adult(id)` | FR-005 "who changed it"; null when the operator did | admin |
| `source_invite_id` | uuid | null, FK `app.admin_invite(id)` | how they became admin | none |
| `restored_from_id` | uuid | null, FK `app.membership(id)` | operator restore (FR-004) creates a new row pointing at the removed one | none |

Constraints and indexes:
- `check ((status = 'active') = (ended_at is null))`
- `check ((status = 'active') = (ended_by_kind is null))`
- `create unique index membership_one_active on app.membership (organization_id, adult_id, role) where status = 'active';`
- `create index membership_active_by_adult on app.membership (adult_id, organization_id) where status = 'active';` (every authz lookup)
- `create index membership_active_by_org on app.membership (organization_id) where status = 'active';`
- Removed or left rows stay as history; a re-invite or restore creates a new row.

### 3.4 `app.admin_invite` (FR-013..FR-016)

| Column | Type | Constraints | Purpose | Sensitivity |
|---|---|---|---|---|
| `id` | uuid | PK | | none |
| `organization_id` | uuid | not null, FK `app.organization(id) on delete restrict` | | none |
| `role` | app.membership_role | not null default 'org_admin' | | none |
| `inviter_kind` | app.admin_inviter_kind | not null | `operator` invites need no confirmation (US1-2) | admin |
| `invited_by_adult_id` | uuid | null, FK `app.adult(id)`; `check ((inviter_kind = 'adult') = (invited_by_adult_id is not null))` | FR-015 "who invited them" | admin |
| `invitee_name` | text | not null, 1..100 | the "Invited, pending" row; compared at confirmation (FR-016) | admin (a third party's name) |
| `status` | app.invite_status | not null default 'pending'; transitions §5.3 | | admin |
| `token_hash` | bytea | not null, unique, `octet_length = 32` (SHA-256 of the raw token) | match an opened link | **secret**: column privilege never granted |
| `created_at` | timestamptz | not null default now() | | none |
| `expires_at` | timestamptz | not null default now() + 7 days; reset on reshare | FR-014 | none |
| `accepted_by_adult_id` | uuid | null, FK `app.adult(id)` | FR-016 | admin |
| `accepted_at`, `acceptance_expires_at` | timestamptz | null; `acceptance_expires_at = accepted_at + 7 days` | FR-016 | none |
| `decided_by_adult_id` | uuid | null, FK `app.adult(id)` | who confirmed or rejected | admin |
| `decided_at` | timestamptz | null | | none |
| `closed_by_kind` | app.admin_inviter_kind | null | who revoked (adult or operator) or declined (adult) | none |
| `closed_by_adult_id` | uuid | null, FK `app.adult(id)` | | admin |
| `closed_at` | timestamptz | null | | none |
| `close_reason` | text | null, `check (close_reason in ('already_admin'))` | edge case "invitee is already an admin" | none |
| `updated_at` | timestamptz | not null default now() | | none |

Index `admin_invite_open_by_org (organization_id) where status in ('pending','awaiting_confirmation')`.

Effective status: reuse `app.invite_effective_status(status, expires_at, acceptance_expires_at, at)` from 001 (lazy expiry). View `app.admin_invite_v with (security_invoker = true)`: every column except `token_hash`, plus `effective_status`.

### 3.5 `app.admin_invite_contact` (FR-013, FR-016, FR-024)

| Column | Type | Constraints | Purpose | Sensitivity |
|---|---|---|---|---|
| `invite_id` | uuid | PK, FK `app.admin_invite(id) on delete cascade` | | none |
| `organization_id` | uuid | not null, FK `app.organization(id)` (denormalised for the policy) | | none |
| `contact_kind` | app.contact_kind | not null | | none |
| `contact_value` | text | not null; same email/E.164 checks as `app.guardian_invite_contact` | shown to admins confirming, to check the right person accepted (FR-016). Never sent anywhere by the platform (FR-013). | admin (third party's contact) |

### 3.6 `app.mfa_factor`: our record of the adult's one trusted factor (FR-009, FR-010)

| Column | Type | Constraints | Purpose | Sensitivity |
|---|---|---|---|---|
| `id` | uuid | PK | | none |
| `adult_id` | uuid | not null, FK `app.adult(id) on delete cascade` | | none |
| `auth_factor_id` | uuid | not null, unique. The gotrue factor id (`auth.mfa_factors.id`); **no FK** into `auth` (gotrue owns that table; spike S1 shows admin deletes remove it) | tie our record to gotrue's verified factor | none (internal id); not granted to `authenticated` |
| `kind` | app.mfa_kind | not null | which prompt to show (passkey sheet or 6-digit field) | self / co-admins (admin) |
| `status` | app.mfa_factor_status | not null default 'active' | | self / admin |
| `created_at` | timestamptz | not null default now() | | none |
| `removed_at` | timestamptz | null | | none |
| `removed_reason` | app.mfa_removal_reason | null | FR-010 how it was reset | self / admin |
| `removed_by_kind` | app.admin_inviter_kind | null | | none |
| `removed_by_adult_id` | uuid | null, FK `app.adult(id)` | | none |

- `check ((status = 'active') = (removed_at is null))`
- `create unique index mfa_factor_one_active on app.mfa_factor (adult_id) where status = 'active';` (FR-009: one factor per adult).
- **No secret material is stored by us.** Passkey public keys and TOTP secrets live in gotrue's `auth.mfa_factors` (research R4).

### 3.7 `app.mfa_recovery_code`: removed 2026-12-01

Recovery codes were dropped (spec "Changed after approval", 2026-12-01): no table, no hashes, no functions. A lost phone is fixed by a co-admin reset or the operator reset (§6). The section number stays so later references hold.

### 3.8 `app.mfa_check`: a passed MFA check per sign-in session (FR-007)

| Column | Type | Constraints | Purpose | Sensitivity |
|---|---|---|---|---|
| `session_id` | uuid | PK. `auth.sessions.id`; **no FK** (gotrue owns `auth.sessions`) | "once per sign-in session" | none |
| `adult_id` | uuid | not null, FK `app.adult(id) on delete cascade` | | none |
| `factor_id` | uuid | not null, FK `app.mfa_factor(id) on delete cascade` | the check counts only for the factor it was passed with | none |
| `passed_at` | timestamptz | not null | the 7-day recheck (FR-007) | none |

Written only by `app.mfa_record_enrollment` / `app.mfa_record_check` (api_service, after gotrue accepted the verify through our API). Upserted on re-check. Rows whose session no longer exists or whose `passed_at` is older than 7 days are deleted by the API's daily maintenance (`app.mfa_cleanup()`, §6.3). Not audited (a check is a sign-in step, not a role change; research R5).

### 3.9 `app.mfa_failure` (FR-008)

| Column | Type | Constraints | Purpose | Sensitivity |
|---|---|---|---|---|
| `id` | bigint | identity PK | | none |
| `adult_id` | uuid | not null, FK `app.adult(id) on delete cascade` | per-admin limit | none |
| `failed_at` | timestamptz | not null default now() | 5 in 15 minutes lock for 15 minutes **from the 5th failure**; set again to now() when a pending attempt is settled | none |
| `kind` | text | not null, `check (kind in ('mfa'))` | which input was wrong | none |
| `caused_lockout` | boolean | not null default false | the failure that reached 5 settled failures; its audit entry and notices were written with it, and the lock is `failed_at + 15 min` of this row (so it holds after the first four age out of the count window) | none |
| `pending` | boolean | not null default false (added in migration 22) | an attempt reserved before gotrue is asked (`app.mfa_reserve_attempt`): counts toward the limit until it is settled (a failure) or released (a right answer, or gotrue failed); a crashed request leaves one that ages out like any failure | none |

Index `(adult_id, failed_at desc)`. Rows older than 24 h are deleted by `app.mfa_cleanup()`. No codes or attempt contents are stored.

### 3.10 Changes to 001 tables (migration 17, additive)

`app.notice`:
- `add column organization_id uuid references app.organization(id) on delete set null` (navigation target; access re-checked when opened)
- `add column admin_invite_id uuid references app.admin_invite(id) on delete set null` (target of the confirm screen)
- `create index notice_by_org on app.notice (organization_id) where organization_id is not null;`
- The `params` deny-list check stays. **Allowed keys** (enforced by `app.notify_admin`, §6.1): `actorName`, `subjectName`, `orgName`, `leagueName`, `oldName`, `newName`, `method`, `actorKind`. `method ∈ {'passkey','totp','co_admin','operator'}`; `actorKind ∈ {'adult','operator'}`. When the operator acted, `actorName` is the constant `'Sports app team'` (FR-015).

`audit.entry` (adding nullable columns without a default rewrites no rows and fires no row triggers):
- `add column organization_ids uuid[]` — the orgs whose admins may read the entry (one element for org events; the subject's active orgs at that moment for MFA events; every org of the league for `league.renamed`).
- `add column league_id uuid` (no FK, §3.12 of 001)
- `add column membership_id uuid` (no FK)
- `invite_id` (existing, untyped) holds admin-invite ids for `admin_invite.*` actions.
- `create index audit_entry_by_orgs on audit.entry using gin (organization_ids);`
- Replace the `actor_kind` check: `check (actor_kind in ('adult','system','operator'))` (drop and re-add; `not valid` is not needed, every existing row passes).
- Replace the `action` check with the 001 list plus the actions in §3.11.

`audit.entry_sensitive`: unchanged shape. Admin-invite contacts go there as `contact_kind`/`contact_value` (as 001).

### 3.11 Audit actions → notices (one audit entry per event; SC-006)

"Admins" = active admins of the organization at commit time, **excluding the actor** (when the actor is an adult). "Subject" = the adult the event concerns. For MFA events, "admins" = active admins of **every** org the subject is an active admin of, de-duplicated, excluding the subject (each recipient gets one notice; its `organization_id` is the first shared org by name). Notices to `subject` use audience `subject`; to other admins audience `admin`.

| Audit `action` | Written by | Notices (kind → recipients) | `entry.before`/`after` (names, status only) / `entry_sensitive` |
|---|---|---|---|
| `league.created` | `ops.create_league` | none | after: name |
| `league.renamed` | `ops.rename_league` | `league_renamed` → admins of every org in the league (params oldName, newName, actorKind operator) | name before/after |
| `org.created` | `ops.create_org` | none | after: name, leagueId |
| `org.renamed` | `ops.rename_org` | `org_renamed` → the org's admins | name before/after |
| `admin_invite.created` | `app.create_admin_invite`, `ops.create_admin_invite` | `admin_invite_sent` → admins | after: inviteeName, status, inviterKind / after: contact |
| `admin_invite.link_reissued` | `app.reshare_admin_invite` | none | after: expiresAt |
| `admin_invite.revoked` | `app.revoke_admin_invite`, `ops.revoke_admin_invite` | `admin_invite_revoked` → admins | status |
| `admin_invite.declined` | `app.decline_admin_invite` | `admin_invite_declined` → all admins | status |
| `admin_invite.accepted` | `app.accept_admin_invite` (adult-made invite) | `admin_acceptance_awaiting_confirmation` → all admins (admin) and accepter (subject) | status; accepter id |
| `admin_invite.accepted_direct` | `app.accept_admin_invite` (operator-made invite) | `admin_joined` → admins (admin) and the new admin (subject) | status; new membership |
| `admin_invite.closed_already_admin` | `app.accept_admin_invite` | none | status, close_reason |
| `admin_invite.confirmed` | `app.confirm_admin_acceptance` | `admin_acceptance_confirmed` → new admin (subject) and admins (admin) | status; new membership |
| `admin_invite.rejected` | `app.reject_admin_acceptance` | `admin_acceptance_rejected` → accepter (subject) and admins (admin) | status |
| `admin.removed` | `app.remove_admin`, `ops.remove_admin` | `admin_removed` → removed adult (subject; actorName and time on the notice) and remaining admins (admin) | membership status, ended_by |
| `admin.left` | `app.leave_org` | `admin_left` → remaining admins | membership status |
| `admin.restored` | `ops.restore_admin` | `admin_restored` → restored adult (subject) and admins | new membership |
| `admin.mfa_enrolled` | `app.mfa_record_enrollment` | `admin_mfa_enrolled` → admins of the subject's orgs and the subject (params method) | after: kind |
| `admin.mfa_reset` | `app.reset_admin_mfa`, `ops.reset_mfa` | `admin_mfa_reset` (method `co_admin` or `operator`) → admins of the subject's orgs excluding the actor, and the subject | factor status before/after |
| `admin.mfa_locked_out` | `app.mfa_record_failure` (the 5th failure) | `admin_mfa_locked_out` → admins of the subject's orgs and the subject | after: lockedUntil |

Passkey material, setup keys, TOTP codes and tokens never appear in `before`, `after`, `entry_sensitive` or `params` (FR-021, FR-025); 041 tests it.

## 4. RLS policies (all new tables: `enable row level security`)

Only `select` policies for `authenticated`, set form, as in 001.

| Table | Policy (USING) | Column grants to `authenticated` |
|---|---|---|
| `app.league` | `id in (select authz.my_admin_league_ids_mfa())` | all |
| `app.organization` | `id in (select authz.my_admin_org_ids_mfa())` | all |
| `app.membership` | `organization_id in (select authz.my_admin_org_ids_mfa()) or adult_id = (select authz.current_adult_id())` | all |
| `app.admin_invite` | `organization_id in (select authz.my_admin_org_ids_mfa())` | every column except `token_hash` |
| `app.admin_invite_v` | view, `security_invoker` (inherits) | all view columns |
| `app.admin_invite_contact` | `organization_id in (select authz.my_admin_org_ids_mfa())` | all |
| `app.mfa_factor` | `adult_id = (select authz.current_adult_id()) or adult_id in (select authz.my_co_admin_adult_ids())` | every column except `auth_factor_id` |
| `app.mfa_check` | **none** (read only by `authz`) | none |
| `app.mfa_failure` | **none** | none |
| `app.adult` (001, replaced policy) | 001 condition `or id in (select authz.my_co_admin_adult_ids())` | unchanged |
| `audit.entry` (001, replaced policy) | `child_id in (select authz.my_active_child_ids()) or organization_ids && array(select authz.my_admin_org_ids_mfa())` | unchanged |

The membership self-row clause lets an admin without a fresh check see that they hold a role (Admin tab, `GET /v1/mfa`) but nothing about the org: `app.organization` itself needs the fresh check.

## 5. Invariants enforced in the database

### 5.1 MFA gate on every admin path (FR-006, SC-005)
- **Reads**: every org-data policy in §4 goes through `authz.my_admin_org_ids_mfa()`, which returns nothing without a fresh check. An admin without one reads zero rows (not an error) from `organization`, `league`, other members' `membership` rows, `admin_invite*`, org audit entries.
- **Writes**: every admin command starts with `perform app.require_org_admin_mfa(p_org)` (§6.1): `SM001` when the caller is not an active admin of the org (existence not revealed), then `SM016 mfa_required` when they are but the check isn't fresh.
- **Freshness** (`authz.mfa_fresh()`, research R5), all of:
  1. a live session (`authz.current_auth_user_id()` from 001, which reads `auth.sessions`);
  2. an `app.mfa_factor` row for the adult with `status = 'active'` whose `auth_factor_id` is a row in `auth.mfa_factors` with `status = 'verified'` and `user_id` = the adult;
  3. an `app.mfa_check` row with `session_id` = the JWT `session_id`, `factor_id` = that factor, `passed_at > now() - interval '7 days'`;
  4. an `auth.mfa_amr_claims` row with `session_id` = the JWT `session_id`, `authentication_method in ('mfa/webauthn','totp')` (spike S1: TOTP's method is `totp`, not `mfa/totp`), `updated_at > now() - interval '7 days'` and `updated_at >= ` the gotrue factor's `created_at`.
  Clause 3 proves the check went through our API (rate limit, audit); clause 4 proves gotrue itself accepted it in this session. A reset (factor → removed) fails clause 2 at once on every phone (FR-017 "at once").

### 5.2 At least one active admin (FR-017, US2-7)
- Commands check first: `app.remove_admin` and `app.leave_org` raise `SM018 last_admin` when the target is the org's only active admin.
- Backstop: deferred constraint trigger `app.assert_org_admins()` `after update of status on app.membership`, `deferrable initially deferred`. At commit, for an org that had an `active → removed|left` change in the transaction: if it now has zero active admins, raise `SM021 org_admin_invariant` **unless** `current_setting('app.actor', true) = 'operator' and pg_has_role(session_user, 'sm_operator', 'MEMBER') and current_setting('role') in ('sm_operator','none')` (operator removal of the last admin, FR-017). A new org with no admin yet is fine: the trigger fires only on a status change away from active.

### 5.3 Admin invite state machine (trigger `app.enforce_admin_invite_transition()`, before update of status)

| From → To | Allowed when | Set columns |
|---|---|---|
| pending → awaiting_confirmation | effective pending; `inviter_kind = 'adult'`; accepter not an active admin of the org; accepter ≠ inviter (else SM010) | accepted_by, accepted_at, acceptance_expires_at = +7 d |
| pending → confirmed | effective pending; `inviter_kind = 'operator'` (US1-2: no confirmation); accepter not an active admin | accepted_by, accepted_at, decided_at = now(), decided_by null |
| pending → declined | effective pending | closed_by_kind 'adult', closed_by, closed_at |
| pending → revoked | effective pending (by an admin or the operator) | closed_by_kind, closed_by, closed_at |
| pending → revoked, `close_reason = 'already_admin'` | the accepter is already an active admin of the org | closed_by = accepter |
| awaiting_confirmation → confirmed / rejected | effective awaiting; `decided_by_adult_id` is an active admin of the org (the MFA check is in the command) | decided_by, decided_at |

Anything else raises `SM007 invite_invalid`. Terminal states don't change.

### 5.4 At most 10 admins plus open invites per org (FR-018)
Trigger `app.enforce_admin_limit()` `before insert or update of status` on `app.membership` and `app.admin_invite`: locks the organization row, counts active memberships + invites whose **effective** status is pending or awaiting_confirmation, post-change; above 10 raises `SM017 admin_limit`. Confirming moves one unit from invite to membership (net zero), as in 001 §5.4.

### 5.5 One active factor per adult (FR-009)
Unique partial index `mfa_factor_one_active`. `app.mfa_record_enrollment` raises `SM020 mfa_already_enrolled` before hitting it.

### 5.6 No unaudited change (Principle IV)
`audit.require_entry()` constraint triggers (001 §5.7) are added on `app.league`, `app.organization`, `app.membership`, `app.admin_invite`, `app.admin_invite_contact`, `app.mfa_factor`. **Not** on `app.mfa_check` or `app.mfa_failure` (sign-in bookkeeping; the lockout itself is audited by the failure that causes it).

### 5.7 Being an admin grants nothing on family data (FR-005)
No 001 policy mentions memberships except the `app.adult` names clause (co-admins' names, FR-024). `audit.entry` rows written by org events never carry `child_id`. 031 tests that an admin-only persona reads zero rows of `child`, `child_sensitive`, `guardianship`, `guardian_invite*`, `adult_private` (other than their own), and zero `audit.entry` rows with `child_id`.

## 6. Functions

### 6.1 `authz` additions and internal helpers

`authz` functions: `stable security definer set search_path = ''`; execute to `authenticated` and `api_service`, revoked from `public`, `anon`, `service_role`, `sm_operator`.

| Function | Returns | Definition |
|---|---|---|
| `authz.current_session_id()` | uuid | `(auth.jwt()->>'session_id')::uuid` when `authz.current_auth_user_id()` is not null, else null |
| `authz.mfa_fresh()` | boolean | §5.1 clauses 1–4 for `authz.current_adult_id()` and `authz.current_session_id()`; false (never null) otherwise |
| `authz.my_admin_org_ids()` | setof uuid | orgs where I hold an `active` membership (any role). **No MFA**: used for the Admin tab, `GET /v1/mfa`, notice targets, 404-vs-403 |
| `authz.my_admin_org_ids_mfa()` | setof uuid | `my_admin_org_ids()` restricted to roles where `app.role_requires_mfa(role)`, and only when `authz.mfa_fresh()`; plus (later) roles that don't require MFA |
| `authz.my_admin_league_ids_mfa()` | setof uuid | `select distinct league_id from app.organization where id in (select authz.my_admin_org_ids_mfa())` |
| `authz.my_co_admin_adult_ids()` | setof uuid | adults with an active membership in any org of `my_admin_org_ids_mfa()` |
| `authz.is_org_admin(p_org uuid)` | boolean | `coalesce(p_org in (select authz.my_admin_org_ids()), false)` |
| `authz.is_org_admin_mfa(p_org uuid)` | boolean | `coalesce(p_org in (select authz.my_admin_org_ids_mfa()), false)` |

Internal helpers (`app`, not granted to any role; later migrations reuse them):
- `app.role_requires_mfa(p_role app.membership_role) returns boolean` — `immutable`; true for `org_admin` (004 adds `treasurer` true, `registrar`/`coach` per their spec).
- `app.require_org_admin(p_org uuid) returns void` — SM001 unless active admin; locks the organization row `for share`; re-checks after the lock.
- `app.require_org_admin_mfa(p_org uuid) returns void` — `require_org_admin`, then SM016 unless `authz.mfa_fresh()`.
- `app.write_org_audit(p_action text, p_actor_kind text, p_actor uuid, p_org_ids uuid[], p_league uuid default null, p_subject uuid default null, p_membership uuid default null, p_invite uuid default null, p_before jsonb default null, p_after jsonb default null, p_sens_before jsonb default null, p_sens_after jsonb default null) returns bigint` — like 001 `write_audit`; `actor_display_name` is `app.display_name(p_actor)` for adults, `'Sports app team'` for the operator.
- `app.notify_admin(p_recipient uuid, p_kind app.notice_kind, p_audience app.notice_audience, p_org uuid, p_admin_invite uuid, p_audit_entry bigint, p_params jsonb default '{}') returns uuid` — like 001 `app.notify` (notice + outbox rows) with the admin allowed-key list (§3.10); SM009 on any other key.
- `app.notify_org_admins(p_org uuid, p_kind, p_audience, p_exclude uuid[], p_admin_invite uuid, p_audit_entry bigint, p_params jsonb) returns int`
- `app.notify_subject_orgs_admins(p_subject uuid, p_kind, p_exclude uuid[], p_audit_entry bigint, p_params jsonb) returns int` — the MFA-event recipient rule in §3.11 (subject gets audience `subject`).
- `app.subject_org_ids(p_adult uuid) returns uuid[]` — the adult's active orgs, sorted by org name then id.
- `app.valid_contact(p_kind app.contact_kind, p_value text) returns text` — normalises an invite contact (trimmed e-mail, or E.164 phone); SM009 when invalid.
- `app.mfa_fresh_for(p_adult uuid, p_session uuid) returns boolean` — `stable`; §5.1 clauses 1–4 for an explicit adult and session (the body of `authz.mfa_fresh()`).
- `app.mfa_locked_until(p_adult uuid) returns timestamptz` — `stable`; the lock in force or null (FR-008): 15 minutes after the latest `caused_lockout` failure while that is in the future; otherwise, while 5 or more failures (pending ones included) lie in the last 15 minutes, 15 minutes after the latest of them (the pessimistic lock that covers attempts in flight).
- `app.mfa_lock_adult(p_adult uuid) returns void` — `pg_advisory_xact_lock(hashtextextended('sm:mfa:' || adult, 0))`: serializes one adult's attempt bookkeeping (reserve, settle, release, record failure) for the rest of the transaction.
- `app.end_adult_sessions(p_adult uuid) returns void` — deletes all of the adult's `auth.sessions` rows and their `mfa_check` rows. Deleting the session makes gotrue refuse the refresh token and the API refuse the access token (401). Called by every reset.
- `app.notice_purpose(p_kind app.notice_kind) returns app.consent_purpose` — `immutable`: `admin_notices` for every kind starting `admin_` plus `org_renamed` and `league_renamed`; `guardian_notices` otherwise.

### 6.2 Commands and reads for `authenticated`

Same six steps as 001 §6.2. Error codes (new rows in the 001 table; the API maps them):

| Code | Name | HTTP |
|---|---|---|
| SM016 | mfa_required | 403 `mfa_required` |
| SM017 | admin_limit | 409 `admin_limit` |
| SM018 | last_admin | 409 `last_admin` |
| SM019 | not_admin (MFA enrollment or check by an adult with no active admin role) | 403 `not_admin` |
| SM020 | mfa_already_enrolled | 409 `mfa_already_enrolled` |
| SM021 | org_admin_invariant | 500 (bug) |

SM001, SM007, SM008, SM009, SM010, SM015 keep their 001 meanings.

| Function (args) | Returns | Rules |
|---|---|---|
| `app.lookup_admin_invite(p_token_hash bytea)` | table(state text, invite_id uuid, inviter_kind app.admin_inviter_kind, inviter_first_name text, org_name text, league_name text, needs_confirmation boolean) | any adult with a profile. `state ∈ {'valid','invalid','already_admin','own_invite'}`; for anything but `valid` every other column is null (FR-014). `inviter_first_name` null for the operator (the app shows "Sports app team"). |
| `app.accept_admin_invite(p_token_hash bytea)` | text | `'admin'` (operator invite: membership created at once, US1-2), `'awaiting_confirmation'` (co-admin invite), `'already_admin'` (invite closes, §5.3). SM007 invalid; SM010 own invite. |
| `app.decline_admin_invite(p_token_hash bytea)` | void | SM007 invalid |
| `app.create_admin_invite(p_org uuid, p_name text, p_contact_kind app.contact_kind, p_contact_value text, p_token_hash bytea)` | uuid | `require_org_admin_mfa`; limit §5.4 |
| `app.reshare_admin_invite(p_invite uuid, p_token_hash bytea)` | void | `require_org_admin_mfa(invite's org)`; effective pending (SM007); new hash, `expires_at = now() + 7 d` |
| `app.revoke_admin_invite(p_invite uuid)` | void | as reshare |
| `app.get_admin_acceptance(p_invite uuid)` | table(invite_id, organization_id, org_name, invitee_name, contact_kind, contact_value, accepter_first_name, accepter_last_name, accepter_email, accepted_at, acceptance_expires_at) | `require_org_admin_mfa`; effective awaiting (SM007). The only place an accepter's sign-in email is shown (FR-016, FR-024). |
| `app.confirm_admin_acceptance(p_invite uuid)` | uuid (new membership id) | as above; marks the invite confirmed before inserting the membership (limit net zero) |
| `app.reject_admin_acceptance(p_invite uuid)` | void | as above |
| `app.remove_admin(p_membership uuid)` | void | `require_org_admin_mfa(membership's org)`; target active (SM001), not self (SM015: use leave); SM018 if the target is the only active admin (can't happen with self excluded, kept for the race) |
| `app.leave_org(p_org uuid)` | void | `require_org_admin_mfa`; SM018 when the caller is the only active admin |
| `app.reset_admin_mfa(p_membership uuid)` | table(adult_id uuid, auth_factor_id uuid) | `require_org_admin_mfa(membership's org)`; target is an active admin of that org and not self (SM015); target has an active factor (else SM001). Marks the factor removed (`co_admin_reset`, by the actor), **ends every session of the target** (`app.end_adult_sessions(target)`: a stolen session must not outlive the reset), audit `admin.mfa_reset`, notices. Returns the gotrue factor id for the API to delete (research R7). |
| `app.my_mfa_status()` | table(admin_org_count int, factor_kind app.mfa_kind, check_fresh boolean, check_expires_at timestamptz, locked_until timestamptz) | self; no MFA needed; `factor_kind` null without an active factor |
| `app.admin_invite_awaiting_for_me(p_invite uuid)` | boolean | `stable`; true only when the caller is an active admin of the invite's org and the invite's effective status is `awaiting_confirmation`; false (never null) otherwise. **No MFA check** (the invite rows themselves need one): the notices API uses it to decide whether a notice can offer the confirm screen. Added at the API lane's request; pgTAP `062_admin_invite_awaiting.sql`. |

`app.org_activity` (an optional wrapper in the first draft) was **not built**: the org activity list is a plain SELECT on `audit.entry` under RLS, as preferred.

Reads the API runs as plain SELECTs under RLS (in `apps/api/src/db/queries/admin.ts`): my orgs (`app.organization` join `app.league`), org detail (org + league + active memberships joined to `app.adult` names and `app.mfa_factor` status + open invites from `app.admin_invite_v` + limit counts), admin detail, org activity (`audit.entry where organization_ids @> array[$org]`, keyset on `(occurred_at, id)`).

### 6.3 MFA attestation functions (`api_service` only; research R4, R5, R8)

Called by the API **as `api_service` without user claims**, after it has verified the caller's JWT, passing the caller's ids explicitly. Each checks `exists (select 1 from auth.sessions where id = p_session and user_id = p_adult)` where a session is given (SM001 otherwise). Never granted to `authenticated`, so no user-level SQL can attest its own check.

| Function | Returns | Rules |
|---|---|---|
| `app.mfa_lock_state(p_adult uuid)` | timestamptz (locked until, or null) | `app.mfa_locked_until` (§6.1): 15 minutes from the lockout, not from the first failure |
| `app.mfa_reserve_attempt(p_adult uuid, p_kind text)` | table(attempt_id bigint, locked_until timestamptz) | **Before gotrue is asked.** Under `app.mfa_lock_adult`: returns the lock (no attempt id) when locked, else inserts a `pending` failure and returns its id. Serializing here is what stops N parallel verifies each passing the count check before any is recorded: at most 5 attempts are ever reserved, so the 6th is refused whatever the timing. |
| `app.mfa_settle_attempt(p_adult uuid, p_attempt bigint)` | timestamptz (the lock in force, or null) | the reserved attempt was wrong: `pending = false`, `failed_at = now()`, then `app.mfa_after_failure`. SM001 when it is not a pending attempt of that adult. |
| `app.mfa_release_attempt(p_adult uuid, p_attempt bigint)` | void | the attempt was not a failure (right answer, or gotrue failed): the pending row is deleted. |
| `app.mfa_record_failure(p_adult uuid, p_kind text)` | timestamptz (locked until, or null) | one step: insert a settled failure under the same lock, then `app.mfa_after_failure`. No API caller since the recovery path was removed (2026-12-01); kept as the one-step recorder the pgTAP files use. `p_kind` is `'mfa'` only. **Never raises** for a wrong code, so the failure row commits. |
| `app.mfa_after_failure(p_adult uuid, p_id bigint)` | timestamptz | internal (caller holds the lock). When **5 settled** failures lie in the last 15 minutes and no `caused_lockout` row is in that window: marks this row `caused_lockout`, audit `admin.mfa_locked_out`, notices to the adult and co-admins. **Exactly one notice per lockout window**: never zero (the 5th settle always sees 5), never two (the marker row is in the window). Returns the lock in force. |
| `app.mfa_enrollable_factor(p_adult uuid, p_auth_factor uuid, p_kind app.mfa_kind, p_verified boolean)` | boolean | `stable`; the gotrue factor is the adult's, of the matching type, verified when `p_verified`, created within the last hour **and after the adult's last `mfa_factor.removed_at`**, and the adult's only gotrue factor. So a leftover from before a reset (a verified factor whose delete failed, or a stale enrolment) is never adopted. The API asks with `p_verified = false` before it calls gotrue; the attestation asks with `true`. |
| `app.mfa_record_enrollment(p_adult uuid, p_session uuid, p_auth_factor uuid, p_kind app.mfa_kind)` | uuid (factor id) | adult has an active membership (SM019); no active factor (SM020); the session is the adult's (SM001); `app.mfa_enrollable_factor(…, true)` (SM009). Inserts the factor and the `mfa_check` for `p_session`; audit `admin.mfa_enrolled`; notices. |
| `app.mfa_record_check(p_adult uuid, p_session uuid, p_auth_factor uuid)` | void | `p_auth_factor` is the adult's active factor (SM001); upsert `mfa_check(p_session, p_adult, factor, now())`. Not audited. |
| `app.mfa_active_auth_factor(p_adult uuid)` | table(auth_factor_id uuid, kind app.mfa_kind) | the active factor, if any (the API needs the gotrue id to challenge) |
| `app.mfa_trusted_auth_factor_ids(p_adult uuid)` | setof uuid | the active factor's gotrue id (0 or 1 rows); the API deletes every other gotrue factor of the adult before a new enrollment (stale cleanup, research R7) |
| `app.mfa_cleanup()` | void | deletes `mfa_check` rows whose session is gone or older than 7 days, and `mfa_failure` rows older than 24 h |
| `app.record_consent_for(p_installation uuid, p_purpose app.consent_purpose, p_granted boolean, p_wording text)` | void | **authenticated** (not api_service): like 001 `app.record_consent` with an explicit purpose. `admin_notices` requires `p_wording = 'push.admin_notices.v1'`; `guardian_notices` requires `p_granted = false` (001 rule: a yes goes with the registration). |
| `app.dispatch_claim(p_limit int)` (replaced) | as 001 | the consent join uses `c.purpose = app.notice_purpose(n.kind)` (join `app.notice n` on the outbox row) instead of the literal `'guardian_notices'` |

### 6.4 Operator functions (`ops`, `sm_operator` only; research R3)

Each is `security definer set search_path = ''`, starts with `perform ops.require_operator()` (raises `42501` unless `pg_has_role(session_user, 'sm_operator', 'MEMBER') and current_setting('role') in ('sm_operator','none')`; spike S3: in pgTAP `session_user` is always `postgres`, a member, so the `role` setting is what tells `set role authenticated` apart) and `perform set_config('app.actor', 'operator', true)`, then writes with `app.write_org_audit(…, 'operator', null, …)`. Validation errors use the SM codes above.

| Function | Returns | Notes |
|---|---|---|
| `ops.create_league(p_name text)` | uuid | audit `league.created` |
| `ops.rename_league(p_league uuid, p_name text)` | void | audit + `league_renamed` notices |
| `ops.create_org(p_league uuid, p_name text)` | uuid | audit `org.created` |
| `ops.rename_org(p_org uuid, p_name text)` | void | audit + `org_renamed` notices |
| `ops.create_admin_invite(p_org uuid, p_name text, p_contact_kind app.contact_kind, p_contact_value text, p_token_hash bytea)` | uuid | `inviter_kind = 'operator'`. Refused with `SM009` (detail `org_has_admins`) when the org has an active admin (SI-5): admins invite co-admins themselves. |
| `ops.revoke_admin_invite(p_invite uuid)` | void | |
| `ops.remove_admin(p_membership uuid)` | void | may remove the last admin (§5.2) |
| `ops.restore_admin(p_membership uuid)` | uuid | the row must be `removed` or `left` and the adult not already active; new active row with `restored_from_id` |
| `ops.reset_mfa(p_adult uuid)` | setof uuid (gotrue factor ids) | factor removed (`operator_reset`); every session of the adult ended; audit `admin.mfa_reset` (method operator); notices |
| `ops.find_adult(p_email text)` | table(adult_id uuid, first_name text, last_name text) | exact, lower-cased match on `auth.users.email`; for the reset/restore commands |
| `ops.list_orgs()` | table(league_id, league_name, org_id, org_name, active_admins int, open_invites int) | |
| `ops.org_overview(p_org uuid)` | table(kind text, id uuid, name text, status text, since timestamptz, mfa text) | admins and invites, for the operator's checks |

## 7. Lifecycle notes

- **First admin**: operator creates league, org, invite → link printed → invitee accepts → `membership` active at once → the Admin tab appears; MFA setup is forced before anything else in it (FR-006).
- **Co-admin**: invite (pending) → accept (awaiting) → any MFA-fresh admin confirms → membership; the new admin sets up MFA at first Admin visit.
- **MFA**: enrol (factor active, check for this session) → each new session: check → 7 days later: check again → lost phone: co-admin reset / operator reset (no recovery codes since 2026-12-01) → factor removed and every session of the adult ended → sign in again → enrol again.
- **Removal**: membership removed → every policy and command refuses the next statement (no caching, 001 §5.3).

## 8. Migration order (each a separate file; 001's 1–13 untouched)

Prefix `20261201000014` … `20261201000023`:

14. `…_14_enums_002.sql` — new enums and added enum values (§2). Nothing else (values can't be used in the transaction that adds them).
15. `…_15_orgs_memberships.sql` — league, organization, membership, admin_invite, admin_invite_contact, `admin_invite_v`.
16. `…_16_mfa.sql` — mfa_factor, mfa_check, mfa_failure (mfa_recovery_code was dropped 2026-12-01).
17. `…_17_audit_notice_002.sql` — §3.10 column and constraint changes on `app.notice` and `audit.entry`.
18. `…_18_authz_002.sql` — §6.1 `authz` functions and `app.role_requires_mfa`.
19. `…_19_rls_002.sql` — enable RLS on the nine tables, policies and column grants (§4), replaced `app.adult` and `audit.entry` policies.
20. `…_20_invariants_002.sql` — §5.2–§5.6 triggers.
21. `…_21_commands_admin.sql` — internal helpers (§6.1: includes `app.valid_contact`, `app.mfa_locked_until`, `app.mfa_lock_adult`, `app.end_adult_sessions`), §6.2 commands and reads (includes `app.admin_invite_awaiting_for_me`), grants.
22. `…_22_commands_mfa.sql` — `app.mfa_failure.pending`, §6.3 functions, replaced `app.dispatch_claim`, `app.record_consent_for`, grants.
23. `…_23_operator.sql` — `sm_operator` role (guarded `create role` as for `api_service`), schema `ops`, §6.4 functions, grants.

**Compat / migration concerns**
- Existing data: 001's rows are untouched. New nullable columns on `app.notice` and `audit.entry` get no default, so no rewrite and no row trigger fires. `audit.entry`'s two check constraints are dropped and re-added in one migration; every existing row satisfies the new ones.
- The replaced `app.dispatch_claim` keeps its signature and return type (the API dispatcher is unchanged). Rows queued before the migration all have 001 kinds and resolve to `guardian_notices`, as before.
- `alter type … add value` is irreversible; that is accepted (001 rule).
- Hosted: `sm_operator`'s password is set in the dashboard SQL editor; the Data API stays off (ADR 0001). The `auth.webauthn` RP settings in `supabase/config.jsonc` are local only; hosted projects set them in the dashboard (release blocker).

## 9. pgTAP world for 002 (extends `tests.seed_households()`; binding for the DB test lane)

Added to `00001_helpers.sql` as `tests.seed_orgs()`, called at the end of `tests.seed_households()` **before** the push registrations, built only through `ops.*`, `app.*` and the MFA test helpers:

| Persona | Setup |
|---|---|
| League **L1** "HCYFL" | orgs **O1** "Chargers", **O2** "Mustangs" (two orgs sharing a league) |
| League **L2** "Hill Country" | org **O3** "Rams" |
| `hal` | admin of O1 (operator invite, accepted), passkey factor, fresh check on session `main` |
| `hal_stale` | Hal's session `stale`: check passed 7 days + 1 minute ago |
| `hal_nocheck` | Hal's session `nocheck`: signed in, no check |
| `ida` | admin of O1 (co-admin, confirmed by hal) and O3 (operator invite); TOTP factor; fresh |
| `jon` | admin of O2 (co-admin invite by dana, accepted, confirmed by dana), **no factor yet** (awaiting MFA setup) |
| `dana` (001) | also O2's first admin (operator invite, accepted), passkey factor, fresh check. **The admin-and-guardian persona (SC-004).** |
| `kim` | was admin of O1, removed by hal; still has an active passkey factor and a fresh check |
| `lee` | holds a pending co-admin invite for O1 (phone contact) |
| `mia` | accepted a co-admin invite for O1: awaiting confirmation |
| `olga` (001) | outsider, no role |

MFA test helpers (owner, `security definer`): `tests.enroll_mfa(p_who text, p_kind app.mfa_kind default 'passkey')` inserts an `auth.mfa_factors` row (columns `id, user_id, factor_type, status, created_at, updated_at` all explicit, none has a default; deterministic id `tests.uid(p_who || ':factor')`, `status 'verified'`, `factor_type` 'webauthn'|'totp', `created_at = now() - interval '1 minute'`) and calls `app.mfa_record_enrollment` as `api_service` with ten `tests.token_hash('rc:' || p_who || ':' || n)` hashes; `tests.pass_mfa(p_who text, p_session text default 'main', p_at timestamptz default now())` upserts `auth.mfa_amr_claims` (`id` has no default: supply `gen_random_uuid()`; unique `(session_id, authentication_method)`; `authentication_method` per factor kind, `updated_at = p_at`) and `app.mfa_check.passed_at = p_at`. `tests.authenticate_as_adult` is unchanged (claims carry `aal` but authz ignores it). Spike S3 confirms the owner can insert into `auth.mfa_factors` / `auth.mfa_amr_claims` (the 001 helpers already insert into `auth.users` and `auth.sessions`).

New matrix rows (`tests.matrix_tables()` gains, in this order): `app.league`, `app.organization`, `app.membership`, `app.admin_invite`, `app.admin_invite_v`, `app.admin_invite_contact`, `app.mfa_factor`, `app.mfa_check`, `app.mfa_failure`. New personas: `hal`, `hal_stale`, `hal_nocheck`, `ida`, `jon`, `kim`, `lee`, `mia`, `sm_operator`. Hand computation rules for SELECT expectations (the DB lane writes the numbers):
- org tables: rows of orgs in the persona's fresh admin orgs only (hal: O1; ida: O1+O3; dana: O2; hal_stale, hal_nocheck, jon, kim, lee, mia, olga, 001 personas: 0).
- `membership`: fresh orgs' rows (all statuses) plus own rows (any status) — so `hal_nocheck` sees exactly Hal's own row, `kim` her removed row.
- `mfa_factor`: own row(s) plus co-admins' rows under a fresh check.
- `mfa_check`, `mfa_failure`: `hidden` for every persona; 42501 for `anon`, `service_role`, `sm_operator`.
- `sm_operator`: 42501 on every relation (no usage on `app`/`audit`).
- INSERT/UPDATE/DELETE: 42501 everywhere (no new DML grants).
- 001 personas' existing columns change only where §4 adds visibility: `dana` now also sees co-admin names in `app.adult` and O2 entries in `audit.entry`. Recompute those two cells.
