# Data model: 008b, league admin

Migrations 58–60. Re-created functions are copied from their live bodies (`pg_get_functiondef` after a fresh reset at 57), changing only what is listed. All new functions are `security definer`, `set search_path = ''`; `stable` where they only read.

## 1. Migration 58: enum labels (alone: a new label can't be used in the transaction that adds it)

```sql
alter type app.role_scope add value 'league';
alter type app.permission_key add value 'league.read';
alter type app.permission_key add value 'league_admins.read';
alter type app.permission_key add value 'league_activity.read';
```

No new `app.notice_kind` (FR-014). No new `app.consent_purpose`.

## 2. Migration 59: schema, policies, authorization

### 2.1 Permissions and roles

- `app.permission`: drop and re-add, same names:
  - `permission_area_check`: `area in ('admin', 'teams', 'league')`;
  - `permission_admin_area_needs_mfa`: `area not in ('admin', 'league') or needs_mfa`.
- Insert three rows (area `league`, `needs_mfa` true):

  | key | description |
  |---|---|
  | `league.read` | See the league's page: its name and its member organizations' names. |
  | `league_admins.read` | See the league's admins and open league admin invites, by name. |
  | `league_activity.read` | See the league's activity. |

- `app.role`: `role_mfa_named_pin` becomes `key not in ('org_admin', 'treasurer', 'league_admin') or needs_mfa`.
- `app.assert_role_definitions()`: the refusal (`SM031 role_definition_invalid`) gains two conditions:

  ```sql
  where (not r.needs_mfa and p.needs_mfa)
     or (r.scope = 'team' and p.area = 'admin')
     or (r.scope <> 'league' and p.area = 'league')   -- org/team role holding a league permission
     or (r.scope = 'league' and p.area <> 'league')   -- league role holding any other permission
  ```

- The role row, at the end of 59: `ops.define_role('league_admin', 'League admin', 'League admins', 'Runs the league''s page: its member organizations, league admins and activity.', true, 'league', true, null, null, 30, array['league.read', 'league_admins.read', 'league_activity.read'])`. One `role.defined` entry.

### 2.2 Tables

**`app.league_invite`** (a league admin invite; mirrors `app.admin_invite` without org, team or confirmation columns):

| Column | Type | Rule |
|---|---|---|
| `id` | uuid pk | default `gen_random_uuid()` (server-created; no client id, R13) |
| `league_id` | uuid not null | FK `app.league` on delete restrict |
| `role` | text not null | FK `app.role(key)` on delete restrict; scope must be `league` (§2.3) |
| `inviter_kind` | `app.admin_inviter_kind` not null | only `operator` is written in 008b |
| `invited_by_adult_id` | uuid null | FK `app.adult`; CHECK `(inviter_kind = 'adult') = (invited_by_adult_id is not null)` |
| `invitee_name` | text not null | CHECK `char_length(btrim(invitee_name)) between 1 and 100` |
| `status` | `app.invite_status` not null | default `pending`; 008b uses `pending`, `confirmed`, `declined`, `revoked` |
| `token_hash` | bytea not null unique | CHECK `octet_length(token_hash) = 32`; no column grant |
| `created_at` | timestamptz not null | default `now()` |
| `expires_at` | timestamptz not null | default `now() + interval '7 days'` |
| `accepted_by_adult_id` | uuid null | FK `app.adult` |
| `accepted_at` | timestamptz null | set by the transition trigger |
| `closed_by_kind` | `app.admin_inviter_kind` null | |
| `closed_by_adult_id` | uuid null | FK `app.adult` |
| `closed_at` | timestamptz null | set by the transition trigger |
| `close_reason` | text null | CHECK `close_reason in ('already_admin')` |
| `updated_at` | timestamptz not null | default `now()`; set by the transition trigger |

Index `league_invite_open_by_league (league_id) where status = 'pending'`.

**`app.league_invite_contact`**: `invite_id uuid pk` FK `app.league_invite` on delete cascade; `league_id uuid not null` FK `app.league`; `contact_kind app.contact_kind not null`; `contact_value text not null` with `admin_invite_contact`'s CHECK (lower-case email or E.164 phone).

**`app.league_membership`** (a person holding a league-scoped role; mirrors `app.membership`):

