# Data model: Teams in a division (005)

**Plan**: [plan.md](plan.md) · **Research**: [research.md](research.md) R1–R7 · **Extends**: [004 data-model](../004-seasons-divisions/data-model.md), [002](../002-org-admin-mfa/data-model.md), [001](../001-family-profiles/data-model.md). Everything there still holds unless this file says otherwise.

Same conventions as 001/002/004: `timestamptz` for instants, `uuid default gen_random_uuid()` ids, forward-only migrations, every `SECURITY DEFINER` function has `set search_path = ''` and schema-qualified names, every grant explicit.

The DDL, signatures, error codes and audit payloads below are the **contract** for the DB, API and test lanes. Comments marked *impl* leave the exact SQL to the implementer.

## 1. Schemas and roles

No new schema, no new role. `authenticated` gains `select` on `app.team` (§4) and `execute` on the five team commands (§6.2). `api_service`, `sm_operator`, `anon` and `service_role` gain nothing.

## 2. Enums

None.

## 3. Tables

Sensitivity tiers as 004: **none**, **admin** (readable only by MFA-fresh active admins of the row's org). A team holds no personal data except the adult ids of who created, changed or archived it (Principle II purpose: FR-012 "names who changed it", FR-010 audit).

### 3.1 Change to `app.division` (migration 30, additive)

```sql
alter table app.division add constraint division_id_season_org_key unique (id, season_id, organization_id);
```

Purpose: the target of the team's composite FK (§3.2), so a team's season is a database fact, not a command convention. `id` is already the primary key, so the new index can't fail on existing rows. No column changes, no version bump, no trigger fires.

### 3.2 `app.team` (FR-001..FR-004, FR-013)

```sql
create table app.team (
  id                   uuid primary key default gen_random_uuid(),   -- the app supplies it on add (ADR 0014)
  organization_id      uuid not null,                                -- the policy column; equal to the division's (FK)
  season_id            uuid not null,                                -- equal to the division's (FK); immutable (§5.4)
  division_id          uuid not null,                                -- changes on a move, only within the season (FK)
  name                 text not null check (name = btrim(name) and char_length(name) between 1 and 40),
  archived_at          timestamptz,
  archived_by_adult_id uuid references app.adult (id) on delete restrict,
  created_by_adult_id  uuid not null references app.adult (id) on delete restrict,
  created_at           timestamptz not null default now(),
  updated_by_adult_id  uuid not null references app.adult (id) on delete restrict,
  updated_at           timestamptz not null default now(),
  version              integer not null default 1 check (version >= 1),
  check ((archived_at is null) = (archived_by_adult_id is null)),
  foreign key (division_id, season_id, organization_id)
    references app.division (id, season_id, organization_id) on delete restrict,
  unique (id, organization_id)                                       -- 006's coach assignments take a composite FK to it
);
create unique index team_name_per_season on app.team (season_id, lower(name));   -- archived included; also serves season_id lookups
create index team_by_division on app.team (division_id);                          -- counts, the FK's restrict check
create index team_by_org on app.team (organization_id);
```

| Column | Purpose | Sensitivity |
|---|---|---|
| `id` | the team; supplied by the app on add so a retried add is a replay (FR-012, ADR 0014) | none |
| `organization_id` | the tenant (FR-001 "belongs to the division's … organization"); immutable (§5.4) | none |
| `season_id` | the season (FR-001); immutable (§5.4). Carried on the row so the per-season name index and the FK can pin it | none |
| `division_id` | exactly one division (FR-001); changes only on a move (FR-003) | none |
| `name` | FR-001: 1–40 characters trimmed; unique per season case-insensitively, archived included | none |
| `archived_at`, `archived_by_adult_id` | FR-004: archived = read-only, off the Teams card and its count | admin |
| `created_by_adult_id`, `created_at`, `updated_by_adult_id`, `updated_at` | Key Entities "created and changed by and when"; FR-012 names the last changer | admin |
| `version` | FR-012 optimistic concurrency (ADR 0014); bumped by trigger (§5.5) | none |

**Why the three-column FK** (research R1): with `(division_id, season_id, organization_id) → division (id, season_id, organization_id)`, a move to a division of another season fails the FK (`23503`) even if a command is bypassed, because `season_id` can't change (§5.4) and no division of another season carries this `season_id`. Moving across orgs fails the same way. `on delete restrict` makes "remove a division that has teams" impossible in the database (FR-007); the command refuses first with a count (§6.2).

No FK from `team` to `season` directly: it is implied through the division row's own FK `(season_id, organization_id) → season`.

### 3.3 Changes to `audit.entry` (migration 31, additive)

As 004 §3.3 (nullable, no default: no rewrite, no row trigger fires; no FK, Principle IV):
- `add column team_id uuid`
- `create index audit_entry_by_team on audit.entry (team_id, occurred_at desc, id) where team_id is not null;` (the "changed by" fallback, §6.4, and 006's history)
- Replace `entry_action_check`: migration 26's list **plus** the five actions of §3.4.

No change to `app.notice`, `app.membership`, `app.season`. No notice kinds (FR-011: not pushed, not sent as notices).

### 3.4 Audit actions (FR-010, FR-011, SC-005)

One `audit.entry` per event, written by the command in the same transaction through `app.write_team_audit` (§6.1): `actor_kind 'adult'`, `actor_adult_id` = caller, `actor_display_name` = `app.display_name(caller)`, `organization_ids = array[p_org]`, `season_id`, `division_id` (the team's division after the event; before it for `team.deleted`) and `team_id` always set; `child_id`/`subject_adult_id`/`membership_id`/`invite_id` null. **No notices, no outbox rows, no `entry_sensitive` rows.**

Payload keys are camelCase. Names are the names at the time of the event.

| `action` | Written by | `before` | `after` |
|---|---|---|---|
| `team.added` | `app.add_team` (not on a replay); **not** by a copy-create | null | `{seasonName, divisionId, divisionName, teamId, name}` |
| `team.updated` | `app.update_team` (not on a no-op) | `{name}` when renamed; `{divisionId, divisionName}` when moved (both when both) | `{name}` when renamed; `{divisionId}` when moved; **always** `{seasonName, divisionName, teamName, changedFields}`: `divisionName` and `teamName` are the values after the change, `changedFields` ⊆ `["name", "division"]` in that order |
| `team.archived` | `app.archive_team` | `{archived: false}` | `{archived: true, seasonName, divisionName, teamName}` |
| `team.restored` | `app.restore_team` | `{archived: true}` | `{archived: false, seasonName, divisionName, teamName}` |
| `team.deleted` | `app.delete_team` | `{seasonName, divisionId, divisionName, teamId, name}` | null |

**`season.created` (changed, FR-008, FR-010)**: when `p_copy_teams` is true, `after.copiedFrom` gains `teamCount` (integer, the number of teams created, possibly 0) and `teams: [{name, divisionName}]` (every team created, in source order: division FR-008 order, then team name case-insensitive, then id — amended in review 2026-12-02; the API sorts naturally for display). When `p_copy_teams` is false the payload is exactly 004's (no `teamCount`, no `teams` key), so every 004 entry and 004 pgTAP payload check stays valid. Readers treat a missing `teamCount` as 0. A copy of N divisions and M teams writes **one** entry (SC-005).

## 4. RLS (migration 32)

```sql
alter table app.team enable row level security;
create policy team_select on app.team for select to authenticated
  using (organization_id in (select authz.my_admin_org_ids_mfa()));
grant select on app.team to authenticated;
```

No insert/update/delete grant to any role (writes only through §6.2). Guardians, admins without a fresh check, removed admins and other orgs' admins read **zero rows** (FR-009, SC-004). Archived teams are visible to the same admins (the archived list reads them). `audit.entry`'s 002 policy already limits the new entries to the org's MFA-fresh admins. No new `authz` function (the count stays 15). Plan risk R7 (from 004) applies unchanged: 006 must narrow `my_admin_org_ids_mfa`-based policies when it adds roles.

## 5. Invariants enforced in the database (migration 33)

Commands check first and raise the specific code; the triggers are backstops that hold when a command is bypassed (pgTAP `023`).

### 5.1 Names unique per season (FR-001)
Unique index `team_name_per_season` on `(season_id, lower(name))`, archived included. Commands raise `SM024 name_taken` first; `23505` is the backstop.

### 5.2 At most 20 teams per division, archived included (FR-002)
Trigger `app.enforce_team_limit()` `before insert or update of division_id on app.team`: when `tg_op = 'INSERT'` or `new.division_id is distinct from old.division_id`, lock the target division row `for update` and count `app.team where division_id = new.division_id` (the moving row still has its old division, so it isn't counted); at 20 already → `SM028 team_limit`. A copy-create inserts at most 20 per division (the source obeys the same rule).

### 5.3 Archived seasons and archived teams are frozen (FR-003, FR-004, Edge "Archived season")
`app.enforce_team_open()` `before insert or update or delete on app.team`, in this order:
1. `UPDATE` changing `organization_id` or `season_id` → `SM009` (§5.4).
2. The team's season (`new.season_id`, or `old.season_id` for `DELETE`) is archived → `SM026 season_archived`.
3. `UPDATE` where `old.archived_at is not null and new.archived_at is not null` and `(name, division_id)` differs → `SM030 team_archived` (restore, which sets `archived_at` null, passes).
4. `DELETE` where `old.archived_at is not null` → `SM030` (an archived team is restored before it is deleted, FR-004).

### 5.4 Keys don't move
`team.organization_id` and `team.season_id` never change (§5.3 step 1). `division_id` changes only through a move, and the FK keeps it inside the season (§3.2).

### 5.5 Version and changed-at bump (FR-012)
`app.bump_version()` (004, migration 28) is **replaced** (`create or replace`, same signature) with a third branch, and a new trigger `team_bump_version before update on app.team` uses it:

```sql
if tg_table_name = 'season' then   -- unchanged
  v_changed := (new.name, new.sport, new.start_date, new.end_date, new.age_as_of, new.archived_at)
               is distinct from (old.name, old.sport, old.start_date, old.end_date, old.age_as_of, old.archived_at);
elsif tg_table_name = 'division' then   -- unchanged
  v_changed := (new.name, new.basis, new.range_from, new.range_to, new.weight_limit_lb)
               is distinct from (old.name, old.basis, old.range_from, old.range_to, old.weight_limit_lb);
else   -- team
  v_changed := (new.name, new.division_id, new.archived_at) is distinct from (old.name, old.division_id, old.archived_at);
end if;
```

Adding, moving or archiving a team bumps neither the division's nor the season's version (ADR 0014: a child row has its own version), so a co-admin editing the division's range is never blocked by team changes.

### 5.6 Delete rules (FR-004, FR-007)
- The team FK is `on delete restrict`: a division with any team (archived included) can't be deleted; `app.remove_division` raises `SM029 division_not_empty` with the count first (§6.2).
- Teams are hard-deleted by `app.delete_team`; the audit entry keeps every field (`before`). FR-013: 006 and later tighten this (a team with a coach or roster is archived, not deleted) by adding their own FKs with `on delete restrict`.
- A season with divisions still can't be deleted (004), so teams are never orphaned.

### 5.7 No unaudited change (Principle IV)
`create constraint trigger team_require_audit after insert or update or delete on app.team deferrable initially deferred for each row execute function audit.require_entry();`

### 5.8 Serialisation
Unchanged from 004 §5.8: every command starts with `app.require_org_admin_mfa(p_org)`, which locks the organization row. "Remove a division while another admin adds a team to it" (Edge Cases) is therefore decided by commit order: whichever command takes the org lock first wins, and the other sees its result (`SM029`, or `SM023` for the add).

## 6. Functions

### 6.1 Internal helpers (`app`, granted to no role)

| Function | Returns | Definition |
|---|---|---|
| `app.team_in_org(p_org uuid, p_team uuid)` | `app.team` | the row locked `for update`; `SM023 gone` when no team with that id belongs to `p_org` |
| `app.write_team_audit(p_action text, p_actor uuid, p_org uuid, p_season uuid, p_division uuid, p_team uuid, p_before jsonb, p_after jsonb)` | bigint | as `app.write_season_audit` (request id from `app.request_id`), also sets `team_id` |
| `app.enforce_team_limit()`, `app.enforce_team_open()` | trigger | §5.2, §5.3 |

`app.bump_version()` is replaced (§5.5); `app.valid_label` and `app.division_in_org` (004) are reused.

### 6.2 Commands for `authenticated`

All `security definer set search_path = ''`, volatile. Every command runs, **in this order** (004 §6.2 order, extended):
1. `app.require_actor()`, `app.require_org_admin_mfa(p_org)` → `SM001` / `SM016`;
2. (creates) replay check; locate the target in `p_org` → `SM023 gone`;
3. `p_expected_version` null → `SM009`; differs → `SM022 edit_conflict`;
4. the team's season archived → `SM026 season_archived`; the team archived → `SM030 team_archived` (restore has its own rule);
5. field validation → `SM009`; move target not in `p_org` → `SM023` with `detail = 'divisionId'`; move target in another season → `SM009`;
6. `SM024 name_taken` / `SM028 team_limit` / `SM029 division_not_empty`;
7. write, one audit entry, return.

New error codes (append to the 004 table):

| Code | Name | HTTP |
|---|---|---|
| SM028 | team_limit | 409 `team_limit` |
| SM029 | division_not_empty | 409 `division_not_empty`, body `error.teamCount` (from the exception `detail`, the count as text) |
| SM030 | team_archived | 409 `team_archived` |

`SM023` gains one variant: `detail = 'divisionId'` means the **move target** is gone, not the team; the API answers `410 gone` with `fields: { divisionId: "gone" }` (contracts/api.md).

| Function (args) | Returns | Rules |
|---|---|---|
| `app.add_team(p_org uuid, p_division uuid, p_id uuid, p_name text)` | `table(team_id uuid, replayed boolean)` | Replay as `add_division`: a team with `p_id` in `p_org` → `(p_id, true)`, no write, no audit, whatever the other arguments; `p_id` null or an id in another org → `SM009`. Division located with `app.division_in_org(p_org, p_division)` (`SM023`; also locks it and its season). Its season archived → `SM026`. `app.valid_label(p_name, 40)` → `SM009`. 20 teams already in the division (archived included) → `SM028`. Name taken in the season (`lower`, archived included) → `SM024`. Insert (`season_id`, `organization_id` from the division; `created_by = updated_by = caller`); `team.added`. Returns `(p_id, false)`. Doesn't touch the division's or season's version. |
| `app.update_team(p_org uuid, p_team uuid, p_expected_version int, p_patch jsonb)` | int (version after) | Patch keys ⊆ `name, divisionId`, each a JSON string (unknown key, wrong type, a `divisionId` that isn't a uuid → `SM009`). Steps 1–4 as above (`SM030` when archived). Name via `app.valid_label(…, 40)`. When `divisionId` differs from the team's: the target must be a division of `p_org` (`SM023`, `detail = 'divisionId'`) of the team's season (else `SM009`); it is locked `for update`. Renamed to a name another team of the season holds → `SM024`. Moved into a division with 20 teams → `SM028`. Nothing changed → returns the current version, writes nothing. Else one `update` (`name`, `division_id`, `updated_by = caller`) and **one** `team.updated` entry, even when both changed (US2-3). |
| `app.archive_team(p_org uuid, p_team uuid, p_expected_version int)` | int | Steps 1–3; season archived → `SM026`; already archived → `SM030`. Sets `archived_at = now()`, `archived_by_adult_id = caller`, `updated_by = caller`; `team.archived`. |
| `app.restore_team(p_org uuid, p_team uuid, p_expected_version int)` | int | Steps 1–3; season archived → `SM026`; not archived → `SM009`. Clears both archive columns; `team.restored`. Name and limit can't clash: the archived team kept its name and its slot (both rules include archived teams). |
| `app.delete_team(p_org uuid, p_team uuid, p_expected_version int)` | void | Steps 1–3; season archived → `SM026`; archived → `SM030` (restore first, FR-004). Deletes; `team.deleted`. |

**Changed 004 commands** (migration 34):

| Function | Change |
|---|---|
| `app.remove_division(p_org uuid, p_division uuid, p_expected_version int)` | `create or replace`, same signature. After 004's season-archived check: `select count(*) into v_count from app.team where division_id = d.id;` when `v_count > 0` → `raise exception 'division_not_empty' using errcode = 'SM029', detail = v_count::text`. Archived teams count (FR-007). Otherwise unchanged. |
| `app.create_season(p_org uuid, p_id uuid, p_name text, p_sport app.sport, p_start date, p_end date, p_age_as_of date, p_copy_from uuid, p_copy_teams boolean default false)` | **New signature.** Migration 34 runs `drop function app.create_season(uuid, uuid, text, app.sport, date, date, date, uuid);` then creates the nine-argument function (keeping the old one would make every eight-argument call ambiguous). The default keeps 004's eight-argument callers (pgTAP `033`, `042`, `064`, `tests.seed_seasons`) valid unchanged. Rules: 004's, plus in step 5: `p_copy_teams` null → `SM009`; `p_copy_teams` true with `p_copy_from` null → `SM009`. The copy (research R3): a PL/pgSQL loop over the source's divisions in FR-008 order (`basis, range_from, lower(name), id`); for each, `v_new := gen_random_uuid()`, insert the division copy **with id `v_new`**, then when `p_copy_teams`, `insert into app.team (organization_id, season_id, division_id, name, created_by_adult_id, updated_by_adult_id) select p_org, p_id, v_new, t.name, v_actor, v_actor from app.team t where t.division_id = <source division id> and t.archived_at is null` (fresh team ids by default). Teams are collected into `copiedFrom.teams` as they are inserted. One `season.created` entry (§3.4). Replay unchanged: an existing `p_id` in `p_org` returns `(p_id, true)` whatever `p_copy_teams` says (ADR 0014; spec Edge "retry … creating a season with teams"). The whole call is one transaction: season, divisions and teams exist together or not at all (FR-008). |

### 6.3 Grants

```sql
revoke all on function app.team_in_org(uuid, uuid), app.write_team_audit(text, uuid, uuid, uuid, uuid, uuid, jsonb, jsonb),
  app.enforce_team_limit(), app.enforce_team_open(),
  app.add_team(uuid, uuid, uuid, text), app.update_team(uuid, uuid, int, jsonb), app.archive_team(uuid, uuid, int),
  app.restore_team(uuid, uuid, int), app.delete_team(uuid, uuid, int),
  app.create_season(uuid, uuid, text, app.sport, date, date, date, uuid, boolean)
  from public, anon, service_role, api_service, sm_operator;
grant execute on function app.add_team(uuid, uuid, uuid, text), app.update_team(uuid, uuid, int, jsonb),
  app.archive_team(uuid, uuid, int), app.restore_team(uuid, uuid, int), app.delete_team(uuid, uuid, int),
  app.create_season(uuid, uuid, text, app.sport, date, date, date, uuid, boolean)
  to authenticated;
-- app.remove_division keeps its grants (create or replace keeps the ACL). Helpers and trigger functions: no grant.
```

### 6.4 "Changed by" for teams

As 004 §6.4: `updatedBy`/`changedBy` name = `app.adult` first + last name when RLS lets the caller read that adult, else `actor_display_name` of the latest `audit.entry` with that `team_id` by that adult, else `null` ("Another admin"). `archived.by` the same with the latest `team.archived` entry. `isMe` = `updated_by_adult_id = authz.current_adult_id()`.

## 7. FR-013: what later slices add

Nothing is built for them.

| Later need | Left in place now | Absent now (added by that slice) |
|---|---|---|
| Coaches on a team (006) | `app.team` has `unique (id, organization_id)`, so `app.team_staff(team_id, organization_id)` takes a composite FK `→ app.team (id, organization_id)` the way team does to division. | Any staff table or column. 006 decides delete-vs-archive for a team with staff (an `on delete restrict` FK makes `delete_team` fail; 006 maps that to a friendly refusal). |
| Rosters and players (later) | Same key. | Roster tables, any player count on a team. |
| A team's link to a league (007) | Nothing. | `app.team.league_team_id uuid null` (or similar), added by 007 as a nullable column; this slice's screens never read it. |
| Team colour, short name, logo | Nothing (spec Out of Scope). | Columns added by the slice that shows them. |

Nullable by design now: `team.archived_at`, `team.archived_by_adult_id`.

## 8. Migration order (each a separate file; 001–004's 1–29 untouched)

Prefix `20261202000030` … `20261202000034` (anything that sorts after `20261202000029` works; keep the `_NN_` counter):

30. `…_30_teams.sql`: §3.1 (division unique key), §3.2 (table, indexes).
31. `…_31_audit_005.sql`: §3.3 (`team_id`, index, replaced action check = migration 26's list + 5).
32. `…_32_rls_005.sql`: §4.
33. `…_33_invariants_005.sql`: §5 (two new trigger functions and their triggers, replaced `app.bump_version()` + `team_bump_version` trigger, `team_require_audit`).
34. `…_34_commands_teams.sql`: §6.1 helpers, the five team commands, replaced `app.remove_division`, dropped and recreated `app.create_season`, §6.3 grants.
35. `…_35_copy_teams_snapshot.sql` (added in review, 2026-12-02): `create or replace` of `app.create_season` (same signature, grants and payload) that copies all active teams in one statement, so a concurrent rename in the source can't produce a duplicate name and a 500 (security review note).

**Compat / migration concerns**
- No existing row changes. `audit.entry.team_id` is nullable without default (no rewrite). The action check is a superset (every existing row passes). The new unique key on `app.division` is over a column set that contains the primary key (can't fail).
- `app.create_season` changes signature: drop + create in one migration (one transaction); the eight-argument call form still resolves through the default. The API passes all nine arguments.
- `app.remove_division` and `app.bump_version` are replaced in place; their ACLs and the triggers that use `bump_version` are kept by `create or replace`.
- The API's `SeasonDetail` gains required members (`teamCount`, per-division `teams`/`teamCount`/`archivedTeamCount`/`can`, `limits.maxTeamsPerDivision`), `CopySource` gains `teamCount`, `OrgActivityItem` gains `team` and `copied.teamCount`. App and API ship together from the monorepo; no installed builds exist (no real users).
- Hosted: nothing to configure.

## 9. pgTAP world for 005 (extends `tests.seed_world()`; binding for the DB test lane)

`00001_helpers.sql` gains `tests.seed_teams()`, called by `tests.seed_world()` after `tests.seed_seasons()`, and as a fourth stage of `tests.seed_world_or_diag()` (`'# 005 SEED FAILED (…)'` on error, so a missing 005 migration leaves the 001 + 002 + 004 world intact; the success line becomes `'# world seeded (001 + 002 + 004 + 005)'`). Built only through `app.add_team` / `app.archive_team`, acting as the named admins with their fresh `main` sessions; ends with `tests.become_owner(); tests.mark();`. `tests.seed_seasons()` is **not** changed (004's pinned seed counts stay true for its own entries).

| Org | Season / division (004 seed) | Team (id `tests.uid('team:<org>:<season>:<name>')`) | Made by | State |
|---|---|---|---|---|
| O1 Chargers | Fall 2027 / `K–2nd` (the copy) | `K–2nd Navy` | hal | active |
| O1 Chargers | Fall 2027 / `3rd–4th` (the copy) | `3rd–4th Navy` | hal | active |
| O1 Chargers | Fall 2027 / `3rd–4th` | `3rd–4th Gold` | hal | active |
| O1 Chargers | Fall 2027 / `3rd–4th` | `3rd–4th White` | ida | **archived** by ida (version 1 → 2) |
| O2 Mustangs | Fall 2027 / `8U` | `8U Navy` (a name O1 doesn't use; cross-org cases use the ids) | dana | active |
| O3 Rams | Fall 2027 Cheer / `Mini` | `Mini Stars` | ida | active |

Fall 2026 (archived) gets no team: it is frozen, and the copy-teams path is exercised in `068` on its own org. The Fall 2027 divisions are the copies with random ids, so the seed looks them up with `tests.division_id('Chargers', 'Fall 2027', '3rd–4th')`.

Audit entries this adds (hand count, §3.4): O1 = `team.added` ×4 + `team.archived` 1 = **5**; O2 = **1**; O3 = **1**.

Lookup helpers: `tests.team_id(p_org text, p_season text, p_name text) returns uuid`, `tests.team_version(p_org text, p_season text, p_name text) returns int` (same shape as `tests.division_id`/`division_version`).

**Matrix**: `tests.matrix_tables()` gains `(26, 'app.team')`. The `ext` arrays grow from 11 to 12 cells (every `array_fill(…, array[11])` becomes `array[12]`). SELECT expectations (RLS §4 shows archived teams too):

| Persona | team |
|---|---|
| hal (O1) | 4 |
| ida (O1 + O3) | 5 |
| dana (O2; also a guardian) | 1 |
| hal_stale, hal_nocheck, jon (no factor), kim (removed), lee, mia, olga, alice, bob, gus, evan, fay, nina, alice_revoked | 0 |
| anon, service_role, sm_operator, api_service | 42501 |

INSERT/UPDATE/DELETE: 42501 for every persona (no DML grant; `api_service` included).

Cells and pinned values that change because of the new audit entries (recompute in the matrix comment block; plan "Pinned lists"):
- `audit.entry` for hal 22 → **27**; ida 27 → **33** (O1 5 + O3 1); dana 13 → **14**. Everyone else unchanged.
- `031_org_isolation.sql`: dana's Mustangs entries `'9/4'` → `'10/4'`; hal's total `'0/0/23'` → `'0/0/28'` ("the 27 of the seed plus ida's invite").
- `032_mfa_gate.sql`: control/boundary `audit_org_entries` `'22'` ×2 → `'27'`.
- `034_season_isolation.sql` ~l.150: ida's Rams season entries `'2/0'` → `'3/0'` (the `team.added` entry carries `season_id`).
- `042_audit_004.sql` ~l.77: the grouped seed query gains `and e.team_id is null` (it counts season and division entries only; expectation unchanged); ~l.88: per-org totals `'22/9/6'` → `'27/10/7'`.
