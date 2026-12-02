# Data model: Seasons and divisions (004)

**Plan**: [plan.md](plan.md) · **Research**: [research.md](research.md) R1–R6, R12, R13, R15 · **Extends**: [002 data-model](../002-org-admin-mfa/data-model.md) and [001 data-model](../001-family-profiles/data-model.md). Everything there still holds unless this file says otherwise.

Same conventions as 001/002: `timestamptz` for instants, `date` for calendar dates, `uuid default gen_random_uuid()` ids, forward-only migrations, every `SECURITY DEFINER` function has `set search_path = ''` and schema-qualified names, every grant explicit.

The DDL, signatures, error codes and audit payloads below are the **contract** for the DB, API and test lanes. Comments marked *impl* leave the exact SQL to the implementer.

## 1. Schemas and roles

No new schema, no new role. `authenticated` gains `select` on the two new tables (§4) and `execute` on the commands in §6.2. `api_service`, `sm_operator`, `anon` and `service_role` gain nothing.

## 2. Enums (migration 24)

```sql
create type app.sport as enum ('tackle_football', 'flag_football', 'cheer');   -- FR-001; adding a sport = add value (product change)
create type app.division_basis as enum ('grade', 'age');                       -- FR-007; enum order is the FR-008 sort order
```

Labels shown on screen live in `packages/domain/src/season.ts` (`SPORT_LABELS`: "Tackle football", "Flag football", "Cheer"; `BASIS_LABELS`: "By grade", "By age").

## 3. Tables