| Column | Type | Rule |
|---|---|---|
| `id` | uuid pk | default `gen_random_uuid()` |
| `league_id` | uuid not null | FK `app.league` on delete restrict |
| `adult_id` | uuid not null | FK `app.adult` on delete restrict |
| `role` | text not null | FK `app.role(key)` on delete restrict; scope `league` (§2.3) |
| `status` | `app.membership_status` not null | default `active`; `removed`, `left` reserved for 008e |
| `started_at` | timestamptz not null | default `now()` |
| `ended_at` | timestamptz null | CHECK `(status = 'active') = (ended_at is null)` |
| `ended_by_kind` | `app.admin_inviter_kind` null | CHECK `(status = 'active') = (ended_by_kind is null)` |
| `ended_by_adult_id` | uuid null | FK `app.adult` |
| `source_invite_id` | uuid null | FK `app.league_invite` |

Indexes: unique `league_membership_one_active (league_id, adult_id, role) where status = 'active'`; `league_membership_active_by_adult (adult_id, league_id) where status = 'active'`; `league_membership_active_by_league (league_id) where status = 'active'`.

### 2.3 Triggers

| Trigger | Table | When | Function |
|---|---|---|---|
| `*_check_role_open` (existing name pattern) | `membership`, `admin_invite`, `team_assignment` (existing), `league_membership`, `league_invite` (new) | BEFORE INSERT | `app.enforce_role_open()` re-created: after the retired check, reads the role's scope; on `membership`, `admin_invite`, `team_assignment` a `league` scope raises `SM009` (detail `role_scope`); on `league_membership`, `league_invite` any other scope raises the same |
| `league_invite_enforce_limit`, `league_membership_enforce_limit` | both | BEFORE INSERT OR UPDATE OF status | `app.enforce_league_admin_limit()`: locks the league row `for update`; counts active league memberships + effective-`pending` league invites of the league, excluding the row itself; raises `SM017 admin_limit` when the new row counts and the total would exceed 10 |
| `league_invite_enforce_transition` | `league_invite` | BEFORE UPDATE OF status | `app.enforce_league_invite_transition()`: only from effective `pending` to `confirmed` (needs `accepted_by_adult_id`; sets `accepted_at`), `declined` or `revoked` (set `closed_at`); anything else `SM007`; sets `updated_at` |
| `league_invite_require_audit`, `league_invite_contact_require_audit`, `league_membership_require_audit` | all three | AFTER INSERT/UPDATE/DELETE, deferrable initially deferred | `audit.require_entry()` |

### 2.4 Grants and row-level security

- RLS enabled on all three tables. No INSERT/UPDATE/DELETE grant to any app role (writes only through the functions in §3).
- `grant select on app.league_membership to authenticated`; `grant select (every column except token_hash) on app.league_invite to authenticated`; nothing on `app.league_invite_contact`.

| Policy | Table | `using` |
|---|---|---|
| `league_membership_select` | `app.league_membership` | `league_id in (select authz.my_league_ids_with('league_admins.read')) or adult_id = (select authz.current_adult_id())` |
| `league_invite_select` | `app.league_invite` | `league_id in (select authz.my_league_ids_with('league_admins.read'))` |
| (none) | `app.league_invite_contact` | closed to every app role |
| `league_select` | `app.league` | unchanged text; its function changes (§2.6) |

`audit.entry.league_ids` is not granted to `authenticated` (column-level SELECT on the other columns; stage-7 hardening): only `app.league_activity` reads it. Every other policy is unchanged, `audit_entry_select` included: league activity has no policy branch; it is read only through `app.league_activity` (§3.4, research R4a).

### 2.5 Audit column and actions

- `alter table audit.entry add column league_ids uuid[]` with CHECK `entry_league_ids_check`: `league_ids is null or cardinality(league_ids) >= 1`. Index `audit_entry_by_leagues` GIN (`league_ids`). Existing rows stay null; no update (Principle IV, research R4).
- `entry_action_check` re-created as migration 56's list plus `league_invite.created`, `league_invite.accepted`, `league_invite.declined`, `league_invite.revoked`, `league_invite.closed_already_admin` (a superset; every row passes).

### 2.6 Authorization functions (`authz`, `stable security definer`, executable by `authenticated` and `api_service` like `my_org_ids_with`)

