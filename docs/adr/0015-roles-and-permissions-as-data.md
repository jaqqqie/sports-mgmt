# 0015. Roles and permissions as data; every access check names a permission

- Status: Accepted (2026-12-03: built and merged with 006 in PR #9; the 007 amendment below takes effect when 007 merges)
- Date: 2026-12-02
- Feature: specs/006-staff-roles; amended by specs/007-office-staff (see "Amendment" at the end)
- Extends: [0002](0002-tenancy-and-authorization-model.md), [0010](0010-scopes-and-admin-memberships.md) (amended by 006 to point here), [0011](0011-admin-mfa.md)

## Context

- The partners are still negotiating which staff roles exist (registrar, treasurer, team manager, …). Adding, changing or retiring a role must not mean rewriting access rules or shipping an app release (006 spec Input, FR-001, FR-003, SC-005).
- 002 modelled roles as an enum `app.membership_role` (`org_admin` only). Its authz functions treat **any** membership as admin:
  - `authz.my_admin_org_ids()` and `my_admin_org_ids_mfa()` return orgs for any active role;
  - the latter applies the MFA check only to roles where `app.role_requires_mfa`;
  - every org-data policy uses it.

  A second role would read the whole org without MFA (004 plan R7, 005 risk R7, 006 research F1–F5).
- Constitution: org admins and treasurers use MFA (Additional Constraints). Principle I: policies call shared authorization functions. Principle II: coaches see only what the spec names. Principle IV: role changes are audited.
- Team-level roles (coach) must cover several teams and seasons with one membership (006 FR-010/011).

## Decision

**Permissions are a fixed, product-defined list.**
- Enum `app.permission_key` plus a metadata table `app.permission(key, description, needs_mfa, area)`.
- `area` is `admin` (used in the Admin tab) or `teams` (the Teams tab).
- 006's seven permissions: `season_setup.read`, `season_setup.manage`, `staff.read`, `staff.manage`, `activity.read`, `admin_mfa.manage`, `own_teams.read`.
- A new permission is a product change: a migration adds the enum label and the row, and code names it.

**Roles are rows.**
- `app.role(key text, label, plural_label, description, needs_mfa, scope org|team, invitable, head_label, assistant_label, sort_order, retired_at)` and `app.role_permission(role_key, permission_key)`.
- `app.membership.role` and `app.admin_invite.role` are text FKs to `app.role.key`.
- Only the operator changes roles, through `ops.define_role` / `ops.retire_role`. Each writes one audit entry with `actor_kind 'operator'` and no organization. In 006 they are called from migrations; a later follow-up grants them to `sm_operator` for the CLI.
- A role referenced by any membership or invite can't be deleted. A retired role can't be invited, granted or newly assigned; existing holders keep it until removed.

**Every access check names a permission, never a role key.**

| Layer | Mechanism |
|---|---|
| Database policies | `organization_id in (select authz.my_org_ids_with('<permission>'))`, plus `my_admin_area_org_ids_mfa()` and `my_admin_area_league_ids_mfa()` for the organization and league rows, `my_team_ids_with('own_teams.read')` for a coach's team rows, `my_staff_adult_ids()` for names, and `my_mfa_managed_adult_ids()` for MFA status. All `stable security definer`, read live, used in set form. |
| Commands | `app.require_permission(org, '<permission>')`: `SM001` when not held (existence hidden), the org-row lock, then `SM016` when the permission needs MFA and the session's check isn't fresh. |
| API | `requirePermission(tx, org, '<permission>')`: 404 when not held, 403 `mfa_required` when held but not usable. |
| App | tabs, cards and buttons come from `me.admin.orgCount` (orgs in my Admin area), `me.teams.count`, `OrgDetail.permissions` and the API's `can` flags. The app knows permission keys (product-defined) but never role keys; a test pins that. |

The role-shaped functions (`my_admin_org_ids*`, `my_co_admin_adult_ids`, `is_org_admin*`, `require_org_admin*`) are dropped.

**MFA is per permission (FR-008), and the database keeps roles consistent with it (FR-004).**
- A deferred constraint trigger refuses, at commit, any role that doesn't need MFA but holds a permission that does. It also refuses a team-scoped role holding an admin-area permission (so a coach can never read org-wide data by role design).
- A CHECK pins `org_admin` and `treasurer` to `needs_mfa`, even before `treasurer` exists.
- `role.needs_mfa` drives who must enrol a factor (0011 unchanged).

**"Admin" is defined by permissions**:
- **Admin area**: an org where I hold any permission whose `area` is `admin` (the Admin tab, the org page, the organization and league rows).
- **Admin role**: a role that holds `staff.manage`. 002's admin rules use this: the Admins card, the 10 admins-plus-invites limit, the last-admin invariant, Remove admin, Leave, who decides an acceptance, and admin notice recipients.
- **Staff**: memberships in non-admin roles. They have their own limit (100 plus invites) and their own removal path.

**Team-scoped roles are held through `app.team_assignment`.** It has composite FKs to the team and to the membership (same org, adult and role), a partial unique index for the single head per team and role, and ended rows kept as history. One membership per adult, org and role covers any number of teams (0010 amended).

**Column-limited reads for low-trust roles go through narrow definer read functions**, not wider table policies. In 006 these are `app.my_coached_teams()` and `app.my_team_people(team)`: they return exactly the columns the spec names and check the permission themselves. Table policies stay closed to those roles, apart from rows that are theirs.

## Alternatives considered

- **Keep the enum and extend it per role**: every role is a migration, a label can't be removed, and policies would still branch on role. That fails "addable, changeable, retirable without rewriting access rules".
- **Text permission keys with an FK only**: equal at run time, but a misspelt permission in a policy silently grants nothing. The enum makes it fail when the migration runs.
- **Permissions or roles in JWT claims**: revocation lags until the token refreshes (0002). Removal must take effect on the next statement.
- **Role-specific functions** (`authz.my_coach_team_ids()`, …): one function per role, which is exactly the coupling this ADR removes.
- **Org-defined custom roles**: deferred. Roles are platform-wide in this slice (006 FR-005). A per-org role table can be added later without changing how checks are written.
- **An external policy engine** (OpenFGA, Cerbos): rejected in 0002 for the same reasons (second source of truth, no SQL list filtering).

## Consequences

- **Adding a role** with existing permissions is one `ops.define_role` call: no policy, function or app change (pinned by 006's pgTAP `039` and API `role-as-data` tests).
- **Adding a permission** is a migration (enum label and row) plus the policies and screens that use it.
- **Every new org-data table** gets a policy naming the permission it needs, a row in the isolation matrix (0003), and commands that start with `app.require_permission`.
- **Giving any role `staff.manage` makes it an admin role.** 006b and later slices must not grant it to a role that shouldn't count toward the 10-admin limit and the last-admin rule.
- **The Admin tab's MFA gate** (002) still asks every Admin-area user for MFA. A non-MFA role with an admin-area permission (a possible registrar in 006b) needs that gate to depend on the permissions held. 006b decides this. *Settled by 007, below.*

## Amendment (2026-12-03, specs/007-office-staff)

- **Admin-area permissions need MFA.** `app.permission` gets `check (area <> 'admin' or needs_mfa)`. 006's deferred trigger already makes a role holding an MFA permission need MFA. So every role that reaches the Admin tab needs MFA, and the gate's "always ask for MFA" is correct by construction. The gate keeps 002's rule, with no permission lookup.
- **Registrar and treasurer** are role rows (`ops.define_role` in migration 51): org scope, `needs_mfa`, invitable, holding only `season_setup.read`. No permission was added for them. `registrations.*` and `payments.*` come with their tables, because an enum label can't be dropped once added.
- **Admin updates go to admin roles only.** The gate's one-time admin-updates prompt and Account's toggle show only when `me.admin.receivesUpdates` is true (I hold a role with `staff.manage`).
- **If a role without MFA ever needs the Admin tab** (a registrar without MFA, if the partners choose it), it needs:
  1. a new permission with `area = 'admin'` and `needs_mfa = false`, which means dropping this CHECK, and
  2. a gate that asks for MFA only when a held admin-area permission needs it (`me.admin.needsMfa`).

  Both together are a product change with their own ADR amendment.
- **RLS cost**: each policy now joins membership, role_permission and permission once per statement. The cost is unmeasured in 006's plan and measured in its verification.
- **Identifiers keep 002's names**: invites for any role still live in `app.admin_invite` with `admin_invite.*` audit actions. History can't be renamed (Principle IV); comments and this ADR explain it.

## Amendment (2026-12-04, specs/008b-league-admin; takes effect when 008b merges)

- **A third area, `league`.** `area in ('admin','teams','league')`; `area not in ('admin','league') or needs_mfa`. Permissions `league.read`, `league_admins.read`, `league_activity.read`.
- **Scope and area must match**: `assert_role_definitions` refuses an org- or team-scoped role holding a league permission and a league-scoped role holding any other. `league_admin` is pinned to `needs_mfa` beside `org_admin` and `treasurer`.
- **League checks**: policies `league_id in (select authz.my_league_ids_with('<permission>'))`; API `requireLeaguePermission` (404 not held, 403 `mfa_required`); app cards by `LeagueDetail.permissions`, the tab by `me.admin.orgCount + me.admin.leagueCount`. "League admin area" = leagues where I hold any league-area permission (`authz.my_league_area_ids()`).
- **The operator's league invite takes its role from data** (`default_league_invite_role`: live, invitable, league-scoped, holding `league_admins.read`); 008e re-points it to the league's manage permission.

## Amendment (Accepted at the 009 plan gate, 2026-12-05, specs/009-registration; takes effect when 009 merges)

- **Two admin-area permissions come with their tables**: `registrations.read` (a season's registration status, link and counts; each registration's child name, birth date and grade, and each current guardian's name, phone and email) and `registrations.manage` (open, close, set the close date; place, move, remove). Both `needs_mfa` (CHECK).
- **Only the org admin role holds them in 009** (user decision 2026-12-05), granted by one `ops.define_role` call in migration 62 (one `role.changed` entry). Registrar and treasurer gain nothing; giving them access later is one `ops.define_role` call, no policy or code change.
- **`assert_role_definitions` refuses two more shapes**: a role holding `registrations.manage` without `registrations.read`, and a role holding either without `season_setup.read` (the registration views hang off the season page and read season and division rows under `season_setup.read`).
- **Policies**: `registration_window_select` = `my_org_ids_with('registrations.read')`; `season_registration_select` = the same `or child_id in my_active_child_ids()` (guardians). Family data reaches registration readers only through the definer reads of [0016](0016-registration-links-and-sharing-child-data.md).
- **Residual**: `audit_entry_select` lets `activity.read` holders read registration entries' payloads (child names, divisions). Today only the org admin role holds `activity.read`, and the org activity API drops registration actions for a reader without `registrations.read`. Giving `activity.read` to a role without `registrations.read` must revisit this.

## Amendment (Accepted at the 010 plan gate, 2026-12-05, specs/010-rosters; takes effect when 010 merges)

- **Admins read rosters with `registrations.read`.** An admin roster is 009's registration data plus the team, and the current team is a column of the registration row that `registrations.read` already reads. No `rosters.read`: it would not separate anything while the team sits on that row.
- **Two permissions come with rosters**:
  - `rosters.manage` (area `admin`, `needs_mfa`): put registered children on teams, move them, take them off. Held by the org admin role only.
  - `own_team_rosters.read` (area `teams`, no MFA, like `own_teams.read`): see each player's name, grade and age on the teams I'm assigned to (team and season not archived, through `authz.my_team_ids_with`). Held by the coach role only.

  Both are granted by `ops.define_role` in migration 65 (two `role.changed` entries). Registrar, treasurer and league admin gain nothing; giving another role either is one `ops.define_role` call.
- **`assert_role_definitions` refuses two more shapes**: `rosters.manage` without `registrations.read`, and `own_team_rosters.read` without `own_teams.read`.
- **Why a separate coach permission**: with `own_teams.read` alone, every future team role that can open its team page (a team parent, a scorekeeper) would read the roster, and withholding it later would need a new label and a change to the read.

## Amendment (Accepted, 011 plan gate, 2026-12-06, specs/011-schedules)

- **Four permissions come with schedules**:
  - `schedules.read` (area `admin`, `needs_mfa`): every team schedule in the org's seasons, the season schedule, and an event's History (who added or changed it);
  - `schedules.manage` (area `admin`, `needs_mfa`): add, change, cancel and delete games and practices on any team;
  - `own_team_schedules.read` (area `teams`): the schedule of the teams I'm assigned to (team and season not archived);
  - `own_team_practices.manage` (area `teams`): practices of the teams I'm assigned to.
- **Grants, in migration 68**:
  - the org admin role gets the two `schedules.*` permissions;
  - the coach role gets `own_team_schedules.read`, and its description changes (011 FR-018);
  - the coach role's **head position** gets `own_team_practices.manage`, through [0017](0017-permissions-by-team-position.md) (permissions by team position);
  - registrar, treasurer and league admin gain nothing.
- **`assert_role_definitions` refuses four more shapes**:
  - `schedules.manage` without `schedules.read`;
  - `schedules.read` without `season_setup.read`;
  - `own_team_schedules.read` without `own_teams.read`;
  - `own_team_practices.manage` (role-wide or by position) without `own_team_schedules.read` role-wide.

  It also refuses 0017's position rules. These include `own_team_schedules.read` granted by position (analyze L3): the schedule audience (`notify_schedule`, `team_event_audience`) reads coaches through `role_permission` only.
- **Coaches and guardians read schedules through column-limited definer reads** (`app.team_schedule`, `team_event_detail`, `my_child_schedules`), gated by `authz.can_read_team_schedule`. They never see who added or changed an event. `app.team_event`'s policy names `schedules.read` only.
- **Commands carry the path they act on**: `p_as = 'org'` checks `schedules.manage`; `'coach'` checks `own_team_practices.manage` on the team and allows practices only. The same adult can act either way, from the Admin tab or the Teams tab.
- **Residual**: `audit_entry_select` lets `activity.read` holders read `team_event.*` entries (event fields and actor names, no child data). The org activity API drops them for a reader without `schedules.read`. Giving `activity.read` to a role without `schedules.read` must revisit this, as with registrations (009 amendment).

## Amendment (Accepted, 012 plan gate, 2026-12-07, specs/012-team-chat)

- **Five permissions come with team chat** (gate Q2):
  - `team_chats.read` (area `admin`, `needs_mfa`): open and read any team chat of the org;
  - `team_chats.moderate` (`admin`, `needs_mfa`): post in any room and remove any post;
  - `chat_reports.manage` (`admin`, `needs_mfa`): receive report notices, read reports with their earlier and removed text, close them;
  - `own_team_chat.participate` (`teams`): be in the room of each team I'm assigned to (read, post, react, report);
  - `own_team_chat.moderate` (`teams`): remove any post in my team's room.
- **Grants, in migration 71**: the org admin role gets the three admin ones; the coach role gets `own_team_chat.participate`; the coach role's **head position** gets `own_team_chat.moderate` ([0017](0017-permissions-by-team-position.md)). Registrar, treasurer and league admin gain nothing. The coach description is unchanged.
- **`assert_role_definitions` refuses**:
  - `team_chats.read` without `season_setup.read`;
  - `team_chats.moderate` or `chat_reports.manage` without `team_chats.read`;
  - `own_team_chat.participate` without `own_teams.read`;
  - `own_team_chat.moderate` (role-wide or by position) without `own_team_chat.participate` role-wide;
  - `own_team_chat.participate` granted by position.
- **Families aren't a role.** Guardians are members through their children's registrations; no permission is involved.
- **Members read rooms through column-limited definer reads** gated by `authz.can_read_chat`. The chat tables' policies name `team_chats.read` and `chat_reports.manage` only.
- **Report recipients are chosen by permission** (holders of `chat_reports.manage`), not by "admin role" (`staff.manage`).
- **Residual**: `audit_entry_select` lets `activity.read` holders read `chat_post.*` and `chat_report.*` entries. These hold ids and names (including who reported), never text. The org activity API doesn't list them. Giving `activity.read` to a role without `chat_reports.manage` must revisit this, as with registrations and schedules.

## Amendment (Accepted, 013 plan gate, 2026-12-13, specs/013-registration-fees; takes effect when 013 merges)

- **Two permissions**, both area `admin`: `fees.read` (see the org's fee setup, each registration's fee state and the fee entries in the activity) and `fees.manage` (connect Stripe, set season fees, mark a fee paid or waived, send a fresh payment link). Both need MFA (`needs_mfa`). Only the org admin role gets them, in the 013 migration. Registrar, treasurer, coach and league admin gain nothing.
- **`assert_role_definitions` refuses** `fees.manage` without `fees.read`.
- **Reads are column-limited**, definer functions gated by `fees.read`. The fee tables' policies name these permissions only. Nothing about money is added to a read a coach or guardian already has beyond the family's own fee state.
- **`audit_entry_select` gains a condition**: a `fee.%` entry is readable through `activity.read` only when the reader also holds `fees.read` in that org (like `registration%` and `registrations.read`). This only removes rows from what `activity.read` holders saw; nobody gains any.