Sensitivity tiers as 002: **none**, **admin** (readable only by MFA-fresh active admins of the row's org). No column holds personal data except the adult ids of who created, changed or archived a row (Principle II purpose: FR-014 "names who changed it", FR-012 audit).

### 3.1 `app.season` (FR-001..FR-006, FR-015)

```sql
create table app.season (
  id                    uuid primary key default gen_random_uuid(),   -- the app supplies it on create (idempotent retry, R3)
  organization_id       uuid not null references app.organization (id) on delete restrict,
  name                  text not null check (name = btrim(name) and char_length(name) between 1 and 60),
  sport                 app.sport not null,
  start_date            date not null,
  end_date              date not null,
  age_as_of             date not null,                                -- "grades and ages as of"
  archived_at           timestamptz,
  archived_by_adult_id  uuid references app.adult (id) on delete restrict,
  copied_from_season_id uuid,
  created_by_adult_id   uuid not null references app.adult (id) on delete restrict,
  created_at            timestamptz not null default now(),
  updated_by_adult_id   uuid not null references app.adult (id) on delete restrict,
  updated_at            timestamptz not null default now(),
  version               integer not null default 1 check (version >= 1),
  check (end_date >= start_date),
  check (start_date >= date '2000-01-01' and end_date <= date '2099-12-31'
         and age_as_of between date '2000-01-01' and date '2099-12-31'),
  check ((archived_at is null) = (archived_by_adult_id is null)),
  check (copied_from_season_id is distinct from id),
  unique (id, organization_id),
  foreign key (copied_from_season_id, organization_id)
    references app.season (id, organization_id) on delete set null (copied_from_season_id)
);
create unique index season_name_per_org on app.season (organization_id, lower(name));   -- archived ones included
create index season_by_org on app.season (organization_id, start_date desc);
```

| Column | Purpose | Sensitivity |
|---|---|---|
| `id` | the season; supplied by the app on create so a retried create is a replay, not a second season (R3) | none |
| `organization_id` | the tenant (FR-001 "belongs to exactly one organization"); immutable (§5.4) | none |
| `name` | FR-001, 1–60 trimmed; unique per org case-insensitively, archived included (Edge Cases) | none |
| `sport` | FR-001 fixed list | none |
| `start_date`, `end_date` | FR-001, FR-003 status; later the org layer's effective window (FR-010) | none |
| `age_as_of` | FR-001/FR-007: grades and ages are judged as of this date | none |
| `archived_at`, `archived_by_adult_id` | FR-005; archived = hidden from the Seasons card and frozen (§5.3) | admin |
| `copied_from_season_id` | Key Entities "source season it was copied from"; same org (composite FK); nulled if the source is deleted | none |
| `created_by_adult_id`, `created_at`, `updated_by_adult_id`, `updated_at` | Key Entities "created and changed by and when"; FR-014 names the last changer | admin |
| `version` | FR-014 optimistic concurrency (ADR 0014); bumped by trigger §5.5 | none |

The date bounds (2000–2099) are a plausibility guard against typos such as `0207` or `2207` (spec issue SI-5), not a season-length rule: any `end ≥ start` within the bounds is valid, including a winter season across New Year.

### 3.2 `app.division` (FR-007..FR-010, FR-015)

```sql
create table app.division (
  id                  uuid primary key default gen_random_uuid(),     -- the app supplies it on add (R3)
  season_id           uuid not null,
  organization_id     uuid not null,                                  -- denormalised for the one-column RLS policy and 005's composite FK
  name                text not null check (name = btrim(name) and char_length(name) between 1 and 40),
  basis               app.division_basis not null,
  range_from          smallint not null,
  range_to            smallint not null,
  weight_limit_lb     smallint check (weight_limit_lb between 40 and 300),
  created_by_adult_id uuid not null references app.adult (id) on delete restrict,
  created_at          timestamptz not null default now(),
  updated_by_adult_id uuid not null references app.adult (id) on delete restrict,
  updated_at          timestamptz not null default now(),
  version             integer not null default 1 check (version >= 1),
  check (range_from <= range_to),
  check ((basis = 'grade' and range_from between 0 and 12 and range_to between 0 and 12)
      or (basis = 'age'   and range_from between 3 and 19 and range_to between 3 and 19)),
  foreign key (season_id, organization_id) references app.season (id, organization_id) on delete restrict,
  unique (id, organization_id)
);
create unique index division_name_per_season on app.division (season_id, lower(name));   -- also serves season_id lookups
create index division_by_org on app.division (organization_id);
```

| Column | Purpose | Sensitivity |
|---|---|---|
| `season_id` | the season it belongs to; immutable (§5.4) | none |
| `organization_id` | equal to the season's org (composite FK); the policy column | none |
| `name` | FR-007, 1–40 trimmed, unique per season case-insensitively | none |
| `basis` | FR-007 by grade / by age | none |
| `range_from`, `range_to` | grades **K = 0**, 1st = 1 … 12th = 12; ages 3–19 whole years; from ≤ to | none |
| `weight_limit_lb` | FR-007 optional, 40–300 whole pounds; stored only (FR-010) | none |
| `created_by_*`, `updated_by_*`, `*_at` | as season | admin |
| `version` | FR-014 | none |

Grade encoding: K is 0 so a later pre-K (spec Out of Scope) can be −1 by relaxing one check constraint.

### 3.3 Changes to existing tables (migration 26, additive)

`audit.entry` (nullable, no default: no rewrite, no row trigger fires; no FKs, Principle IV):
- `add column season_id uuid`
- `add column division_id uuid`
- `create index audit_entry_by_season on audit.entry (season_id, occurred_at desc, id) where season_id is not null;` (the "changed by" fallback in §6.4 and 007's rule history)
- Replace `entry_action_check`: the 002 list (migration 17) **plus** the eight actions of §3.4.

No change to `app.organization`, `app.notice`, `app.membership`. No notice kinds (FR-013: setup edits are not pushed or sent to Activity).

### 3.4 Audit actions (FR-012, SC-004)

One `audit.entry` per event, written by the command in the same transaction through `app.write_season_audit` (§6.1): `actor_kind 'adult'`, `actor_adult_id` = caller, `actor_display_name` = `app.display_name(caller)`, `organization_ids = array[p_org]`, `season_id` always set, `division_id` set for division actions, `child_id`/`subject_adult_id`/`membership_id`/`invite_id` null. **No notices, no outbox rows.** No `entry_sensitive` rows (nothing sensitive).

Payload keys are camelCase. Dates are `'YYYY-MM-DD'` strings, numbers are JSON numbers, `weightLimitLb` may be `null`.

| `action` | Written by | `before` | `after` |
|---|---|---|---|
| `season.created` | `app.create_season` (not on a replay) | null | `{seasonId, name, sport, startDate, endDate, ageAsOf, copiedFrom}` where `copiedFrom` is `null` or `{seasonId, name, divisionCount, divisions: [{name, basis, rangeFrom, rangeTo, weightLimitLb}]}` (the source's name at copy time; the full copied list so the single entry records every weight limit created, Principle IV) |
| `season.updated` | `app.update_season` (not on a no-op) | the changed keys among `name, sport, startDate, endDate, ageAsOf`, old values | the same keys, new values, plus `seasonName` (name after the change) and `changedFields` (array, in that key order) |
| `season.archived` | `app.archive_season` | `{archived: false}` | `{archived: true, seasonName}` |
| `season.restored` | `app.restore_season` | `{archived: true}` | `{archived: false, seasonName}` |
| `season.deleted` | `app.delete_season` | `{seasonId, name, sport, startDate, endDate, ageAsOf}` | null |
| `division.added` | `app.add_division` (not on a replay); **not** by a copy-create | null | `{seasonName, divisionId, name, basis, rangeFrom, rangeTo, weightLimitLb}` |
| `division.updated` | `app.update_division` (not on a no-op) | changed keys among `name, weightLimitLb`, and **all three** of `basis, rangeFrom, rangeTo` when any of them changed; old values | the same keys, new values, plus `seasonName`, `divisionName` (after) and `changedFields` (subset of `name, range, weightLimitLb`, in that order) |
| `division.removed` | `app.remove_division` | `{seasonName, divisionId, name, basis, rangeFrom, rangeTo, weightLimitLb}` | null |

A copy-create of N divisions writes **one** entry (`season.created`), not N + 1 (FR-012, SC-004).

## 4. RLS (migration 27; both tables `enable row level security`)

Select policies for `authenticated` only, set form, same shape as 002:

| Table | Policy (USING) | Grants to `authenticated` |
|---|---|---|
| `app.season` | `organization_id in (select authz.my_admin_org_ids_mfa())` | `select` (all columns) |
| `app.division` | `organization_id in (select authz.my_admin_org_ids_mfa())` | `select` (all columns) |

No insert/update/delete grant to any role (writes only through §6.2). Guardians (`alice`, `dana` as guardian), admins without a fresh check, removed admins and other orgs' admins read **zero rows** (FR-011, SC-003). `audit.entry`'s 002 policy already exposes the new entries to the org's MFA-fresh admins only.

No new `authz` function (the count stays 15).

## 5. Invariants enforced in the database (migration 28)

Commands check first and raise the specific code; the triggers are backstops that hold even when a command is bypassed (pgTAP `022`).

### 5.1 Names unique (Edge Cases)
Unique indexes `season_name_per_org` and `division_name_per_season` (on `lower(name)`). Commands raise `SM024 name_taken` before hitting them; the index violation (23505) is the backstop.

### 5.2 At most 30 divisions per season (FR-009)
Trigger `app.enforce_division_limit()` `before insert on app.division`: locks the season row `for update`, counts its divisions; at 30 already, raises `SM025 division_limit`. (A copy-create inserts at most 30: its source obeys the same rule.)

### 5.3 Archived seasons are frozen (FR-004, FR-005, US3-4)
- `app.enforce_season_frozen()` `before update on app.season`: when `old.archived_at is not null and new.archived_at is not null` and any of `name, sport, start_date, end_date, age_as_of` differs → `SM026 season_archived`. (Restore, which sets `archived_at` null, passes; the FK's `set null` of `copied_from_season_id` passes.)
- `app.enforce_division_season_open()` `before insert or update or delete on app.division`: when the parent season is archived → `SM026`.

### 5.4 Keys don't move
In the same `before update` triggers: `season.organization_id`, `division.season_id`, `division.organization_id` unchanged, else `SM009`.

### 5.5 Version and changed-at bump (FR-014)
`app.bump_version()` `before update` on both tables: when a tracked column changes (season: `name, sport, start_date, end_date, age_as_of, archived_at`; division: `name, basis, range_from, range_to, weight_limit_lb`) set `new.version := old.version + 1` and `new.updated_at := now()`. Commands set `updated_by_adult_id`. The FK `set null` of `copied_from_season_id` does not bump the version (no spurious conflict for someone editing the copy).

### 5.6 Delete rules (FR-005, FR-009)
- `division.season_id` FK is `on delete restrict`: a season with divisions can't be deleted (command raises `SM027 season_not_empty` first).
- Divisions are hard-deleted by `app.remove_division`; the audit entry keeps every field (`before`). 005 decides what removal means once teams exist (spec US3-3).

### 5.7 No unaudited change (Principle IV)
`audit.require_entry()` constraint triggers (`after insert or update or delete`, `deferrable initially deferred`) on `app.season` and `app.division`, as 001 §5.7 / 002 §5.6.

### 5.8 Serialisation
Every command starts with `app.require_org_admin_mfa(p_org)`, which locks the organization row `for update` (002 §6.1). All season and division writes of one org therefore run one at a time; the version check, the name checks and the 30-count happen under that lock, so they can't race. The indexes and triggers above remain the backstop.

## 6. Functions

### 6.1 Internal helpers (`app`, granted to no role; commands call them as owner)

| Function | Returns | Definition |
|---|---|---|
| `app.org_time_zone(p_org uuid)` | text | `stable`; `'America/Chicago'` for every org (spec Assumptions; ADR 0013). The one place a per-org setting will plug in later. |
| `app.valid_label(p_value text, p_max int)` | text | `immutable`; trimmed value of 1..`p_max` characters, else `SM009` |
| `app.season_in_org(p_org uuid, p_season uuid, p_lock boolean default true)` | `app.season` | the row, locked `for update` when `p_lock`; `SM023 gone` when no season with that id belongs to `p_org` (a foreign id looks exactly like a missing one) |
| `app.division_in_org(p_org uuid, p_division uuid)` | `app.division` | the row and its season locked `for update`; `SM023` when missing or in another org |
| `app.write_season_audit(p_action text, p_actor uuid, p_org uuid, p_season uuid, p_division uuid, p_before jsonb, p_after jsonb)` | bigint | like 002's `app.write_org_audit` (request id from `app.request_id`), sets `season_id`, `division_id`, `organization_ids = array[p_org]` |
| `app.season_fields_json(s app.season)` | jsonb | `{seasonId, name, sport, startDate, endDate, ageAsOf}` |
| `app.division_fields_json(d app.division)` | jsonb | `{divisionId, name, basis, rangeFrom, rangeTo, weightLimitLb}` |
| trigger functions | trigger | `app.enforce_division_limit()`, `app.enforce_season_frozen()`, `app.enforce_division_season_open()`, `app.bump_version()` (§5) |

### 6.2 Commands and reads for `authenticated`

All `security definer set search_path = ''`, volatile unless stated. Every command runs, **in this order**:
1. `app.require_actor()` and `app.require_org_admin_mfa(p_org)` → `SM001` (not an active admin of `p_org`; existence hidden) / `SM016 mfa_required`;
2. locate the target in `p_org` → `SM023 gone`;
3. `p_expected_version <> version` → `SM022 edit_conflict`;
4. target (or its season) archived → `SM026 season_archived` (archive/restore have their own rule);
5. field validation → `SM009 validation_failed`;
6. `SM024 name_taken` / `SM025 division_limit` / `SM027 season_not_empty`;
7. write, one audit entry, return.

New error codes (append to the 001/002 table; the API maps them, contracts/api.md):

| Code | Name | HTTP |
|---|---|---|
| SM022 | edit_conflict | 409 `edit_conflict` (body carries the conflict, contracts/api.md) |
| SM023 | gone | 410 `gone` |
| SM024 | name_taken | 409 `name_taken`, `fields: { name: "taken" }` |
| SM025 | division_limit | 409 `division_limit` |
| SM026 | season_archived | 409 `season_archived` |
| SM027 | season_not_empty | 409 `season_not_empty` |

| Function (args) | Returns | Rules |
|---|---|---|
| `app.org_today(p_org uuid, p_at timestamptz default now())` | date | `stable security definer`; `(p_at at time zone app.org_time_zone(p_org))::date`. No admin check (it reveals nothing: the zone is the same for every id). The API calls it once per request for "today" (FR-003, ADR 0013). `p_at` exists for pgTAP's fixed clock. |
| `app.create_season(p_org uuid, p_id uuid, p_name text, p_sport app.sport, p_start date, p_end date, p_age_as_of date, p_copy_from uuid)` | `table(season_id uuid, replayed boolean)` | Step 1. **Replay**: when a season with `p_id` exists in `p_org`, return `(p_id, true)` with no write and no audit, whatever the other arguments (R3). `p_id` null, or an existing id in another org → `SM009`. Validate (`app.valid_label(p_name, 60)`, non-null sport and dates, `end ≥ start`, the 2000–2099 bounds) → `SM009`. Name taken in `p_org` (archived included) → `SM024`. `p_copy_from` not null: must be a season of `p_org` (archived allowed) → else `SM023`. Insert the season (`created_by = updated_by = caller`, `copied_from_season_id = p_copy_from`), then one division row per source division (new ids, same `name, basis, range_from, range_to, weight_limit_lb`, `created_by = updated_by = caller`). One `season.created` entry (§3.4). Returns `(p_id, false)`. All in one transaction: the season and its copies exist together or not at all (FR-002). |
| `app.update_season(p_org uuid, p_season uuid, p_expected_version int, p_patch jsonb)` | int (version after) | Patch keys ⊆ `name, sport, startDate, endDate, ageAsOf`, each a string of the right shape (unknown key or wrong type → `SM009`); validated on the merged values; renaming to a name another season of the org holds → `SM024`. No change → returns the current version, writes nothing (as 001 `update_child`). Else update (`updated_by = caller`), `season.updated`. |
| `app.archive_season(p_org uuid, p_season uuid, p_expected_version int)` | int | already archived → `SM026`. Sets `archived_at = now()`, `archived_by_adult_id = caller`, `updated_by = caller`; `season.archived`. |
| `app.restore_season(p_org uuid, p_season uuid, p_expected_version int)` | int | not archived → `SM009`. Clears both archive columns; `season.restored`. |
| `app.delete_season(p_org uuid, p_season uuid, p_expected_version int)` | void | archived → `SM026` (restore first); has divisions → `SM027`. Deletes the row; `season.deleted`. |
| `app.add_division(p_org uuid, p_season uuid, p_id uuid, p_name text, p_basis app.division_basis, p_from int, p_to int, p_weight int)` | `table(division_id uuid, replayed boolean)` | Replay as `create_season` (a division with `p_id` in `p_org` → `(p_id, true)`). Season located (`SM023`) and archived → `SM026`. Validate (`app.valid_label(p_name, 40)`, basis ranges, from ≤ to, weight null or 40–300) → `SM009`. 30 already → `SM025`. Name taken in the season → `SM024`. Insert; `division.added`. No season version check: adding a division doesn't conflict with someone editing the season's own fields. |
| `app.update_division(p_org uuid, p_division uuid, p_expected_version int, p_patch jsonb)` | int | Patch keys ⊆ `name, basis, rangeFrom, rangeTo, weightLimitLb` (`weightLimitLb` may be JSON `null`); merged values validated (a basis change needs a range valid for the new basis) → `SM009`; name taken in the season → `SM024`; no change → no write. `division.updated`. |
| `app.remove_division(p_org uuid, p_division uuid, p_expected_version int)` | void | Deletes; `division.removed`. |

Reads the API runs as plain SELECTs under RLS (in `apps/api/src/db/queries/seasons.ts`, contracts/api.md): the Seasons summary, the copy sources, the archived list, the season page, and the "changed by" name (§6.4).

### 6.3 Grants

```sql
revoke all on function <every new function> from public, anon, service_role;
grant execute on function app.org_today(uuid, timestamptz), app.create_season(…), app.update_season(…), app.archive_season(…),
  app.restore_season(…), app.delete_season(…), app.add_division(…), app.update_division(…), app.remove_division(…)
  to authenticated;
-- §6.1 helpers and trigger functions: no grant to any role (definer commands call them as owner).
```

### 6.4 "Changed by" for the season page and the conflict body

`updatedBy` / `changedBy` name = `app.adult` first + last name when RLS lets the caller read that adult (a current co-admin), else the `actor_display_name` of the latest `audit.entry` with that `season_id` (and `division_id` for a division) under the caller's RLS, else `null` (the app says "Another admin"). `isMe` = `updated_by_adult_id = authz.current_adult_id()`.

## 7. FR-015: what later slices add, and what this slice leaves for them

Nothing is built for them. Exactly:

| Later need | Left in place now | Absent now (added by that slice) |
|---|---|---|
| Teams in one division (005) | `app.division` has `unique (id, organization_id)` and `organization_id`, so `app.team(division_id, organization_id)` can take a composite FK `→ app.division (id, organization_id)` the way division does to season. `app.season` has the same unique pair. Divisions are hard-deleted today; 005 makes the team FK `on delete restrict` (or soft removal) and owns the wording when teams exist. | `app.team`, any team count on a division, any division status column. |
| A season's link to a league-defined season it adopted (007) | Nothing. | `app.season.league_season_id uuid null` (FK to 007's `app.league_season`) and `app.division.league_division_id uuid null`, added by 007 as nullable columns; this slice's screens never read them. |
| Per-division rules with effective dates (007, Principle X) | The org's own values stay where they are: `basis`, `range_from`, `range_to`, `weight_limit_lb`, the season's `age_as_of`, and the season's `start_date`/`end_date` as the window this org layer is in force (FR-010). | Rule-set and rule-parameter tables, any effective-date columns on division, a per-division age cutoff override (`division.age_as_of`), any eligibility evaluation. |
| A per-org time zone (spec Assumptions) | `app.org_time_zone(p_org)` is the only reader of the zone. | `app.organization.time_zone` (when it arrives, the function reads it; ADR 0013). |
| Pre-K grades, more sports | K = 0 encoding; `app.sport` is an enum. | Value −1 / new enum labels. |

Nullable by design now: `season.archived_at`, `season.archived_by_adult_id`, `season.copied_from_season_id`, `division.weight_limit_lb`.

## 8. Migration order (each a separate file; 001's 1–13 and 002's 14–23 untouched)

Prefix `20261202000024` … `20261202000029` (any prefix that sorts after `20261201000023` works; keep the `_NN_` counter):

24. `…_24_enums_004.sql`: §2.
25. `…_25_seasons_divisions.sql`: §3.1, §3.2 (tables, constraints, indexes).
26. `…_26_audit_004.sql`: §3.3 (`audit.entry` columns, index, replaced action check).
27. `…_27_rls_004.sql`: §4.
28. `…_28_invariants_004.sql`: §5 triggers and the two `audit.require_entry` constraint triggers.
29. `…_29_commands_seasons.sql`: §6.1 helpers, §6.2 functions, §6.3 grants.

**Compat / migration concerns**
- No existing row changes. The two new `audit.entry` columns are nullable without a default (no rewrite). The action check is dropped and re-added in one migration; every existing row satisfies the new list (it is a superset).
- Forward-only, as before. New enums are created (not `add value`), so migration 25 can use them in the same transaction.
- Hosted: nothing to configure (the Data API stays off, ADR 0001).
- The app's `OrgDetail` response gains a required `seasons` member (contracts/api.md). App and API ship together from the monorepo; there are no installed builds to stay compatible with (no real users yet).

## 9. pgTAP world for 004 (extends `tests.seed_world()`; binding for the DB test lane)

`00001_helpers.sql` gains `tests.seed_seasons()`, called by `tests.seed_world()` after `tests.seed_orgs()`, and as a third stage of `tests.seed_world_or_diag()` (`'# 004 SEED FAILED (…)'` on error, so a missing 004 migration leaves the 001 + 002 world intact). Built only through the §6.2 commands, acting as the named admins with their fresh `main` sessions. No notices result (FR-013).

| Org | Season (id `tests.uid('season:<label>')`) | Made by | Divisions |
|---|---|---|---|
| O1 Chargers | `Fall 2026` (tackle, 2026-08-04..2026-11-15, as of 2026-09-01) | hal | `K–2nd` grade 0–2 75 lb, `3rd–4th` grade 3–4 100 lb (hal); then **archived** by hal |
| O1 Chargers | `Fall 2027` (tackle, 2027-08-03..2027-11-14, as of 2027-09-01) | ida, **copying Fall 2026** | the 2 copies |
| O1 Chargers | `Spring 2027 Flag` (flag, 2027-03-01..2027-05-15, as of 2026-09-01) | hal | none (the deletable one) |
| O2 Mustangs | `Fall 2027` (tackle; the same name as O1's: names are per org) | dana | `8U` age 7–8, no weight |
| O3 Rams | `Fall 2027 Cheer` (cheer, 2027-08-01..2027-11-30, as of 2027-09-01) | ida | `Mini` age 5–7, no weight |

Audit entries this adds (hand count, §3.4): O1 = `season.created` ×3 + `division.added` ×2 + `season.archived` 1 = **6** (the copy-create is one); O2 = 2; O3 = 2.

Lookup helpers: `tests.season_id(p_org text, p_name text) returns uuid`, `tests.division_id(p_org text, p_season text, p_name text) returns uuid`, `tests.season_version(p_org text, p_name text) returns int`, `tests.division_version(…) returns int`.

**Matrix**: `tests.matrix_tables()` gains `(24, 'app.season')`, `(25, 'app.division')`. The `ext` arrays grow from 9 to 11 cells (every `array_fill(…, array[9])` becomes `array[11]`). SELECT expectations, computed from §4 and the table above:

| Persona | season | division |
|---|---|---|
| hal (O1) | 3 | 4 |
| ida (O1 + O3) | 4 | 5 |
| dana (O2; also a guardian) | 1 | 1 |
| hal_stale, hal_nocheck, jon (no factor), kim (removed), lee, mia, olga, alice, bob, gus, evan, fay, nina, alice_revoked | 0 | 0 |
| anon, service_role, sm_operator, api_service | 42501 | 42501 |

INSERT/UPDATE/DELETE: 42501 for every persona on both tables (no DML grants; `api_service` included).

Cells that change because of the new audit entries (recompute in the matrix comment block):
- `audit.entry` for hal 16 → **22**; ida 19 → **27** (O1 6 + O3 2); dana 11 → **13**.
- Everyone else's `audit.entry` cell is unchanged (no fresh admin org).
