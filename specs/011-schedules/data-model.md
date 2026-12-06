# Data model: 011, schedules

Migrations 67–69. File names: `2026120X0000067_67_enums_011.sql`, `…68_68_schedule_schema.sql`, `…69_69_schedule_commands.sql`. The timestamp is the implementation date and must sort after `20261205000066`.
- Re-created functions are copied from their live bodies (`pg_get_functiondef` after a fresh reset at 66). Only what is listed changes, and each changed line is marked `-- 011`.
- New functions are `security definer` with `set search_path = ''`, and `stable` where they only read.
- New error codes `SM047`–`SM050` are listed in contracts §Errors.

Live bodies this file was written against (research F1–F16):
- `authz.my_team_ids_with` (M41);
- `app.assert_role_definitions` (M65);
- `ops.role_definition_json` (M38) and `ops.define_role` (M60);
- `app.update_team`, `archive_team`, `delete_team` (M66);
- `app.update_season` (M44);
- `app.dispatch_claim` (M44), `app.record_consent_for` (M52), `app.notice_purpose` (M57);
- `audit_entry_select` (M63) and `entry_action_check` (M65);
- `app.org_time_zone` and `app.org_today` (M29).

## 1. Migration 67: enum labels (alone: a new label can't be used in the transaction that adds it)

```sql
alter type app.permission_key add value 'schedules.read';
alter type app.permission_key add value 'schedules.manage';
alter type app.permission_key add value 'own_team_schedules.read';
alter type app.permission_key add value 'own_team_practices.manage';
alter type app.notice_kind add value 'schedule_event_added';
alter type app.notice_kind add value 'schedule_event_changed';
alter type app.notice_kind add value 'schedule_event_cancelled';
alter type app.notice_kind add value 'schedule_event_removed';
alter type app.notice_kind add value 'staff_schedule_event_added';
alter type app.notice_kind add value 'staff_schedule_event_changed';
alter type app.notice_kind add value 'staff_schedule_event_cancelled';
alter type app.notice_kind add value 'staff_schedule_event_removed';
```

No new `consent_purpose`, `role_scope` or `team_position`.

## 2. Migration 68: types, permissions, schema, policies

### 2.1 New types

```sql
create type app.team_event_kind as enum ('game', 'practice');
create type app.home_away as enum ('home', 'away');
create type app.event_cancel_reason as enum ('weather', 'lightning', 'heat', 'field_closed', 'other');
create type app.schedule_actor as enum ('org', 'coach');   -- which permission a save uses (§3.2)
```

### 2.2 Permissions

Four `app.permission` rows:

| key | description | needs_mfa | area |
|---|---|---|---|
| `schedules.read` | See every team's schedule in the org's seasons, and who added or changed each event. | true | admin |
| `schedules.manage` | Add, change, cancel and delete games and practices on any team's schedule. | true | admin |
| `own_team_schedules.read` | See the schedule of the teams I'm assigned to. | false | teams |
| `own_team_practices.manage` | Add, change, cancel and delete practices on the teams I'm assigned to. | false | teams |

### 2.3 Position permissions (new table; ADR 0017)

`app.role_position_permission`:

| Column | Type | Rule |
|---|---|---|
| `role_key` | text not null | FK `app.role (key)` on delete cascade |
| `position` | `app.team_position` not null | |
| `permission_key` | `app.permission_key` not null | FK `app.permission (key)` on delete restrict |

- Primary key `(role_key, position, permission_key)`; index `role_position_permission_by_permission (permission_key, role_key, position)`.
- Purpose: a permission held only while the adult is assigned to a team in that position. Sensitivity: none (product data).
- RLS enabled; `create policy role_position_permission_select … for select to authenticated using (true)`; `grant select … to authenticated`. No DML grant.
- Triggers, as on `role_permission` (M38): the constraint trigger `role_position_permission_assert_definitions` (after insert or update, deferrable initially deferred) calls `app.assert_role_definitions()`; the constraint trigger `role_position_permission_require_audit` calls `audit.require_entry()`.

`app.assert_role_definitions()` is re-created (M65 body) with these `SM031` blocks added, each evaluated per role:
1. A position row on a role whose `scope <> 'team'` or whose `head_label` is null.
2. A position row whose permission has `area <> 'teams'`, or is `own_teams.read`.
3. A position row whose permission `needs_mfa` while the role doesn't.
4. `schedules.manage` held without `schedules.read`.
5. `schedules.read` held without `season_setup.read`.
6. `own_team_schedules.read` held without `own_teams.read`.
7. `own_team_practices.manage` held role-wide **or in any position** without `own_team_schedules.read` held role-wide.
8. A position row for `own_team_schedules.read`: it is never granted by position (every coach on a team reads its schedule; ADR 0017 consequences). `app.notify_schedule` and `app.team_event_audience` rely on this: they read coaches through `own_team_schedules.read` held role-wide.

The existing rules already refuse a team-scoped role holding an admin-area permission, and a non-MFA role holding `schedules.*`.

### 2.4 Operator functions

- `ops.role_definition_json(p_role)` re-created (M38 body). After `'permissions'` it adds `'positionPermissions', jsonb_build_object('head', [...], 'assistant', [...])`, sorted, **only when the role has any `role_position_permission` row**. So every role without one keeps a byte-identical payload (044 and role-as-data pins).
- `ops.define_role(...)` re-created (M60 body). `v_new` gets the same conditional `positionPermissions` key, read from the current rows, so an unchanged call still writes nothing. Its signature is unchanged.
- `ops.define_role_positions(p_key text, p_head app.permission_key[], p_assistant app.permission_key[]) returns void` (new):
  - locks the role row (`SM001` if none) and `v_old := ops.role_definition_json`;
  - replaces the role's position rows with the two sets (null means empty);
  - writes one `role.changed` entry (`write_org_audit`, actor `operator`, no org) when the JSON differs, and nothing otherwise.
  - Granted to no role, like `define_role` (migrations only).

### 2.5 Role grants (end of 68; three `role.changed` entries)

