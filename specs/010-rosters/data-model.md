# Data model: 010, rosters

Migrations 64–66 (file names `2026120X0000064_64_enums_010.sql`, `…65_65_roster_schema.sql`, `…66_66_roster_commands.sql`; the timestamp is the implementation date, and must sort after `20261205000063`). Re-created functions are copied from their live bodies (`pg_get_functiondef` after a fresh reset at 63), changing only what is listed, each changed line marked `-- 010`. All new functions are `security definer`, `set search_path = ''`; `stable` where they only read. New error code `SM046` (contracts §Errors).

Live bodies this file was written against (research F1–F14): `app.season_registration` and its triggers (M62), `app.register_child`, `withdraw_registration`, `place_registration`, `remove_registration`, `my_child_registrations`, `notify`, `archive_season`, `remove_division`, `delete_season` (M63), `app.update_team`, `archive_team`, `restore_team` (M44), `app.delete_team`, `app.my_team_people` (M45/M47), `app.my_coached_teams` (M57), `authz.my_team_ids_with` (M41), `app.notice_purpose` (M57), `app.assert_role_definitions` (M62), `audit_entry_select` (M63).

## 1. Migration 64: enum labels (alone: a new label can't be used in the transaction that adds it)

```sql
alter type app.permission_key add value 'rosters.manage';
alter type app.permission_key add value 'own_team_rosters.read';
alter type app.notice_kind add value 'registration_team_put_on';
alter type app.notice_kind add value 'registration_team_moved';
alter type app.notice_kind add value 'registration_team_taken_off';
```

No new `app.consent_purpose`: the three kinds fall to `guardian_notices` through `app.notice_purpose`'s `else` (§7). No new `role_scope`.

## 2. Migration 65: types, permissions, schema, policies

### 2.1 New type

```sql
create type app.team_spot_end_reason as enum ('taken_off', 'moved', 'registration_ended', 'division_changed');
```

### 2.2 Permissions and roles

Insert two `app.permission` rows:

| key | description | needs_mfa | area |
|---|---|---|---|
| `rosters.manage` | Put registered children on teams, move them between teams and take them off. | true | admin |
| `own_team_rosters.read` | See the roster of the teams I'm assigned to: each player's name, grade and age. | false | teams |

Admin reads of rosters use the existing `registrations.read` (research R2): an admin roster is 009's registration data plus the team, and the team already sits on the registration row that `registrations.read` reads.

`app.assert_role_definitions()` re-created (body from M62) with one more `SM031` block, evaluated per role:
- holds `rosters.manage` but not `registrations.read`;
- holds `own_team_rosters.read` but not `own_teams.read` (the roster sits on the coach team page, which `own_teams.read` opens).

(The existing rules already refuse a team-scoped role holding `rosters.manage`, admin area, and a non-MFA role holding it.)

At the end of 65, two calls (two `role.changed` entries, operator actor, no org), each built from the live row so nothing else changes, the same shape as M62:

```sql
select ops.define_role(r.key, r.label, r.plural_label, r.description, r.needs_mfa, r.scope, r.invitable,
                       r.head_label, r.assistant_label, r.sort_order,
                       array(select rp.permission_key from app.role_permission rp where rp.role_key = r.key)
                         || array['rosters.manage']::app.permission_key[])
  from app.role r where r.key = 'org_admin';
select ops.define_role(r.key, r.label, r.plural_label, r.description, r.needs_mfa, r.scope, r.invitable,
                       r.head_label, r.assistant_label, r.sort_order,
                       array(select rp.permission_key from app.role_permission rp where rp.role_key = r.key)
                         || array['own_team_rosters.read']::app.permission_key[])
  from app.role r where r.key = 'coach';
```

`registrar`, `treasurer`, `league_admin` are untouched (FR-010).

### 2.3 New unique keys (targets of composite FKs; each includes the primary key, so it can't fail on existing rows)

```sql
alter table app.team add constraint team_id_division_org_key unique (id, division_id, organization_id);
alter table app.team add constraint team_id_season_org_key unique (id, season_id, organization_id);
alter table app.season_registration add constraint season_registration_id_season_org_key unique (id, season_id, organization_id);
```

`team_id_division_org_key` makes `team.division_id` part of a referenced key: a team move takes a `FOR UPDATE` row lock. All team and roster commands already serialise on the org row (`require_permission`), so this adds no wait in practice.

### 2.4 `app.season_registration` gains the current team

| Column | Type | Rule | Purpose | Sensitivity |
|---|---|---|---|---|
| `team_id` | uuid null | FK `(team_id, division_id, organization_id)` → `app.team (id, division_id, organization_id)` (NO ACTION on update and delete) | the team the child is on now; null = no team | none (links a registration to a team) |

Constraints added:
- `season_registration_team_needs_division check (team_id is null or division_id is not null)` (FR-002: a registration with no division is on no team; without this the composite FK, MATCH SIMPLE, would not be checked when `division_id` is null).
- `season_registration_team_only_active check (status = 'active' or team_id is null)` (FR-006).

