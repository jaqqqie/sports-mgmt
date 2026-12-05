# Data model: 009, registration

Migrations 61–63. Re-created functions are copied from their live bodies (`pg_get_functiondef` after a fresh reset at 60), changing only what is listed. All new functions are `security definer`, `set search_path = ''`; `stable` where they only read. Error codes are new from `SM039` (contracts §Errors).

## 1. Migration 61: enum labels (alone: a new label can't be used in the transaction that adds it)

```sql
alter type app.permission_key add value 'registrations.read';
alter type app.permission_key add value 'registrations.manage';
alter type app.notice_kind add value 'registration_made';
alter type app.notice_kind add value 'registration_withdrawn';
alter type app.notice_kind add value 'registration_placed';
alter type app.notice_kind add value 'registration_moved';
alter type app.notice_kind add value 'registration_removed';
```

No new `app.consent_purpose` (the kinds fall to `guardian_notices`, research F6). No new `role_scope`.

## 2. Migration 62: types, tables, policies, permissions

### 2.1 New types (created, so usable in the same migration)

```sql
create type app.school_grade as enum ('pre_k','k','1','2','3','4','5','6','7','8','9','10','11','12','not_in_school');
create type app.registration_status as enum ('active','withdrawn','removed');
create type app.registration_window_status as enum ('open','closed');
```

### 2.2 Permissions and the org admin role

- Insert two `app.permission` rows (area `admin`, `needs_mfa` true):

  | key | description |
  |---|---|
  | `registrations.read` | See a season's registration status, link and counts, and its registrations: each child's name, birth date and grade, and each guardian's name, phone and email. |
  | `registrations.manage` | Open and close registration, set its close date, and place, move or remove registrations. |

- `app.assert_role_definitions()` re-created: the `SM031 role_definition_invalid` refusal gains two conditions, evaluated per role:
  - holds `registrations.manage` but not `registrations.read`;
  - holds `registrations.read` or `registrations.manage` but not `season_setup.read`.
- At the end of 62, one call (one `role.changed` entry, operator actor, no org), built from the live row so nothing else changes:

  ```sql
  select ops.define_role(r.key, r.label, r.plural_label, r.description, r.needs_mfa, r.scope, r.invitable,
                         r.head_label, r.assistant_label, r.sort_order,
                         array(select rp.permission_key from app.role_permission rp where rp.role_key = r.key)
                           || array['registrations.read', 'registrations.manage']::app.permission_key[])
    from app.role r where r.key = 'org_admin';
  ```

  `registrar`, `treasurer`, `coach`, `league_admin` are untouched (user decision 2026-12-05).

### 2.3 `app.registration_window` (one row per season, created by the first open)

| Column | Type | Rule | Purpose |
|---|---|---|---|
| `season_id` | uuid pk | FK `(season_id, organization_id)` → `app.season (id, organization_id)` on delete cascade | the season it opens |
| `organization_id` | uuid not null | | policy key |
| `code` | text not null unique | CHECK `code ~ '^[A-Za-z0-9_-]{22}$'` | the link's code (research R4); not personal |
| `status` | `app.registration_window_status` not null | | open or closed by an admin (or by archiving) |
| `close_date` | date null | CHECK `close_date between '2000-01-01' and '2099-12-31'`; ≤ season end and ≥ org today checked by the commands | last day to register (America/Chicago) |
| `opened_by_adult_id` | uuid not null | FK `app.adult` | who opened it last |
| `opened_at` | timestamptz not null | | |
| `closed_by_adult_id` | uuid null | FK `app.adult` | |
| `closed_at` | timestamptz null | CHECK `(status = 'closed') = (closed_at is not null)` | |
| `closed_reason` | text null | CHECK `(status = 'closed') = (closed_reason is not null)` and `closed_reason in ('admin','season_archived')` | |
| `created_at` | timestamptz not null default `now()` | | |
| `updated_by_adult_id` | uuid not null | FK `app.adult` | ADR 0014 conflict reply |
| `updated_at` | timestamptz not null default `now()` | | |
| `version` | integer not null default 1 | CHECK `version >= 1` | ADR 0014 |

