# Data model: Staff roles, starting with coaches (006)

**Plan**: [plan.md](plan.md) · **Research**: [research.md](research.md) R1–R12 · **ADR**: [0015](../../docs/adr/0015-roles-and-permissions-as-data.md) · **Extends**: [005](../005-teams/data-model.md), [004](../004-seasons-divisions/data-model.md), [002](../002-org-admin-mfa/data-model.md), [001](../001-family-profiles/data-model.md). Everything there still holds unless this file says otherwise.

Same conventions as before: `timestamptz` for instants, `uuid default gen_random_uuid()` ids, forward-only migrations, every `SECURITY DEFINER` function has `set search_path = ''` and schema-qualified names, every grant explicit.

The DDL, signatures, error codes and audit payloads below are the **contract** for the DB, API and test lanes. Comments marked *impl* leave the exact SQL to the implementer.

## 1. Schemas and roles

- **No new schema, no new database role.**
- `authenticated` gains:
  - `select` on `app.permission`, `app.role`, `app.role_permission` and `app.team_assignment`;
  - `execute` on the new authz functions (§5), the new commands and reads (§7.3), and `app.role_is_admin(text)`.
- `api_service` gains `execute` on the new authz functions, as 002 granted it the old ones, and keeps `execute` on the re-created `app.dispatch_claim(int)`.
- `sm_operator`, `anon` and `service_role` gain nothing.
- `ops.define_role` and `ops.retire_role` are granted to **no role**; only the migration owner runs them (research R6).

## 2. Enums (migration 36)

```sql
create type app.permission_key as enum (
  'season_setup.read', 'season_setup.manage',
  'staff.read', 'staff.manage',
  'activity.read', 'admin_mfa.manage',
  'own_teams.read');
create type app.role_scope         as enum ('org', 'team');
create type app.team_position      as enum ('head', 'assistant');
create type app.assignment_status  as enum ('active', 'ended');
create type app.assignment_end_reason as enum ('removed', 'stepped_down', 'left_staff');
```

`app.membership_role` is **dropped** in migration 39, after the two columns that use it become text (§3.4, §3.5).