Each call is built from the live row, so nothing else changes (M65's shape):

```sql
select ops.define_role(r.key, r.label, r.plural_label, r.description, r.needs_mfa, r.scope, r.invitable,
                       r.head_label, r.assistant_label, r.sort_order,
                       array(select rp.permission_key from app.role_permission rp where rp.role_key = r.key)
                         || array['schedules.read', 'schedules.manage']::app.permission_key[])
  from app.role r where r.key = 'org_admin';
select ops.define_role(r.key, r.label, r.plural_label,
                       'Sees only the teams they coach, each player''s name, grade and age, and the team''s schedule. Head coaches also set practices. Play counts come later.',   -- FR-018
                       r.needs_mfa, r.scope, r.invitable, r.head_label, r.assistant_label, r.sort_order,
                       array(select rp.permission_key from app.role_permission rp where rp.role_key = r.key)
                         || array['own_team_schedules.read']::app.permission_key[])
  from app.role r where r.key = 'coach';
select ops.define_role_positions('coach', array['own_team_practices.manage']::app.permission_key[], null);
```

All three run in one transaction, so the deferred `assert_role_definitions` sees the final state (rules 7 and 8 hold). `registrar`, `treasurer` and `league_admin` are untouched (FR-008).

### 2.6 `app.team_event` (Key Entity "Event")

| Column | Type | Rule | Purpose | Sensitivity |
|---|---|---|---|---|
| `id` | uuid pk default `gen_random_uuid()` | a single add uses the app's `addId` (research R7) | | none |
| `organization_id` | uuid not null | | policy key | none |
| `season_id` | uuid not null | | | none |
| `team_id` | uuid not null | FK `(team_id, season_id, organization_id)` → `app.team (id, season_id, organization_id)` (010's `team_id_season_org_key`) **on delete restrict** | whose event | none |
| `add_id` | uuid not null | the save that added it (replay key) | idempotent adds | none |
| `kind` | `app.team_event_kind` not null | never changes | game or practice | none |
| `event_date` | date not null | inside the season's dates | the day, org-local | none |
| `start_time` | time(0) not null | | org-local wall time | none |
| `end_time` | time(0) not null | `> start_time` (same day) | org-local wall time the event ends; "ended" | none |
| `arrive_time` | time(0) null | `<= start_time` | Arrive by: when families should arrive | none |
| `location` | text not null | trimmed, 1..120 chars | where | free text, no child data (spec Edge Cases) |
| `opponent` | text null | trimmed, 1..60; set iff `kind = 'game'` | whom a game is against | free text |
| `home_away` | `app.home_away` null | set iff `kind = 'game'` | Home or Away for a game | none |
| `notes` | text null | trimmed, 1..500 | what the org tells families about this event | free text |
| `starts_at` | timestamptz not null | trigger-derived (§2.7) | to come, ended, urgency, order | none |
| `ends_at` | timestamptz not null | trigger-derived | | none |
| `cancelled_at` | timestamptz null | | when it was cancelled (History; frozen row) | none |
| `cancelled_by_adult_id` | uuid null | FK `app.adult` | shown to admins only (History) | personal (an adult's name via join) |
| `cancel_reason` | `app.event_cancel_reason` null | | "Cancelled · Lightning" on every schedule and in the notice | none |
| `cancel_reason_text` | text null | trimmed, 1..60; set iff reason `other` | the typed reason for Other | free text |
| `last_change_at` | timestamptz null | | "Changed: was …" | none |
| `last_change_was` | jsonb null | object; keys ⊆ `date, startTime, endTime, arriveTime, location`; non-empty | the values before the last date, time or place change (research R9) | free text (location) |
| `created_by_adult_id` | uuid not null | FK `app.adult` | History | personal |
| `created_at` | timestamptz not null default now() | | | none |
| `updated_by_adult_id` | uuid not null | FK `app.adult` | History, conflicts | personal |
| `updated_at` | timestamptz not null default now() | | | none |
| `version` | int not null default 1 | `>= 1` | edit conflicts (ADR 0014) | none |

CHECKs:
- `end_time > start_time`;
- `arrive_time is null or arrive_time <= start_time`;
- `(kind = 'game') = (opponent is not null)` and `(kind = 'game') = (home_away is not null)`;
- `(cancelled_at is null) = (cancelled_by_adult_id is null)` and `(cancelled_at is null) = (cancel_reason is null)`;
- `(cancel_reason = 'other') = (cancel_reason_text is not null)` (null-safe: `coalesce(cancel_reason = 'other', false)`);
- `(last_change_at is null) = (last_change_was is null)`;
- the length and trim rules above;
- `start_time`, `end_time` and `arrive_time` whole minutes (`date_trunc('minute', x) = x`).

Indexes:
- `team_event_by_team (team_id, starts_at, id)`;
- `team_event_by_season (organization_id, season_id, starts_at, id)`;
- `team_event_by_add (add_id)`;
- `team_event_locations (organization_id, lower(location))`.

No personal data about children (Principle II). The free-text fields hold what an admin or head coach types. Their limits and purpose are in the spec's Edge Cases.

### 2.7 Triggers on `app.team_event`

| Trigger | When | Function |
|---|---|---|
| `team_event_derive` | BEFORE INSERT OR UPDATE | `app.team_event_derive()` (new): (1) on UPDATE, refuse a change to `id, organization_id, season_id, team_id, add_id, kind, created_by_adult_id, created_at` (`SM009`); refuse any change to a row whose `old.cancelled_at` is set (`SM050`) or whose `old.ends_at <= now()` (`SM049`), as backstops; (2) season and team of the row: archived → `SM026` / `SM030`; `new.event_date` outside `season.start_date .. end_date` → `SM009`, `detail = 'date:outside_season'`; (3) `new.starts_at := app.org_local_instant(org, date, start_time)`, `new.ends_at := …(end_time)`; arrive is checked too; a null result → `SM009`, `detail = '<startTime|endTime|arriveTime>:nonexistent'` |
| `team_event_bump_version` | BEFORE UPDATE | `app.bump_team_event_version()` (new, own function so the shared `app.bump_version` isn't re-created): when any of `event_date, start_time, end_time, arrive_time, location, opponent, home_away, notes, cancelled_at` changed, `version + 1` and `updated_at = now()` |
| `team_event_require_audit` | AFTER INSERT/UPDATE/DELETE, deferrable initially deferred | `audit.require_entry()` |

`app.org_local_instant(p_org uuid, p_date date, p_time time) returns timestamptz` (stable, granted to no role; research R4):
```sql
-- v: Postgres reads a gap time as standard time and a repeated time as the second reading (research F4).
-- Returns null in the spring gap, and the first (daylight) reading in the autumn repeat.
declare tz text := app.org_time_zone(p_org); l timestamp := p_date + p_time; v timestamptz := l at time zone tz;
begin
  if (v at time zone tz) <> l then return null; end if;
  if ((v - interval '1 hour') at time zone tz) = l then return v - interval '1 hour'; end if;
  return v;
end
```

### 2.8 Grants and row-level security

- RLS enabled on `app.team_event`; `grant select on app.team_event to authenticated`; no DML grant.
- `create policy team_event_select on app.team_event for select to authenticated using (organization_id in (select authz.my_org_ids_with('schedules.read')))`.
- Coaches and guardians get **no** policy branch: they read through §3.4's definer reads (feature skill 5c). No other table policy changes. In particular `team`, `team_assignment`, `season_registration` and `notice` keep their text.

### 2.9 Audit

- `alter table audit.entry add column team_event_ids uuid[];` and `create index audit_entry_by_team_events on audit.entry using gin (team_event_ids);`. The column is nullable with no default, so no rows are rewritten.
- `entry_action_check` is re-created as M65's list plus `team_event.added`, `team_event.changed`, `team_event.cancelled`, `team_event.deleted`.
- `audit_entry_select` keeps its text (research F11). Residual: an `activity.read` holder without `schedules.read` could read schedule entries; only the org admin role holds `activity.read` today, and the org activity API drops `team_event.*` for a reader without `schedules.read` (contracts). Recorded in ADR 0015's amendment.

### 2.10 Notices

```sql
alter table app.notice
  add column urgent boolean not null default false,
  add column team_event_id uuid references app.team_event (id) on delete set null;
create index notice_unread_urgent on app.notice (recipient_adult_id, created_at desc, id) where urgent and read_at is null;
```

The default is a constant, so Postgres 17 adds the column without a table rewrite. Existing rows read `false`.

Purpose and sensitivity of the new columns and keys:

| Column or key | Purpose | Sensitivity |
|---|---|---|
| `notice.urgent` | pin in Activity until opened; time-sensitive push (FR-015) | none |
| `notice.team_event_id` | open the event from the notice (null for removed) | none |
| `audit.entry.team_event_ids` | find an event's History entries (`team_event_history`) | none |
| `notice.params.childFirstNames` | the guardian's Activity subtitle ("Leo · 4:52 PM", US5-4) | personal (child first names; the guardian's own children only, §6) |

## 3. Migration 69: functions

### 3.1 Authorization helpers

| Function | Body |
|---|---|
| `authz.my_team_ids_with(p_permission)` **re-created** (M41) | same joins; `join app.role_permission rp on … = p_permission` becomes `and (exists (select 1 from app.role_permission rp where rp.role_key = m.role and rp.permission_key = p_permission) or exists (select 1 from app.role_position_permission pp where pp.role_key = m.role and pp.position = a.position and pp.permission_key = p_permission))` -- 011. Grants unchanged (`authenticated, api_service`) |
| `authz.my_child_team_ids()` (new, stable definer, granted `authenticated, api_service`) | `select distinct r.team_id from app.season_registration r where r.status = 'active' and r.team_id is not null and r.child_id in (select authz.my_active_child_ids())` |
| `authz.can_read_team_schedule(p_team uuid) returns boolean` (new, granted `authenticated`) | `exists (select 1 from app.team t where t.id = p_team and authz.has_permission(t.organization_id, 'schedules.read')) or p_team in (select authz.my_team_ids_with('own_team_schedules.read')) or p_team in (select authz.my_child_team_ids())` |
| `app.require_team_permission(p_team uuid, p_permission app.permission_key) returns app.team` (new, granted to no role) | `require_actor`; `p_team` not in `my_team_ids_with(p)` → `SM001`; `select * from app.team where id = p_team for update`; re-check after the lock (`SM001`); `SM016` if the permission needs MFA and the session isn't fresh (none of 011's do); returns the row |

### 3.2 Commands (granted to `authenticated`)

Every command takes `p_as app.schedule_actor`:
- `'org'` runs `app.require_permission(p_org, 'schedules.manage')` (org row lock, `SM001`, `SM016`), then locks the team `for update` (`where id = … and organization_id = p_org`; none → `SM023`, `detail = 'teamId'`);
- `'coach'` runs `app.require_team_permission(team, 'own_team_practices.manage')` and refuses a game (`SM001`) at once, in step 1, before the version, archived and ended checks (research R20; a stale version on a game is still `SM001`). The team's org must equal `p_org` (`SM001`).

The API passes `'org'` on admin routes and `'coach'` on Teams routes, so the same adult (Marcus) gets the org sentence from the Admin tab and the coach sentence from the Teams tab. Lock order: research R19.

**Field object** (`p_event jsonb` on add, `p_patch jsonb` on change; keys exactly as listed, else `SM009`):

| Key | Type | Rules (`SM009` detail) |
|---|---|---|
| `kind` | `"game" \| "practice"` | add only; `kind:invalid` |
| `date` | `YYYY-MM-DD` | single add and change; `date:invalid`, `date:outside_season`, `date:past` |
| `startTime`, `endTime` | `HH:MM` 24 h | `startTime:invalid`, `endTime:before_start`, `startTime:nonexistent` / `endTime:nonexistent` |
| `arriveTime` | `HH:MM` or null | `arriveTime:after_start`, `arriveTime:nonexistent` |
| `location` | string | `location:required`, `location:too_long` |
| `opponent` | string | games only (`opponent:not_allowed` on a practice); `opponent:required`, `opponent:too_long` |
| `homeAway` | `"home" \| "away"` | games only; `homeAway:required` |
| `notes` | string or null | `notes:too_long` |

**`app.add_team_events(p_org uuid, p_team uuid, p_as app.schedule_actor, p_add_id uuid, p_event jsonb, p_repeat jsonb) returns table (event_id uuid, event_date date, replayed boolean)`**
1. Gate as above. `p_add_id` null → `SM009`.
2. **Replay**: rows with `add_id = p_add_id`. Every such row in `p_org`, on `p_team` and (on the coach path) of kind practice: return them, ordered by date, with `replayed = true`, and write nothing. Any row in another org or on another team, or a game on the coach path: `SM009` (T093: a known id never returns another team's event date). An `add_id` named by a `team_event.deleted` audit entry (`audit.entry.team_event_ids`): `SM009` (T094: a deleted event cannot come back under its old id).
3. Season archived → `SM026`; team archived → `SM030`.
4. Validate `p_event`. `p_repeat` null means a single add (`date` required).
5. `p_repeat` not null:
   - it is a practice only (`kind:repeat_practice_only`), with no `date` key;
   - it has exactly `firstDate`, `untilDate` and `weekdays` (a JSON array of distinct integers 1..7, ISO day of week, at least one);
   - `firstDate < season.start_date` → `firstDate:before_season_start`;
   - `untilDate > season.end_date` → `untilDate:after_season_end`;
   - `untilDate < firstDate` → `untilDate:before_first`;
   - dates = `app.practice_dates(firstDate, untilDate, weekdays)`; none → `weekdays:no_dates`; more than 120 → `untilDate:too_many:<n>`.
6. Past: the first generated event's `ends_at <= now()` → `date:past` (single) or `firstDate:past` (repeat).
7. Insert. A single add uses `id = p_add_id`; a repeat gets generated ids, in date order. Both set `add_id = p_add_id` and `created_by_adult_id = updated_by_adult_id = actor`.
8. One audit entry `team_event.added` (§4) and one notice set (§5; never urgent).
9. Return the rows with `replayed = false`.

**`app.change_team_event(p_org uuid, p_event uuid, p_as app.schedule_actor, p_expected_version int, p_patch jsonb) returns int`**
1. The event's team, read `where id = p_event and organization_id = p_org`; none → `SM023`. Gate on that team; then lock the event `for update` (none → `SM023`). Right after the gate: `p_as = 'coach'` and a game → `SM001`.
2. `p_expected_version` null → `SM009`; `<> version` → `SM022`, `detail = p_event::text`.
3. Season archived → `SM026`; team archived → `SM030`; `ends_at <= now()` → `SM049`; `cancelled_at` set → `SM050`.
4. Validate `p_patch`: any subset of `date, startTime, endTime, arriveTime, location, opponent, homeAway, notes`, at least one. `kind` → `SM009 kind:not_changeable`. Merged values are checked as on add, and the new date must also be to come (`date:past`).
5. Changed fields = merged values `is distinct from` stored ones. None → return `version`, no write, no audit (after the version check: a stale unchanged save is still a 409).
6. `update`: when any of `date, startTime, endTime, arriveTime, location` changed, set `last_change_at = now()` and `last_change_was` = the **old** values of exactly those keys (`HH:MM` strings, `YYYY-MM-DD`, text).
7. One `team_event.changed` entry, listing every changed field with before and after.
8. When any field other than `notes` changed, one notice set: `urgent` = `old.starts_at <= now() + interval '24 hours' or new.starts_at <= now() + interval '24 hours'`. Notes only: no notice (FR-014).
9. Return the new version.

**`app.cancel_team_event(p_org uuid, p_event uuid, p_as app.schedule_actor, p_expected_version int, p_reason app.event_cancel_reason, p_reason_text text) returns int`**
- Steps 1–3 as change.
- `p_reason` null → `SM009 reason:required`. `other` needs a trimmed `p_reason_text` of 1..60 (`reasonText:required`, `reasonText:too_long`). A text with any other reason → `SM009 reasonText:not_allowed`.
- Set `cancelled_at`, `cancelled_by_adult_id`, `cancel_reason`, `cancel_reason_text`.
- One `team_event.cancelled` entry; one notice set, urgent when `starts_at <= now() + 24 h`.
- A cancelled event can't be un-cancelled: there is no command, and the trigger refuses it (US3-4).

**`app.delete_team_event(p_org uuid, p_event uuid, p_as app.schedule_actor, p_expected_version int) returns void`**
- Steps 1–3 as change, except a cancelled event **may** be deleted (FR-005).
- Write `team_event.deleted`, whose `before` holds every field, then `delete`.
- Not cancelled: one "removed" notice set (`team_event_id` null), urgent when `starts_at <= now() + 24 h`.
- Already cancelled: **no notice** (families were told when it was cancelled), so never urgent. The audit entry and activity line are still written.

**`app.practice_dates(p_first date, p_until date, p_weekdays int[]) returns setof date`** (immutable, granted to `authenticated`): `select d::date from generate_series(p_first, p_until, interval '1 day') d where extract(isodow from d)::int = any (p_weekdays) order by 1`. Both ends are included.

**`app.preview_practices(p_org uuid, p_team uuid, p_first date, p_until date, p_weekdays int[]) returns table (n int, first_date date, last_date date, issue text)`** (stable, granted to `authenticated`)
- Gate, read-only with no lock: `authz.has_permission(p_org, 'schedules.manage')` or `p_team in my_team_ids_with('own_team_practices.manage')`, and the team is in `p_org`; else `SM001`.
- `issue` is null or the first of `before_season_start`, `after_season_end`, `before_first`, `no_dates`, `too_many`, `past`, evaluated in that order with the add command's rules.
- `n`, `first_date` and `last_date` come from `app.practice_dates` even when there is an issue, so the form can say "That makes 136 practices."

### 3.3 Internal helpers (granted to no app role)

| Function | Behaviour |
|---|---|
| `app.write_schedule_audit(p_action text, p_actor uuid, p_org uuid, p_season uuid, p_division uuid, p_team uuid, p_event_ids uuid[], p_before jsonb, p_after jsonb) returns bigint` | as `write_roster_audit` (M66) with `team_event_ids = p_event_ids`, and no `child_id` |
| `app.event_fields_json(e app.team_event) returns jsonb` | `{id, kind, date, startTime, endTime, arriveTime, location, opponent, homeAway, notes, cancelled: {reason, reasonText} \| null}` (times `HH:MM`) |
| `app.notify_schedule(p_actor uuid, p_as app.schedule_actor, p_team uuid, p_event uuid, p_entry bigint, p_change text, p_urgent boolean, p_params jsonb) returns int` | `p_change` in `added, changed, cancelled, removed`. Recipients and dedup per research R12; guardian kind `schedule_event_<change>`, staff kind `staff_schedule_event_<change>`. Base params (§5) are built here: `orgName`, `teamName` live, then `actorName` and `actorRoleLabel` when `p_as = 'coach'` (the label of the role through which the actor holds the assignment on this team, from `app.role.label`). Validates the merged params against §5's whitelist (`SM009`). Inserts each notice (`kind, audience, recipient_adult_id, child_id, organization_id, team_id, team_event_id, audit_entry_id, urgent, params`) and its `push_outbox` rows (one per `push_registration` of the recipient). Returns the count |
| `app.team_event_rows(p_team_ids uuid[], p_at timestamptz default now())` | the one place derived values are computed (research R8): every event of the teams with FR-009's columns plus `ended = ends_at <= p_at`, `within_day = starts_at <= p_at + interval '24 hours' and not ended`, `changed_was = case when not ended then last_change_was end` |
| `app.notice_wordings(p_kind app.notice_kind) returns text[]` (immutable) | `case when p_kind::text like 'staff\_schedule\_%' then array['push.staff_notices.v2', 'push.staff_notices.invite.v2'] end` (research R13) |

### 3.4 Reads (granted to `authenticated`; exact columns)

Columns **E** (an event row, every reader):
- `id`, `version`, `team_id`, `kind`, `event_date`, `start_time`, `end_time`, `arrive_time`;
- `location`, `opponent`, `home_away`, `notes`;
- `cancel_reason`, `cancel_reason_text`, `changed_was`, `ended`.

**Never** returned to any reader by these reads: `created_by_adult_id`, `updated_by_adult_id`, `cancelled_by_adult_id`, `add_id`, `created_at`, `updated_at`, `cancelled_at`, `last_change_at`, `starts_at`, `ends_at` (FR-009, FR-010).

| Function | Gate (else `SM001`) | Returns |
|---|---|---|
| `app.team_schedule(p_team uuid, p_past boolean default false, p_at timestamptz default now())` | `authz.can_read_team_schedule(p_team)` | E for events not ended; with `p_past`, ended and to come in one list; ordered by `starts_at, id` (oldest first). The API splits it: `upcoming` (to come, oldest first) and `past` (ended, newest first, shown at the end: spec US5-2) |
| `app.team_schedule_counts(p_team uuid, p_at …)` | same | one row: `to_come` (not ended, not cancelled), `games_to_come` (of those, games), `cancelled_to_come`, `past` (ended, any) |
| `app.team_event_detail(p_event uuid, p_at …)` | the event exists and `can_read_team_schedule(its team)` | E + `within_day`, `team_name`, `team_archived`, `division_id`, `division_name`, `season_id`, `season_name`, `season_start`, `season_end`, `season_archived`, `org_id`, `org_name`, `my_name` and `my_role_label` (the caller's `app.display_name` and the `app.role.label` of the role through which they hold an active assignment on this team; null when they hold none). The API sends them as `EventDetail.noticeActor` on coach paths only, for the cancel sheet's preview ("Coach Luis Ortega …"); `season_start` / `season_end` → `season.startDate` / `endDate` |
| `app.team_schedule_header(p_team uuid)` | `authz.can_read_team_schedule(p_team)` | one row: `team_name`, `team_archived`, `division_id`, `division_name`, `season_id`, `season_name`, `season_start`, `season_end`, `season_archived`, `org_id`, `org_name` (guardians read no `team` rows under RLS, so every reader's header comes from here) |
| `app.team_event_last_change(p_event uuid)` | the event exists and `can_read_team_schedule(its team)`; zero rows otherwise | `changed_at` (= `updated_at`), `is_me` (`updated_by_adult_id = current_adult_id()`), `changed_by_name` (`app.display_name(updated_by)` only when `is_me` or `has_permission(org, 'schedules.read')`, else null; FR-010). Used only by the API's 409 answer (`withEventConflict`) |
| `app.team_event_audience(p_event uuid)` | `schedules.manage` in its org, or its team in `my_team_ids_with('own_team_practices.manage')` | `player_count` (active registrations on the team), `coach_count` (active assignments in a role holding `own_team_schedules.read`, excluding the caller). The cancel sheet's "the families of 5 players and 2 coaches" |
| `app.team_event_history(p_org uuid, p_event uuid)` | `has_permission(p_org, 'schedules.read')` | per audit entry with `team_event_ids @> array[p_event]`, oldest first: `at`, `on_date` (`(at at time zone app.org_time_zone(p_org))::date`, org-local; `HistoryEntry.on`), `actor_display_name`, `action`, `changes jsonb` (`[{field, from, to}]` for this event only; `[]` for added and cancelled), `reason`, `reason_text`, `is_me` (`actor_adult_id = current_adult_id()`; the API need not read `audit.entry`); only `added`, `changed` and `cancelled` entries (not `deleted`) |
| `app.season_schedule(p_org uuid, p_season uuid, p_division uuid, p_team uuid, p_past boolean, p_after_at timestamptz, p_after_team text, p_after_id uuid, p_limit int, p_at …)` | `has_permission(p_org, 'schedules.read')`; season in org | E + `team_name`, `division_id`, `division_name`, `starts_at` (as an opaque cursor key only), for the season's teams (archived included), filtered by division or team when not null. Not ended, ordered by `starts_at`, then the team name, then `id` (US2-2); with `p_past`, ended **and** to come in one list, same order (oldest first; US2-3 "adds events that have ended"). Team names sort by `lower(team_name)`, then `team_name collate "C"`; the keyset compares `p_after_team` the same way. The API returns the filter's team list in this same order (one SQL order for rows and filter; the phone doesn't re-sort). No custom collation (orchestrator, 2026-12-06). Keyset after `(p_after_at, p_after_team, p_after_id)`, `limit least(p_limit, 200)`. The counts (`season_schedule_counts`) stay to-come counts with or without `p_past` |
| `app.season_schedule_counts(p_org, p_season, p_division, p_team, p_at …)` | same | `to_come` (not cancelled), `cancelled_to_come`, `past` |
| `app.my_child_schedules(p_child uuid, p_at …)` | `p_child in my_active_child_ids()`; zero rows otherwise | per active registration of the child that has a team: `registration_id`, `team_id`, `team_name`, `next` (E as jsonb of the first not-ended event, or null), `next_open` (when `next` is cancelled: the first not-ended, not-cancelled event after it, else null), `has_past` boolean |
| `app.schedule_locations(p_org uuid, p_team uuid)` | `schedules.manage` in `p_org`, or `p_team` in `my_team_ids_with('own_team_practices.manage')` with the team in `p_org` | up to 5 `location` values: group the org's events by `lower(btrim(location))`, order by count desc, then the latest `created_at` desc, then the text; return the most recently used spelling (FR-004) |
| `app.schedule_notice_target(p_team uuid, p_event uuid)` | none (answers only for the caller) | `coach_team boolean` (team in `my_team_ids_with('own_team_schedules.read')`), `child_id uuid` (my active child with an active registration on the team, first by first name, then id; else null), `event_exists boolean` (only true when one of the first two holds) |

The admin views use these same reads, so every derived value has one source (FR-017). `schedules.read` holders also read `app.team_event` rows under RLS, which no 011 endpoint needs.

### 3.5 Re-created commands (step 5b; live bodies, only these changes)

| Function (live source) | Change |
|---|---|
| `app.update_team(uuid, uuid, int, jsonb)` (M66) | inside the division-move branch, after the `SM046` block: `select count(*) into v_events from app.team_event e where e.team_id = t.id and e.cancelled_at is null and e.ends_at > now()`; `> 0` → `SM047 team_has_events`, `detail = v_events` |
| `app.archive_team(uuid, uuid, int)` (M66) | after the `SM046` block: the same count → `SM047` |
| `app.delete_team(uuid, uuid, int)` (M66) | after the `SM046` block and before the staff check: `count(*)` of **all** the team's events → `SM047`, `detail = count` |
| `app.update_season(uuid, uuid, int, jsonb)` (M44) | after `assert_season_dates` and before the name check, when `v_start` or `v_end` differs: `select count(*) from app.team_event e where e.season_id = s.id and (e.event_date < v_start or e.event_date > v_end)`; `> 0` → `SM048 season_events_outside`, `detail = count` |
| `app.dispatch_claim(int)` (M44) | **drop and create** (the return type gains `urgent boolean`). `granted` becomes `coalesce((select c.granted and (app.notice_wordings(n.kind) is null or c.wording_version = any (app.notice_wordings(n.kind))) from app.consent_event c where … order by c.recorded_at desc, c.id desc limit 1), false)`; select `n.urgent`. Re-grant `execute` to `api_service` only, as M44 |
| `app.record_consent_for(uuid, app.consent_purpose, boolean, text)` (M52) | the `staff_notices` wording list gains `push.staff_notices.v2`, `push.staff_notices.invite.v2` |
| `app.assert_role_definitions()` (M65) | §2.3 |
| `ops.role_definition_json(text)`, `ops.define_role(...)` (M38, M60) | §2.4 |
| `authz.my_team_ids_with(app.permission_key)` (M41) | §3.1 |

Not re-created, checked for this feature:
- `app.restore_team` and `app.restore_season`: unchanged; events stay.
- `app.archive_season`: unchanged; it archives with events, which stay readable (US6-4).
- `app.remove_division`, `app.delete_season`: they refuse teams and divisions first.
- `app.create_season` (copying teams copies no events).

### 3.6 Grants

```sql
revoke all on function app.org_local_instant(uuid, date, time), app.team_event_derive(), app.bump_team_event_version(),
  app.write_schedule_audit(text, uuid, uuid, uuid, uuid, uuid, uuid[], jsonb, jsonb), app.event_fields_json(app.team_event),
  app.notify_schedule(uuid, app.schedule_actor, uuid, uuid, bigint, text, boolean, jsonb),
  app.team_event_rows(uuid[], timestamptz), app.notice_wordings(app.notice_kind),
  app.require_team_permission(uuid, app.permission_key), ops.define_role_positions(text, app.permission_key[], app.permission_key[])
  from public, anon, authenticated, service_role, api_service;
grant execute on function
  app.add_team_events(uuid, uuid, app.schedule_actor, uuid, jsonb, jsonb),
  app.change_team_event(uuid, uuid, app.schedule_actor, int, jsonb),
  app.cancel_team_event(uuid, uuid, app.schedule_actor, int, app.event_cancel_reason, text),
  app.delete_team_event(uuid, uuid, app.schedule_actor, int),
  app.practice_dates(date, date, int[]), app.preview_practices(uuid, uuid, date, date, int[]),
  app.team_schedule(uuid, boolean, timestamptz), app.team_schedule_counts(uuid, timestamptz),
  app.team_event_detail(uuid, timestamptz), app.team_event_audience(uuid), app.team_event_history(uuid, uuid),
  app.team_schedule_header(uuid), app.team_event_last_change(uuid),
  app.season_schedule(uuid, uuid, uuid, uuid, boolean, timestamptz, text, uuid, int, timestamptz),
  app.season_schedule_counts(uuid, uuid, uuid, uuid, timestamptz),
  app.my_child_schedules(uuid, timestamptz), app.schedule_locations(uuid, uuid), app.schedule_notice_target(uuid, uuid),
  authz.can_read_team_schedule(uuid)
  to authenticated;
grant execute on function authz.my_child_team_ids() to authenticated, api_service;
```

Every function the API calls in 011 is in that grant (feature skill stage 2 step 5), plus the existing `authz.has_permission`, `authz.my_team_ids_with` and `app.org_today`. `dispatch_claim` stays `api_service` only.

## 4. Audit and activity

| Action | Entry columns | Before | After | Org activity (`orgActivitySentence`) |
|---|---|---|---|---|
| `team_event.added` | `organization_ids [org]`, `season_id`, `division_id`, `team_id`, `team_event_ids` = all added | null | `{as, kind, count, events: [{id, date}], startTime, endTime, arriveTime, location, opponent, homeAway, notes, repeat: {firstDate, untilDate, weekdays} \| null, teamName, seasonName, orgName}` | count 1: `<actor> added a game to <team>'s schedule` / `a practice`; count > 1: `<actor> added <n> practices to <team>'s schedule` |
| `team_event.changed` | same, `team_event_ids [event]` | the changed fields' old values + `{id, kind, date}` | the changed fields' new values + `{id, kind, date, changedFields, teamName, seasonName, orgName, as}` | `<actor> changed <team>'s <game\|practice> on <Sat, Sep 11>` (the date before) |
| `team_event.cancelled` | same | `{id, kind, date, startTime, cancelled: null}` | `{id, kind, date, startTime, reason, reasonText, teamName, seasonName, orgName, as}` | `<actor> cancelled <team>'s practice on <Thu, Sep 9>: <reason>` |
| `team_event.deleted` | same | `event_fields_json` (every field) | `{teamName, seasonName, orgName, as}` | `<actor> deleted <team>'s practice on <Tue, Sep 14>` |

- `<actor>` is "You" when `isMe`, else the entry's `actor_display_name` (009 style).
- `as` (`org` or `coach`) is kept for the record.
- A notes-only change writes its entry and line (FR-013), but no notice.
- Names come from the payload snapshot, never from tables at read time.

Who reads the entries:
- `audit_entry_select` (unchanged): `activity.read` holders of the org.
- The org activity API drops `team_event.*` for a reader without `schedules.read` (contracts).
- `app.team_event_history` gives `schedules.read` holders an event's History.
- Coaches and guardians read none (FR-009, FR-010).

## 5. Notices

| Kind (guardian / staff) | When | Params beyond the base |
|---|---|---|
| `schedule_event_added` / `staff_schedule_event_added` | every add | `eventKind`, `eventCount`; when `eventCount = 1` also `eventDate`, `startTime`, `opponent` (games) |
| `schedule_event_changed` / `staff_…_changed` | a change to anything but notes | `eventKind`, `eventDate` (before), `changes: {fields: [...], was: {...}, now: {...}}` (keys `date, startTime, endTime, arriveTime, location, opponent, homeAway`; values as strings) |
| `schedule_event_cancelled` / `staff_…_cancelled` | cancel | `eventKind`, `eventDate`, `startTime`, `cancelReason`, `cancelReasonText` (only for `other`) |
| `schedule_event_removed` / `staff_…_removed` | delete of an event that isn't cancelled (an already-cancelled one sends none) | `eventKind`, `eventDate`, `startTime` |

- **Base params**: `orgName`, `teamName`; `actorName` and `actorRoleLabel` only when `p_as = 'coach'`. Guardian notices also carry `childFirstNames: string[]`.
- **Whitelist** in `notify_schedule`: exactly these keys. Strings are JSON strings, `eventCount` is an integer ≥ 1, `childFirstNames` is a non-empty array of strings, and `changes` is an object with those three keys.
- Contact and birth-date keys are refused by the existing CHECK.
- **Columns**:
  - guardian: `audience 'guardian'`, `child_id` (first child), `organization_id` null;
  - staff: `audience 'subject'`, `organization_id` = org, `child_id` null;
  - both: `team_id`, `team_event_id` (null for removed), `audit_entry_id`, `urgent`.
- **Purpose**: `notice_purpose` sends `schedule_event_*` to `guardian_notices` (its else) and `staff_schedule_event_*` to `staff_notices` (its prefix). It is unchanged and pinned by `092`.
- **Push**: guardian kinds get `PUSH_BODY`. Staff kinds get the four new `STAFF_PUSH_BODIES`, sent only under a v2 wording (§3.5 `dispatch_claim`). Urgent notices get `interruptionLevel: "time-sensitive"`.

## 6. Personal data (Principle II): who reads what

| Data | Stored | Org admin (`schedules.read`) | Coach of the team | Guardian of a child on the team | Anyone else |
|---|---|---|---|---|---|
| Event fields (FR-001), cancel reason, Changed mark | `team_event` | yes (all teams) | own teams, through `team_schedule` / `team_event_detail` | the child's current team, same reads | nothing |
| Who added, changed or cancelled it (History) | `team_event` adult ids, `audit.entry` | yes (`team_event_history`) | **never** (a coach's 409 has no name unless it was them) | **never** | nothing |
| Actor name in notices and activity lines | notice params, audit | activity lines | own notices (when a head coach acted) | own notices (when a head coach acted) | nothing |
| Child first names | notice params (`childFirstNames`) | no | no | own notices only | nothing |
| Location suggestions | computed | yes | head coach of a team in the org (practices) | no | nothing |

Logs: no new log fields; the request logger logs route patterns only.

## 7. Live functions that branch on what 011 adds (feature skill step 5b)

Read from the live bodies (the latest migration defining each), matching `permission`, `role_permission`, `kind`, `purpose`, `position`, `action`.

**Must change** (§2–§3.5):
- `authz.my_team_ids_with` (it ignores position);
- `app.assert_role_definitions`;
- `ops.role_definition_json` and `ops.define_role` (otherwise their compare JSON would differ and write spurious `role.changed` entries);
- `app.dispatch_claim` (wording version, urgent);
- `app.record_consent_for` (v2 wordings);
- `app.update_team`, `archive_team`, `delete_team`, `update_season`;
- `entry_action_check`.

**Outside the DB, must change** (contracts):
- `PERMISSION_KEYS`, `NOTICE_KINDS`, `NoticeParams`, `NoticeTarget`, `NoticeItem`, `NoticesResponse`, `ORG_AUDIT_ACTIONS`, `OrgActivityItem`;
- `STAFF_PUSH_BODIES` (`pushBodyFor`'s `in` test: a staff schedule kind left out would get the guardian body);
- `PushMessage`;
- the staff wording versions and `RecordConsentRequest`;
- `SM_CODES`, `SM_MAPPING`, `API_ERROR_CODES`, `HTTP_STATUS_BY_ERROR_CODE`, `ApiErrorSchema`, `ERROR_MESSAGES`, `MappedError` and `mapDbError`;
- API `notices.ts` `toItem`: `STAFF_KINDS` is an explicit set; a schedule staff notice has `organization_id`, so without a branch **before** the admin-org case a coach who is an admin would open the org page (research F9, R17);
- API `admin.ts`: `KNOWN_ACTIONS` (from `ORG_AUDIT_ACTIONS`), a `schedule` part, and dropping `team_event.*` without `schedules.read`. `startsWith("team.")` and `startsWith("season.")` don't match `team_event.`, which is correct as is;
- the dispatcher's claim row type;
- mobile `noticeSentence` (an exhaustive switch: compile error until the eight cases land);
- `@sm/domain` `orgActivitySentence` (its `default` prints "made a change").

**Correct untouched, pinned by tests:**
- `app.notice_purpose` (M57): the eight kinds fall to the wanted purposes (`092`).
- `authz.my_org_ids_with`, `my_org_ids_holding`, `has_permission`, `holds_permission`, `require_permission`: they read `role_permission` only, so a position permission grants nothing org-wide (`094`: a head coach gets `false` from `has_permission(org, 'own_team_practices.manage')` and `SM001` from every `'org'` command).
- `authz.my_admin_area_org_ids(_mfa)`: `schedules.*` are admin area, held only by the org admin role, which already reaches the Admin tab. The registrar's and treasurer's Admin area is unchanged.
- `authz.my_league_*`, `app.default_league_invite_role`: league area; untouched.
- `app.role_is_admin`, `app.role_holds_permission` (role-wide by design: their callers ask about `staff.manage`, `admin_mfa.manage` and `own_teams.read`, none of which can be held by position, by rule 2).
- `app.my_coached_teams`, `app.my_team_people`, `app.my_team_roster`, `app.my_child_registrations`: they use `own_teams.read` / `own_team_rosters.read`; unchanged.
- `app.notify`, `notify_guardians`, `notify_staff`, `notify_admin`: not used by 011 and unchanged.
- API `staff.ts` roles list: `RoleDefinition.permissions` keeps listing role-wide permissions; no screen reads position permissions (contracts).
- `apps/mobile/test/no-role-keys.test.ts`, `scripts/checks/no-role-literals.sh`: the role key `coach` appears only in migration 68.

## 8. pgTAP

The tester writes new files and helper additions into `supabase/tests/pending-011/`; the DB lane moves them into `supabase/tests/database/` with the migrations.

| File | Content |
|---|---|
| `00001_helpers.sql` (changed) | `tests.matrix_tables()` + `(37, 'app.team_event')`, `(38, 'app.role_position_permission')`. Matrix rows: `team_event` 0 for every persona with a session (no events in `seed_world`), `42501` for anon, service_role, sm_operator, api_service; `role_position_permission` 1 for every persona with a session, `42501` for the four roles; writes `42501` everywhere. `permission \| role_permission` move from `14 \| 17` to `18 \| 20`. New `tests.seed_schedules()`, `seed_schedules_or_diag()`, `seed_all_011()`, `tests.event_id(team text, n int)`, `tests.event_version(uuid)`, `tests.past_event(...)` (inserts an ended event as the owner with its audit entry, for the ended rules) |
| `010_catalog_guards.sql` | enum labels (+4 permission, +8 notice kinds), the four new types; `team_event` and `role_position_permission` RLS and grants; audit action list (+4); new functions granted to `authenticated` and internal ones not; `dispatch_claim` signature and grant; policy texts of `team`, `team_assignment`, `season_registration`, `notice`, `audit.entry` unchanged |
| `024_role_invariants.sql` | the eight new `assert_role_definitions` refusals (§2.3, incl. rule 8: `own_team_schedules.read` never by position); grants: org admin holds `schedules.read/manage`, coach holds `own_team_schedules.read` with head-position `own_team_practices.manage`, registrar/treasurer/league admin hold none; coach description (FR-018) at line 83's pin |
| `030_isolation_matrix.sql` | 3744 → **3952** cells (26 × 38 × 4). The `team_event` cell is 0 by construction in `seed_world`; the non-vacuous proof is `090` (the persona × `team_event` × 4-ops loop on `seed_schedules`, non-zero expected counts) |
| `032_mfa_gate.sql` | `schedules.*` need MFA (hal without a fresh check: `SM016` from `'org'` commands; `team_schedule` for hal returns `SM001` unless he coaches); `own_team_*` don't |
| `037_permission_gate.sql` | policy count + 2; role-key scan covers the new policies and functions |
| `039_role_as_data.sql` | a test role with `season_setup.read` + `schedules.read` reads schedules with no code change; giving `own_team_practices.manage` to the **assistant** position of the coach role by `ops.define_role_positions` lets kendra add a practice with no code or policy change, and taking it from head stops luis (FR-008) |
| `044_audit_006.sql` | `role.changed` payloads of roles without position permissions unchanged; the coach's entry carries `positionPermissions` |
| `053_commands_push.sql`, `060_consent.sql`, `061_admin_consent.sql`, `071_staff_notices.sql`, `072_office_access.sql` | `dispatch_claim`'s new column; 006's staff kinds still send under v1 |
| `064_commands_seasons.sql` | `update_season` → `SM048` with count; a change that keeps every event inside saves |
| `067_commands_teams.sql` | move and archive → `SM047` (count of non-cancelled to come), players first (`SM046`); delete → `SM047` (all events) before `SM032`; a team whose events are all cancelled (or past, for archive) archives |
| `089_schedule_invariants.sql` (new) | CHECKs; trigger: immutable columns, in-season, archived, frozen cancelled and ended rows; `org_local_instant` at 2027-03-14 02:30 (null), 2027-11-07 01:30 (the CDT reading, `-05:00`), 18:00 on Nov 4 and Nov 11 (both 18:00 local, SC-007); version bumps per column |
| `090_schedule_isolation.sql` (new) | `seed_schedules` personas × `team_event` × 4 ops (non-zero expected counts) and × every read in §3.4; SC-005's named checks (below) |
| `091_commands_schedule.sql` (new) | each command's checks in research R20's order; replay; repeat (20 dates for SC-004's pattern relative to the seed, 120 cap, 121 refused with the count); past adds refused; coach on a game, assistant, other team: `SM001`; coach, stale version, on a game → `SM001`; version first; unchanged save writes nothing |
| `092_schedule_audit_notices.sql` (new) | one entry per save with §4's columns; `team_event_ids`; notices: one per person, actor excluded, two children → one notice with both names, guardian-and-coach → only the guardian notice, team with no players / no coach; notes-only → 0; urgent before/after 24 h on change, cancel, delete, never on add; deleting an already-cancelled event → 1 entry, 0 notices; `notice_purpose` of all eight; `dispatch_claim`: a coach on v1 → `skipped_no_consent` for schedule kinds and sent for `staff_assigned`, on v2 → sent; `urgent` column returned |
| `093_schedule_reads.sql` (new) | result types pinned (E has no adult ids or timestamps); counts (`to_come`, `games_to_come`, `cancelled_to_come`); Next box with a cancelled first event; `changed_was` hidden once ended; location suggestions top 5 by count, org-scoped; history oldest first, only this event's changes, `on_date` org-local; season schedule order (`lower(team_name)`, then the raw name) and keyset paging; `p_past` returns ended and to come, oldest first |
| `094_position_permissions.sql` (new) | `my_team_ids_with` with head vs assistant; position change (`set_staff_position`) moves the permission at once; ended assignment, archived team or season → none; `has_permission`/`holds_permission`/`my_org_ids_with` never return a position permission's org |

### The 011 world: `tests.seed_schedules()` (on top of `seed_rosters()`, built only through the public commands, dates relative to Reg Fall's start)

- hal (Chargers, `'org'`): Reg Fall `3rd–4th Navy` gets 1 game (week 1 Saturday, vs "Helotes Hawks", home, "Champion HS Stadium") and practices Tue/Thu weeks 1–2 (4 practices, "Boerne City Park, Field 3"); `3rd–4th Gold` gets 1 game (away, "Tivy HS, Field 2"), then changes its start from 10:00 to 11:00 (Changed mark).
- luis (`'coach'`, head of Navy): cancels Navy's first Thursday practice (lightning).
- pia (Wimberley): one practice on `3rd–4th Wim`. dana (Mustangs): one practice on `8U Reg`.
- Nothing is ended or within 24 hours (Reg Fall starts at today + 60). Files that need those cases create them inside their own transaction (`tests.past_event`, or a season starting today).

| Spec persona | Test persona |
|---|---|
| Admins Dana Whitfield, Marcus Reyes | `hal`, `ida` (Chargers) |
| Head coach Luis Ortega / assistant Kendra Price (Navy) | `luis` / `kendra` |
| Head coach of another team, same org (Ray Dawson, Gold) | `ray` |
| Admin who also coaches | `ida` (Chargers admin; assistant on Gold) |
| Guardians Priya and Sam Ortega | `alice`, `bob` (C1 on Navy and on `3rd–4th Wim`) |
| A guardian of another child | `dana` (C3, on Mustangs' `8U Reg`) |
| Admins of other orgs | `dana` (Mustangs), `pia` (Wimberley, standalone) |
| Registrar, treasurer, league admin | `priya`, `tom`, `carla` |
| Ended assignment or membership | `rex`, `cody`; removed guardian `gus`; nobody `olga` |

Named checks in `090` (SC-005):
- hal and ida read every Chargers event and no other org's;
- luis and kendra read Navy's and get `SM001` for Gold, White, Wimberley's and Mustangs' teams; ray reads Gold only; ida as a coach reads Gold through the coach path;
- alice and bob read Navy (Chargers) and `3rd–4th Wim` (Wimberley); dana as a guardian reads `8U Reg` only; gus and olga get `SM001` everywhere;
- priya, tom, carla, rex, cody get `SM001` from every read and 0 `team_event` rows;
- 0 writes accepted from kendra, ray on Navy, luis on a game, luis on Gold;
- 0 History rows for any coach or guardian (`team_event_history` → `SM001`);
- no column of E holds an adult id or an audit timestamp (pinned result type).
