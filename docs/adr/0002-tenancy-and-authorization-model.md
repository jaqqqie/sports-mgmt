# 0002. Tenancy and authorization model

- Status: Accepted (2026-11-29)
- Date: 2026-11-28
- Feature: specs/001-family-profiles

## Context

- The domain is a deep hierarchy: league → org → season → team → roster, plus households, guardians and cross-org verifications.
- Slice 001 has no orgs. It has adults, children (who sit above any org, per 06 §4) and guardianships.
- Constitution I requires shared authorization functions used by RLS, and explicit, expiring, recorded grants for any access across orgs.
- Constitution II requires sensitive data in separate tables.
- Constitution V requires equal access for every guardian, and only the managing guardian can manage other guardians.
- Supabase's RLS guidance: use `SECURITY DEFINER` helpers with an empty `search_path` for cross-table checks, wrap calls in `(select …)`, avoid mutually referencing policies, and don't keep role grants in JWT claims, because they go stale until the token refreshes (04 §2.1).

## Decision

- **Relationship tables are the source of truth for authorization.**
  - Slice 001 has `app.guardianship(child_id, adult_id, relationship, is_managing, status)`.
  - Later slices add `scopes` (league, org, team; with an ancestor closure table), `memberships(adult_id, scope_id, role, valid_from, valid_to)` and explicit cross-org `grants(scope, grantee_org, resource, valid_to)`, as in 04 §2.2.
  - Org-scoped records point at `app.child(id)`. A child never has an `org_id`.
- **Authorization functions live in the `authz` schema.**
  - They are `STABLE SECURITY DEFINER` with `set search_path = ''`.
  - They read relationship tables live, on every statement. Nothing is cached in JWT claims, so removing someone's access takes effect at once.
  - Slice 001 functions: `current_adult_id()` (includes a live-session check), `my_active_child_ids()`, `my_managed_child_ids()`, `my_co_guardian_adult_ids()`, `is_active_guardian(child)` and `is_managing_guardian(child)`.
  - Later slices add `has_scope_role(scope, roles[])` and `has_grant(…)`.
- **RLS is on every table**, with no exemptions.
  - Policies are SELECT-only for `authenticated`. They use the set form, for example `child_id in (select authz.my_active_child_ids())`, so the function is evaluated once per statement. Tables that no app role may read still have RLS enabled, with no policy.
  - Views must be `security_invoker = true`.
- **Writes are command functions.** `app.*` `SECURITY DEFINER` functions check `authz.*`, enforce state rules, and write the audit entry and notices in the same transaction. App roles have no DML grants.
  - The API calls the same `authz.*` functions, for example to choose between 404 and 403. It never re-implements the rules.
- **Invariants live in the database**, not only in code: unique partial indexes, deferred constraint triggers and locking triggers. Examples are exactly one managing guardian and the guardian limit.
- **The sensitivity split** puts each tier in its own table, protected by its own policy. Slice 001 tables:
  - `child` vs `child_sensitive` (date of birth);
  - `adult` (names, visible to co-guardians) vs `adult_private` (phone, self only);
  - `guardian_invite` vs `guardian_invite_contact` (managing guardian only);
  - `audit.entry` vs `audit.entry_sensitive` (no app role).
  - Coaches and volunteers (slice 003) get no policy on a sensitive table unless a spec names the need.
- **Service-role policy**: app code never uses `service_role` for SQL. Its only use is the Auth Admin API, from one module, and each call is audited (ADR 0001). Background work uses `api_service` with narrow grants on its own tables.
- **No external policy engine** (OpenFGA, Cerbos) in year 1.

## Alternatives considered

- **Role claims in the JWT** via a custom access token hook: cheaper per query, but revocation lags up to the token lifetime, which breaks FR-021. Allowed later only for coarse, rarely changing flags such as `platform_admin`.
- **RLS write policies** instead of command functions: multi-row transitions (handoff) and the "exactly one audit entry per event" rule are awkward, and error codes are poor.
- **OpenFGA or Cerbos**: a second source of truth, a sync-bug class, and no SQL list filtering (04 §2.2).
- **Column-level grants for sensitivity**: these can't tell users apart, so they can't express "managing guardian only". They are used only for the secret `token_hash` column.

## Consequences

- One place answers "who can see this": the `authz` schema. It's testable in pgTAP without the API.
- Every new table needs RLS, a policy (or an explicit "no policy"), a row in the isolation matrix (ADR 0003), and command functions for its writes.
- Policy performance depends on indexed relationship lookups. The org-scale RLS benchmark (04 §4 item 3) runs in slice 002.
- Slices 002 to 004 extend this ADR with scopes, memberships, grants and custody restrictions. Those may need superseding ADRs if the shape changes.
