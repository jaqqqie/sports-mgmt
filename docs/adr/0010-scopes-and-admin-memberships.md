# 0010. Scopes, admin memberships and the org authorization functions

- Status: Proposed
- Date: 2026-11-30
- Feature: specs/002-org-admin-mfa
- Extends: [0002](0002-tenancy-and-authorization-model.md). Supersedes only 0002's bullet "Later slices add `scopes` (league, org, team; with an ancestor closure table), `memberships(adult_id, scope_id, role, valid_from, valid_to)` …".

## Context

- Hierarchy (user decision 2026-11-30): league → organizations → teams. A league has many orgs; an org belongs to one league; teams (003) belong to one org.
- Constitution I: access **across organizations**, "a league seeing member orgs" included, must go through explicit, scoped, expiring grants recorded in the database. Shared league membership is not enough.
- Slice 002 needs org admins; 003 teams; 004 registrar, treasurer (MFA) and coach (team-assigned); 005 league admins (MFA).
- 0002 sketched a polymorphic `scopes` table with an ancestor closure table and one `memberships(scope_id)` table.
- The org admin role requires MFA (Additional Constraints), and every admin read and write must be refused without a fresh check (002 FR-006).

## Decision

- **Typed entity tables**: `app.league(id, name)`, `app.organization(id, league_id not null, name)`; 003 adds `app.team(id, organization_id not null, …)`. No polymorphic scope table, **no closure table**.
- **Org-level roles in `app.membership(organization_id not null, adult_id, role app.membership_role, status active|removed|left, started_at, ended_at, ended_by_*, source_invite_id, restored_from_id)`**. `role` is an extendable enum (`org_admin` now). 004's team-assigned roles add a nullable `team_id` with a composite FK to `(team.id, team.organization_id)`, so every membership still names its org. History rows are kept; re-adding makes a new row.
- **League-level roles (005) go in a separate `app.league_membership`**. League admins get no org data from it; any league view of member orgs is an explicit grant (constitution I), designed in 005.
- **Admin invites mirror guardian invites** (hashed token, separate contact table, the same status enum, 7-day expiry, share sheet only). An invite made by the operator needs no confirmation; one made by an admin does.
- **Authorization functions** (`authz`, `stable security definer`, `search_path = ''`):
  - `authz.my_admin_org_ids()`: active memberships, no MFA (Admin tab, notice targets, 404-vs-403);
  - `authz.mfa_fresh()`: this session passed the MFA check within 7 days with a still-trusted factor (ADR 0011);
  - `authz.my_admin_org_ids_mfa()`: `my_admin_org_ids()` for roles where `app.role_requires_mfa(role)`, only when `mfa_fresh()`; **every org-data RLS policy uses this one**;
  - `authz.my_admin_league_ids_mfa()`, `authz.my_co_admin_adult_ids()`, `authz.is_org_admin(org)`, `authz.is_org_admin_mfa(org)`.
  - Commands start with `app.require_org_admin_mfa(org)`: `SM001` (not an admin; existence hidden), then `SM016 mfa_required`.
- **MFA per role**: `app.role_requires_mfa(role)` is the single switch; `org_admin` and (004) `treasurer` are true. A role that doesn't require MFA is served by the same functions without the freshness clause.
- **Org admins get nothing on family data**: no 001 policy mentions memberships except co-admin names on `app.adult`.
- **Invariants in the database**: at least one active admin per org once it has had one (deferred trigger; only the operator may remove the last), at most 10 admins plus open invites per org, the admin-invite state machine, audit coverage.
- **Operator**: SQL functions in schema `ops`, executable only by the login role `sm_operator`, which has no access to `app`/`authz`/`audit` otherwise; a CLI in `apps/api` drives them. Audited with actor `operator` ("Sports app team").
- **Audit**: `audit.entry` gains `organization_ids uuid[]`, `league_id`, `membership_id`; one entry per event even when it concerns several orgs; RLS lets MFA-fresh admins read entries whose `organization_ids` overlap their orgs.

## Alternatives considered

- **Polymorphic scopes + closure table (0002's sketch)**: generic, but the only inheritance it computes (league → org) is one the constitution forbids without a grant; org → team is one column. It also costs a join per policy and integrity by trigger.
- **One membership table with nullable `league_id | organization_id | team_id`**: one table, but every org policy must exclude league rows, and the "league sees nothing implicitly" rule becomes per-policy discipline.
- **Role claims in the JWT**: revocation lags (0002); removal must bite on the next statement (FR-017).
- **Operator via HTTP endpoints or `service_role` SQL**: a superuser path on the internet-facing service, or a role 0002 reserves for the Auth Admin API.

## Consequences

- Every org-scoped table added later has `organization_id not null` and a policy `organization_id in (select authz.my_admin_org_ids_mfa())` (or a role-specific variant), plus matrix rows (ADR 0003).
- 004 extends `membership_role` and `role_requires_mfa`; 005 adds `league_membership` and the first cross-org grant table.
- The persona matrix now spans 3 orgs in 2 leagues plus an admin-and-guardian persona.
- The hosted project needs an `sm_operator` credential held by the founders (release blocker).
- The 04 §4 item 3 RLS benchmark becomes relevant as org data grows; still open.
