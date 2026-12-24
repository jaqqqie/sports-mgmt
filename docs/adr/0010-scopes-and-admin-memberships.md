# 0010. Scopes, admin memberships and the org authorization functions

- Status: Accepted (2026-12-02, amended by 006; amendment by 008a takes effect when 008a merges)
- Date: 2026-11-30
- Feature: specs/002-org-admin-mfa; amended by specs/006-staff-roles and specs/008-league-layer (008a)
- Extends: [0002](0002-tenancy-and-authorization-model.md). Supersedes only 0002's bullet "Later slices add `scopes` (league, org, team; with an ancestor closure table), `memberships(adult_id, scope_id, role, valid_from, valid_to)` …".
- Amended by: [0015](0015-roles-and-permissions-as-data.md) (roles and permissions as data); [0033](0033-leagues-and-clubs-started-in-the-app.md) (anyone can start a league or club; takes effect when 051 merges). See "Amendments" at the end.

## Context

- Hierarchy (user decision 2026-11-30): league → organizations → teams. A league has many orgs; an org belongs to one league; teams belong to one org.
- Constitution I: access **across organizations**, "a league seeing member orgs" included, must go through explicit, scoped, expiring grants recorded in the database. Shared league membership is not enough.
- Slice 002 needs org admins. Later slices need teams (005), and registrar, treasurer (MFA) and coach (team-assigned) (006/006b). League admins (MFA) come in 007.
- 0002 sketched a polymorphic `scopes` table with an ancestor closure table and one `memberships(scope_id)` table.
- The org admin role requires MFA (Additional Constraints), and every admin read and write must be refused without a fresh check (002 FR-006).

## Decision

- **Typed entity tables**: `app.league(id, name)`, `app.organization(id, league_id not null, name)`; 005 added `app.team(id, organization_id not null, …)`. No polymorphic scope table, **no closure table**.
- **Org-level roles in `app.membership(organization_id not null, adult_id, role, status active|removed|left, started_at, ended_at, ended_by_*, source_invite_id, restored_from_id)`**. History rows are kept; re-adding makes a new row. One active membership per adult, org and role.
  - *(Amended 2026-12-02, 006.)* `role` is a text FK to `app.role.key`: roles are rows, not an enum ([0015](0015-roles-and-permissions-as-data.md)).
- **Team-level roles are held through `app.team_assignment`**: `(team_id, organization_id)` → `app.team`, and `(membership_id, organization_id, adult_id, role_key)` → `app.membership`, plus position, status, `ended_*` and a version. One membership per adult, org and role covers any number of teams, in any seasons of the org. A partial unique index allows one active head per team and role.
  - *(Amended 2026-12-02, 006.)* This replaces the earlier sketch of a nullable `team_id` on membership. That sketch needed one membership per team, which breaks "one active membership per adult, org and role", per-org staff limits, "remove from staff ends all assignments at once", and "a coach with no team stays on staff".
- **League-level roles (007) go in a separate `app.league_membership`**. League admins get no org data from it; any league view of member orgs is an explicit grant (constitution I), designed in 007.
- **Invites mirror guardian invites** (hashed token, separate contact table, the same status enum, 7-day expiry, share sheet only). An invite made by the operator needs no confirmation; one made by an admin does.
  - *(Amended 2026-12-02, 006.)* `app.admin_invite` carries `role` (any invitable role), and `team_id` and `position` for team roles. Its table and audit action names are kept for history.
- **Authorization functions** (`authz`, `stable security definer`, `search_path = ''`).
  - 002's set was `my_admin_org_ids()`, `mfa_fresh()`, `my_admin_org_ids_mfa()` (used by every org-data policy), `my_admin_league_ids_mfa()`, `my_co_admin_adult_ids()`, `is_org_admin(org)` and `is_org_admin_mfa(org)`. Commands started with `app.require_org_admin_mfa(org)`.
  - *(Amended 2026-12-02, 006.)* All of these except `mfa_fresh()` are replaced by permission functions: `my_org_ids_with(permission)`, `my_org_ids_holding(permission)`, `has_permission` / `holds_permission`, `my_admin_area_org_ids(_mfa)`, `my_admin_area_league_ids_mfa`, `my_team_ids_with(permission)`, `my_staff_adult_ids`, `my_mfa_managed_adult_ids`. Commands start with `app.require_permission(org, permission)`. Every policy names a permission ([0015](0015-roles-and-permissions-as-data.md)). The refusal codes are unchanged: `SM001` (existence hidden), then `SM016 mfa_required`.
- **MFA**: freshness is `authz.mfa_fresh()` (0011).
  - *(Amended 2026-12-02, 006.)* It applies per **permission**: a permission that needs MFA is usable only with a fresh check, whatever role grants it. `app.role_requires_mfa(role)` reads `app.role.needs_mfa` and decides who must enrol. A role holding an MFA permission must itself need MFA, enforced in the database; `org_admin` and `treasurer` are pinned to need it.
- **Org admins get nothing on family data**: no 001 policy mentions memberships except staff names on `app.adult`.
- **Invariants in the database**:
  - at least one active admin per org once it has had one (deferred trigger; only the operator may remove the last);
  - at most 10 admins plus open invites per org;
  - the invite state machine;
  - audit coverage.
  - *(Amended 2026-12-02, 006.)* "Admin" means a membership in an **admin role**, one that holds `staff.manage`. Staff in other roles have their own limit (100 memberships plus open invites per org).