Staff notices (§3.8; the user's answer to plan Q2, 2026-12-02), also in migration 36 (labels added by `alter type … add value` are not used in the same file):

```sql
alter type app.consent_purpose add value 'staff_notices';      -- operational, separate from guardian_notices and admin_notices
alter type app.notice_kind add value 'staff_confirmed';
alter type app.notice_kind add value 'staff_assigned';
alter type app.notice_kind add value 'staff_position_changed';
alter type app.notice_kind add value 'staff_unassigned';
alter type app.notice_kind add value 'staff_removed';
alter type app.notice_kind add value 'staff_invite_rejected';
```

Admin-side notices about coach invites keep 002's `admin_*` kinds (purpose `admin_notices`).

## 3. Tables

Sensitivity tiers:
- **none**: not personal.
- **admin**: readable only by holders of the permission named in §4, with a fresh check where it needs one.
- **team**: readable by that team's staff through §7.3's read functions.

### 3.1 `app.permission` (FR-002; migration 38)

```sql
create table app.permission (
  key         app.permission_key primary key,
  description text not null check (char_length(description) between 1 and 200),
  needs_mfa   boolean not null,
  area        text not null check (area in ('admin', 'teams'))
);
```

Seeded in migration 38 by a plain `insert`, one row per enum label. It is product data, not personal data, and has no audit trigger: permissions change only with a release.

| key | description | needs_mfa | area |
|---|---|---|---|
| `season_setup.read` | See season setup: seasons, divisions and teams | true | admin |
| `season_setup.manage` | Change season setup | true | admin |
| `staff.read` | See staff: people, roles, invites and their contact details | true | admin |
| `staff.manage` | Manage staff: invite, confirm, assign and remove | true | admin |
| `activity.read` | See the org's activity | true | admin |
| `admin_mfa.manage` | Reset an admin's second sign-in step | true | admin |
| `own_teams.read` | See the teams I'm assigned to | false | teams |

### 3.2 `app.role` (FR-001, FR-004, FR-006; migration 38)

```sql
create table app.role (
  key             text primary key check (key ~ '^[a-z][a-z0-9_]{1,39}$'),
  label           text not null check (label = btrim(label) and char_length(label) between 1 and 40),
  plural_label    text not null check (plural_label = btrim(plural_label) and char_length(plural_label) between 1 and 40),
  description     text not null check (description = btrim(description) and char_length(description) between 1 and 200),
  needs_mfa       boolean not null,
  scope           app.role_scope not null,
  invitable       boolean not null default true,
  head_label      text check (head_label = btrim(head_label) and char_length(head_label) between 1 and 40),
  assistant_label text check (assistant_label = btrim(assistant_label) and char_length(assistant_label) between 1 and 40),
  sort_order      smallint not null default 100,
  retired_at      timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  check ((head_label is null) = (assistant_label is null)),
  check (scope = 'team' or head_label is null),
  constraint role_mfa_named_pin check (key not in ('org_admin', 'treasurer') or needs_mfa)   -- FR-004, constitution
);
```

| Column | Purpose | Sensitivity |
|---|---|---|
| `key` | stable identity (FR-001); immutable (§6.1); referenced by memberships, invites, assignments and audit payloads | none |
| `label`, `plural_label`, `description` | shown in Invite step 1, the Staff page, the team page, the acceptance screen and activity (FR-001, US5-1); `plural_label` per research R2 | none |
| `needs_mfa` | FR-001, FR-004; drives enrolment (`mfa_record_enrollment`), "no second step needed" on the acceptance screen, `app.subject_org_ids` | none |
| `scope` | org or team (FR-001); team-scoped roles are held through `team_assignment` (§3.6) | none |
| `invitable` | offered in Invite step 1 when also not retired (FR-001, FR-013) | none |
| `head_label`, `assistant_label` | position names for team roles (research R2); both null = the role has no positions | none |
| `sort_order` | order of roles in step 1, Staff page sections and team page cards | none |
| `retired_at` | FR-006: not null = retired | none |

Seed (migration 38, through `ops.define_role`, §7.4). Descriptions are board I2's wording:

| key | label | plural_label | description | needs_mfa | scope | invitable | head_label / assistant_label | sort | permissions |
|---|---|---|---|---|---|---|---|---|---|
| `org_admin` | Admin | Admins | Everything: seasons, teams, people and settings. Needs the Face ID step. | true | org | true | null / null | 10 | all seven |
| `coach` | Coach | Coaches | Sees only the teams they coach. Rosters and play counts come later. | false | team | true | Head coach / Assistant | 20 | `own_teams.read` |

### 3.3 `app.role_permission` (migration 38)

```sql
create table app.role_permission (
  role_key       text not null references app.role (key) on delete cascade,
  permission_key app.permission_key not null references app.permission (key) on delete restrict,
  primary key (role_key, permission_key)
);
create index role_permission_by_permission on app.role_permission (permission_key, role_key);
```

### 3.4 `app.membership` (changed; migration 39)

```sql
-- F8 (research): Postgres won't retype a column used by a trigger definition
drop trigger membership_assert_admins on app.membership;
alter table app.membership alter column role drop default;
alter table app.membership alter column role type text using role::text;
alter table app.membership alter column role set default 'org_admin';
alter table app.membership add constraint membership_role_fkey
  foreign key (role) references app.role (key) on delete restrict;
alter table app.membership add constraint membership_id_org_adult_role_key
  unique (id, organization_id, adult_id, role);                       -- target of team_assignment's composite FK
create constraint trigger membership_assert_admins
  after update of status on app.membership
  deferrable initially deferred for each row
  when (old.status = 'active' and new.status <> 'active')            -- the role test moves into the function (§6.6)
  execute function app.assert_org_admins();
```

- `membership_one_active (organization_id, adult_id, role) where status = 'active'` is rebuilt by the type change. It is unchanged in meaning: one active membership per adult, org and role (FR-010).
- Existing rows hold `'org_admin'`, which is in `app.role` before migration 39 runs (seeded in 38). So the FK can't fail.
- The `role` column keeps its name (research R1).

### 3.5 `app.admin_invite` and its view (changed; migration 39)

```sql
drop view app.admin_invite_v;                                         -- F8: the view selects role
alter table app.admin_invite alter column role drop default;
alter table app.admin_invite alter column role type text using role::text;
alter table app.admin_invite alter column role set default 'org_admin';
alter table app.admin_invite add constraint admin_invite_role_fkey
  foreign key (role) references app.role (key) on delete restrict;
alter table app.admin_invite
  add column team_id  uuid,
  add column position app.team_position;
alter table app.admin_invite add constraint admin_invite_team_fkey
  foreign key (team_id, organization_id) references app.team (id, organization_id) on delete set null (team_id);
alter table app.admin_invite drop constraint admin_invite_close_reason_check;   -- impl: use the generated name
alter table app.admin_invite add constraint admin_invite_close_reason_check
  check (close_reason in ('already_admin', 'already_on_team'));
create index admin_invite_open_by_team on app.admin_invite (team_id)
  where team_id is not null and status in ('pending', 'awaiting_confirmation');

create view app.admin_invite_v with (security_invoker = true) as
  select i.id, i.organization_id, i.role, i.team_id, i.position, i.inviter_kind, i.invited_by_adult_id, i.invitee_name,
         i.status, i.created_at, i.expires_at, i.accepted_by_adult_id, i.accepted_at, i.acceptance_expires_at,
         i.decided_by_adult_id, i.decided_at, i.closed_by_kind, i.closed_by_adult_id, i.closed_at, i.close_reason,
         i.updated_at,
         app.invite_effective_status(i.status, i.expires_at, i.acceptance_expires_at, now()) as effective_status
    from app.admin_invite i;
grant select on app.admin_invite_v to authenticated;
grant select (team_id, position) on app.admin_invite to authenticated;   -- token_hash is still never granted
```

| New column | Purpose | Sensitivity |
|---|---|---|
| `team_id` | the team a team-scoped invite is for (FR-013). Set null only when a team with a **closed** invite is deleted (research R12) | admin (`staff.read`) |
| `position` | head or assistant, for roles with positions (FR-013) | admin (`staff.read`) |

**Shape rules** (trigger `app.enforce_admin_invite_shape()`, §6.5, on insert): the role exists and isn't retired (`SM036`).
- **Team-scoped role**: `team_id` is not null and in the same org (the FK holds the org), and `position` is not null exactly when the role has positions.
- **Org-scoped role**: `team_id` and `position` are both null (`SM009`).

`app.admin_invite_contact` is unchanged. Its 002 rule "readable only with see staff" becomes §4's `staff.read` policy.

### 3.6 `app.team_assignment` (FR-011, FR-017, FR-018; migration 40)

```sql
create table app.team_assignment (
  id                  uuid primary key default gen_random_uuid(),   -- the app supplies it on assign (ADR 0014)
  organization_id     uuid not null,
  team_id             uuid not null,
  membership_id       uuid not null,
  adult_id            uuid not null,                                -- = membership's (FK); for the unique index
  role_key            text not null,                                -- = membership's role (FK); for the unique indexes
  position            app.team_position,                            -- null exactly when the role has no positions (§6.3)
  status              app.assignment_status not null default 'active',
  source_invite_id    uuid references app.admin_invite (id) on delete restrict,
  created_by_adult_id uuid not null references app.adult (id) on delete restrict,
  created_at          timestamptz not null default now(),
  updated_by_adult_id uuid not null references app.adult (id) on delete restrict,
  updated_at          timestamptz not null default now(),
  version             integer not null default 1 check (version >= 1),
  ended_at            timestamptz,
  ended_by_adult_id   uuid references app.adult (id) on delete restrict,
  ended_reason        app.assignment_end_reason,
  check ((status = 'active') = (ended_at is null)),
  check ((status = 'active') = (ended_reason is null)),
  check ((status = 'active') = (ended_by_adult_id is null)),
  foreign key (team_id, organization_id) references app.team (id, organization_id) on delete restrict,
  foreign key (membership_id, organization_id, adult_id, role_key)
    references app.membership (id, organization_id, adult_id, role) on delete restrict
);
create unique index team_assignment_one_head on app.team_assignment (team_id, role_key)
  where status = 'active' and position = 'head';                                  -- SC-007 backstop
create unique index team_assignment_once on app.team_assignment (team_id, adult_id, role_key)
  where status = 'active';                                                        -- "already on this team"
create index team_assignment_active_by_adult on app.team_assignment (adult_id) where status = 'active';
create index team_assignment_active_by_team on app.team_assignment (team_id) where status = 'active';
create index team_assignment_by_membership on app.team_assignment (membership_id) where status = 'active';
create index team_assignment_by_org on app.team_assignment (organization_id);
```

| Column | Purpose | Sensitivity |
|---|---|---|
| `id` | the assignment; client-supplied on assign so a retry is a replay (FR-022) | none |
| `organization_id` | tenant and policy column; equals the team's and the membership's (FKs) | none |
| `team_id` | which team (FR-011); immutable | team |
| `membership_id`, `adult_id`, `role_key` | who, in which role (FR-011); immutable | team |
| `position` | head or assistant (FR-011); changes through §7.3 | team |
| `status`, `ended_*` | FR-011 "ended by and when and why"; ended rows are history (research R7) | admin |
| `source_invite_id` | the invite whose confirmation made it; null when assigned from the picker | admin |
| `created_*`, `updated_*` | FR-011 "who made it and when"; FR-022 names the last changer | admin |
| `version` | FR-022 (ADR 0014); bumped by trigger (§6.4) | none |

Purpose (Key Entities): who coaches what. Readable by holders of `staff.read` in the org, and by that team's active staff for the team's rows (§4).

### 3.7 `audit.entry` (migration 37)

No new column. Staff entries set:
- `team_id` (005's column) when the event concerns one team;
- `subject_adult_id` = the staff person;
- `membership_id` = their membership;
- `invite_id` for invite events.

Replace `entry_action_check` with migration 31's list **plus**:

```
'admin_invite.closed_already_on_team',
'staff.assigned', 'staff.position_changed', 'staff.unassigned', 'staff.stepped_down', 'staff.removed',
'role.defined', 'role.changed', 'role.retired'
```

That is 9 more actions, a superset: every existing row still passes.

### 3.8 Notices (migrations 37, 44, 45)

**To admins** (unchanged kinds, 002 FR-019): the params allowlist in `app.notify_admin` gains `roleLabel`, `teamName`, `seasonName` and `positionLabel` (snapshots, strings). The contract's `NoticeParams` gains the same four optional keys. 002's `admin_*` notices with audience `subject` (awaiting confirmation, confirmed, rejected, joined) go to the invitee **only for admin roles**; a coach invitee gets the `staff_*` notices below instead.

**To staff** (replaces plan SI-5; the user's answer to Q2, 2026-12-02). One notice, audience `subject`, to the staff person, written in the command's transaction:

| Event (command) | Kind | Recipient(s) | Extra params |
|---|---|---|---|
| confirmed (`confirm_admin_acceptance`, team role) | `staff_confirmed` | the new staff member | `actorName`, `orgName`, `roleLabel`, and when a team: `teamName`, `seasonName`, `positionLabel` |
| added to a team (`assign_staff`, including an admin who becomes a coach, SI-19) | `staff_assigned` | the person assigned | `actorName`, `roleLabel`, `teamName`, `seasonName`, `positionLabel` |
| position changed (`set_staff_position`) | `staff_position_changed` | the target **and**, in a swap, the demoted head (two notices) | `actorName`, `roleLabel`, `teamName`, `seasonName`, `positionLabel` (each recipient's **new** position) |
| removed from a team (`unassign_staff`) | `staff_unassigned` | the person removed | `actorName`, `orgName`, `roleLabel`, `teamName`, `seasonName` |
| removed from staff (`remove_staff`) | `staff_removed` | the person removed (one notice, whatever the number of teams) | `actorName`, `orgName`, `roleLabel` |
| invite rejected (`reject_admin_acceptance`, team role) | `staff_invite_rejected` | the accepter | `orgName`, `roleLabel` |
| stepped down (`step_down`) | none | none | none |

- New helper `app.notify_staff(p_recipient uuid, p_kind app.notice_kind, p_org uuid, p_team uuid, p_audit_entry bigint, p_params jsonb)` (migration 45, granted to no role). It calls `app.notify_admin` with audience `'subject'` (same allowlist, same outbox rows per push registration) and sets the notice's `team_id`.
- `app.notice` gains `team_id uuid references app.team (id) on delete set null` (migration 37, nullable, no default) and `create index notice_by_team on app.notice (team_id) where team_id is not null`. It is the notice's target only; the API decides at read time whether the reader may still open it (contracts "Notices").
- `app.notice_purpose(kind)` (replaced in 44): `staff\_%` → `'staff_notices'`; `admin\_%`, `org_renamed`, `league_renamed` → `'admin_notices'`; others → `'guardian_notices'`.
- `app.record_consent_for` (replaced in 44): `staff_notices` requires one of its two wording versions, `'push.staff_notices.v1'` (the Teams-tab ask) or `'push.staff_notices.invite.v1'` (the ask on the invite acceptance screen; plan D19), and `SM009` otherwise, as `admin_notices` requires its own.
- `app.dispatch_claim` (replaced in 44, **drop and create**: its result gains `notice_kind app.notice_kind`, so the API picks the push body, contracts "Push"; re-granted to `api_service`). The consent join is unchanged: the purpose comes from `app.notice_purpose(n.kind)`, so a staff push is sent only with this phone's latest `staff_notices` consent granted (ADR 0009). `admin_notices` consent never covers a staff notice, and the other way round, so an admin who also coaches has two independent choices.

## 4. RLS (migration 42)

Every policy that read a role-shaped function is dropped and recreated. **No policy names a role key** (FR-003; pinned by `037` §10.4).

| Table | Policy | Before (002/004/005) | After |
|---|---|---|---|
| `app.league` | `league_select` | `id in my_admin_league_ids_mfa()` | `id in (select authz.my_admin_area_league_ids_mfa())` |
| `app.organization` | `organization_select` | `id in my_admin_org_ids_mfa()` | `id in (select authz.my_admin_area_org_ids_mfa())` |
| `app.membership` | `membership_select` | org in `my_admin_org_ids_mfa()` or own row | `organization_id in (select authz.my_org_ids_with('staff.read')) or adult_id = (select authz.current_adult_id())` |
| `app.admin_invite` | `admin_invite_select` | org in `my_admin_org_ids_mfa()` | `organization_id in (select authz.my_org_ids_with('staff.read'))` |
| `app.admin_invite_contact` | `admin_invite_contact_select` | same | `organization_id in (select authz.my_org_ids_with('staff.read'))` |
| `app.mfa_factor` | `mfa_factor_select` | own or `my_co_admin_adult_ids()` | `adult_id = (select authz.current_adult_id()) or adult_id in (select authz.my_mfa_managed_adult_ids())` |
| `app.adult` | `adult_select` | self, co-guardians, `my_co_admin_adult_ids()` | self, co-guardians, `id in (select authz.my_staff_adult_ids())` |
| `audit.entry` | `audit_entry_select` | own children's, or `organization_ids && my_admin_org_ids_mfa()` | `child_id in (select authz.my_active_child_ids()) or organization_ids && array(select authz.my_org_ids_with('activity.read'))` |
| `app.season` | `season_select` | org in `my_admin_org_ids_mfa()` | `organization_id in (select authz.my_org_ids_with('season_setup.read'))` |
| `app.division` | `division_select` | same | same as season |
| `app.team` | `team_select` | same | same as season |
| `app.team_assignment` | `team_assignment_select` (new) | n/a | `organization_id in (select authz.my_org_ids_with('staff.read')) or (adult_id = authz.current_adult_id() and team_id in (select authz.my_team_ids_with('own_teams.read')))` (narrowed in 49: a coach reads only their own active row; the team's people come through `app.my_team_people`) |
| `app.permission` | `permission_select` (new) | n/a | `true` (authenticated only) |
| `app.role` | `role_select` (new) | n/a | `true` (authenticated only) |
| `app.role_permission` | `role_permission_select` (new) | n/a | `true` (authenticated only) |

```sql
alter table app.permission enable row level security;
alter table app.role enable row level security;
alter table app.role_permission enable row level security;
alter table app.team_assignment enable row level security;
grant select on app.permission, app.role, app.role_permission, app.team_assignment to authenticated;
```

No DML grant on any new table to any role.

**Why admins are exactly unchanged** (FR-007, SC-004):
- `org_admin` holds all seven permissions. Every permission named above, apart from `own_teams.read`, needs MFA. So an admin with a fresh check reads exactly what `my_admin_org_ids_mfa()` gave them, and an admin without one reads nothing.
- `adult_select` and `mfa_factor_select` select the same adults on today's data, where every membership is `org_admin`.

**What a coach reads** (FR-009):
- their own membership rows;
- their teams' `team_assignment` rows;
- the three definition tables.

Everything else in FR-009 comes through §7.3's read functions.

## 5. Authorization functions (migration 41)

All `stable security definer set search_path = ''`. They read live, nothing is cached (ADR 0002), and they are granted to `authenticated` and `api_service`.

```sql
create function authz.my_org_ids_with(p_permission app.permission_key) returns setof uuid
language sql stable security definer set search_path = '' as $$
  with f as materialized (select authz.mfa_fresh() as fresh),
       p as (select x.needs_mfa from app.permission x where x.key = p_permission)
  select distinct m.organization_id
    from app.membership m
    join app.role_permission rp on rp.role_key = m.role and rp.permission_key = p_permission
   cross join p cross join f
   where m.adult_id = authz.current_adult_id() and m.status = 'active'
     and (not p.needs_mfa or f.fresh)
$$;

create function authz.my_org_ids_holding(p_permission app.permission_key) returns setof uuid   -- MFA ignored
  -- as above without f and the needs_mfa clause

create function authz.has_permission(p_org uuid, p_permission app.permission_key) returns boolean
  -- coalesce(p_org in (select authz.my_org_ids_with(p_permission)), false)
create function authz.holds_permission(p_org uuid, p_permission app.permission_key) returns boolean
  -- coalesce(p_org in (select authz.my_org_ids_holding(p_permission)), false)

create function authz.my_admin_area_org_ids() returns setof uuid                -- the Admin tab; MFA ignored
  -- distinct m.organization_id of my active memberships whose role holds any permission with area = 'admin'
create function authz.my_admin_area_org_ids_mfa() returns setof uuid
  -- the same, counting only permissions usable now: (not p.needs_mfa or fresh)
create function authz.my_admin_area_league_ids_mfa() returns setof uuid
  -- select distinct o.league_id from app.organization o where o.id in (select authz.my_admin_area_org_ids_mfa())

create function authz.my_team_ids_with(p_permission app.permission_key) returns setof uuid
language sql stable security definer set search_path = '' as $$
  with f as materialized (select authz.mfa_fresh() as fresh),
       p as (select x.needs_mfa from app.permission x where x.key = p_permission)
  select distinct a.team_id
    from app.team_assignment a
    join app.membership m on m.id = a.membership_id and m.status = 'active'
    join app.role_permission rp on rp.role_key = m.role and rp.permission_key = p_permission
    join app.team t on t.id = a.team_id and t.archived_at is null
    join app.season s on s.id = t.season_id and s.archived_at is null
   cross join p cross join f
   where a.adult_id = authz.current_adult_id() and a.status = 'active'
     and (not p.needs_mfa or f.fresh)
$$;

create function authz.my_staff_adult_ids() returns setof uuid
  -- select m.adult_id from app.membership m
  --  where m.status = 'active' and m.organization_id in (select authz.my_org_ids_with('staff.read'))
create function authz.my_mfa_managed_adult_ids() returns setof uuid
  -- select m.adult_id from app.membership m join app.role r on r.key = m.role
  --  where m.status = 'active' and r.needs_mfa
  --    and m.organization_id in (select authz.my_org_ids_with('admin_mfa.manage'))
```

Helpers in `app`:

| Function | Returns | Grant |
|---|---|---|
| `app.role_is_admin(p_role text)` | boolean: the role holds `staff.manage` (research R4). `stable security definer` | authenticated (pure function of public definitions) |
| `app.role_requires_mfa(p_role text)` | boolean: `app.role.needs_mfa`, false for an unknown key. Replaces the enum overload in migration 39, so `app.mfa_record_enrollment`'s call `app.role_requires_mfa(m.role)` resolves to it unchanged | none |

**Dropped in migration 46** (after every caller is replaced):
- `authz.my_admin_org_ids()`, `authz.my_admin_org_ids_mfa()`, `authz.my_admin_league_ids_mfa()`, `authz.my_co_admin_adult_ids()`, `authz.is_org_admin(uuid)`, `authz.is_org_admin_mfa(uuid)`;
- `app.require_org_admin(uuid)`, `app.require_org_admin_mfa(uuid)`.

The authz count goes from 15 to 19: 15 − 6 + 10.

## 6. Invariants enforced in the database (migration 43 unless noted)

Commands check first and raise the specific code. The triggers are backstops that hold when a command is bypassed (pgTAP `024`, `025`). All trigger functions are `security definer`.

### 6.1 Role definitions (migration 38)
- `role_mfa_named_pin` CHECK (§3.2): `org_admin` and `treasurer` need MFA (FR-004).
- `app.assert_role_definitions()`: a deferred constraint trigger after insert or update on `app.role` and `app.role_permission`, and after update of `needs_mfa, area` on `app.permission`. At commit it raises `SM031 role_definition_invalid` when any role (a) has `needs_mfa = false` and holds a permission with `needs_mfa = true`, or (b) has `scope = 'team'` and holds a permission with `area = 'admin'` (research R5).
- `app.enforce_role_key()`: before update on `app.role`, `new.key <> old.key` → `SM009`.
- Audit: `role_require_audit` and `role_permission_require_audit` (`audit.require_entry`, deferred).

### 6.2 Retired roles (FR-006)
Trigger `app.enforce_role_open()`: before insert on `app.membership`, on `app.admin_invite` and on `app.team_assignment`. If the role's `retired_at` is not null → `SM036 role_retired`. Updates aren't checked: existing holders keep their rows, and revoke still works.

### 6.3 Assignment shape and freezing
`app.enforce_assignment_rules()` runs before insert or update on `app.team_assignment`:
1. **INSERT**:
   - the membership is `active` and its role's `scope = 'team'` (else `SM038 staff_invariant`);
   - `(position is null) = (role.head_label is null)` (else `SM038`);
   - `status = 'active'` (else `SM038`).
2. **UPDATE**:
   - any change to `organization_id`, `team_id`, `membership_id`, `adult_id`, `role_key` or `source_invite_id` → `SM009`;
   - `old.status = 'ended'` and any change → `SM038` (ended rows are final);
   - position changed to null on a positional role, or to non-null on a role without positions → `SM038`.
3. **Freeze** (INSERT and UPDATE): when the team is archived → `SM030 team_archived`; when its season is archived → `SM026 season_archived`. **Except** an UPDATE whose only changes are `status 'active' → 'ended'` with `ended_reason = 'left_staff'` (plus the `ended_*` and `updated_*` columns and `version`), which Remove from staff makes (research R12).
4. **DELETE**: allowed only when `old.status = 'ended'` (else `SM038`). Only `app.delete_team` deletes (R12).

### 6.4 Version and changed-at bump
`app.bump_version()` (005) is replaced with one more branch, used by the new trigger `team_assignment_bump_version before update on app.team_assignment`:

```sql
elsif tg_table_name = 'team_assignment' then
  v_changed := (new.position, new.status) is distinct from (old.position, old.status);
```

A position change, an end or a swap bumps the affected rows only. The team's version doesn't change (ADR 0014: a child row has its own version).

### 6.5 Invite shape, team limit and head slot (FR-011, US1-4)
- `app.enforce_admin_invite_shape()`, before insert on `app.admin_invite`: the §3.5 shape rules (`SM009`). The team's season or the team itself archived → `SM026` / `SM030`.
- `app.enforce_team_staff_limit()`, before insert on `app.team_assignment`, and before insert or update of `status` on `app.admin_invite` when `new.team_id is not null`:
  - locks the team row `for update`;
  - when the new row counts (an active assignment, or an invite whose effective status is open), counts the **other** active assignments plus open invites for `(team_id, role)`;
  - at 6 or more → `SM034 team_staff_limit`.
- `app.enforce_one_head()`, same triggers and lock: when the new row is head (`position = 'head'` and it counts), and another active head assignment or open head invite exists for `(team_id, role)` → `SM035 position_taken`. It also runs before update of `position` on `team_assignment`, so a swap must demote the old head first (§7.3).
- Unique index `team_assignment_one_head` (§3.6) is the last backstop (`23505`).

### 6.6 Changed 002 invariants
- `app.assert_org_admins()` (replaced): returns early unless `app.role_is_admin(old.role)`. It then requires that at least one active membership of an admin role remains in the org. The operator escape is unchanged (`SM021`).
- `app.enforce_admin_limit()` (replaced; same name and triggers): two pools by `app.role_is_admin(role)`.
  - **Admin roles**: active memberships plus open invites ≤ 10 (`SM017`).
  - **Others**: ≤ 100 (`SM033 staff_limit`).
  - Each count covers only rows of the new row's pool.
- `app.enforce_admin_invite_transition()` (replaced), the same transitions with these rules changed:
  - `pending → awaiting_confirmation` and `pending → confirmed` (operator): the "accepter already holds it" test is "already has an active membership in the role" for org-scoped roles, and "already has an active assignment to `team_id` in the role" for team-scoped roles → `SM007`. The role retired → `SM007`.
  - `pending → revoked` with `close_reason = 'already_on_team'`: the closer (`closed_by_adult_id`) must have an active assignment to the invite's team in its role (else `SM007`). `'already_admin'` keeps 002's test.
  - `awaiting_confirmation → confirmed | rejected`: the decider must hold `staff.manage` in the org: `exists` an active membership of `decided_by_adult_id` whose role holds it (was `role = 'org_admin'`). Confirming a retired role → `SM036`; rejecting is allowed.

### 6.7 Membership end with live assignments
`membership_assert_no_assignments`: a deferred constraint trigger after update of `status` on `app.membership`, when `old.status = 'active' and new.status <> 'active'`. If any `team_assignment` with that `membership_id` is still `active` → `SM038`.

### 6.8 No unaudited change (Principle IV)
`audit.require_entry` constraint triggers on `app.role`, `app.role_permission` and `app.team_assignment` (insert, update, delete). Not on `app.permission`: it is product data seeded by a migration.

### 6.9 Serialisation
- Every org command starts with `app.require_permission(p_org, …)`, which locks the organization row (002's rule). So:
  - the head slot, the team limit and the staff limit are decided one at a time per org;
  - two admins racing for one head slot are ordered by commit, and the loser sees the winner's row (`SM035` on create, `SM022` on a position change).
- `app.step_down` takes the same org lock after locating the assignment.

## 7. Functions

### 7.1 `app.require_permission` (migration 41)

```sql
create function app.require_permission(p_org uuid, p_permission app.permission_key) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_actor();
  if p_org is null or not authz.holds_permission(p_org, p_permission) then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  perform 1 from app.organization o where o.id = p_org for update;
  if not authz.holds_permission(p_org, p_permission) then
    raise exception 'not_found' using errcode = 'SM001';
  end if;
  if (select x.needs_mfa from app.permission x where x.key = p_permission) and not authz.mfa_fresh() then
    raise exception 'mfa_required' using errcode = 'SM016';
  end if;
end $$;
```

Granted to no role.

### 7.2 Existing commands: the permission each now requires (migration 44)

Each function is `create or replace`d with its body unchanged except as noted. The line `perform app.require_org_admin_mfa(…)` becomes `perform app.require_permission(…, '<permission>')`. Signatures marked † change (drop and create in migration 45, §7.3).

| Migration of origin | Function | Permission | Other change |
|---|---|---|---|
| 21 | `app.create_admin_invite` † | `staff.manage` | §7.3 |
| 21 | `app.reshare_admin_invite(uuid, bytea)` | `staff.manage` | none |
| 21 | `app.revoke_admin_invite(uuid)` | `staff.manage` | notices: params gain the role/team snapshot (§3.8) |
| 21 | `app.get_admin_acceptance` † | `staff.manage` | §7.3 |
| 21 | `app.confirm_admin_acceptance` † | `staff.manage` | §7.3 |
| 21 | `app.reject_admin_acceptance(uuid)` | `staff.manage` | subject notice: 002's for admin roles; `staff_invite_rejected` for team roles (§3.8) |
| 21 | `app.remove_admin(uuid)` | `staff.manage` | target membership's role must be an admin role, else `SM015`; "last admin" counts admin-role memberships |
| 21 | `app.leave_org(uuid)` | `staff.manage` | the caller's membership located is the admin-role one (was `role = 'org_admin'`); last-admin as above |
| 21 | `app.reset_admin_mfa(uuid)` | `admin_mfa.manage` | target role must need MFA (`app.role_requires_mfa`), else `SM015` |
| 21 | `app.lookup_admin_invite` † / `app.accept_admin_invite(bytea)` / `app.decline_admin_invite(bytea)` | none (invitee side, as 002) | §7.3 |
| 21 | `app.my_mfa_status()` | none (self) | `admin_org_count` = orgs where I hold a role with `needs_mfa` |
| 21 | `app.admin_invite_awaiting_for_me(uuid)` | none (self) | org in `authz.my_org_ids_holding('staff.manage')` |
| 21 | `app.subject_org_ids(uuid)` | helper | orgs where the adult holds an active membership whose role `needs_mfa` |
| 21 | `app.notify_org_admins(…)` | helper | recipients: active members of the org whose role holds `staff.manage` (`app.role_is_admin`) |
| 21 | `app.notify_subject_orgs_admins(…)` | helper | recipients: holders of `admin_mfa.manage` in the subject's orgs; org choice as 002 |
| 21 | `app.notify_admin(…)` | helper | params allowlist (§3.8); sets `team_id` when called through `app.notify_staff` |
| 21 | `app.notice_purpose(app.notice_kind)` | helper | `staff_*` → `staff_notices` (§3.8) |
| 22 | `app.record_consent_for(…)` | self | `staff_notices` wording rule (§3.8) |
| 22 | `app.dispatch_claim(int)` | `api_service` | drop and create: result gains `notice_kind` (§3.8) |
| 22 | `app.mfa_record_enrollment(…)` | helper | **body unchanged**: `app.role_requires_mfa(m.role)` now resolves to the text overload |
| 29 | `app.create_season`, `update_season`, `archive_season`, `restore_season`, `delete_season`, `add_division`, `update_division`, `remove_division` | `season_setup.manage` | none (`create_season`: migration 35's body) |
| 34 | `app.add_team`, `update_team`, `archive_team`, `restore_team` | `season_setup.manage` | none |
| 34 | `app.delete_team` | `season_setup.manage` | §7.3 (SM032, ended rows) |
| 23 | `ops.create_admin_invite(…)` | operator | "already has an admin" = an active admin-role membership |
| 23 | `ops.remove_admin(uuid)`, `ops.restore_admin(uuid)` | operator | target must be an admin-role membership, else `SM015` |
| 23 | `ops.list_orgs()`, `ops.org_overview(uuid)` | operator | count and list admin-role memberships and admin-role invites only (output unchanged on today's data) |

`app.org_today` keeps no check (it reveals nothing). `app.season_in_org`, `app.division_in_org`, `app.team_in_org` and the audit writers are unchanged.

### 7.3 New and re-signed commands and reads (migration 45)

All `security definer set search_path = ''`, volatile unless marked. Every org command runs **in this order**:
1. `app.require_permission` → `SM001` / `SM016`;
2. (creates) replay check; locate targets in `p_org` → `SM023 gone` (detail names the field when it isn't the path target);
3. `p_expected_version` null → `SM009`; differs → `SM022`;
4. the team's season archived → `SM026`; team archived → `SM030`;
5. role checks: unknown or wrong scope → `SM009`; retired → `SM036`;
6. field validation → `SM009`;
7. `SM037` / `SM035` / `SM034` / `SM033` / `SM017`;
8. write, one audit entry, notices where §8 says so, return.

New error codes (append to 005's table):

| Code | Name | HTTP |
|---|---|---|
| SM031 | role_definition_invalid | 500 `internal` (operator only) |
| SM032 | team_has_staff | 409 `team_has_staff`, body `error.staffCount` (from `detail`) |
| SM033 | staff_limit | 409 `staff_limit` |
| SM034 | team_staff_limit | 409 `team_staff_limit` |
| SM035 | position_taken | 409 `position_taken` |
| SM036 | role_retired | 409 `role_retired` |
| SM037 | already_on_team | 409 `already_on_team` |
| SM038 | staff_invariant | 500 `internal` (backstops only) |

`SM023` gains a variant: `detail = 'adultId'` means the person picked is no longer on staff. The API answers `410 gone` with `fields: { adultId: "gone" }`.

| Function (args) | Returns | Rules |
|---|---|---|
| `app.create_admin_invite(p_org uuid, p_id uuid, p_name text, p_contact_kind app.contact_kind, p_contact_value text, p_token_hash bytea, p_role text default 'org_admin', p_team uuid default null, p_position app.team_position default null)` † | `table(invite_id uuid, replayed boolean)` | `staff.manage`.<br>**Replay**: `p_id` already an invite of `p_org` → `(p_id, true)`, nothing written; `p_id` in another org → `SM009`; `p_id` null → a new id, no replay protection (002 callers).<br>**Role**: unknown or `invitable = false` → `SM009`; retired → `SM036`.<br>**Name and contact**: as 002.<br>**Team-scoped role**: `p_team` located in `p_org` (`SM023`, detail `teamId`), its season or itself archived → `SM026`/`SM030`; `p_position` required exactly when the role has positions (`SM009`); head requested and the head slot taken (active head or open head invite) → `SM035`; 6 already → `SM034` (trigger).<br>**Org-scoped role**: `p_team`/`p_position` must be null (`SM009`); 10/100 limits via trigger.<br>**Audit** `admin_invite.created`, payload §8.<br>**Notices**: `admin_invite_sent` to the org's admins except the actor, params §3.8. |
| `app.lookup_admin_invite(p_token_hash bytea)` † | `table(state text, invite_id uuid, inviter_kind app.admin_inviter_kind, inviter_first_name text, org_name text, league_name text, needs_confirmation boolean, role_key text, role_label text, role_needs_mfa boolean, team_name text, season_name text, position_label text)` | 002's states plus `already_on_team` (team role: the caller is already actively assigned to that team in that role). A retired role → `invalid`. The team columns are null for org roles, and when the team was deleted or archived (then the acceptance screen omits the team line). |
| `app.accept_admin_invite(p_token_hash bytea)` | text | As 002, plus: retired role → `SM007`. Team role and caller already on the team in the role → close `already_on_team` (one `admin_invite.closed_already_on_team` entry), returns `'already_on_team'`. Org role → 002's `already_admin`. Admins are notified as in 002. **The subject** gets `admin_acceptance_awaiting_confirmation` **only for admin roles** (§3.8). |
| `app.get_admin_acceptance(p_invite uuid)` † | 002's columns plus `role_key text, role_label text, role_needs_mfa boolean, team_id uuid, team_name text, season_name text, team_usable boolean, position app.team_position, position_label text, position_available boolean, current_head_name text` | `staff.manage`. `team_usable` = the team exists and neither it nor its season is archived. `position_available` = not (position = head and the head slot is held by an active assignment). `current_head_name` = first and last name of that head, for "Luis Ortega is head coach". |
| `app.confirm_admin_acceptance(p_invite uuid, p_position app.team_position default null)` † | uuid (membership) | `staff.manage`; awaiting confirmation and decider rule (§6.6); retired → `SM036`.<br>**Org role**: exactly 002's insert.<br>**Team role**: (1) the invite → `confirmed`; (2) reuse the accepter's active membership in the role, else insert one (`source_invite_id`); (3) if the team is usable: accepter already active on it → `SM037`; position = invited, but when invited head and the slot is taken: `p_position = 'assistant'` → assistant, else `SM035`; any other non-null `p_position` → `SM009`; insert the assignment (`source_invite_id`, created_by = caller); if not usable: no assignment.<br>**Audit**: one `admin_invite.confirmed` (§8).<br>**Notices**: admins as 002; the new member gets 002's subject notice for an admin role, `staff_confirmed` for a team role (§3.8). |
| `app.assign_staff(p_org uuid, p_id uuid, p_team uuid, p_adult uuid, p_role text, p_position app.team_position)` | `table(assignment_id uuid, replayed boolean)` | `staff.manage`.<br>**Replay**: by `p_id` in `p_org` → `(p_id, true)`; in another org or null → `SM009`.<br>**Team**: `app.team_in_org` (`SM023`); season or team archived → `SM026`/`SM030`.<br>**Role**: must be team-scoped (`SM009`); retired → `SM036`; position as the role requires (`SM009`).<br>**Person**: `p_adult` must have **any** active membership in `p_org` (else `SM023`, detail `adultId`); already active on the team in the role → `SM037`; head taken → `SM035`.<br>**Write**: if the adult has no active membership in `p_role`, insert one (`source_invite_id` null; staff limit by trigger → `SM033`); insert the assignment (team limit by trigger → `SM034`).<br>**Audit**: one `staff.assigned` (`membershipCreated` true/false). **Notice**: `staff_assigned` to the person (§3.8). |
| `app.set_staff_position(p_org uuid, p_assignment uuid, p_expected_version int, p_position app.team_position, p_expected_head uuid)` | int (version after) | `staff.manage`.<br>Assignment of `p_org`, locked, `active` (else `SM023`); version (`SM022`); season/team archived; the role has positions (else `SM009`); `p_position` null → `SM009`.<br>Same position → current version, nothing written.<br>**To head**: `H` = the current active head of `(team, role)`, if any. `H` distinct from `p_expected_head` → `SM022` with `detail = 'head'`. If `H` exists: update `H` to `assistant` first, then the target to `head`.<br>**To assistant**: update the target only (`p_expected_head` ignored).<br>**Audit**: one `staff.position_changed` with the swap (§8). **Notices**: `staff_position_changed` to the target and, in a swap, to the demoted head (§3.8). |
| `app.unassign_staff(p_org uuid, p_assignment uuid, p_expected_version int)` | void | `staff.manage`; located, active, version, archived checks; `status = 'ended'`, `ended_reason = 'removed'`, `ended_by = caller`. One `staff.unassigned`; notice `staff_unassigned` to the person. The membership stays. |
| `app.remove_staff(p_org uuid, p_membership uuid, p_expected_assignment_ids uuid[])` | void | `staff.manage`.<br>Membership of `p_org`, `active` (else `SM023`); its role is an admin role → `SM015`; `p_expected_assignment_ids` null → `SM009`; as a set ≠ the membership's active assignment ids → `SM022` (research: the confirmation text names the teams; plan SI-13).<br>**Write**: end every active assignment (`left_staff`, allowed even when frozen, §6.3); membership `status = 'removed'`, `ended_*`.<br>**Audit**: one `staff.removed` listing the teams. **Notice**: one `staff_removed` to the person. |
| `app.step_down(p_assignment uuid, p_expected_version int)` | void | Actor; the assignment must be the caller's and `active` (else `SM001`); `app.require_permission(<its org>, 'own_teams.read')`; re-lock the row; version (`SM022`); season/team archived → `SM026`/`SM030`; `ended_reason = 'stepped_down'`, `ended_by = caller`. One `staff.stepped_down` (actor = the coach); no notice. The membership stays (FR-018). |
| `app.delete_team(p_org uuid, p_team uuid, p_expected_version int)` (replaced, same signature) | void | 005's rules, then: count = active assignments + open invites on the team; > 0 → `SM032` with `detail = count::text`. Else `delete from app.team_assignment where team_id = t.id and status = 'ended'`, delete the team; `team.deleted.before` gains `endedStaffCount`. |
| `app.my_coached_teams()` (stable) | `table(organization_id uuid, org_name text, league_name text, season_id uuid, season_name text, season_start date, season_end date, season_age_as_of date, division_id uuid, division_name text, division_basis app.division_basis, division_range_from int, division_range_to int, division_weight_limit_lb int, team_id uuid, team_name text, assignment_id uuid, assignment_version int, role_key text, position app.team_position)` | Actor. One row per team in `authz.my_team_ids_with('own_teams.read')` (one per assignment through the role holding it). **Plus** one row with null season/division/team/assignment columns for each org where I hold `own_teams.read` but have no such row (Teams empty state). Ordered by org name, season start, team name, then id. Nothing else. |
| `app.my_team_people(p_team uuid)` (stable) | `table(kind text, first_name text, last_name text, role_key text, position app.team_position, is_me boolean)` | Actor. `p_team` not in `authz.my_team_ids_with('own_teams.read')` → `SM001`. Rows: `kind 'staff'` for each active assignment on the team; `kind 'admin'` for each active admin-role member of the team's org (names only; role_key and position null). No ids of other adults, no contact, no MFA state (FR-009). |

### 7.4 Operator role functions (migration 38; granted to no role in 006)

| Function | Rules |
|---|---|
| `ops.define_role(p_key text, p_label text, p_plural_label text, p_description text, p_needs_mfa boolean, p_scope app.role_scope, p_invitable boolean, p_head_label text, p_assistant_label text, p_sort_order smallint, p_permissions app.permission_key[])` | Insert or update the row (`scope` can't change once a membership or invite uses the role → `SM009`); replace its `role_permission` set with `p_permissions` (distinct). One audit entry: `role.defined` (insert) or `role.changed` (update, only when something differs). `actor_kind 'operator'`, `organization_ids` null, `before`/`after` = `{key, label, pluralLabel, description, needsMfa, scope, invitable, headLabel, assistantLabel, sortOrder, retired, permissions[]}`. FR-004 is checked at commit (§6.1). |
| `ops.retire_role(p_key text)` | Unknown → `SM001`; already retired → no-op. Sets `retired_at`. One `role.retired` entry. |

### 7.5 Grants (migrations 41, 44, 45)

```sql
grant execute on function authz.my_org_ids_with(app.permission_key), authz.my_org_ids_holding(app.permission_key),
  authz.has_permission(uuid, app.permission_key), authz.holds_permission(uuid, app.permission_key),
  authz.my_admin_area_org_ids(), authz.my_admin_area_org_ids_mfa(), authz.my_admin_area_league_ids_mfa(),
  authz.my_team_ids_with(app.permission_key), authz.my_staff_adult_ids(), authz.my_mfa_managed_adult_ids()
  to authenticated, api_service;
grant execute on function app.role_is_admin(text) to authenticated;
grant execute on function
  app.create_admin_invite(uuid, uuid, text, app.contact_kind, text, bytea, text, uuid, app.team_position),
  app.lookup_admin_invite(bytea), app.get_admin_acceptance(uuid), app.confirm_admin_acceptance(uuid, app.team_position),
  app.assign_staff(uuid, uuid, uuid, uuid, text, app.team_position),
  app.set_staff_position(uuid, uuid, int, app.team_position, uuid), app.unassign_staff(uuid, uuid, int),
  app.remove_staff(uuid, uuid, uuid[]), app.step_down(uuid, int),
  app.my_coached_teams(), app.my_team_people(uuid)
  to authenticated;
-- app.require_permission, app.role_requires_mfa(text), trigger functions, ops.define_role, ops.retire_role: no grant.
-- create or replace keeps every other ACL.
```

## 8. Audit payloads and activity (FR-020, FR-021, SC-006)

One `audit.entry` per event, in the command's transaction. Common fields for staff events:
- `actor_kind 'adult'`, `actor_adult_id`, `actor_display_name`;
- `organization_ids = array[p_org]`;
- `subject_adult_id` = the staff person;
- `membership_id`;
- `team_id`, `season_id` and `division_id` when one team is concerned.

Payload keys are camelCase. Every label is a **snapshot**, so history keeps a retired or renamed role's label (FR-006).

Snapshot shapes:
- `role` = `{key, label}`
- `team` = `{id, name}`
- `position` = `{key, label}`, or null when the role has no positions

| `action` | `before` | `after` |
|---|---|---|
| `admin_invite.created` | null | 002's `{inviteeName, status, inviterKind}` **plus** `{role, team (null for org roles), seasonName (null), position (null)}` |
| `admin_invite.accepted`, `.declined`, `.revoked`, `.rejected`, `.link_reissued` | 002's | 002's **plus** `{role, team, seasonName, position}` |
| `admin_invite.closed_already_on_team` | `{status: "pending"}` | `{status: "revoked", closeReason: "already_on_team", role, team, seasonName, position}` |
| `admin_invite.confirmed` | `{status: "awaiting_confirmation"}` | `{status: "confirmed", role, team (null when not usable), seasonName, position (as assigned), requestedPosition (only when it differs), teamArchived (bool), membershipReused (bool), assignmentId (or null)}` |
| `staff.assigned` | null | `{role, team, seasonName, position, assignmentId, membershipCreated}` |
| `staff.position_changed` | `{position}` | `{role, team, seasonName, position, swappedWith: {adultId, name, position} or null}` |
| `staff.unassigned` | `{position, status: "active"}` | `{role, team, seasonName, status: "ended", endedReason: "removed"}` |
| `staff.stepped_down` | `{position, status: "active"}` | `{role, team, seasonName, status: "ended", endedReason: "stepped_down"}` |
| `staff.removed` | `{status: "active", role}` | `{status: "removed", role, teams: [{id, name, seasonName, position}]}` (every assignment ended by this change, season start then team name) |
| `role.defined` / `role.changed` / `role.retired` | the definition or null | the definition (§7.4); `organization_ids` null, so in no org's activity |
| `team.deleted` (changed) | 005's plus `endedStaffCount` | null |

**Notices**: invite events notify admins as 002 FR-019, with §3.8's params. Staff events notify **only the staff person concerned** (§3.8's table; the user's answer to Q2), never the admins: they appear for admins in activity only (FR-021). `staff.stepped_down` writes no notice.

Activity wording is in [contracts/api.md](contracts/api.md) "Org activity".

## 9. FR-024: what later slices add

| Later need | Left in place now | Added by that slice |
|---|---|---|
| Registrar and treasurer (006b) | Roles are rows (`ops.define_role`), `role_mfa_named_pin` already covers `treasurer`, the area model, two staff pools | Two `ops.define_role` calls in a migration; new permissions (`registrations.read`, `payments.read`) as enum labels + rows; their screens. A registrar without MFA would need the Admin gate to skip MFA when no held admin-area permission needs it (plan risk R6) |
| League-scoped roles (007) | `app.role_scope` is an enum | `alter type app.role_scope add value 'league'`; `app.league_membership` (ADR 0010) |
| Background-check status (compliance) | `membership.id` per adult, org and role | A separate sensitive table keyed by membership (Principle II, XII); no column on membership |
| Rosters, payments, registrations | `app.permission_key` enum + `app.permission` row | New permission labels and rows; policies naming them |

Nullable by design now: `admin_invite.team_id`, `admin_invite.position`, `team_assignment.position`, `team_assignment.source_invite_id`, `team_assignment.ended_*`, `role.head_label`, `role.assistant_label`, `role.retired_at`.

## 10. Migration order (each a separate file; 1–35 untouched)

Prefix `20261202000036` … `20261202000047` (any prefix sorting after `…35` works; keep the `_NN_` counter):

36. `…_36_enums_006.sql`: §2, including `consent_purpose 'staff_notices'` and the six `staff_*` notice kinds (no use of the new labels in this file).
37. `…_37_audit_006.sql`: §3.7, the action check; `app.notice.team_id` and its index (§3.8).
38. `…_38_roles_permissions.sql`: §3.1–§3.3; §6.1 triggers; `ops.define_role`, `ops.retire_role`; the permission rows; `select ops.define_role('org_admin', …)` and `('coach', …)` (two `role.defined` entries).
39. `…_39_membership_role_text.sql`: §3.4, §3.5. Also `create function app.role_requires_mfa(text)`, `drop function app.role_requires_mfa(app.membership_role)`, `drop type app.membership_role`.
40. `…_40_team_assignment.sql`: §3.6.
41. `…_41_authz_006.sql`: §5, §7.1, `app.role_is_admin`.
42. `…_42_rls_006.sql`: §4.
43. `…_43_invariants_006.sql`: §6.2–§6.8.
44. `…_44_commands_permissions.sql`: §7.2 (every existing command re-created with its permission); `notice_purpose`, `record_consent_for`, `dispatch_claim` (§3.8).
45. `…_45_commands_staff.sql`: `app.notify_staff`, §7.3, §7.5.
46. `…_46_drop_role_checks.sql`: drop §5's list of old functions. Fails loudly (dependency error) if anything still uses one.
47. `…_47_fix_coach_reads_volatility.sql`: `create or replace` of `app.my_coached_teams()` and `app.my_team_people(uuid)`, still STABLE, reading the actor through the STABLE `authz.current_adult_id()` (same SM001/SM008 refusals as `require_actor`), so the db lint gate passes. Added in T022.
48. `…_48_coached_teams_empty_org.sql`: `app.my_coached_teams()` keeps an org's empty row when none of the coach's assignments are visible (D-I8).
49. `…_49_review_fixes.sql`: review round. `team_assignment_select` narrows the coach branch to the coach's own active row (`adult_id = authz.current_adult_id()`); others come through `app.my_team_people` (FR-009). Confirm and reject refuse the accepter (`SM001`, 002's code), in `app.confirm_admin_acceptance` and the transition trigger. New `app.default_invite_role()` (invitable, live, org-scoped role holding `staff.manage`, by `sort_order` then key; granted to no role): `create_admin_invite` resolves a null `p_role` through it (`SM009`, detail `no_default_role`, when none), `ops.create_admin_invite` names the role, and the `role` column defaults on `membership` and `admin_invite` call it instead of the literal. `app.role_snapshot` (and `invite_snapshot` through it) also freezes `scope`, `isAdmin` and `hasPositions`, so old activity lines keep their wording when a role is edited (FR-006).

**Compat and migration concerns**
- **Existing rows**: memberships and invites hold `org_admin`, which is seeded in 38 before 39 adds the FK. `admin_invite.team_id` and `position` are null for every 002 invite, as an org role requires. No audit row changes (the action check is a superset).
- **The enum-to-text change** (39) rebuilds `membership_one_active` and rewrites two small tables, under an `ACCESS EXCLUSIVE` lock for the migration's duration. Today there are seed rows only. Hosted: there are no real users yet (release blockers), so no downtime concern.
- **002 audit payloads** never stored a role; readers treat a missing `role` as the admin role (contracts "Org activity").
- **Signature changes** (drop and create in 45, one transaction each): `create_admin_invite`, `lookup_admin_invite`, `get_admin_acceptance`, `confirm_admin_acceptance`. The defaults keep 002's argument order valid for `confirm`. `create_admin_invite`'s new parameter order is binding, and the pgTAP helper `tests.make_admin_invite` and the API change with it.
- **Between migrations 39 and 44** the old command bodies keep working: `'org_admin'` literals compare with text. Migration 46 is the point of no return for any caller of the old authz functions. The API and app ship in the same merge.
- **Operator CLI** (`apps/api/src/operator`): no code change. `ops.*` signatures are unchanged, and the outputs are unchanged on today's data.
- **Hosted**: nothing to configure.

## 11. pgTAP world for 006 (extends `tests.seed_world()`; binding for the DB test lane)

`00001_helpers.sql` gains `tests.seed_staff()`, called by `tests.seed_world()` after `tests.seed_teams()`, and as a fifth stage of `tests.seed_world_or_diag()` (`'# 006 SEED FAILED (…)'`). New personas:

| Persona | Profile | Made by |
|---|---|---|
| `luis` | Luis Ortega | invite (hal, O1 3rd–4th Navy, head) → accept → hal confirms |
| `kendra` | Kendra Price | invite (hal, O1 3rd–4th Navy, assistant) → accept → hal confirms |
| `ray` | Ray Dawson | invite (hal, O1 3rd–4th Gold, head) → accept → hal confirms; invite (ida, O3 Mini Stars, head) → accept → ida confirms. Coach in **two orgs in two leagues** |
| `cody` | Cody Webb | invite (dana, O2 8U Navy, assistant) → accept → dana confirms → dana unassigns. Coach **with no team** |
| `rex` | Rex Hale | invite (hal, O1 K–2nd Navy, head) → accept → hal confirms → hal removes from staff. **Removed** coach |
| `ida` (existing) | | hal assigns ida (an O1 + O3 admin) as **assistant on O1 K–2nd Navy** through `app.assign_staff`: the admin-and-coach persona (Marcus) |
| invite "Ashley Moore" | no account | hal invites as assistant on O1 3rd–4th Gold; stays **pending** |

The invites are built through `app.create_admin_invite` / `app.accept_admin_invite` / `app.confirm_admin_acceptance`, acting as the named people with fresh `main` sessions. The new personas are made with `tests.make_user` + `tests.profile`, as in `seed_orgs`. The seed ends with `tests.become_owner(); tests.mark();`.

**Audit entries this adds** (hand count): each invite-accept-confirm chain is 3 entries.
- O1: luis 3, kendra 3, ray 3, rex 3 + `staff.removed` 1, ida `staff.assigned` 1, Ashley `admin_invite.created` 1 = **15**.
- O2: cody 3 + `staff.unassigned` 1 = **4**.
- O3: ray 3 = **3**.
- No org (migration 38, not the seed): `role.defined` ×2.

**Matrix**:
- `tests.matrix_tables()` gains `(27, 'app.permission')`, `(28, 'app.role')`, `(29, 'app.role_permission')` and `(30, 'app.team_assignment')`. The `ext` arrays grow from 12 to 16 cells.
- The persona list gains luis, kendra, ray, cody and rex, from 21 to 26 personas, so 26 × 30 × 4 = **3120** cells.
- SELECT on the new relations:

| Persona | permission | role | role_permission | team_assignment |
|---|---|---|---|---|
| hal (O1, fresh) | 7 | 2 | 8 | **5** (O1: luis, kendra, ray, rex (ended), ida) |
| ida (O1 + O3, fresh) | 7 | 2 | 8 | O1 5 + O3 1 = **6** |
| dana (O2, fresh) | 7 | 2 | 8 | **1** (cody, ended) |
| luis, kendra | 7 | 2 | 8 | **2** each (3rd–4th Navy: luis, kendra) |
| ray | 7 | 2 | 8 | **2** (3rd–4th Gold: ray; Mini Stars: ray) |
| cody, rex | 7 | 2 | 8 | **0** |
| hal_stale, hal_nocheck, jon, kim, lee, mia, olga, alice, bob, gus, evan, fay, nina, alice_revoked | 7 | 2 | 8 | **0** |
| anon, service_role, sm_operator | 42501 | 42501 | 42501 | 42501 |
| api_service | 42501 | 42501 | 42501 | 42501 |

- INSERT/UPDATE/DELETE: 42501 for every persona on the four new relations (no DML grant).
- **Existing cells that change** (the DB lane recomputes them by hand in the matrix comment block **before** writing tests, and pins them in plan "Pinned lists"):
  - `app.membership` for hal, ida and dana (coach memberships of their orgs);
  - `app.admin_invite` / `app.admin_invite_contact` (coach invites);
  - `app.adult` for hal, ida and dana (staff names);
  - `audit.entry` for hal (+15), ida (+15 +3) and dana (+4);
  - `app.notice` for the admins notified by the seed's invite events;
  - `app.notice` for the staff personas (§3.8, hand count): luis 1 (`staff_confirmed`), kendra 1, ray 2 (O1 and O3), cody 2 (`staff_confirmed`, `staff_unassigned`), rex 2 (`staff_confirmed`, `staff_removed`), ida 1 (`staff_assigned`), plus their `push_outbox` rows (one per push registration; the seed registers none for them, so 0);
  - the new coach personas' own rows (membership: own rows only; adult: self only).
- **Hand counts for the cells above** (written by T022 before the tests; `supabase/tests/database/00001_helpers.sql` pins them):
  - `app.membership`: O1 = hal, ida (admin), kim (removed), luis, kendra, ray, rex (removed), ida (coach) = 8; O2 = dana, jon, cody = 3; O3 = ida, ray = 2. hal 8; ida 8 + 2 = 10; dana 3. Own rows only for the rest: luis 1, kendra 1, ray 2, cody 1, rex 1.
  - `app.admin_invite` (= `_v` = `_contact`): O1 gains luis, kendra, ray, rex, Ashley = 10; O2 gains cody = 3; O3 gains ray = 2. hal 10; ida 10 + 2 = 12; dana 3. The coaches see none. (ida's coach role came through `assign_staff`: no invite.)
  - `app.adult` (staff names of active members): hal self + ida + luis, kendra, ray = 5 (rex is removed); ida the same 5 (ray in O3 is the same adult); dana self + jon + cody = 3. The coach personas: 1 (self only).
  - `audit.entry`: hal 27 + 15 = 42; ida 33 + 15 + 3 = 51; dana 14 + 4 = 18. The coach personas 0.
  - `app.notice`: luis 1, kendra 1, ray 2, cody 2, rex 2 (own rows, checked as exact counts); admins stay `own_only`. `push_outbox`: nothing is queued.
  - New relations, ord 27..30: the SELECT table above. `luis`/`kendra` see 2 assignments (the two on 3rd–4th Navy), `ray` 2 (own two), `cody`/`rex` 0.
  - Total cells: 26 personas × 30 relations × 4 operations = 3120.
- `031`, `032`, `034`, `042` and `043` have pinned audit totals that include the seed. Each gains the counts above (plan "Pinned lists").
