# Data model: 013, registration fees

**Date**: 2026-12-13 | **Plan**: [plan.md](plan.md) | **Research**: [research.md](research.md)

Three migrations, after 75:

| File | What |
|---|---|
| `supabase/migrations/20261213000076_76_enums_013.sql` | the two `app.permission_key` labels, alone (a new label can't be used in the transaction that adds it) |
| `supabase/migrations/20261213000077_77_fees_schema.sql` | permission rows, `assert_role_definitions`, five tables (their composite FKs use the existing `season_registration_id_season_org_key`), the audit action CHECK, the `audit_entry_select` policy, the org admin's grant |
| `supabase/migrations/20261213000078_78_fees_commands.sql` | the fee-state core, commands, reads, the two re-created reads, service functions, grants |

Every function below is `security definer`, `set search_path = ''`, with `revoke all … from public, anon, authenticated, service_role, api_service` followed by the grant named. "Live body" means the latest migration that defines it (research F3, F4); stage 3 confirms each with `pg_get_functiondef` before the DB lane copies it.

## 1. Migration 76: enum labels

```sql
-- 76 registration fees: permission labels (data-model 013 §1). Alone in its migration. Order = PERMISSION_KEYS.
alter type app.permission_key add value 'fees.read';
alter type app.permission_key add value 'fees.manage';
```

No `notice_kind`, `push_status`, `consent_purpose` or `role_scope` label: this slice sends no notices (spec Assumptions).

## 2. Migration 77: schema

### 2.1 Permission rows

```sql
insert into app.permission (key, description, needs_mfa, area) values
  ('fees.read',   'See a season''s fee, whether Stripe is connected, and who has paid: each registration''s child name, division, status and date, and its payments.', true, 'admin'),   -- 013
  ('fees.manage', 'Connect the organization to Stripe, set a season''s fee, and mark fees paid by cash or cheque or undo that.', true, 'admin');   -- 013
```

### 2.2 `app.assert_role_definitions()` re-created

Body = migration 71's (`_71_chat_schema.sql:35-113`) verbatim, plus one block before `return null;`:

```sql
  -- 013: fees.manage needs fees.read; fees.read needs season_setup.read (the fee routes check the season under RLS)
  if exists (select 1   -- 013
               from app.role r   -- 013
              where (exists (select 1 from app.role_permission x where x.role_key = r.key and x.permission_key = 'fees.manage')   -- 013
                     and not exists (select 1 from app.role_permission x where x.role_key = r.key and x.permission_key = 'fees.read'))   -- 013
                 or (exists (select 1 from app.role_permission x where x.role_key = r.key and x.permission_key = 'fees.read')   -- 013
                     and not exists (select 1 from app.role_permission x where x.role_key = r.key and x.permission_key = 'season_setup.read'))) then   -- 013
    raise exception 'role_definition_invalid' using errcode = 'SM031';   -- 013
  end if;   -- 013
  -- 013: no position grants a fee permission (role_position_permission already refuses admin-area keys: rule 011-1)
```

### 2.3 Tables

All five: RLS enabled, **no policy, no grant** to any role. Reads go through the definer functions of §3 (rule 5c, ADR 0015). Writes go through commands (§3.2) or service functions (§3.5).

The composite foreign keys of `card_payment` and `fee_mark` reference the **existing** key `season_registration_id_season_org_key unique (id, season_id, organization_id)` (`_65_roster_schema.sql:56`, pinned in `084_roster_invariants.sql:54-55`; tasks P42). No new constraint is added.

**`app.season_fee`**: the season's one fee. No row, or a row with `amount_cents` null (a cleared fee), = no fee. Clearing keeps the row so the version never repeats (fix round, principal 6).

| Column | Type | Rule |
|---|---|---|
| `season_id` | uuid | primary key |
| `organization_id` | uuid not null | FK `(season_id, organization_id)` → `app.season (id, organization_id)` **on delete cascade** (a deleted season has no registrations; its fee goes with it, the audit entries stay) |
| `amount_cents` | integer | `check (amount_cents between 100 and 200000)`; null = cleared (no fee) |
| `version` | integer not null default 1 | `check (version >= 1)`; bumped by `set_season_fee` |
| `updated_by_adult_id` | uuid not null | FK `app.adult (id)` |
| `updated_at` | timestamptz not null default now() | |

**`app.org_stripe_account`**: one connection per org (FR-004).

| Column | Type | Rule |
|---|---|---|
| `organization_id` | uuid | primary key, FK `app.organization (id)` on delete restrict |
| `stripe_account_id` | text not null unique | `check (stripe_account_id ~ '^acct_[A-Za-z0-9]{1,64}$')` |
| `card_payments_status` | text not null default `'pending'` | `check (card_payments_status in ('active','pending','restricted','unsupported','inactive','closed'))`; Stripe's `configuration.merchant.capabilities.card_payments.status`, `inactive` when the capability is absent, `closed` after `v2.core.account.closed`, a 404 on retrieve, or an account Stripe rejected (M11: the Fees card then offers **Connect Stripe** again, and connecting replaces this row) |
| `details_submitted` | boolean not null default false | whether the org got past the start of onboarding (no v2 field confirmed; Q4's fallback sets it true, research S2) |
| `connected_by_adult_id` | uuid not null | FK `app.adult (id)`; the admin who connected the current account |
| `connected_at` | timestamptz not null default now() | |
| `status_synced_at` | timestamptz | last time Stripe's state was stored |

**`app.card_payment`**: one row per pay attempt that reached Stripe.

| Column | Type | Rule |
|---|---|---|
| `id` | uuid | primary key; the pay step's `attemptId` (research R17) |
| `organization_id`, `season_id`, `registration_id` | uuid not null | FK `(registration_id, season_id, organization_id)` → `app.season_registration (id, season_id, organization_id)` (the existing `season_registration_id_season_org_key`) on delete restrict |
| `stripe_account_id` | text not null | the account it was charged on (checked against each event) |
| `stripe_payment_intent_id` | text not null unique | `check (… ~ '^pi_[A-Za-z0-9]{1,64}$')` |
| `amount_cents` | integer not null | `check (amount_cents > 0)`; the fee when the payment started (FR-009) |
| `currency` | text not null default `'usd'` | `check (currency = 'usd')` |
| `status` | text not null default `'requires_payment_method'` | `check (status in ('requires_payment_method','requires_confirmation','requires_action','processing','requires_capture','canceled','succeeded'))`: Stripe's PaymentIntent status |
| `amount_refunded_cents` | integer not null default 0 | `check (amount_refunded_cents between 0 and amount_cents)`: the latest charge's `amount_refunded` |
| `refunds` | jsonb not null default `'[]'` | Stripe's succeeded refunds: `[{ "id": "re_…", "amountCents": 5000, "at": "<iso>" }]`, oldest first; for the payment page's history |
| `succeeded_at` | timestamptz | the latest charge's `created`; `check ((status = 'succeeded') = (succeeded_at is not null))` |
| `started_by_adult_id` | uuid not null | FK `app.adult (id)`: the guardian who tapped Pay |
| `created_at` | timestamptz not null default now() | |
| `stripe_synced_at` | timestamptz | last applied snapshot |

Indexes: `card_payment_by_registration (registration_id)`, `card_payment_by_season (season_id)`.

**`app.fee_mark`**: the org's cash or cheque mark (FR-012).

| Column | Type | Rule |
|---|---|---|
| `id` | uuid | primary key default `gen_random_uuid()` |
| `organization_id`, `season_id`, `registration_id` | uuid not null | composite FK as `card_payment` |
| `method` | text not null | `check (method in ('cash','cheque'))` |
| `note` | text | `check (note is null or (note = btrim(note) and char_length(note) between 1 and 200))` |
| `amount_cents` | integer | the season's fee when marked; null if none; `check (amount_cents is null or amount_cents > 0)` |
| `marked_by_adult_id` | uuid not null | FK `app.adult (id)` |
| `marked_at` | timestamptz not null default now() | |
| `undone_by_adult_id` | uuid | FK `app.adult (id)` |
| `undone_at` | timestamptz | `check ((undone_at is null) = (undone_by_adult_id is null))` |

`create unique index fee_mark_one_standing on app.fee_mark (registration_id) where undone_at is null;`

A mark is never deleted; undo fills `undone_*` (audited). An undone mark can't be redone; a new mark is a new row.

**`app.stripe_event`**: every verified event, for idempotency and as a receipt (FR-006).

| Column | Type | Rule |
|---|---|---|
| `id` | text | primary key; `check (id ~ '^evt_[A-Za-z0-9_]{1,255}$')` |
| `endpoint` | text not null | `check (endpoint in ('payments','accounts'))` |
| `type` | text not null | `check (char_length(type) between 1 and 200)` |
| `stripe_account_id` | text | the connected account named by the event |
| `object_id` | text | the PaymentIntent or account the event was applied to |
| `outcome` | text not null | `check (outcome in ('applied','ignored'))` |
| `reason` | text | `check (reason in ('unhandled_type','unknown_account','unknown_payment','account_mismatch'))`; `check ((outcome = 'ignored') = (reason is not null))` |
| `received_at` | timestamptz not null default now() | |

Retention: unbounded in this slice (release blocker, plan).

### 2.4 Audit

Action CHECK = migration 71's list (`_71_chat_schema.sql:307-326`) plus:

```
'fee.amount_changed', 'fee.stripe_connected', 'fee.marked_paid', 'fee.mark_undone', 'fee.card_paid', 'fee.card_refunded'   -- 013 adds the last six
```

Writer: `app.write_fee_audit(p_action text, p_actor_kind text, p_actor uuid, p_org uuid, p_season uuid, p_division uuid, p_before jsonb, p_after jsonb) returns bigint` (internal; as `app.write_registration_audit`, `_63:35`, but **`child_id` is always null** and `actor_display_name` is `app.display_name(p_actor)` for adults and `'Stripe'` for `system`). No grant.

| Action | Actor | `before` | `after` |
|---|---|---|---|
| `fee.amount_changed` | admin | `{amountCents}` (null = none) | `{amountCents, seasonName}` |
| `fee.stripe_connected` | admin | null on the first connection; `{stripeAccountId}` of the replaced (closed or rejected) account on a reconnection (M11) | `{orgName, stripeAccountId}` |
| `fee.marked_paid` | admin | null | `{registrationId, method, note, amountCents, childFirstName, childLastName, seasonName, divisionName}` |
| `fee.mark_undone` | admin | `{method, note, markedAt}` | `{registrationId, childFirstName, childLastName, seasonName, divisionName}` |
| `fee.card_paid` | system "Stripe" | `{status}` | `{registrationId, paymentIntentId, amountCents, childFirstName, childLastName, seasonName, divisionName}` |
| `fee.card_refunded` | system "Stripe" | `{amountRefundedCents}` | `{registrationId, paymentIntentId, amountRefundedCents, amountCents, childFirstName, childLastName, seasonName, divisionName}` |

Names are snapshots at write time, as 009's entries. No card data exists to write.

`audit_entry_select` re-created (live body `_63_registration_commands.sql:742-747`) with the 013 condition:

```sql
drop policy audit_entry_select on audit.entry;
create policy audit_entry_select on audit.entry for select to authenticated
  using (child_id in (select authz.my_active_child_ids())
         or (organization_ids && array(select authz.my_org_ids_with('activity.read'))
             and (action not like 'registration%'
                  or organization_ids && array(select authz.my_org_ids_with('registrations.read')))
             and (action not like 'fee.%'                                                          -- 013
                  or organization_ids && array(select authz.my_org_ids_with('fees.read')))));     -- 013
```

This only removes rows from what `activity.read` holders saw; nobody gains rows.

### 2.5 The org admin's grant (last in 77)

```sql
select ops.define_role(r.key, r.label, r.plural_label, r.description, r.needs_mfa, r.scope, r.invitable,
                       r.head_label, r.assistant_label, r.sort_order,
                       array(select rp.permission_key from app.role_permission rp where rp.role_key = r.key)
                         || array['fees.read', 'fees.manage']::app.permission_key[])
  from app.role r where r.key = 'org_admin';
```

One `role.changed` entry. No other role changes. The role key appears only in this migration (`no-role-literals.sh`).

## 3. Migration 78: functions

### 3.1 The fee-state core (internal, no grant)

`app.season_fee_states(p_season uuid) returns table (...)`, `stable`, one row per registration of the season (any status), computed in one statement:

| Column | Meaning |
|---|---|
| `registration_id` uuid | |
| `status` text | `'none' \| 'unpaid' \| 'paid' \| 'refunded'` (FR-008, below) |
| `fee_cents` int | the season's current fee, or null |
| `card_paid_cents` int | Σ `amount_cents` of succeeded card payments (0 if none) |
| `refunded_cents` int | Σ `amount_refunded_cents` of succeeded card payments |
| `net_paid_cents` int | Σ (`amount_cents − amount_refunded_cents`) of succeeded card payments + the standing mark's `amount_cents` (0 if null) |
| `first_card_paid_at` timestamptz | min `succeeded_at` |
| `first_card_paid_cents` int | `amount_cents` of that first succeeded card payment (ties: the lower `id`); null if none |
| `last_refund_at` timestamptz | the newest `refunds[].at` |
| `mark_method` text, `mark_at` timestamptz | the standing mark, if any |
| `standing_count` int | succeeded card payments not fully refunded + (1 if a standing mark) |
| `paid_via` text, `paid_at` timestamptz | derived once here (principal 3) and used by both reads: `'card'` with `first_card_paid_at` when a card payment still stands (not fully refunded); else the standing mark's method with `mark_at`; else null. A card payment that was fully refunded and then covered by a mark reads as the mark. `first_card_paid_cents` is null when the payment is covered only by a mark |

The rule, with `S` = succeeded card payments and `live` = `S` where `amount_refunded_cents < amount_cents`:

1. `paid` when `live` is non-empty or a standing mark exists;
2. else `refunded` when `S` is non-empty (every one fully refunded, no standing mark);
3. else `unpaid` when the registration is `active` and the season has a fee;
4. else `none`.

`app.registration_fee_state(p_registration uuid)` = the same row for one registration (`select … from app.season_fee_states(<its season>) where registration_id = p_registration`).

`app.org_card_payments_ready(p_org uuid) returns boolean`, stable: `exists (select 1 from app.org_stripe_account where organization_id = p_org and card_payments_status = 'active')`.

`app.org_stripe_state(p_org uuid) returns text`, stable: `'not_connected'` when no row, when the row's status is `closed` (closed or rejected by Stripe: M11), or when the row has `details_submitted = false` and status is not `active` (AS-2: "left before starting → the first-time card again"); `'connected'` when `active`; else `'needs_details'`.

### 3.2 Commands (granted to `authenticated`)

Each starts with `app.require_actor()` (or the STABLE pattern for reads) and repeats the API's permission gate with `app.require_permission(p_org, '<key>')` (not held → SM001 `not_found`; no fresh check → the MFA code, as today).

**`app.set_season_fee(p_org uuid, p_season uuid, p_expected_version integer, p_amount_cents integer) returns integer`**
- `fees.manage`. Season in this org (else SM023 `gone`), not archived (SM026 `season_archived`), locked `for update`.
- `p_amount_cents` not null and outside 100..200000 → SM009 with detail `amountCents` (→ 422 `validation_failed`, `fields.amountCents = "range"`).
- Version: with no fee (no row, or a cleared one), `p_expected_version` must be null; with one, it must equal `version`; else the edit-conflict code `app.open_registration` raises (same SM code and API mapping).
- Same amount as stored → no write, returns the current version. `p_amount_cents` null with no row → no write, returns null.
- Insert (version 1), update (version + 1), or clear (the row stays with `amount_cents` null and `version + 1`: returns null; a later set carries on from that version, so a stale `expectedVersion` from before the clear conflicts). Writes `fee.amount_changed`.

**`app.record_org_stripe_account(p_org uuid, p_account text) returns text`**
- `fees.manage`. The org's row is locked `for update`.
  - No row → insert; `fee.stripe_connected` (before null).
  - A row whose status is `closed` (closed or rejected: M11) → **replace** it: `stripe_account_id = p_account`, status `pending`, `details_submitted = false`, `connected_by_adult_id`, `connected_at = now()`, `status_synced_at = null`; `fee.stripe_connected` with `before.stripeAccountId` = the old id. Existing `card_payment` rows keep their own `stripe_account_id`, so events for the old account's payments still apply.
  - A row in any other status → no change (two racing taps keep the first account, research R6).
  - Returns the stored `stripe_account_id`. `p_account` failing the CHECK → SM009 detail `stripeAccountId`.
- The connect route creates a new Stripe account only when `org_stripe_connection` returns no row or a `closed` one; the idempotency key is `sm-acct-<orgId>` for the first and `sm-acct-<orgId>-after-<oldAccountId>` for a replacement.

The Stripe sync route (`POST …/stripe/sync`) writes **no** state as the caller: it checks `fees.manage` as the caller, reads the org's account with `app.org_stripe_connection`, calls the gateway's `retrieveAccount`, and stores the result through the `api_service`-only `app.stripe_account_store` (§3.5, M2). So no `authenticated` role can write Stripe state that didn't come from a gateway call.

**`app.begin_card_payment(p_attempt uuid, p_child uuid, p_registration uuid) returns table (outcome text, amount_cents integer, stripe_account_id text, stripe_payment_intent_id text, description text, org_name text)`**
- Caller: a guardian of `p_child` (`p_child in authz.my_active_child_ids()`), else SM001. The registration must be the child's, else SM001.
- Replay: a `card_payment` with `id = p_attempt` exists for this registration and was started by me → `outcome 'replay'` with its PaymentIntent id and amount, after the "not paid" check below. Started by someone else → SM001.
- New: registration `active` (else SM023 `gone`); season not archived (SM026); fee set (else **SM055** `fee_not_owed`); `registration_fee_state` not `paid` (else **SM054** `fee_already_paid`); `app.org_card_payments_ready` (else **SM056** `card_payments_unavailable`). Returns `outcome 'new'`, the current fee, the org's account, `description = season.name || ' · ' || org.name` (FR-003), `org_name` (the sheet's merchant display name).
- Writes nothing. The registration row is read `for share`.

**`app.record_card_payment(p_attempt uuid, p_registration uuid, p_account text, p_payment_intent text, p_amount_cents integer) returns void`**
- Caller as above (guardian of the registration's child), else SM001.
- Refusals (M1), checked before the insert: `p_registration` is the registration `begin_card_payment` approved, i.e. the child's, `active` (SM023), season not archived (SM026); `p_account` equals the org's current `org_stripe_account.stripe_account_id` with status `active` (else **SM056** `card_payments_unavailable`); `p_amount_cents` equals the season's current fee (else **SM055** `fee_not_owed` when there is none, SM009 detail `amountCents` when it differs); `p_payment_intent` matches `^pi_` (SM009 detail `paymentIntent`).
- `insert … on conflict (id) do nothing`, with `started_by_adult_id = current adult`, status `requires_payment_method`. A conflicting row for another registration or adult → SM001. Not audited (an attempt is not money; `fee.card_paid` is written when Stripe says it succeeded).

**`app.mark_fee_paid(p_org uuid, p_season uuid, p_registration uuid, p_method text, p_note text) returns uuid`**
- `fees.manage`. Registration of this season and org (SM001), `active` (SM023), season not archived (SM026), state `paid` (SM054) or not `unpaid`, i.e. refunded or the season has no fee (**SM055** `fee_not_owed`), no standing mark (**SM057** `fee_already_marked`, the unique index also refuses). `amount_cents` = current fee. Writes `fee.marked_paid`. Returns the mark id.

**`app.undo_fee_mark(p_org uuid, p_season uuid, p_registration uuid) returns void`**
- `fees.manage`. Season not archived (SM026). The standing mark (else SM023 `gone`) gets `undone_by_adult_id`, `undone_at`. Writes `fee.mark_undone`.

### 3.3 Reads for `fees.read` (granted to `authenticated`)

Each is `stable`, returns **zero rows** unless `authz.has_permission(p_org, 'fees.read')` and the season belongs to `p_org`. Columns are exactly FR-014's.

**`app.org_stripe_connection(p_org uuid) returns table (stripe_account_id text, card_payments_status text, details_submitted boolean, stripe_state text)`** (`stripe_state` = `app.org_stripe_state`, the one rule): for the connect and sync routes (read only; the sync route's write is the service function `stripe_account_store`).

**`app.season_fee_card(p_org uuid, p_season uuid) returns table (amount_cents integer, version integer, updated_at timestamptz, updated_by_name text, updated_by_is_me boolean, stripe_state text, paid_count integer, active_count integer, has_payments boolean, season_archived boolean)`**: one row. `paid_count` = active registrations in state `paid`; `active_count` = active registrations; `has_payments` = any registration of the season whose fee state isn't `none` (contracts `SeasonFees.hasPayments` uses this definition, L11). `seasonName` in `RegistrationPayment` is read by the route from `app.season` under RLS right after `requireSeasonInOrg` (which returns void), not from these reads (L7).

**`app.season_payment_rows(p_org uuid, p_season uuid) returns table (registration_id uuid, child_first_name text, child_last_name text, division_name text, registration_status app.registration_status, registered_on date, fee_status text, paid_via text, paid_on date, net_paid_cents integer, refunded_cents integer, refunded_on date)`**
- Every registration of the season whose state isn't `none` (an ended one with no payment, mark or refund has state `none`: AS-18).
- `paid_via`: `'card'` when a live card payment exists, else the standing mark's method, else null. `paid_on`: `app.org_today(org, first_card_paid_at)` for card, `app.org_today(org, mark_at)` for a mark. `registered_on` = `app.org_today(org, registered_at)`.
- Order: `lower(last_name), lower(first_name), registration_id`.

**`app.registration_payment_detail(p_org uuid, p_season uuid, p_registration uuid) returns table (registration_id uuid, child_first_name text, child_last_name text, division_name text, registration_status app.registration_status, fee_cents integer, fee_status text, standing_count integer, season_archived boolean, history jsonb)`**
- `history`: newest first, each item one of:
  - `{"kind":"card","amountCents":15000,"on":"2027-06-02"}` (succeeded payments only; no `status` key: `PaymentHistoryItem` has none, L7);
  - `{"kind":"refund","amountCents":5000,"on":"2027-07-20"}` (one per entry of `refunds`);
  - `{"kind":"mark","method":"cash","note":"…","by":"Dana Whitfield","on":"2027-06-03","undone":{"by":"Marcus Reyes","on":"2027-06-04"} | null}`.
- `on` dates are org-local (`app.org_today`). Names are `app.display_name` of the marking adults: shown to fees.read holders only (spec AS-16).

### 3.4 Re-created reads

**`app.registration_link(p_code text)`**: live body `_63:487`, dropped and re-created with two columns appended: `fee_cents integer` (the season's fee or null), `card_payments boolean` (`app.org_card_payments_ready(org)`). Both are **null unless `state = 'open'`** (tasks P29: 009 pins the closed, not-open and invalid rows as names only, FR-022).

**`app.my_child_registrations(p_child uuid)`**: live body `_66_roster_commands.sql:628-670`, dropped and re-created; the 11 columns unchanged, then **nine** appended, in this order (from `app.registration_fee_state(r.id)`):

| Column | Value |
|---|---|
| `fee_status` text | `none` / `unpaid` / `paid` / `refunded` |
| `fee_cents` integer | the season's current fee, or null |
| `paid_via` text | `'card'` (a live card payment), `'org'` (a standing mark only), or null |
| `card_paid_cents` integer | Σ succeeded card amounts (null when 0) |
| `paid_on` date | org-local date of the first card payment, or of the standing mark when `paid_via = 'org'` |
| `refunded_cents` integer | Σ refunded (null when 0) |
| `refunded_on` date | org-local date of the newest refund |
| `can_pay` boolean | `fee_status = 'unpaid'` and season not archived and `app.org_card_payments_ready(org)` |
| `first_card_paid_cents` integer | the first succeeded card payment's amount (H2: "Paid $150 on <first date>" even after a second $150 payment); null when none |

Never the mark's note, method or admin. The function still returns active registrations only (009), so a withdrawn child's paid record isn't on the child page (the org sees it on the Payments page).

### 3.5 Service functions (granted **only** to `api_service`, FR-017)

| Function | Does |
|---|---|
| `app.stripe_event_ignore(p_event text, p_endpoint text, p_type text, p_account text, p_object text, p_reason text) returns text` | insert the event as `ignored` (`on conflict do nothing`); returns `'recorded'` or `'duplicate'` |
| `app.stripe_payment_begin(p_event text, p_type text, p_account text, p_payment_intent text) returns table (outcome text, stripe_account_id text)` | `outcome` as follows; `stripe_account_id` is the `card_payment` row's account for `'known'` (the webhook re-fetches on `event.account ?? this`, T131) and null otherwise. Event already stored → `'duplicate'`. No `card_payment` with that PaymentIntent → store `ignored`/`unknown_payment` → `'unknown'`. `p_account` null (the event carried no `account`: L3) → use the row's own `stripe_account_id`; otherwise its account ≠ `p_account` → store `ignored`/`account_mismatch` → `'unknown'`. Else take `pg_advisory_xact_lock(hashtextextended('sm_pi:' \|\| p_payment_intent, 0))` → `'known'` |
| `app.stripe_payment_apply(p_event text, p_type text, p_account text, p_payment_intent text, p_snapshot jsonb) returns text` | in the same transaction as `begin`: overwrite `status`, `amount_refunded_cents`, `refunds`, `succeeded_at`, `stripe_synced_at` from the snapshot; write `fee.card_paid` when the status becomes `succeeded` for the first time and `fee.card_refunded` when `amount_refunded_cents` changes; store the event `applied` (`on conflict do nothing`: a concurrent duplicate that slipped past `begin` waits on the lock and then changes nothing). Returns `'applied'` or `'duplicate'` |
| `app.stripe_account_begin(p_event text, p_type text, p_account text) returns text` | as `stripe_payment_begin`, for `org_stripe_account.stripe_account_id`; lock key `'sm_acct:' \|\| p_account`; unknown → `ignored`/`unknown_account` |
| `app.stripe_account_apply(p_event text, p_type text, p_account text, p_status text, p_details_submitted boolean) returns text` | overwrite `card_payments_status`, `details_submitted`, `status_synced_at`; store the event `applied` |
| `app.stripe_account_store(p_account text, p_status text, p_details_submitted boolean) returns void` | M2: the sync route's write, values from the gateway's `retrieveAccount` in the same request. Updates the `org_stripe_account` row with that `stripe_account_id` (no row → no-op, returns); takes the `'sm_acct:'` lock first, so it serialises with the webhook path; no event row. Not audited (Stripe-reported state, not money) |

The snapshot (built by the API from Stripe's re-fetched objects; contracts/api.md "Webhook snapshot"):

```json
{ "status": "succeeded", "amountCents": 15000, "currency": "usd", "amountRefundedCents": 5000,
  "chargeCreatedAt": "2027-06-02T17:04:11Z",
  "refunds": [{ "id": "re_123", "amountCents": 5000, "at": "2027-07-20T15:00:00Z" }] }
```

`stripe_payment_apply` refuses a snapshot whose `currency` isn't `usd` or whose `amountCents` differs from the stored amount (store `ignored`/`account_mismatch`, log `stripe_snapshot_mismatch` with ids only): our server never changes an amount after creation.

### 3.6 Grants

```sql
grant execute on function app.set_season_fee(uuid, uuid, integer, integer), app.record_org_stripe_account(uuid, text),
  app.begin_card_payment(uuid, uuid, uuid),
  app.record_card_payment(uuid, uuid, text, text, integer), app.mark_fee_paid(uuid, uuid, uuid, text, text),
  app.undo_fee_mark(uuid, uuid, uuid), app.org_stripe_connection(uuid), app.season_fee_card(uuid, uuid),
  app.season_payment_rows(uuid, uuid), app.registration_payment_detail(uuid, uuid, uuid),
  app.registration_link(text), app.my_child_registrations(uuid)
  to authenticated;   -- 12 (tasks P27: 10 new names + the 2 re-created reads)
grant execute on function app.stripe_event_ignore(text, text, text, text, text, text), app.stripe_payment_begin(text, text, text, text),
  app.stripe_payment_apply(text, text, text, text, jsonb), app.stripe_account_begin(text, text, text),
  app.stripe_account_store(text, text, boolean),
  app.stripe_account_apply(text, text, text, text, boolean)
  to api_service;     -- 6
-- internal, no grant: season_fee_states, registration_fee_state, org_card_payments_ready, org_stripe_state, write_fee_audit
```

SM codes: `SM054` `fee_already_paid`, `SM055` `fee_not_owed`, `SM056` `card_payments_unavailable`, `SM057` `fee_already_marked` (all 409).

## 4. Step 5b: functions that branch on the new labels

Read from the latest migrations (research F3); confirm with `pg_get_functiondef` at stage 3.

| Function (live in) | Branches on | Effect of `fees.read`/`fees.manage` | Change |
|---|---|---|---|
| `app.assert_role_definitions` (`_71`) | named keys, `p.area`, `needs_mfa` | new pair rules | **re-created** (§2.2) |
| `authz.my_admin_area_org_ids`, `…_mfa` (`_41`) | `p.area = 'admin'` | org_admin already counted | none |
| `authz.my_admin_area_league_ids_mfa`, `authz.my_league_area_ids` (`_59`) | area | none (not league area) | none |
| `app.role_is_admin` (`_41`) | `staff.manage` | none | none |
| `audit_entry_select` policy (`_63`) | action prefix + `registrations.read` | fee actions must be gated | **re-created** (§2.4) |
| `app.notice_purpose` (`_57`) | `notice_kind` | no new kind | none |
| `listOrgActivity` (`apps/api/src/db/queries/admin.ts:839`) | `registrations.read`, `schedules.read`, `KNOWN_ACTIONS` | fee actions dropped unless listed | **changed** (contracts/api.md) |
| `permissionsIn`, `leagues.ts:141` | `PERMISSION_KEYS` | keys dropped unless listed | `PERMISSION_KEYS` gains both |

No enum default case swallows the new labels: nothing switches on `app.permission_key` with an `else`.

## 5. Migration and compatibility

- Additive only: five new tables (no new constraint on `season_registration`: the existing `season_registration_id_season_org_key` serves the composite FKs, P42), two dropped-and-re-created reads (same names, columns appended), one re-created policy, one re-created trigger function, a wider action CHECK.
- Old app builds: `ChildRegistration.fee`, the link page's `fee` and `OrgActivityItem.fee` are new keys. Zod's `z.object` strips unknown keys unless a schema is `.strict()`, and none of these three is, so an older build ignores them. A new `action` value (`fee.*`) in org activity fails an older build's `OrgAuditAction` enum, but the API sends fee actions only to `fees.read` holders, and there are no real users yet.
- No data backfill: no fee exists before this feature.

## 6. Personal data (Principle II)

| Field | Purpose | Sensitivity | Who reads it |
|---|---|---|---|
| `card_payment.started_by_adult_id` | who started a payment (spec Key Entities); support and audit | ordinary | nobody through a read; audit only |
| `card_payment.amount_cents`, `amount_refunded_cents`, `refunds`, `status`, dates | the fee status (FR-008) | financial, ordinary | the child's guardians (status, amounts, dates), `fees.read` |
| `fee_mark.note` | AS-17 ("Cheque 1042"); free text the admin types | may hold a name or cheque number: treated as restricted | `fees.read` only; never to guardians (FR-016), never logged |
| `fee_mark.marked_by_adult_id`, `undone_by_adult_id` | AS-16 history, audit | ordinary | `fees.read` only |
| `org_stripe_account.stripe_account_id` | to charge on it (FR-004) | org data, not personal | `fees.read` (not shown in the app) |
| `stripe_event.*` | idempotency and receipt (FR-006) | none | nobody (service only) |
| `season_fee.amount_cents` | the fee (FR-007) | public to link holders | link holders, guardians, `fees.read` |

Coaches, registrars, treasurers and every other role read none of it (SC-004). No new child field exists; the reads return only the child's first and last name to `fees.read` holders.

## 7. pgTAP

New files (written by the tester into `supabase/tests/pending-013/`, moved by the DB lane):

| File | Covers |
|---|---|
| `103_fee_invariants.sql` | the five tables' CHECKs, FKs, the standing-mark index, `season_fee` cascade on season delete, RLS on and no grants; the two permission rows (area, MFA); `assert_role_definitions` refusing `fees.manage` without `fees.read` and `fees.read` without `season_setup.read`; only `org_admin` holds them |
| `104_fee_isolation.sql` | the matrix rows for the five tables (0 for every persona and op), then every persona × every read of §3.3 and §3.4: hal/ida (Chargers admins, fresh check) read Chargers only; dana Mustangs only; a hal session without a fresh check reads 0; luis, kendra (coaches), the registrar and treasurer (`seed_office`), alice/bob (guardians), olga, gus read 0 from the admin reads; guardians read their own children's fee columns only (SC-004, FR-015, FR-016) |
| `105_commands_fees.sql` | each command's refusals (permission, MFA, archived season, ended registration, amount range, version conflict, `fee_already_paid`, `fee_not_owed`, `card_payments_unavailable`, `fee_already_marked`, undo without a mark); `record_card_payment`'s refusals (M1: another account, an amount other than the current fee, an ended registration, another adult's attempt id); `record_org_stripe_account` replacing a `closed` row and keeping an active one (M11); `authenticated` can't execute `stripe_account_store` (M2); replay of `begin_card_payment`; a second guardian's attempt allowed (AS-23); **FR-018**: for an Unpaid registration, team placement, schedule reads, a notice to its guardians, the coach's roster read and chat posting work exactly as for a Paid one (RSVP: no RSVP command exists at 56b924b, `git grep -i rsvp` finds none, so there is nothing to assert until one is built) |
| `106_fee_audit.sql` | one entry per money change with the payloads of §2.4; no `child_id`; the narrowed policy: an `activity.read` holder without `fees.read` reads no `fee.*` entry, the org admin reads them, a guardian reads none; app roles can't change entries |
| `107_fee_reads.sql` | exact column lists (`tests.fr…`) of every new and re-created read; the FR-008 table (each combination of fee, card payments, refunds and marks → status); the fee change rule (unpaid owe the current fee; paid stay paid; clearing the fee); counts and totals; dates org-local; history order; `standing_count = 2` for a standing card payment plus a mark and for two guardians' payments (AS-23); `first_card_paid_cents` with two $150 payments is the first's (H2); `registration_link`'s fee columns null outside `open` (P29) |
| `108_stripe_service.sql` | the six service functions run as `api_service` only (`authenticated` gets `permission denied`); duplicate → `duplicate` and no change; unknown payment and account → `ignored` with reason; reversed order of two snapshots ends in the later one; `stripe_payment_begin` with a null account uses the row's account (L3); `stripe_account_store` updates only a known account; audit on first success and on each refund change |

Changed (pins, contracts/api.md "Pins"): `00001_helpers.sql` (matrix rows 47–51, `tests.seed_fees()`), `010_catalog_guards.sql`, `024_role_invariants.sql`, `030_isolation_matrix.sql`, `032_mfa_gate.sql`, `078_league_audit.sql`, `083_registration_reads.sql`, `088_roster_reads.sql`.

**Test world** `tests.seed_fees()`, on top of `tests.seed_all_009()` and `tests.seed_office()`, adds as the owner (with audit rows as the commands would write, like `tests.past_event`):
- Chargers Fall 2027 fee 15000; Chargers connected (`acct_test_chargers`, `active`); Mustangs fee 9000, not connected; Wimberley no fee.
- R2 (C1, Chargers) a succeeded card payment `pi_test_r2` 15000; R3 (C2) unpaid; R5 (C3) marked cash with note "Cheque 1042"; R1 (C1, withdrawn) a succeeded payment fully refunded; R7 (Mustangs) unpaid.
- Events `evt_test_seed_1` (applied) and `evt_test_seed_2` (ignored, `unknown_payment`).

`tests.seed_fees_or_diag()` and `tests.seed_all_013()` follow 012's pattern. The world is built once per pgTAP file that draws it (feature skill stage 3 rule 2): stage 3 compares the full `supabase test db` time before and after (baseline measured in 012: 50 s at migration 69; not re-measured here).