| Function | Returns |
|---|---|
| `authz.my_league_ids_with(p app.permission_key)` | setof uuid: leagues where I hold an active league membership whose role holds `p`, and `not needs_mfa or authz.mfa_fresh()` |
| `authz.my_league_ids_holding(p app.permission_key)` | setof uuid: the same without the MFA condition |
| `authz.has_league_permission(p_league uuid, p)` | boolean, never null: `p_league in my_league_ids_with(p)` |
| `authz.holds_league_permission(p_league uuid, p)` | boolean, never null: `p_league in my_league_ids_holding(p)` |
| `authz.my_league_area_ids()` | setof uuid: leagues where I hold any permission with `area = 'league'`, no MFA |
| `authz.my_admin_area_league_ids_mfa()` (re-created) | today's set `union` `select authz.my_league_ids_with('league.read')` |

None reads `app.membership`; none of today's org functions reads `app.league_membership`.

## 3. Migration 60: commands and reads

### 3.1 Audit writer

- `app.write_org_audit(...)` dropped and re-created with one more trailing parameter `p_league_ids uuid[] default null`, inserted into `audit.entry.league_ids` as `nullif(p_league_ids, '{}')`. Body otherwise unchanged.
- `app.subject_league_ids(p_adult uuid) returns uuid[]`: leagues where the adult holds an active league membership whose role `needs_mfa`, ordered by league name and id; null when none. FR-013 says "holds a league role": the two sets are equal, because every league-area permission needs MFA (CHECK, §2.1) and `assert_role_definitions` forces any role holding one to need MFA, while a league role may hold only league permissions. The `needs_mfa` filter is kept so the function stays right if a league role without permissions ever exists.

### 3.2 MFA (re-created)

| Function | Change |
|---|---|
| `app.my_mfa_status()` | dropped and re-created; return table gains a last column `admin_league_count integer` (distinct leagues with an active `needs_mfa` league membership). Execute to `authenticated` as before |
| `app.mfa_record_enrollment(uuid, uuid, uuid, app.mfa_kind)` | `SM019 not_admin` only when the adult has neither an org nor a league membership whose role needs MFA; its `admin.mfa_enrolled` entry adds `p_league_ids => app.subject_league_ids(p_adult)` |
| `app.mfa_after_failure(uuid, bigint)` | `admin.mfa_locked_out` entry adds `p_league_ids => app.subject_league_ids(p_adult)` |
| `ops.reset_mfa(uuid)` | `admin.mfa_reset` entry adds `p_league_ids => app.subject_league_ids(p_adult)` |
| `app.reset_admin_mfa(uuid)` | `admin.mfa_reset` entry adds `p_league_ids => app.subject_league_ids(m.adult_id)` |

Notices from these four are unchanged (`notify_subject_orgs_admins`: org admins only), so a league-only admin's lockout or reset tells nobody (FR-014).

### 3.3 Operator functions (`ops`, executable only by `sm_operator`)

| Function | Behaviour |
|---|---|
| `ops.create_league(text)` | audit adds `p_league_ids => array[v_id]` |
| `ops.rename_league(uuid, text)` | audit adds `p_league_ids => array[p_league]`; notices unchanged (org admins of member orgs) |
| `ops.create_org(uuid, text)` | audit adds `p_league_ids => case when p_league is not null then array[p_league] end` |
| `ops.set_org_league(uuid, uuid, uuid)` | audit adds `p_league_ids => array_remove(array[p_from, p_to], null)` |
| `ops.define_role(...)` | the "scope can't change while held" check also looks in `app.league_membership` and `app.league_invite` |
| `ops.create_league_admin_invite(p_league uuid, p_name text, p_contact_kind app.contact_kind, p_contact_value text, p_token_hash bytea) returns uuid` (new) | `require_operator`; lock league `for update` (missing → `SM001`); `valid_name`, `valid_contact`, 32-byte hash (`SM009`); role = `app.default_league_invite_role()` (null → `SM009` detail `no_default_role`); insert invite (`inviter_kind 'operator'`) and contact; one `league_invite.created` entry (actor operator, `p_league`, `p_league_ids => array[p_league]`, `p_invite`, after `{inviteeName, status: 'pending', inviterKind: 'operator', role: app.role_snapshot(role)}`, sensitive after `{contact_kind, contact_value}`). The limit trigger raises `SM017`. No notice |
| `ops.revoke_league_invite(p_invite uuid) returns void` (new) | `require_operator`; unknown → `SM001`; lock league then invite; effective status not `pending` → `SM007`; `status 'revoked'`, `closed_by_kind 'operator'`; one `league_invite.revoked` entry (before `{status: 'pending'}`, after `{status: 'revoked', role}`). No notice |
| `ops.league_overview(p_league uuid) returns table (kind text, id uuid, name text, at timestamptz, mfa text)` (new) | `require_operator`; rows `admin` (league membership id, `app.display_name(adult)`, `started_at`, factor kind or `none`), `invite` (invite id, invitee name, `expires_at`, null) for effective-pending invites, `member` (org id, org name, null, null) for orgs with `league_id = p_league`; ordered by kind (`admin`, `invite`, `member`), then name, then id. No contact column |