Index: `registration_window_by_org (organization_id)`.

### 2.4 `app.season_registration`

| Column | Type | Rule | Purpose | Sensitivity |
|---|---|---|---|---|
| `id` | uuid pk | client-made (ADR 0014, research R10) | | none |
| `organization_id` | uuid not null | | policy key | none |
| `season_id` | uuid not null | FK `(season_id, organization_id)` → `app.season (id, organization_id)` on delete restrict | | none |
| `division_id` | uuid null | FK `(division_id, season_id, organization_id)` → `app.division (id, season_id, organization_id)` **on delete set null (division_id)** | null = "Needs a division" | none |
| `child_id` | uuid not null | FK `app.child` on delete restrict | | personal (link to the child) |
| `grade` | `app.school_grade` not null | | the grade the guardian entered for the school year of `age_as_of`; recommends a division and marks "Outside range" | personal; org registration readers and the child's guardians |
| `status` | `app.registration_status` not null default `'active'` | | | none |
| `registered_by_adult_id` | uuid not null | FK `app.adult` | "who registered"; the guardian whose consent the wording records | personal (name, via reads) |
| `registered_at` | timestamptz not null default `now()` | | "when"; the consent timestamp | none |
| `sharing_wording_version` | text not null | CHECK `sharing_wording_version ~ '^registration\.sharing\.v[0-9]+$'` | Principle VII: which sharing wording was shown | none |
| `ended_by_adult_id` | uuid null | FK `app.adult`; CHECK `(status = 'active') = (ended_by_adult_id is null)` | who withdrew or removed | personal (name) |
| `ended_at` | timestamptz null | CHECK `(status = 'active') = (ended_at is null)` | | none |
| `updated_by_adult_id` | uuid not null | FK `app.adult` | conflict reply | personal (name) |
| `updated_at` | timestamptz not null default `now()` | | | none |
| `version` | integer not null default 1 | CHECK `version >= 1` | ADR 0014 | none |

No birth date, no guardian contact, no copy of names: those are read live (research R5).

Indexes:
- `season_registration_one_active` unique `(child_id, season_id) where status = 'active'` (FR-008; research R9);
- `season_registration_active_by_season` `(season_id, division_id) where status = 'active'` (counts, list);
- `season_registration_active_by_child` `(child_id) where status = 'active'` (Seasons card, link page);
- `season_registration_by_org` `(organization_id)`.

### 2.5 Triggers