What the FK enforces by itself, whatever path writes:
- the team is in the registration's **current** division, same org (FR-002);
- moving the registration to another division without clearing `team_id` in the same `UPDATE` fails (FR-007);
- moving a team with players to another division fails (FR-008's backstop: `update_team` refuses first with `SM046`, so the app never sees the raw `23503`);
- deleting a team with players fails (backstop for `delete_team`'s `SM046`).

Not enforced by the FK: the team being active and the season not archived (checked by the commands, FR-002/FR-009), and "no players" for archiving (checked by `archive_team`).

Index: `season_registration_by_team (team_id) where team_id is not null` (rosters, counts, the FK's checks on team update/delete).

Adding a nullable column with no default does not rewrite the table; existing rows have `team_id` null and pass both CHECKs.

### 2.5 `app.team_spot` (history of team places; the Key Entity "Team spot")

| Column | Type | Rule | Purpose | Sensitivity |
|---|---|---|---|---|
| `id` | uuid pk default `gen_random_uuid()` | | | none |
| `organization_id` | uuid not null | | policy key | none |
| `season_id` | uuid not null | | | none |
| `registration_id` | uuid not null | FK `(registration_id, season_id, organization_id)` → `app.season_registration (id, season_id, organization_id)` on delete restrict | whose spot | none (links to a registration) |
| `team_id` | uuid null | FK `(team_id, season_id, organization_id)` → `app.team (id, season_id, organization_id)` **on delete set null (team_id)** | which team; null only on an ended spot whose team was deleted later | none |
| `started_at` | timestamptz not null default `now()` | | when the child was put on | none |
| `started_by_adult_id` | uuid not null | FK `app.adult` | who put the child on | personal (name, via audit) |
| `ended_at` | timestamptz null | | when the spot ended | none |
| `ended_by_adult_id` | uuid null | FK `app.adult` | who ended it (the admin, or the guardian who withdrew) | personal |
| `end_reason` | `app.team_spot_end_reason` null | | why: taken off, moved to another team, the registration ended, the division changed | none |

CHECKs: `(ended_at is null) = (ended_by_adult_id is null)`, `(ended_at is null) = (end_reason is null)`, `ended_at is not null or team_id is not null` (a current spot always has its team).

Indexes:
- `team_spot_one_current` unique `(registration_id) where ended_at is null` (FR-001: at most one current spot);
- `team_spot_current_by_team (team_id) where ended_at is null`;
- `team_spot_by_registration (registration_id, started_at)`;
- `team_spot_by_org (organization_id)`;
- `team_spot_by_team (team_id)` (the set-null action on team delete).

Names, grade and age are never copied here (spec Key Entities).

**Single source of truth.** `season_registration.team_id` is the current team; `team_spot` is written only by the trigger in §2.6 from changes to that column, so the two can't disagree. Commands never write `team_spot` directly.

A team deleted later (only possible with no players, FR-008) keeps its ended spots with `team_id` null; the audit entries keep the team's name (Principle IV). This keeps "ended spots stay as history" (spec Key Entities) and 005's delete (US5-4) both true (research R4).

### 2.6 Triggers

| Trigger | Table | When | Function |
|---|---|---|---|
| `season_registration_sync_team_spot` | `season_registration` | AFTER UPDATE, for each row | `app.sync_team_spot()` (new). When `old.team_id is distinct from new.team_id`: (1) if `old.team_id` not null, end the current spot: `ended_at = now()`, `ended_by_adult_id = new.updated_by_adult_id`, `end_reason` = `registration_ended` when `new.status <> 'active'`, else `division_changed` when `new.division_id is distinct from old.division_id`, else `moved` when `new.team_id` not null, else `taken_off`; (2) if `new.team_id` not null, insert a spot (`organization_id`, `season_id`, `registration_id`, `team_id`, `started_by_adult_id = new.updated_by_adult_id`). Registrations are always inserted with `team_id` null (`register_child` doesn't set it; FR US5-6), so no INSERT trigger |
| `team_spot_enforce_transition` | `team_spot` | BEFORE UPDATE | `app.enforce_team_spot_transition()` (new). Allowed: a current spot ending (`ended_at`, `ended_by_adult_id`, `end_reason` set together, nothing else changes); an ended spot's `team_id` going to null with nothing else changing (the FK's set-null action). Anything else → `SM009` |
| `team_spot_require_audit` | `team_spot` | AFTER INSERT/UPDATE/DELETE, deferrable initially deferred | `audit.require_entry()` |
| `season_registration_bump_version` (existing) | `season_registration` | BEFORE UPDATE | `app.bump_version()` re-created: the `season_registration` branch tracks `(division_id, status, team_id)` (research R5) |

`app.enforce_registration_transition()` is unchanged: `team_id` isn't an identity column, and an ended row already can't change (its `team_id` is null by CHECK).

### 2.7 Grants and row-level security

- RLS enabled on `app.team_spot`. No INSERT/UPDATE/DELETE grant to any app role.
- `grant select on app.team_spot to authenticated`.

| Policy | Table | `using` |
|---|---|---|
| `team_spot_select` (new) | `app.team_spot` | `organization_id in (select authz.my_org_ids_with('registrations.read'))` |

No other policy changes. `season_registration_select` keeps its text: its two readers (`registrations.read` holders, the child's active guardians) may both know the child's team (FR-010, FR-013). Coaches read nothing of `season_registration`, `child`, `child_sensitive`, `team_spot` or `adult` directly; they get §3.4's read only (feature skill 5c). `audit_entry_select` keeps its text: the three new actions start with `registration`, so the org branch already requires `registrations.read` (§4; pinned by a test).

### 2.8 Audit action list

`entry_action_check` re-created as M62's list plus `registration.team_put_on`, `registration.team_moved`, `registration.team_taken_off` (a superset: every row passes).

### 2.9 Age, one implementation (research R7)

```sql
create function app.age_on(p_dob date, p_on date) returns int
language sql immutable parallel safe set search_path = '' as $$
  select greatest(0, extract(year from pg_catalog.age(p_on, p_dob))::int)
$$;
grant execute on function app.age_on(date, date) to authenticated;
```

Whole years on `p_on`; a Feb 29 birthday counts on Mar 1 in other years (Postgres `age()`: on Feb 28, 2027 a child born Feb 29, 2016 is 10 years 11 months 30 days). This is the same rule as `@sm/domain` `ageOn`, which 010 deletes after moving its three API call sites to SQL (contracts §"Age"). Its unit cases move to pgTAP `088`.

## 3. Migration 66: functions

### 3.1 Internal helpers (granted to no app role)

| Function | Behaviour |
|---|---|
| `app.write_roster_audit(p_action text, p_actor uuid, p_org uuid, p_season uuid, p_division uuid, p_team uuid, p_child uuid, p_before jsonb, p_after jsonb) returns bigint` | as `app.write_registration_audit` (M63:35) plus `team_id = p_team`: `actor_kind 'adult'`, `actor_display_name = app.display_name(actor)`, `organization_ids = array[p_org]`, `season_id`, `division_id`, `team_id`, `child_id`, `request_id` |
| `app.apply_team_change(p_actor uuid, p_registration uuid, p_team uuid) returns table (version int, change text)` | Caller holds the registration row lock and has checked every rule. Reads the registration, its season, org, child, old team (name) and new team (name). `update app.season_registration set team_id = p_team, updated_by_adult_id = p_actor where id = p_registration returning version` (the sync trigger writes the spot; `bump_version` bumps). `change` = `added` (old null), `moved` (both set), `taken_off` (new null). One audit entry and one notice set per change (§4, §5). Returns the new version and the change |

### 3.2 Admin commands (granted to `authenticated`)

Lock order, everywhere (extends 009's research R9): org row (`require_permission`) → season (`for share`) → team (`for share`) → registrations (`for update`, ascending id) → team spots (trigger) → division. Guardian withdraw takes only its registration row, then its spot (trigger), so no cycle.

**`app.set_registration_team(p_org uuid, p_registration uuid, p_expected_version int, p_team uuid) returns int`** (p_team null = take off; used by the Team card, the Assign sheet and Remove on the team page)

1. `perform app.require_permission(p_org, 'rosters.manage')` (`SM001` / org lock / `SM016`); `v_actor := authz.current_adult_id()`.
2. Season id of the registration `where id = p_registration and organization_id = p_org`; none → `SM023`. Lock the season `for share`; lock the registration `for update` (none → `SM023`).
3. `p_expected_version` null → `SM009`.
4. `p_expected_version <> r.version` → `SM022`, `detail = p_registration::text` (version **first**, as 009's `place_registration`; research R6).
5. `r.status <> 'active'` → `SM023`. Season archived → `SM026`.
6. **Unchanged**: `r.team_id is not distinct from p_team` → return `r.version`, no write, no audit (after the version and archived checks, so a stale save that happens to match is still a 409, and nothing is accepted in an archived season).
7. `p_team` not null:
   - `r.division_id` null → `SM009`, `detail = 'needsDivision'`;
   - `select … from app.team where id = p_team and organization_id = p_org for share`; none, or `season_id <> r.season_id`, or `division_id <> r.division_id` → `SM023`, `detail = 'teamId'`;
   - team archived → `SM030`.
8. `app.apply_team_change(v_actor, r.id, p_team)`; return its version.

**`app.add_registrations_to_team(p_org uuid, p_team uuid, p_items jsonb) returns table (registration_id uuid, version int, change text)`** (Add players; all or nothing, FR-003)

1. `require_permission(p_org, 'rosters.manage')`; `v_actor`.
2. `p_items` must be a JSON array of 1–500 objects with exactly the keys `registrationId` (uuid string) and `expectedVersion` (integer ≥ 1), ids distinct; else `SM009`.
3. Team `where id = p_team and organization_id = p_org`; none → `SM023`, `detail = 'teamId'`. Season of the team `for share`; archived → `SM026`. Lock the team `for share`; archived → `SM030`.
4. Lock every listed registration: `select … from app.season_registration where id = any(v_ids) and organization_id = p_org order by id for update`. Fewer rows than ids → `SM023` (a registration of another org looks like a missing one).
5. For each, in id order:
   - `expectedVersion <> version` → `SM022`, `detail = <registration id>` (version first: any stale row saves nothing, US1-6);
   - `status <> 'active'` → `SM023`;
   - `team_id = p_team` → row `(id, version, 'unchanged')`, no write (only reachable with a current version, i.e. the row was already on this team when the picker loaded it; the app never offers such a row);
   - `division_id is null` → `SM009`, `detail = 'needsDivision'` (as `set_registration_team`; ruling 2026-12-05);
   - `division_id is distinct from team.division_id` → `SM023`, `detail = 'teamId'` (the app only offers the team's division);
   - else `app.apply_team_change(v_actor, id, p_team)` → row `(id, version, 'added' | 'moved')`.
6. Any exception aborts the call, and with it the API's transaction: nothing is saved.

### 3.3 Re-created commands (step 5b; bodies copied from live, only these changes)

| Function (live source) | Change |
|---|---|
| `app.withdraw_registration(uuid)` (M63) | the `UPDATE` also sets `team_id = null`. Before it, read the team's name when `r.team_id` is not null; the `registration.withdrawn` entry's **before** payload gains `teamId`, `teamName` **only when the child was on a team** (so 009's payloads are byte-identical otherwise). The trigger ends the spot (`registration_ended`, ended by the guardian). Notice unchanged (FR-017) |
| `app.remove_registration(uuid, uuid, int)` (M63) | the same, for `registration.removed` |
| `app.place_registration(uuid, uuid, int, uuid)` (M63) | on a move (`r.division_id` not null and differs) the `UPDATE` also sets `team_id = null`; the `registration.moved` entry's before payload gains `teamId`, `teamName` only when the child was on a team; the `registration_moved` notice's params gain `fromTeamName` only then (FR-007's appended sentence). The trigger ends the spot (`division_changed`). Placing from null: no change (no team possible) |
| `app.update_team(uuid, uuid, int, jsonb)` (M44) | after the division target is validated and before the name check: when `v_div is distinct from t.division_id` and the team has players (`count(*) from app.season_registration where team_id = t.id`) → `SM046 team_has_players`, `detail = count` |
| `app.archive_team(uuid, uuid, int)` (M44) | after the archived checks: players > 0 → `SM046`, `detail = count` |
| `app.delete_team(uuid, uuid, int)` (M45) | after the archived checks and **before** the staff check: players > 0 → `SM046`, `detail = count`. Ended spots are not deleted (FK sets their `team_id` null; §2.5) |
| `app.notify(...)` (M63) | whitelist + `teamName`, `fromTeamName`; both must be JSON strings (`SM009` otherwise), as `orgName`/`seasonName`/`divisionName` |
| `app.bump_version()` (M62) | §2.6 |
| `app.assert_role_definitions()` (M62) | §2.2 |
| `app.my_child_registrations(uuid)` (M63) | **result type changes, so `drop function` then `create`, re-grant to `authenticated`** (§3.4) |

`app.restore_team`, `app.archive_season`, `app.restore_season`, `app.remove_division`, `app.delete_season`, `app.create_season` (copy teams copies teams, never players) are unchanged; see §7 for why.

### 3.4 Reads (granted to `authenticated`; each states its exact columns)

**Coach (new reader of child, child_sensitive, season_registration; feature skill 5c):**

`app.my_team_roster(p_team uuid) returns table (first_name text, last_name text, grade app.school_grade, age_on_as_of int)` (stable)
- STABLE actor check as M47 (`SM001` signed out, `SM008` no profile).
- `p_team` null or not in `authz.my_team_ids_with('own_team_rosters.read')` → `SM001` (006's own-team rule: active assignment, team and season not archived; US3-4).
- Rows: each active registration with `team_id = p_team`: `c.first_name, c.last_name, r.grade, app.age_on(cs.date_of_birth, s.age_as_of)`, ordered by `lower(c.last_name), lower(c.first_name), r.id`.
- Never: a birth date, a registration or child id, the division range or "Outside range", registered at/by, any guardian (FR-012). A coach who is also a player's guardian gets the same four columns for that child (spec Edge Cases).

**Guardian (new reader of team, team_assignment, adult names of coaches, role labels; 5c):**

`app.my_child_registrations(p_child uuid)` re-created. Returns 009's columns **plus** `team_name text, team_staff jsonb`:
- `team_name`: `t.name` of `r.team_id` (live: a renamed team shows its new name, US4-3); null on no team.
- `team_staff`: null on no team; else `coalesce(jsonb_agg(… order by r2.sort_order, case a.position when 'head' then 0 else 1 end, lower(ad.first_name), lower(ad.last_name), a.id), '[]')` over `app.team_assignment a join app.adult ad on ad.id = a.adult_id join app.role r2 on r2.key = a.role_key where a.team_id = r.team_id and a.status = 'active' and app.role_holds_permission(a.role_key, 'own_teams.read')` (only staff in a role that holds `own_teams.read`, the Teams tab's definition of a coach; named by permission, never by role key), each `{firstName, lastName, roleLabel: r2.label, rolePluralLabel: r2.plural_label, isHead: a.position = 'head'}`. No adult id, no contact, no MFA state, no role key (FR-013; roles stay abstract: the app titles the line from the labels).
- Everything else as M63 (gate on `my_active_child_ids()`, active registrations only, same order).

**Counts, one source (all readers)**: `app.season_roster_counts(p_org uuid, p_season uuid) returns table (kind text, division_id uuid, team_id uuid, n int)` (stable, granted to `authenticated`; zero rows unless `authz.has_permission(p_org, 'registrations.read')`). Over the season's **active** registrations, one row per:
- `kind 'team'`: `(division_id, team_id)` with `n` = players on that team (every team of the season, `0` included, from a left join on `app.team`);
- `kind 'division_no_team'`: `(division_id, null)` with `n` = placed in the division, on no team (every division, `0` included);
- `kind 'needs_division'`: `(null, null)`, `n` = active registrations with no division;
- `kind 'season_no_team'`: `(null, null)`, `n` = `needs_division` + every `division_no_team`;
- `kind 'season_total'`: `(null, null)`, `n` = active registrations.

Every count the API returns comes from this function: `SeasonDetail` `Team.playerCount` and `Division.noTeamCount`; the Registrations list's `noTeamTotal` and per-division `noTeamCount`; `DivisionRoster` `teams[].playerCount`, `noTeamCount` and `needsDivisionCount`; `RegistrationDetail.teamChoices[].playerCount`. The API maps rows to fields and never counts arrays (no TypeScript recount).

**Admin**: no new read function for rows. The admin side reads its rows through 009's `app.season_registration_rows` (definer, `registrations.read`) joined in the API's SQL with `app.season_registration` (RLS: `team_id`, `version`) and `app.team` (RLS: `season_setup.read`, guaranteed by `assert_role_definitions`), with age from `app.age_on` in the same statement; the birth date never reaches TypeScript on the list paths (contracts §"Path of each key").

### 3.5 Grants

```sql
revoke all on function app.write_roster_audit(text, uuid, uuid, uuid, uuid, uuid, uuid, jsonb, jsonb),
  app.apply_team_change(uuid, uuid, uuid), app.sync_team_spot(), app.enforce_team_spot_transition()
  from public, anon, authenticated, service_role, api_service;
revoke all on function app.set_registration_team(uuid, uuid, int, uuid), app.add_registrations_to_team(uuid, uuid, jsonb),
  app.my_team_roster(uuid), app.my_child_registrations(uuid), app.age_on(date, date), app.season_roster_counts(uuid, uuid)
  from public, anon, authenticated, service_role, api_service;
grant execute on function app.set_registration_team(uuid, uuid, int, uuid), app.add_registrations_to_team(uuid, uuid, jsonb),
  app.my_team_roster(uuid), app.my_child_registrations(uuid), app.age_on(date, date), app.season_roster_counts(uuid, uuid)
  to authenticated;
```

Every function the API calls in 010 (`set_registration_team`, `add_registrations_to_team`, `my_team_roster`, `my_child_registrations`, `age_on`, `season_roster_counts`, 009's `season_registration_rows`/`registration_for_org`/`registration_link_children`, `authz.my_team_ids_with`) is granted to `authenticated` (feature skill stage 2 step 5).

## 4. Audit and activity

| Action | Entry columns | Before | After | Org activity (`orgActivitySentence`) | Child activity (`activityLines`) |
|---|---|---|---|---|---|
| `registration.team_put_on` | `child_id`, `organization_ids [org]`, `season_id`, `division_id`, `team_id` = new team | `{teamId: null, teamName: null}` | `{teamId, teamName, divisionId, divisionName, seasonName, orgName, childFirstName, childLastName}` | `<actor> put <child full> on <team>` | `<org> put <child> on <team> for <season>` |
| `registration.team_moved` | same, `team_id` = new team | `{teamId, teamName}` (old) | same as above | `<actor> moved <child full> from <from team> to <team>` | `<org> moved <child> from <from team> to <team> for <season>` |
| `registration.team_taken_off` | same, `team_id` = the team left | `{teamId, teamName}` (old) | `{teamId: null, teamName: null, divisionId, divisionName, seasonName, orgName, childFirstName, childLastName}` | `<actor> took <child full> off <team>` | `<org> took <child> off <team> for <season>` |
| `registration.withdrawn` / `.removed` / `.moved` (009, changed payload) | unchanged | + `teamId`, `teamName` when the child was on a team | unchanged | unchanged | unchanged |

`<actor>` is "You" when `isMe` (009/002 style); `<org>` is the org name from the payload (the child's activity never names an admin, 009 R13); `<child>` the first name; `<child full>` first and last. Names come from the payload snapshot, never from tables at read time. Spec examples: "Dana Whitfield put Zoe Martinez on 3rd–4th Navy"; "Dana Whitfield moved Leo Ortega from 3rd–4th Gold to 3rd–4th Navy"; "Dana Whitfield took Ava Nguyen off 3rd–4th Navy"; "Boerne Youth Chargers put Leo on 3rd–4th Gold for Fall 2027".

Every FR-015 change writes exactly one entry; an unchanged save (§3.2 step 6, `unchanged`) writes none; FR-006/FR-007 write only 009's single entry (FR-017).

Who reads the entries: `audit_entry_select` (M63) unchanged: the child's active guardians (child branch), and `activity.read` holders who also hold `registrations.read` (the `action not like 'registration%'` condition). The org activity API also drops `registration*` actions for a reader without `registrations.read` (M63 R12, `isRegistrationAction` prefix), which covers the new actions without change.

## 5. Notices

| Kind | When | Recipients | Params | Sentence (`noticeSentence`) |
|---|---|---|---|---|
| `registration_team_put_on` | `apply_team_change`, `added` | the child's active guardians except the actor | `childFirstName, orgName, seasonName, teamName` | `Boerne Youth Chargers put Zoe on 3rd–4th Navy for Fall 2027.` |
| `registration_team_moved` | `moved` | same | + `fromTeamName` | `Boerne Youth Chargers moved Leo from 3rd–4th Gold to 3rd–4th Navy for Fall 2027.` |
| `registration_team_taken_off` | `taken_off` | same | `childFirstName, orgName, seasonName, teamName` (the team left) | `Boerne Youth Chargers took Ava off 3rd–4th Navy for Fall 2027.` |
| `registration_moved` (009, changed) | `place_registration` move that ended a spot | unchanged | + `fromTeamName` (only then) | `Boerne Youth Chargers moved Ella to K–2nd for Fall 2027. Ella is no longer on 3rd–4th Navy.` |

All through `app.notify_guardians(child, kind, 'guardian', array[v_actor], null, entry, params)`: `audience 'guardian'`, `child_id` set, `organization_id` and `team_id` null (so the target is the child: API `toItem`, research F9), `audit_entry_id` the entry. Purpose `guardian_notices` (unchanged `else`); push body `PUSH_BODY` (no names, FR-016). No notice to coaches or admins (FR-016). An admin who is also the child's guardian and acts gets none (excluded as actor, as 009). Withdraw and remove send only 009's notice (FR-017).

## 6. Personal data (Principle II): who reads what

| Data | Stored where | Org admin (`registrations.read`) | Coach of the team (`own_team_rosters.read`) | Guardians of the child | Anyone else |
|---|---|---|---|---|---|
| Child first/last name | `app.child` (unchanged) | as 009, + on roster views | via `my_team_roster` only | as today | nothing |
| Birth date | `app.child_sensitive` (unchanged; never copied) | registration detail only (as 009); roster and list paths get `age_on` only | **never**; age in whole years from `app.age_on` | as today | nothing |
| Grade entered | `season_registration.grade` | as 009 | via `my_team_roster` | RLS row (unchanged) | nothing |
| "Outside range" | computed (TS, `isOutsideRange`) | yes | **never** | no | nothing |
| Current team | `season_registration.team_id` | RLS + views | their own team's roster only | team name via `my_child_registrations` | nothing |
| Spot history | `app.team_spot` | RLS (`registrations.read`) | no | no | nothing |
| Coach names | `app.adult` (unchanged) | as today (`staff.read`) | as 006 | first/last name and head via `my_child_registrations` | nothing |
| Coach contact | `adult_private`, `auth.users` | as today | as today | **never** | nothing |
| Teammates | — | yes | their team | **never** (rejected P3) | nothing |
| Guardian names, phone, email | unchanged | as 009 (detail) | **never** | as today | nothing |

Logs: no new log fields; the request logger logs route patterns only. Notices: params carry names only; the params CHECK already refuses contact and birth-date keys.

## 7. Live functions that branch on what 010 adds (feature skill step 5b)

Read from the live bodies (latest migration that defines each, listed above), matching `kind`, `area`, `permission`, `action`, `team`, `division_id`, `status`.

**Must change** (§3.3): `app.bump_version` (`season_registration` branch must track `team_id`), `app.notify` (whitelist), `app.assert_role_definitions`, `app.withdraw_registration`, `app.remove_registration`, `app.place_registration`, `app.update_team`, `app.archive_team`, `app.delete_team`, `app.my_child_registrations`.

**Outside the DB, must change** (contracts): `PERMISSION_KEYS`; `NOTICE_KINDS`; `NoticeParams` (+ `fromTeamName`; `teamName` exists); `noticeSentence` (exhaustive switch, no default: compile error until the three cases and the `registration_moved` change land); `ORG_AUDIT_ACTIONS` (+3) and `orgActivitySentence` (its `default` would print "made a change"); `activityLines` (same `default`); API `activity.ts` `ORG_ACTED` (+3, so the child's line names the org, not the admin) and `registrationOf` (prefix `registration.` already matches the new actions; it must fill `teamName`/`fromTeamName`); API `admin.ts` `registrationParts` (prefix `registration` matches; must fill the two team fields) and `seasonParts` (prefix branch gives the season name: correct as is); `SM_CODES`, `SM_MAPPING`, `API_ERROR_CODES`, `HTTP_STATUS_BY_ERROR_CODE`, `ERROR_MESSAGES`, `mapDbError` (`SM046`, `SM009 needsDivision`), `MappedError` (+ `playerCount`).

**Correct untouched, pinned by tests:**
- `app.notice_purpose` (M57): `registration_team_*` → `else` → `guardian_notices` (the wanted purpose; they don't start with `staff_` or `admin_`). pgTAP `087` asserts it for all three.
- `app.dispatch_claim`, `app.notify_guardians`: no branch on kind.
- `audit_entry_select` (M63): `action not like 'registration%'` gates the new actions on `registrations.read` (wanted). `087` asserts a coach, registrar and a test role holding `activity.read` without `registrations.read` read 0 of them.
- API `notices.ts` `toItem`: `STAFF_KINDS`/`MY_TEAM_KINDS` are explicit sets; the new kinds fall to the `child` target because `organization_id` is null. `team_id` on the notice stays null (it's read only for staff kinds).
- `pushBodyFor`: not a staff kind → `PUSH_BODY`; `push-message.test.ts` iterates `NOTICE_KINDS`.
- `authz.my_admin_area_org_ids(_mfa)`: area `admin`; `rosters.manage` is held only by the org admin role, already admin-area. Registrar/treasurer gain nothing.
- `authz.my_team_ids_with(permission)`: generic; called with `own_team_rosters.read` by §3.4. `app.my_coached_teams` and `app.my_team_people` keep `own_teams.read` (unchanged).
- `app.require_permission`, `authz.my_org_ids_with`, `has_permission`, `holds_permission`, `ops.define_role`, `ops.role_definition_json`: generic.
- `app.enforce_registration_transition` (M62): identity columns don't include `team_id`; ended rows can't change.
- `app.enforce_team_open` (M33): blocks team writes in an archived season; unaffected.
- `app.restore_team`: a restored team has no players (it was empty when archived).
- `app.archive_season` / `app.restore_season`: rosters stay as they are (FR-009, US5-5); roster commands check `SM026` themselves.
- `app.remove_division` (M63): refuses teams (`SM029`) before registrations; a registration with a team implies a team in the division, so `SM029` comes first. Unchanged.
- `app.delete_season`, `app.create_season` (copy teams): unchanged; copying never copies players.
- `app.register_child`: inserts `team_id` null (default). A new registration after a withdrawal starts on no team (US5-6).
- `app.write_registration_audit`, `app.write_team_audit`: unchanged; roster changes use the new `write_roster_audit` (needs `team_id` and `child_id` together).

## 8. pgTAP

The tester writes new files and helper additions into `supabase/tests/pending-010/`; the DB lane moves them into `supabase/tests/database/` with the migrations.

| File | Content |
|---|---|
| `00001_helpers.sql` (changed) | `tests.matrix_tables()` + `(36, 'app.team_spot')`; matrix rows for the 26 personas (nobody has a spot in `seed_world`: `0` for every persona with a session, `42501` for anon, service_role, sm_operator, api_service; writes `42501`); the `permission | role_permission` counts move from `12 | 15` to `14 | 17`. New `tests.seed_rosters()`, `tests.seed_rosters_or_diag()`, `tests.seed_all_010()`, `tests.reg_version(reg uuid)` |
| `010_catalog_guards.sql` | enum labels (+2 permission, +3 notice kinds), the new type; `team_spot` RLS and grants; audit action list (+3); new functions granted to `authenticated` (+2 commands, +1 read, `age_on`, re-created `my_child_registrations`) and internal ones not granted; policy texts of `season_registration`, `child`, `child_sensitive`, `adult`, `adult_private`, `guardianship`, `team`, `team_assignment`, `audit.entry` unchanged |
| `024_role_invariants.sql` | the two new `assert_role_definitions` refusals; org admin holds `rosters.manage`; coach holds `own_team_rosters.read`; registrar, treasurer, league admin hold neither |
| `030_isolation_matrix.sql` | 3640 → **3744** cells (26 × 36 × 4) |
| `032_mfa_gate.sql` | `team_spot_select` uses only allowed functions; `rosters.manage` needs MFA (hal without a fresh check gets `SM016` from both commands); `own_team_rosters.read` doesn't |
| `037_permission_gate.sql` | policy count + 1; role-key scan covers the new policy and functions |
| `039_role_as_data.sql` | a test role holding `season_setup.read`, `registrations.read`, `rosters.manage` assigns teams with no policy or code change; a test team role holding `own_teams.read` + `own_team_rosters.read` reads its team's roster (FR-010) |
| `067_commands_teams.sql` | `update_team` (move), `archive_team`, `delete_team` → `SM046` with detail = count; a team whose players all left moves, archives and deletes; deleting it keeps its ended spots with `team_id` null |
| `072_office_access.sql` | priya (registrar), tom (treasurer) read 0 `team_spot` rows, get `SM001` from both commands and from `my_team_roster` |
| `079_registration_invariants.sql` | the two new CHECKs; the composite FK refuses a team of another division or org, and a division change that keeps the team; `version` bumps on `team_id` |
| `081_commands_registration.sql` | withdraw, remove and move end the spot in the same change (reason `registration_ended` / `division_changed`, ended by the actor) |
| `082_registration_audit_notices.sql` | the withdrawn/removed/moved entries carry `teamId`/`teamName` only when on a team; `registration_moved` carries `fromTeamName` only then; still one entry and one notice set |
| `083_registration_reads.sql` | `my_child_registrations` result type pinned with the two new columns |
| `084_roster_invariants.sql` (new) | `team_spot` CHECKs, one current spot per registration, transitions (`SM009` for anything but ending and the set-null), sync trigger reasons for every path, the current spot always equals `season_registration.team_id` (checked after every command in the file) |
| `085_roster_isolation.sql` (new) | `seed_rosters` personas × `team_spot` × 4 ops (`tests.matrix_check`) and × `my_team_roster` and `my_child_registrations`; SC-005's named checks (below) |
| `086_commands_roster.sql` (new) | both commands' rules and refusals in the order of §3.2; a stale version on a save that matches the current team is `SM022` (version first); an unchanged save with the current version writes nothing; an archived season refuses even an unchanged save (`SM026`); all-or-nothing (a stale version on the 3rd of 3 leaves nothing); archived season and team; needs a division; another division's or org's team; the 500-item cap |
| `087_roster_audit_notices.sql` (new) | one entry per change with §4's columns and payloads; notices only to the other guardians, `organization_id`/`team_id` null, purpose `guardian_notices`; none to coaches or admins; repeats write none; FR-017 (withdraw/remove/move add no roster entry or notice); `audit_entry_select` hides the new actions from a role without `registrations.read` |
| `088_roster_reads.sql` (new) | `my_team_roster` result type pinned (4 columns, no date, no id); `season_roster_counts` result type and SC-004's counts (38 / 9 = 2 + 3 + 4; Navy 5; 3rd–4th no team 3), zero rows for non-readers; `my_child_registrations` lists only staff whose role holds `own_teams.read` (a test team role without it is left out); age rule cases from `@sm/domain`'s old `ageOn` tests (Feb 29 on Feb 28 and Mar 1, birthday on the as-of date, a future date → 0); `my_child_registrations` team and staff order (head first) and live rename |

### The 010 world: `tests.seed_rosters()` (on top of `seed_registrations()`, built only through the public commands, relative dates)

- hal (Chargers, Reg Fall): teams `3rd–4th Navy`, `3rd–4th Gold`, `3rd–4th White` in 3rd–4th and `5th Navy` in 5th; luis head and kendra assistant of Reg Fall `3rd–4th Navy`, ray head and ida assistant of Reg Fall `3rd–4th Gold` (`app.assign_staff`: all four already hold Chargers coach memberships; ida is also a Chargers admin, 006's Marcus-style persona).
- alice adds child C4 (`Delta Alpha`) and registers C4 in Chargers Reg Fall 3rd–4th, grade 4.
- hal puts C1 on Navy; puts C4 on Navy, then moves C4 to Gold (one ended spot, reason `moved`). C3 (dana's child, 5th) stays on no team; C2 stays in Needs a division.
- pia (Wimberley): team `3rd–4th Wim`; puts C1 on it (one child, a team in each of two orgs).
- dana (Mustangs): team `8U Reg`; puts C3 on it.

| Spec persona | Test persona |
|---|---|
| Admins Dana Whitfield, Marcus Reyes | `hal`, `ida` (Chargers) |
| Coach of Navy (Luis Ortega, Kendra Price) | `luis`, `kendra` |
| Coach of another team, same org (Ray Dawson) | `ray` (Gold; also a Rams coach) |
| A coach whose assignment or membership ended | `cody` (Mustangs, unassigned), `rex` (removed from Chargers staff) |
| Admin and coach (Marcus) | `ida` (Chargers and Rams admin; assistant coach of Fall 2027 K–2nd Navy and Reg Fall Gold) |
| Guardians Priya and Sam Ortega | `alice`, `bob` (C1 on Navy in Chargers and on `3rd–4th Wim`) |
| A guardian of another child | `dana` (C3) as a guardian, `alice` against C3 |
| An admin of another org | `dana` (Mustangs), `pia` (Wimberley, standalone) |
| Registrar, treasurer | `priya`, `tom` |
| League admin | `carla` |
| Removed guardian | `gus` |

Named checks in `085` (SC-005): hal and ida read the 3 Chargers spots and no other org's; dana reads Mustangs' 1 spot (and, as C3's guardian, no spot row: guardians don't read `team_spot`); pia reads Wimberley's 1; luis and kendra get exactly C1's four columns from `my_team_roster(Reg Navy)` and `SM001` for Gold, White, Wimberley's and Mustangs' teams; ray and ida get C4 only from Gold (four columns, for ida too, although her admin views show more) and `SM001` for Navy; rex, cody, priya, tom, carla, olga get `SM001` for every team and 0 spot rows; alice and bob see C1's two rows with their own team names and coaches from `my_child_registrations`, dana sees C3's `8U Reg`, gus and olga get zero rows; no result of any coach read holds a date, an id, a guardian or the "Outside range" inputs (0 fields beyond FR-012).