- **Operator**: SQL functions in schema `ops`, executable only by the login role `sm_operator`, which has no access to `app`/`authz`/`audit` otherwise. A CLI in `apps/api` drives them. Audited with actor `operator` ("Sports app team").
- **Audit**: `audit.entry` gains `organization_ids uuid[]`, `league_id` and `membership_id`. One entry per event even when it concerns several orgs. RLS lets readers of the org's activity (`activity.read`, with a fresh check) read entries whose `organization_ids` overlap their orgs.

## Alternatives considered

- **Polymorphic scopes + closure table (0002's sketch)**: generic, but the only inheritance it computes (league → org) is one the constitution forbids without a grant, and org → team is one column. It also costs a join per policy and integrity by trigger.
- **One membership table with nullable `league_id | organization_id | team_id`**: one table, but every org policy must exclude league rows, and the "league sees nothing implicitly" rule becomes per-policy discipline.
- **A nullable `team_id` on membership for team roles** (this ADR's first draft): rejected in 006, see the amended Decision bullet.
- **Role claims in the JWT**: revocation lags (0002); removal must bite on the next statement (FR-017).
- **Operator via HTTP endpoints or `service_role` SQL**: a superuser path on the internet-facing service, or a role 0002 reserves for the Auth Admin API.

## Consequences

- Every org-scoped table added later has `organization_id not null`, a policy `organization_id in (select authz.my_org_ids_with('<permission>'))`, and matrix rows (ADR 0003).
- 006 replaced the enum with role rows and the role-shaped functions with permission functions (0015). 007 adds `league_membership` and the first cross-org grant table.
- The persona matrix spans 3 orgs in 2 leagues, an admin-and-guardian persona, and (006) coaches, including one in two orgs and one who is also an admin.
- The hosted project needs an `sm_operator` credential held by the founders (release blocker).
- The 04 §4 item 3 RLS benchmark is still open; 006 measures the permission functions' cost in its verification.

## Amendments

- **2026-12-02 (specs/006-staff-roles; accepted with the 006 spec):**
  - (1) Team-level roles are held through `app.team_assignment`, not a nullable `team_id` on membership.
  - (2) `membership.role` and `admin_invite.role` are text FKs to `app.role`.
  - (3) Every access check names a permission; 002's role-shaped authz functions and `require_org_admin(_mfa)` are replaced (0015).
  - (4) MFA applies per permission; `role_requires_mfa` reads the role row.
  - (5) "Admin" in 002's invariants means a role holding `staff.manage`; other staff have a 100 limit.

  The original 002 decisions on typed tables, league memberships, invites, the operator, audit and the at-least-one-admin invariant stand.

- **2026-12-04 (specs/008-league-layer, slice 008a; with the 008 plan):**
  - (6) **An org belongs to at most one league.** `app.organization.league_id` is nullable: a standalone org runs its own seasons, divisions and teams with nothing above it. A league may have no orgs. The org stores only its current league; earlier leagues are known from the audit trail (`org.league_changed`).
  - (7) **Only the operator changes an org's league**, through `ops.set_org_league(org, from, to)` (the CLI's `org:join-league`, `org:leave-league`, `org:move-league`), which refuses unless the org's current league is `from`. Each change is one audit entry and one notice per admin of the org.
  - (8) League-scoped roles, called "007" above, come in 008 (008b); 007 became office staff. The grant design moves with them (008f).

  Everything else stands. League rows remain readable only through `my_admin_area_league_ids_mfa()`, which follows the org's current league per statement.

## Amendment (2026-12-04, specs/008b-league-admin; takes effect when 008b merges)

- (9) **League roles are held in `app.league_membership(league_id, adult_id, role, status, started_at, ended_*, source_invite_id)`**, one active row per person, league and role, kept apart from `app.membership`. Org authz functions read only `app.membership`, league authz functions only `app.league_membership`, so neither role reaches the other's data.
- (10) **League admin invites are `app.league_invite` + `app.league_invite_contact`** (hashed token, separate contact, the invite status enum, 7-day expiry), not rows of `app.admin_invite`. They share the admin invite link and accept screen; `app.invite_target(hash)` says which table holds it. Operator invites need no confirmation; at most 10 league role holders plus open invites per league.
- (11) **A role's scope decides where it may be held**: a trigger refuses a league-scoped role in `membership`, `admin_invite` or `team_assignment`, and any other scope in the league tables.
- (12) **League admins read member organizations' names only**, through `app.league_member_orgs(league)`; the org row's policy is unchanged. Anything more of an org is a grant (008f).
- (13) **Audit**: `audit.entry` gains `league_ids uuid[]`, the leagues whose activity shows the entry (both leagues of a move; each league where an MFA subject holds a role). League activity reads only this column, through the definer read `app.league_activity(league, before_at, before_id, limit)`; `audit_entry_select` has no league branch. Older entries are not backfilled.

## Amendment (2026-12-20, specs/026-no-second-sign-in)

- **No MFA in authorization** (ADR 0026). `authz.mfa_fresh()`, `app.role_requires_mfa` and the `needs_mfa` columns are gone; a permission held through an active membership is usable. League rows are readable through `authz.my_admin_area_league_ids()` (the leagues of `authz.my_admin_area_org_ids()`), which replaces `my_admin_area_league_ids_mfa()`.