| Trigger | Table | When | Function |
|---|---|---|---|
| `registration_window_bump_version`, `season_registration_bump_version` | both | BEFORE UPDATE | `app.bump_version()` re-created (§3.6) |
| `season_registration_enforce_transition` | `season_registration` | BEFORE UPDATE | `app.enforce_registration_transition()` (new): `organization_id, season_id, child_id, grade, registered_by_adult_id, registered_at, sharing_wording_version` never change (`SM009`); an ended row never changes (`SM023`); `status` moves only `active → withdrawn` or `active → removed` (`SM009` otherwise); `division_id` may change only while active (or to null by the FK's set-null action) |
| `registration_window_require_audit`, `season_registration_require_audit` | both | AFTER INSERT/UPDATE/DELETE, deferrable initially deferred | `audit.require_entry()` |

### 2.6 Grants and row-level security

- RLS enabled on both tables. No INSERT/UPDATE/DELETE grant to any app role (writes only through §3).
- `grant select on app.registration_window to authenticated`; `grant select on app.season_registration to authenticated`. `api_service` gets nothing directly (it runs as `authenticated`).

| Policy | Table | `using` |
|---|---|---|
| `registration_window_select` | `app.registration_window` | `organization_id in (select authz.my_org_ids_with('registrations.read'))` |
| `season_registration_select` | `app.season_registration` | `organization_id in (select authz.my_org_ids_with('registrations.read')) or child_id in (select authz.my_active_child_ids())` |

No other policy changes. In particular `child_select`, `child_sensitive_select`, `adult_select`, `adult_private_select`, `guardianship_select`, `season_select`, `division_select`, `organization_select` and `audit_entry_select` keep their text (pgTAP `010` pins it).

### 2.7 Audit action list

`entry_action_check` re-created as migration 59's list plus the eight actions of §4 (a superset; every row passes).

## 3. Migration 63: functions

### 3.1 Helpers

| Function | Behaviour |
|---|---|
| `app.registration_state(p_season app.season, p_window app.registration_window, p_at timestamptz default now()) returns text` (stable) | checked in this order (stage 4 fix, 2026-12-05): `archived` when `archived_at` set; `ended` when `org_today(org, p_at) > end_date`; `not_opened` when `p_window` is null; `closed` when `status = 'closed'`; `closed_date` when `close_date is not null and org_today > close_date`; else `open`. Not granted to app roles (internal) |
| `app.write_registration_audit(p_action text, p_actor uuid, p_org uuid, p_season uuid, p_division uuid, p_child uuid, p_before jsonb, p_after jsonb) returns bigint` | inserts `actor_kind 'adult'`, `actor_display_name = app.display_name(actor)`, `organization_ids = array[p_org]`, `season_id`, `division_id`, `child_id`, `request_id` as the other writers. Not granted |

### 3.2 Window commands (granted to `authenticated`)

Each: `require_actor`; `require_permission(p_org, 'registrations.manage')` (SM001 / org lock / SM016); `s := app.season_in_org(p_org, p_season)` (SM023 when not in the org); lock the season `for share`; archived → `SM026`; lock the window `for update`; version check: window present and `p_expected_version is distinct from version`, or window absent and `p_expected_version is not null` → `SM022`. Returns the window's new version.

| Function | Rules | Writes |
|---|---|---|
| `app.open_registration(p_org uuid, p_season uuid, p_expected_version int, p_close_date date, p_code text) returns int` | state already `open` → `SM009` detail `already_open` (a `closed_date` state, status still `open`, may be opened again with a new date); `ended` → `SM044 season_ended`; no division in the season → `SM043 no_divisions`; `p_close_date` not null and (`< org_today` or `> end_date`) → `SM009` detail `closeDate`; first open: `p_code` must match the format (`SM009`) and is stored; later opens ignore `p_code` | insert or update: `status 'open'`, `close_date`, `opened_by/at`, closed columns null. One `registration_window.opened` (before `null` or `{status, closeDate}`, after `{status: 'open', closeDate, seasonName}`) |
| `app.close_registration(p_org uuid, p_season uuid, p_expected_version int) returns int` | window absent → `SM009`; state not `open` → return version, no write, no audit | `status 'closed'`, `closed_reason 'admin'`, `closed_by/at`. One `registration_window.closed` (before `{status: 'open', closeDate}`, after `{status: 'closed', seasonName}`) |
| `app.set_registration_close_date(p_org uuid, p_season uuid, p_expected_version int, p_close_date date) returns int` | state not `open` → `SM040 registration_closed`; same date rules as open; unchanged date → return version, no audit | `close_date`. One `registration_window.close_date_changed` (before `{closeDate}`, after `{closeDate, seasonName}`) |

### 3.3 Guardian commands (granted to `authenticated`)

**`app.register_child(p_id uuid, p_code text, p_child uuid, p_grade app.school_grade, p_division uuid, p_wording_version text) returns table (registration_id uuid, replayed boolean)`**

1. `require_actor`; `v_actor := authz.current_adult_id()` (no profile → `SM008`); `p_id`, `p_grade`, `p_wording_version` not null and the version matches the CHECK pattern, else `SM009`.
2. Window by code: `select … from app.registration_window w where w.code = p_code` (no lock yet); none → `SM001`.
3. Replay: a `season_registration` with `id = p_id` exists → if its `child_id = p_child`, `season_id = w.season_id` and `registered_by_adult_id = v_actor` return `(p_id, true)`, else `SM009`.
4. Locks, in the global order (research R9): season `for share`, window `for share`.
5. `app.registration_state(...) <> 'open'` → `SM040 registration_closed`.
6. `p_child not in (select authz.my_active_child_ids())` → `SM001` (another family's child id reveals nothing).
7. Lock `app.child` row `for update`; an active registration for `(p_child, season)` → `SM041 already_registered`.
8. `p_division` not null: `select … from app.division where id = p_division and season_id = season for share`; none → `SM023` detail `divisionId`.
9. Insert (`status 'active'`, `registered_by_adult_id = updated_by_adult_id = v_actor`); a `unique_violation` on `season_registration_one_active` → `SM041`.
10. One `registration.created` entry (child, org, season, division; after `{status: 'active', grade, divisionId, divisionName, seasonName, orgName, childFirstName, childLastName, sharingWordingVersion}`).
11. `app.notify_guardians(p_child, 'registration_made', 'guardian', array[v_actor], null, entry, {actorName, childFirstName, seasonName, orgName, divisionName?})`.
12. Return `(p_id, false)`.

**`app.withdraw_registration(p_registration uuid) returns void`**: `require_actor`; lock the registration `for update` (none → `SM001`); child not in `my_active_child_ids()` → `SM001`; not active → `SM023`; `org_today(org) >= season.start_date` → `SM042 season_started`; `status 'withdrawn'`, `ended_by/at`, `updated_by`. One `registration.withdrawn` (before `{status: 'active', divisionId, divisionName}`, after `{status: 'withdrawn', seasonName, orgName, childFirstName, childLastName}`). Notice `registration_withdrawn` to the other guardians.

### 3.4 Admin registration commands (granted to `authenticated`)

Each: `require_actor`; `require_permission(p_org, 'registrations.manage')`; lock the registration `for update` where `organization_id = p_org` (none → `SM023`); `p_expected_version` null → `SM009`; mismatch → `SM022`; not active → `SM023`.

| Function | Rules | Writes |
|---|---|---|
| `app.place_registration(p_org uuid, p_registration uuid, p_expected_version int, p_division uuid) returns int` | season archived → `SM026`; `p_division` null → `SM009`; division `for share` in the same season, none → `SM023` detail `divisionId` (another season's division is "none" here); same as current → return version, no write | `division_id`, `updated_by`. One `registration.placed` (from null) or `registration.moved` (before `{divisionId, divisionName}`, after `{divisionId, divisionName, seasonName, orgName, childFirstName, childLastName}`). Notice `registration_placed` / `registration_moved` to every guardian except the actor |
| `app.remove_registration(p_org uuid, p_registration uuid, p_expected_version int) returns void` | allowed at any date and in an archived season (FR-017) | `status 'removed'`, `ended_by/at`. One `registration.removed` (before `{status: 'active', divisionId, divisionName}`, after `{status: 'removed', seasonName, orgName, childFirstName, childLastName}`). Notice `registration_removed` to every guardian except the actor |

### 3.5 Reads (granted to `authenticated`; each states its exact columns)

Org side: zero rows unless `authz.has_permission(p_org, 'registrations.read')`; only rows with `organization_id = p_org` and `status = 'active'`.

| Function | Returns (exactly) |
|---|---|
| `app.season_registration_rows(p_org uuid, p_season uuid)` | `registration_id uuid, child_first_name text, child_last_name text, date_of_birth date, grade app.school_grade, division_id uuid, registered_at timestamptz, guardian_names text[]` (current active guardians' `first_name || ' ' || last_name`, ordered by guardianship `started_at, id`), ordered `registered_at desc, id desc` |
| `app.registration_for_org(p_org uuid, p_registration uuid)` | `registration_id uuid, season_id uuid, child_first_name text, child_last_name text, date_of_birth date, grade app.school_grade, division_id uuid, registered_by_name text, registered_by_is_me boolean, registered_at timestamptz, version int, updated_at timestamptz, updated_by_name text, updated_by_is_me boolean` |
| `app.registration_guardians_for_org(p_org uuid, p_registration uuid)` | `first_name text, last_name text, phone_e164 text, email text` (`auth.users.email`, null if absent), `is_registrant boolean`; current active guardians only, ordered by guardianship `started_at, id` |

Guardian side: `require_actor`.

| Function | Returns (exactly) |
|---|---|
| `app.registration_link(p_code text)` | one row: `state text` (`invalid`, `not_open` for `archived`/`ended`/`not_opened`, `closed` for `closed`/`closed_date`, `open`), `season_id uuid, org_name text, season_name text, sport app.sport, start_date date, end_date date, age_as_of date, close_date date, divisions jsonb` (`[{id, name, basis, rangeFrom, rangeTo, weightLimitLb}]`). `invalid`: every other column null. `closed`/`not_open`: only `org_name`, `season_name` set. `open`: all set. Never a count, a registration or a person |
| `app.registration_link_children(p_code text)` | per active child of the caller (`my_active_child_ids()`), when the code is valid and the state `open`: `child_id uuid, first_name text, last_name text, preferred_name text, date_of_birth date, registration_id uuid, division_name text, guardians jsonb` (`[{firstName, lastName, isMe}]`, current active guardians). `registration_id`/`division_name` from the child's active registration in this season, if any. Ordered by first name, last name, id. Zero rows otherwise |
| `app.my_child_registrations(p_child uuid)` | zero rows unless `p_child in my_active_child_ids()`; else per active registration: `registration_id uuid, season_name text, season_start_date date, org_name text, division_name text, registered_by_name text, registered_by_is_me boolean, registered_at timestamptz, org_today date`, ordered `season_start_date desc, registered_at desc, id` |

### 3.6 Re-created functions (step 5b; bodies copied from live, only these lines change)

| Function | Change |
|---|---|
| `app.bump_version()` | two branches before the `else`: `registration_window` tracks `(status, close_date)`; `season_registration` tracks `(division_id, status)` |
| `app.notify(...)` | whitelist + `orgName`, `seasonName`, `divisionName`; each must be a JSON string (`SM009` otherwise) |
| `app.remove_division(...)` | lock the division `for update` before counting; after the team check: active registrations > 0 → `SM039 division_has_registrations`, `detail = count` |
| `app.delete_season(...)` | after the division check: any `season_registration` row for the season → `SM045 season_has_registrations` |
| `app.archive_season(...)` | after the update: if a window exists with `status 'open'`, lock it `for update` and set `status 'closed'`, `closed_reason 'season_archived'`, `closed_by/at`; the `season.archived` entry's after payload gains `registrationClosed: true` (only when it closed one) |
| `app.assert_role_definitions()` | §2.2 |

## 4. Audit and activity

| Action | `child_id` | Org activity (`orgActivitySentence`) | Child activity (`activityLines`) |
|---|---|---|---|
| `registration_window.opened` | null | `<actor> opened registration for <season>` + `, closing <Jul 15, 2027>` when a close date | — |
| `registration_window.closed` | null | `<actor> closed registration for <season>` | — |
| `registration_window.close_date_changed` | null | `<actor> changed the registration close date for <season> to <date>` / `<actor> removed the registration close date for <season>` | — |
| `registration.created` | child | `<actor> registered <child full> in <division>` / `<actor> registered <child full> for <season>, needing a division` | `<who> registered <child> for <season> with <org>` |
| `registration.withdrawn` | child | `<actor> withdrew <child full> from <season>` | `<who> withdrew <child> from <season> with <org>` |
| `registration.placed` | child | `<actor> placed <child full> in <division>` | `<org> placed <child> in <division> for <season>` |
| `registration.moved` | child | `<actor> moved <child full> from <from> to <division>` | `<org> moved <child> to <division> for <season>` |
| `registration.removed` | child | `<actor> removed <child full>’s registration for <season>` | `<org> removed <possessive child> registration for <season>` |

`<actor>` is "You" when `isMe`, else the name (org style, 002). `<who>` is "You" or the guardian's name (001 style). `<child>` is the child's first name in child activity and notices, as 001 does everywhere (review fix 2026-12-05; `preferredName` is sent to the link page for the guardian's own children but not shown yet); `<child full>` is `childFirstName childLastName` from the payload. Names come from the payload snapshot, never from tables at read time. Examples from the spec: "Priya Ortega registered Leo Ortega in 3rd–4th"; "Dana Whitfield placed Mia Castillo in 6th"; "You registered Leo for Fall 2027 with Boerne Youth Chargers".

Every FR-020 change writes exactly one entry; a no-op (same division, same close date, close when already closed) writes none.

## 5. Notices

| Kind | When | Recipients | Params | Sentence (`noticeSentence`) |
|---|---|---|---|---|
| `registration_made` | `register_child` | active guardians except the actor | `actorName, childFirstName, seasonName, orgName` | `Priya Ortega registered Leo for Fall 2027 with Boerne Youth Chargers.` |
| `registration_withdrawn` | `withdraw_registration` | same | same | `Sam Ortega withdrew Sofia from Fall 2027 with Boerne Youth Chargers.` |
| `registration_placed` | `place_registration` from null | active guardians except the actor | `childFirstName, seasonName, orgName, divisionName` | `Boerne Youth Chargers placed Mia in 6th for Fall 2027.` |
| `registration_moved` | `place_registration` from a division | same | same | `Boerne Youth Chargers moved Leo to 5th for Fall 2027.` |
| `registration_removed` | `remove_registration` | same | `childFirstName, seasonName, orgName` | `Boerne Youth Chargers removed Sofia’s registration for Fall 2027.` |

`audience 'guardian'`, `child_id` set, `organization_id` null (so the target is the child; research F6), `audit_entry_id` the entry. Purpose `guardian_notices`; push body `PUSH_BODY`.

## 6. Personal data (Principle II): who reads what

| Data | Stored where | Org (`registrations.read`) | Guardians of the child | Anyone else |
|---|---|---|---|---|
| Child first/last name | `app.child` (unchanged) | via `season_registration_rows` / `registration_for_org`, active registrations of its org only | as today | nothing |
| Child birth date | `app.child_sensitive` (unchanged; never copied) | via the same two reads; the **list response omits it** (used only for "Outside range"); the detail shows it and the age on the as-of date (FR-012, US2-3) | as today; the link page sends only `ageOnAsOf` | nothing |
| Grade entered | `season_registration.grade` | list and detail | Seasons card doesn't show it; RLS row visible | nothing |
| Guardian names | `app.adult` (unchanged) | via the reads | as today (co-guardians) | nothing |
| Guardian phone and email | `adult_private`, `auth.users` (unchanged) | via `registration_guardians_for_org` only (detail view) | not via 009 | nothing |
| Who registered, when, wording version | `season_registration` | name and time | name and time | nothing |
| Preferred name, relationship, other children, other registrations | unchanged | **never** | as today | nothing |
| Link code | `registration_window.code` | via RLS (to share it) | only by having the link | nothing |

Logs: no new log fields; the request logger logs route patterns only; the code travels in request bodies. Notices: the params CHECK already refuses contact and DOB keys; registration params carry names only.

## 7. Live functions that branch on what 009 adds (feature skill step 5b)

From `pg_get_functiondef` over `app`, `authz`, `ops`, `audit` on the running database (migrations through 60), matching `kind`, `area`, `scope`, `action`, `division`, `season`.

**Must change** (§3.6): `app.bump_version` (default `else` branch would read team columns), `app.notify` (params whitelist), `app.remove_division`, `app.delete_season`, `app.archive_season`, `app.assert_role_definitions`. Outside the DB: `NOTICE_KINDS`, `NoticeParams` (+ `divisionName`), `noticeSentence` (exhaustive switch), `ORG_AUDIT_ACTIONS` and `orgActivitySentence` (its `default` would print "made a change"), `activityLines` (same `default`), `ActivityActor` (+ `org`), `PERMISSION_KEYS`, `SM_CODES`/`API_ERROR_CODES`/`HTTP_STATUS_BY_ERROR_CODE`/`ERROR_MESSAGES`/`mapDbError`, `getSeasonDetail`, `conflictFor`'s `ConflictTarget`.

**Correct untouched, pinned by tests:**
- `app.notice_purpose`: `registration_*` → `guardian_notices` by its `else` (the wanted purpose); pgTAP `082` asserts it for all five kinds.
- `app.dispatch_claim`, `app.notify_guardians`: no branch on kind.
- `app.notify_admin`, `app.notify_staff`, `app.notify_org_admins`, `app.notify_subject_orgs_admins`: never called by 009.
- `authz.my_admin_area_org_ids`, `authz.my_admin_area_org_ids_mfa`: area `admin`; the org admin role already makes an org admin-area, so no set changes; registrar/treasurer gain nothing.
- `authz.my_admin_area_league_ids_mfa`, `authz.my_league_area_ids`: area `league`; unaffected.
- `app.require_permission`, `authz.my_org_ids_with`, `authz.has_permission`, `authz.holds_permission`: generic over the enum.
- `app.write_audit`, `app.write_season_audit`, `app.write_team_audit`, `app.write_staff_audit`, `app.write_org_audit`, `app.record_system_event`: not called by 009 (`record_system_event` branches only on two account actions).
- `app.league_activity`: filters league actions; registration actions carry no `league_ids`.
- `ops.define_role`, `ops.role_definition_json`: generic; used once in 62.
- `app.season_in_org`, `app.division_in_org`, `app.update_season`, `app.update_division`, `app.add_division`, `app.create_season`, `app.restore_season`, `app.enforce_season_frozen`, `app.enforce_division_season_open`: unchanged. A shortened season end date doesn't move a stored close date; the state reads both (`ended` wins), so no `update_season` change (research R8).

## 8. pgTAP

The tester writes new files and helper additions into `supabase/tests/pending-009/`; the DB lane moves them into `supabase/tests/database/` with the migrations.

| File | Content |
|---|---|
| `00001_helpers.sql` (changed) | `tests.matrix_tables()` + `(34, 'app.registration_window')`, `(35, 'app.season_registration')`; matrix rows for the 26 personas on them (nobody has a window or a registration in `seed_world`: `0` for every persona with a session, `42501` for anon, service_role, sm_operator, api_service; writes `42501`); the `permission | role_permission` counts move from `10 | 13` to `12 | 15`. New `tests.seed_registrations()`, `tests.seed_registrations_or_diag()`, `tests.registration_id(child_first, org, season)`, `tests.reg_code(org, season)` |
| `010_catalog_guards.sql` | enum labels and the three new types; tables with RLS; grants; audit action list; notice kinds (+5); app functions granted to `authenticated` (+7 commands, +6 reads); internal helpers not granted; policy texts of the nine tables named in §2.6 unchanged |
| `024_role_invariants.sql` | the two new `assert_role_definitions` refusals; the org admin role holds both new permissions; registrar, treasurer, coach, league admin hold neither |
| `030_isolation_matrix.sql` | 3432 → **3640** cells (26 × 35 × 4) |
| `032_mfa_gate.sql` | policy scan: the two new policies use only allowed functions; `registrations.*` need MFA (a hal session without a fresh check reads 0 rows and its commands get `SM016`) |
| `037_permission_gate.sql` | policy count + 2; role-key scan covers the new policies and functions |
| `039_role_as_data.sql` | a new role holding `season_setup.read` + `registrations.read` (defined in the test) reads registrations without any policy change |
| `064_commands_seasons.sql` | `delete_season` → `SM045` with a registration; `archive_season` closes an open window and restore leaves it closed |
| `065_commands_divisions.sql` | `remove_division` → `SM039` with detail = active count; ended registrations don't block and lose their division |
| `072_office_access.sql` | priya (registrar) and tom (treasurer) read 0 rows of both tables and get zero rows from all six reads; their commands get `SM001` |
| `079_registration_invariants.sql` (new) | CHECKs, transitions, immutable columns, one active per child and season (index), FK set-null, version bumps |
| `080_registration_isolation.sql` (new) | the `seed_registrations` personas × both tables × 4 ops (own expectation rows, `tests.matrix_check`) and × the six reads; SC-004's named checks (below) |
| `081_commands_registration.sql` (new) | every command's rules and refusals, replay, the state machine at fixed `p_at` (close date's last day vs the next, season start for withdraw, end date, archive) |
| `082_registration_audit_notices.sql` (new) | exactly one entry per change, none for no-ops; `child_id`/`organization_ids`/`season_id`/`division_id` per action; notices only to the other guardians, `organization_id` null, purpose `guardian_notices`; no notice to any admin; the admin-guardian acting on their own child gets none |
| `083_registration_reads.sql` (new) | each read's result type pinned (`pg_get_function_result`); FR-012's column list; zero rows for every non-reader; `registration_link` returns no count, name or id beyond §3.5 in every state |

### The 009 world: `tests.seed_registrations()` (on top of `seed_world()`, `seed_office()`, `seed_leagues()`, like `seed_leagues` is on top of `seed_world`)

Built only through the public commands, with every season dated relative to `org_today`:
- Chargers (O1, HCYFL) "Fall 2027" opened by hal (window open, close date in 30 days); Mustangs (O2, HCYFL) its season opened by dana; Wimberley (standalone) a season with one grade division created and opened by pia; Rams (O3, Hill Country) a season never opened.
- alice registers C1 in Chargers Fall 2027 (3rd–4th) **and** in Wimberley; alice registers C2 in Chargers with no division ("Needs a division"); bob (C1's other guardian) gets the notices; dana (Mustangs admin, guardian of C3) registers C3 in Chargers as a parent; one Chargers registration withdrawn by bob, one removed by hal.

| Spec persona | Test persona |
|---|---|
| Boerne Youth Chargers admins Dana Whitfield, Marcus Reyes | `hal`, `ida` (Chargers) |
| Priya and Sam Ortega (guardians, children in two orgs) | `alice`, `bob` (C1 in Chargers and Wimberley) |
| An admin of another org | `dana` (Mustangs) and `pia` (Wimberley), each also checked against Chargers rows |
| An admin who is also a guardian | `dana` (C3 registered in Chargers) |
| A coach | `luis`, `kendra` (Chargers coaches) |
| Registrar, treasurer | `priya`, `tom` |
| League admin | `carla` (HCYFL) |
| Outsider with the link | `olga` (no children) |

Named checks in `080` (SC-004): hal and ida read every active Chargers registration and no other org's; dana reads Mustangs' registrations and, as a guardian, C3's row only (none of Chargers' other rows, no Chargers window); pia reads Wimberley's only; alice reads C1's two and C2's one rows (both orgs), bob C1's two; luis, kendra, priya, tom, carla read 0 rows of both tables and get zero rows from every read for Chargers, Mustangs and Wimberley; olga gets the link's public fields only and zero children; a hal session without a fresh check reads 0 (MFA); a removed guardian (`gus`) reads nothing. FR-012's columns: the org reads produce exactly §3.5's columns and nothing else for every registration (0 fields beyond FR-012).

**Stage 4 notes (2026-12-05).** The tests seed relative-dated "Reg Fall" seasons, not a fixed Fall 2027, so the suite doesn't flip to `ended` after Nov 14, 2027; C3 is also registered with the Mustangs so dana's Mustangs reads aren't vacuous. A replay of a registration id by a different adult, child or season is `SM009` (§3.3 step 3), as the tests pin.