`app.default_league_invite_role() returns text`: the first role with `scope = 'league'`, `invitable`, `retired_at is null`, holding `league_admins.read`, by `sort_order, key`. Not granted to any app role.

### 3.4 Invitee functions (executable by `authenticated`)

| Function | Behaviour |
|---|---|
| `app.invite_target(p_token_hash bytea) returns text` | `'org'` when an `admin_invite` has the hash, `'league'` when a `league_invite` has it, else null. Requires an actor (`app.require_actor()`) |
| `app.lookup_league_invite(p_token_hash bytea) returns table (state text, invite_id uuid, inviter_kind app.admin_inviter_kind, inviter_first_name text, league_name text, role_label text, role_description text, role_needs_mfa boolean)` | not found, not effectively pending, or role retired → `('invalid', nulls)`; the caller already holds an active league membership in that league with that role → `('already_admin', nulls except role_label)`; else `('valid', …)` with `inviter_kind` and, for an adult inviter, their first name (always `operator` and null in 008b). The source of `valid_league.inviter` |
| `app.accept_league_invite(p_token_hash bytea) returns text` | not found → `SM007`; lock league then invite; not pending or role retired → `SM007`. Already holds it: `status 'revoked'`, `close_reason 'already_admin'`, closed by the actor; one `league_invite.closed_already_admin` entry; returns `'already_admin'`. Else `status 'confirmed'`, `accepted_by_adult_id`; insert `app.league_membership (league_id, adult_id, role, source_invite_id, started_at = clock_timestamp())`; one `league_invite.accepted` entry (actor and subject the accepter, `p_membership`, before `{status: 'pending'}`, after `{status: 'confirmed', role}`); returns `'admin'`. No notice |
| `app.decline_league_invite(p_token_hash bytea) returns void` | not found or not pending → `SM007`; `status 'declined'`, closed by the actor; one `league_invite.declined` entry (after `{status: 'declined', inviteeName, role}`). No notice |
| `app.league_member_orgs(p_league uuid) returns table (org_id uuid, org_name text)` | zero rows unless `authz.has_league_permission(p_league, 'league.read')`; else orgs with `league_id = p_league`, ordered by name, id |
| `app.league_admins(p_league uuid) returns table (membership_id uuid, adult_id uuid, first_name text, last_name text, role_label text, started_at timestamptz, is_me boolean)` | zero rows unless `authz.has_league_permission(p_league, 'league_admins.read')`; else active league memberships of the league, ordered by first name, last name, id. No contact, no factor status |

| `app.league_activity(p_league uuid, p_before_at timestamptz default null, p_before_id bigint default null, p_limit int default 20) returns table (entry_id bigint, occurred_at timestamptz, at_iso text, action text, actor_kind text, actor_name text, actor_is_me boolean, actor_elsewhere boolean, subject_name text, role_label text, org_name text, name_before text, name_after text, league_before text, league_after text, mfa_kind text)` | zero rows unless `authz.has_league_permission(p_league, 'league_activity.read')`. Else entries with `league_ids @> array[p_league]` and an action in the 11 of `LEAGUE_AUDIT_ACTIONS`, keyset `(occurred_at, id) < (p_before_at, p_before_id)` when given, newest first, `least(p_limit, 100)` rows. `actor_elsewhere` = an `admin.mfa_*` entry whose adult actor has no `league_membership` row in `p_league`; then `actor_name` is null. Otherwise `actor_name` = `actor_display_name` (null for operator/system). `subject_name` resolved as §7. `role_label` = `after/before -> role ->> label`; `org_name` = `after ->> 'orgName'` (`org.league_changed`) or `after ->> 'name'` (`org.created`); `name_before/after` (`league.renamed`); `league_before/after` = `before/after ->> 'leagueName'` (`org.league_changed`), and for `org.created` `league_after` = the league's current name; `mfa_kind` = `after ->> 'kind'` (`admin.mfa_enrolled`). Never returns `organization_ids`, `actor_adult_id`, `subject_adult_id`, `invite_id`, or any other payload field |

Every league invite entry has `league_id = league_ids[1] = the league`, `organization_ids` null, `invite_id` the league invite.

## 4. Audit and activity

| Action | `league_ids` | `organization_ids` | Activity sentence (`@sm/domain` `leagueActivitySentence`) |
|---|---|---|---|
| `league_invite.created` | `[L]` | null | `The Sports app team invited <invitee> to be <a role label>` |
| `league_invite.accepted` | `[L]` | null | `<actor> joined as <a role label>` |
| `league_invite.declined` | `[L]` | null | `<actor> declined <a role label> invite` |
| `league_invite.revoked` | `[L]` | null | `The Sports app team cancelled the <role label> invite for <invitee>` |
| `league_invite.closed_already_admin` | `[L]` | null | not shown (not in FR-012's list; filtered like unknown org actions) |
| `admin.mfa_enrolled` | subject's league ids or null | subject's org ids (as today) | `<actor> set up a second sign-in step[ with a passkey / with an authenticator app]` |
| `admin.mfa_locked_out` | as above | as today | `<actor> was locked out of Admin for a few minutes after too many wrong tries` |
| `admin.mfa_reset` | as above | as today | operator: `The Sports app team reset the second sign-in step for <subject>`; an adult actor with a membership in this league: `<actor> reset the second sign-in step for <subject>`, or `You reset the second sign-in step for <subject>` when `isMe` (as `orgActivity`); an adult actor with none: the `elsewhere` actor (plan Q3 wording) |
| `league.created` | `[L]` | null | `<actor> created the league` |
| `league.renamed` | `[L]` | member orgs at rename (as today) | `<actor> renamed the league from <old> to <new>` |
| `org.created` with a league | `[L]` | `[org]` | `<actor> added <org> to <league>` |
| `org.league_changed` | from and/or to | `[org]` | `… added <org> to <L>` / `… took <org> out of <L>` / `… moved <org> from <L1> to <L2>` |

`<a role label>` is `withArticle(label.toLowerCase())` of the role snapshot in the payload, so "a league admin". `<org>` comes from the payload (`after.orgName`, or `after.name` for `org.created`), never from an org table.

## 5. Personal data (Principle II)

| Field | Purpose | Sensitivity, who reads it |
|---|---|---|
| `league_invite.invitee_name` | the "Invite pending" row on the league page, the operator's `league:show`, activity sentences | name only; league admins (`league_admins.read`), the operator |
| `league_invite_contact.contact_kind/value` | where the operator sent the link: support questions and 008e's confirmation screen; also in `audit.entry_sensitive` as for 002 | contact detail; separate table; no app role reads it; not printed by any 008b command; never logged |
| `league_invite.token_hash` | match the link | not personal; no column grant |
| `league_membership.*` | who holds the league role, since when | no new personal data (adult id, dates) |
| `audit.entry.league_ids` | which league activities show an entry | not personal |

No retention change (Principle III doesn't apply: no documents).

## 6. Live functions that branch on scope, area or role identity (feature skill step 5b)

From `pg_get_functiondef` over `app`, `authz`, `ops`, `audit`, matching `scope`, `area`, `needs_mfa`, `role_is_admin`, `role_requires_mfa`, `role_holds_permission`, `app.membership` or `admin_invite`.

**Must change** (§2–§3): `app.assert_role_definitions`, `app.enforce_role_open`, `authz.my_admin_area_league_ids_mfa`, `app.my_mfa_status`, `app.mfa_record_enrollment`, `app.mfa_after_failure`, `ops.reset_mfa`, `app.reset_admin_mfa`, `app.write_org_audit`, `ops.define_role`, `ops.create_league`, `ops.rename_league`, `ops.create_org`, `ops.set_org_league`. Outside the DB: `listRoles` (`GET /v1/roles`) filters `r.scope in ('org', 'team')`.

**Refuse a league role** (body unchanged; a league role can't reach their rows): `app.create_admin_invite`, `app.enforce_admin_invite_shape`, `app.lookup_admin_invite`, `app.accept_admin_invite`, `app.enforce_admin_invite_transition`, `app.confirm_admin_acceptance` (all over `admin_invite`, which the scope trigger closes to league roles); `ops.create_admin_invite` (`default_invite_role()` filters `scope = 'org'`); `app.assign_staff` and `app.enforce_assignment_rules` (refuse any scope but `team` themselves).

**Safe untouched** (read `app.membership`/`admin_invite`/`team_assignment` only, or role data that is correct for any scope):
- authz: `my_admin_area_org_ids`, `my_admin_area_org_ids_mfa`, `my_org_ids_with`, `my_org_ids_holding`, `has_permission`, `holds_permission`, `my_team_ids_with`, `my_staff_adult_ids`, `my_mfa_managed_adult_ids` (an org admin can't reset a league-only admin's factor: wanted, FR-016; 008e adds league co-admin reset).
- app: `require_permission`, `role_is_admin` (league admin holds no `staff.manage` → false), `role_requires_mfa`, `role_holds_permission`, `role_snapshot` (writes `scope: 'league'`), `default_invite_role`, `subject_org_ids`, `notify_subject_orgs_admins`, `notify_org_admins`, `notify_admin` (its `scope` param stays `org|team`; no league notices), `notice_purpose` (no new kind), `invite_snapshot`, `invite_notice_params`, `team_notice_params`, `assignment_snapshot`, `get_admin_acceptance`, `reject_admin_acceptance`, `enforce_admin_limit`, `assert_org_admins`, `leave_org`, `remove_admin`, `remove_staff`, `remove_person_from_staff`, `my_coached_teams`, `my_team_people`, `create_season`, `enforce_one_head`, `enforce_team_staff_limit`, `head_slot_taken`, `position_label`.
- ops: `role_definition_json`, `list_orgs`, `org_overview`, `remove_admin`, `restore_admin`.

**Pinned by** pgTAP `077_league_scope_guards.sql`: one check per "must change" and "refuse" row, and for the safe set, as `carla` (league-only, fresh) every org authz function returns nothing, `role_is_admin`/`default_invite_role` are unchanged, `my_coached_teams()` and `my_team_people()` are empty, and no `app.notice` row is written to any league admin by any 008b event. API defaults (`lookupAdminInvite`'s scope mapping, `staffParts`) can't see a league role because league invites never reach `lookup_admin_invite` and league roles never appear in org audit payloads; `league-admin.test.ts` asserts both.

## 7. API reads (`apps/api/src/db/queries/leagues.ts`)

- `listLeagues`: held = `count(authz.my_league_area_ids())`, 0 → `[]`; `not authz.mfa_fresh()` → `mfa_required`; else leagues in `my_league_area_ids()` joined to `app.league` (RLS), with `count(*) from app.league_member_orgs(id)` and my own role labels (`league_membership` own rows join `app.role`, by sort order). Order by name, id.
- `getLeagueDetail`: after `requireLeaguePermission(leagueId, 'league.read')`; members from `league_member_orgs`; admins from `league_admins` and open invites from `app.league_invite` (effective `pending`, by `created_at, id`) only with `league_admins.read`; activity = `app.league_activity(leagueId, null, null, 5)` only with `league_activity.read`; `permissions` = usable league-area keys in `PERMISSION_KEYS` order.
- `listLeagueActivity`: `select * from app.league_activity(league, cursor.t, cursor.id, limit + 1)`; cursor from `at_iso`/`entry_id` as `listOrgActivity`; never reads `audit.entry` directly. `toLeagueActivityItem` maps the row: actor `operator` / `system` / `elsewhere` / `adult {name, isMe}`; `changes` from `name_*` or `league_*`; `method` from `mfa_kind`, or `operator`/`co_admin` for `admin.mfa_reset` by actor kind.
- Subject name, inside `app.league_activity` (definer): the subject's name when they have any `league_membership` row in `p_league`, else their latest `actor_display_name` in this league's entries, else the league invite's `invitee_name`, else `after ->> 'inviteeName'`. Every subject of a league action is a league role holder or an invitee.

## 8. pgTAP

| File | Change |
|---|---|
| `00001_helpers.sql` | `tests.matrix_tables()` + `league_membership`, `league_invite`, `league_invite_contact`; matrix rows for the 26 personas on them (SELECT `0`, `hidden`, `hidden`; writes `42501`); new `tests.seed_leagues()`, `tests.seed_leagues_or_diag()`, `tests.league_admin_token(label)` (R11) |
| `010_catalog_guards.sql` | enum labels; tables with RLS; column grants (`league_invite` without `token_hash`; none on the contact table); audit action list and `audit.entry` columns; authz function list and grants; `app` functions granted to `authenticated` (+ `invite_target`, `lookup_league_invite`, `accept_league_invite`, `decline_league_invite`, `league_member_orgs`, `league_admins`, `league_activity`); `audit_entry_select` text unchanged; `ops` functions and their `sm_operator`-only grants (+3); notice kinds unchanged |
| `024_role_invariants.sql` | the two new refusals; the `league_admin` pin |
| `025_staff_invariants.sql`, `044_audit_006.sql`, `063_mfa_hardening.sql`, `069_commands_staff.sql` | pinned lists and signatures that the new labels, `write_org_audit`'s new parameter and the MFA re-creations move (rows as in tasks.md's pin table) |
| `030_isolation_matrix.sql` | cell count 3120 → 3432 |
| `032_mfa_gate.sql` | policy scan allows `my_league_ids_with`; `my_mfa_status` result type and counts |
| `037_permission_gate.sql` | role-key scan includes `league_admin`; policy count +2 (the two new tables; `audit_entry_select` unchanged) |
| `039_role_as_data.sql` | any pinned role or policy count |
| `058_mfa_attestation.sql` | `my_mfa_status` result type |
| `075_league_invites.sql` (new) | create (link hash only, one entry, contact separate), limit 10, accept (membership at once, one entry), already-admin close, decline, revoke, expired/cancelled/used → invalid, `invite_target`, no notices |
| `076_league_isolation.sql` (new) | league personas × every relation (own expectation rows, `tests.matrix_check`); FR-015/FR-016/SC-002 named checks: carla and otto read only their league's items, dana reads in Mustangs exactly what she read before her league role, hal reads HCYFL's name only, pia's Wimberley and Hill Country stay apart, standalone org in no league view, a move updates both member lists. I1 checks: as `otto` (league admin of Hill Country, where `pia`'s league is), after `pia`'s factor is reset by a Wimberley co-admin, neither `audit.entry` nor `app.league_activity` gives Wimberley's org id or the resetting admin's id or name; `audit.entry` read as any league-only persona returns only rows today's policy already allows (zero for carla and otto); `app.league_activity` for a league the caller doesn't hold returns zero rows |
| `077_league_scope_guards.sql` (new) | §6 |
| `078_league_audit.sql` (new) | `league_ids` per action (§4), both leagues of a move, MFA entries of dual and league-only admins, no `league_ids` on any other action; `app.league_activity` columns (pinned result type), its `elsewhere` actor with null name, the `You reset` and named co-admin cases, and that `audit_entry_select`'s text is unchanged |

### Spec persona → test persona (pgTAP `tests.seed_leagues()`; API tests use the spec's names)

| Spec | Test persona | World labels |
|---|---|---|
| HCYFL; Boerne Youth Chargers, Comfort Youth Bobcats, Fredericksburg, Kerrville (members) | — | L1 "HCYFL"; O1 "Chargers", O2 "Mustangs" |
| CTYFL; Round Rock Youth Football | — | L2 "Hill Country"; O3 "Rams" |
| Wimberley Youth Football (standalone) | — | "Wimberley" (built in `seed_leagues`) |
| Carla Mendez, league-only admin of HCYFL | `carla` (+ `carla_stale`) | L1 |
| Glenn Hartley, open league invite | `glenn` | L1 |
| Luis Ortega, league-only admin of CTYFL | `otto` | L2 |
| Luis as CTYFL league admin also a Wimberley admin (edge case) | `pia` | L2 + "Wimberley" |
| Dana Whitfield, Chargers admin + HCYFL league admin | `dana` | O2 "Mustangs" + L1 |
| Marcus Reyes, Chargers admin, not a league admin | `hal` | O1 "Chargers" |
| Ana Salazar, Wimberley admin | `pia` (first admin of "Wimberley") | "Wimberley" |
