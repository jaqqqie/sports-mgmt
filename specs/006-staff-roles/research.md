# Research: Staff roles, starting with coaches (006)

**Date**: 2026-12-02 · **Plan**: [plan.md](plan.md) · **Spec**: [spec.md](spec.md) (approved 2026-12-02)

Decision / Rationale / Alternatives / Gives up, as in 004 and 005. No new dependency and no outside service. Facts come from the repo (file named) or the spec. **Nothing here is measured.** The limits (6 per team, 100 staff per org, 7-day invites) are the spec's proposed defaults and are kept. Where a cost matters (RLS function cost, a five-tab bar on an iPhone SE) it is marked **unmeasured** and becomes a check in tasks.

Stack as on `main` at 53fcbb5 (after 005 and its retro): Postgres 17 (Supabase CLI 3.4), Hono 4 on Node 22, Expo 58 / RN 0.88, zod 4, TanStack Query 5, pgTAP, Vitest, jest-expo, Maestro (runs paused).

## What the code does today that 006 must change (found while planning)

These facts drive several decisions below. None of them contradicts the spec. Each would be a security bug the moment a second role exists.

| # | Fact (file) | Consequence once a coach membership exists |
|---|---|---|
| F1 | `authz.my_admin_org_ids()` returns orgs for **any** active membership (`…18_authz_002.sql` l.49) | A coach gets the Admin tab (`me.admin.orgCount`, `apps/api/src/db/queries/me.ts` l.23), `GET /v1/admin/orgs` and the 404-vs-403 gate (`requireOrgAdminMfa`, `queries/admin.ts` l.31) |
| F2 | `authz.my_admin_org_ids_mfa()` includes non-MFA roles with **no** freshness check (l.56). Every org-data policy uses it (migrations 19, 27, 32) | A coach reads every league, org, membership, invite, invite contact, season, division, team and audit row of the org (004 plan R7, 005 risk R7) |
| F3 | `app.enforce_admin_limit()` counts **every** active membership and open invite toward 10 (`…20_invariants_002.sql` l.110) | Coaches and coach invites would use up the 10 admin slots |
| F4 | `adminRows` and `openInviteRows` (`queries/admin.ts` l.143, l.165) don't filter by role | Coaches and coach invites would show in the Admins card, and `getAdminDetail` would offer Remove admin on a coach |
| F5 | `app.remove_admin`, `app.reset_admin_mfa` and `ops.remove_admin` accept **any** membership id | Removing a coach through the admin path would leave its team assignments live |
| F6 | `app.enforce_admin_invite_transition` lets only a member with `role = 'org_admin'` decide an acceptance (l.86). `accept`, `lookup` and the trigger treat "already holds the role" as "already admin" | A coach invite to someone who already coaches another team would be closed as "already admin" |
| F7 | `app.admin_invite` stores only the token's SHA-256 (002) | A retried invite create (FR-022) can't return the original link (R10) |
| F8 | `ALTER COLUMN … TYPE` on `membership.role` fails while trigger `membership_assert_admins` has `old.role = 'org_admin'` in its `WHEN`, and while view `app.admin_invite_v` selects `admin_invite.role` (Postgres refuses to retype a column used by a trigger definition or a view) | The enum-to-text migration must drop and recreate both (data-model §8, migration 39) |

---

## R1. Roles are rows; permissions are a fixed enum with a metadata table

- **Decision**:
  - **Permissions**: an enum `app.permission_key` with seven labels, **plus** a table `app.permission(key app.permission_key primary key, description, needs_mfa, area)`. `area` is `'admin'` (used in the Admin tab) or `'teams'` (used in the Teams tab).
  - **Roles**: a table `app.role(key text primary key, label, plural_label, description, needs_mfa, scope app.role_scope, invitable, head_label, assistant_label, sort_order, retired_at, …)`.
  - **Grants**: `app.role_permission(role_key → app.role, permission_key → app.permission)`.
  - **Memberships**: `app.membership.role` and `app.admin_invite.role` change from the enum `app.membership_role` to `text not null references app.role (key) on delete restrict`. The column keeps its name and its default `'org_admin'`. The enum is dropped.
- **Rationale**:
  - Permissions are product-defined and fixed (FR-002). A new permission means new product behaviour, so it ships with a migration and a release anyway. An enum makes a misspelt permission in a policy or a command fail **when the migration runs** (the literal is cast when `CREATE POLICY` parses it). A text key would make it silently grant nothing.
  - The metadata (description, needs MFA, area) needs a row to live in and an FK target, so there is a table beside the enum. A pgTAP check pins that every enum label has exactly one row.
  - Roles are still being negotiated (spec Input) and must change without a release (FR-001, SC-005). So roles are rows, keyed by stable text.
  - Keeping the column name `role` means no change to the many 002 queries that read `m.role`. `'org_admin'` literals still compare correctly against text. `ops.create_admin_invite` inserts without a role and still gets `'org_admin'` from the default, so the operator CLI is untouched. 002 audit payloads never stored a role (checked in migration 21), so history is unaffected.
- **Alternatives**:
  - Keep `app.membership_role` and add labels with `ALTER TYPE … ADD VALUE`: every new role is a migration, and a label can't be removed. This fails "addable, changeable and retirable" (spec Input).
  - Text permissions with an FK and no enum: equal at run time, but a misspelling in a policy is silent. Rejected.
  - A `role_id uuid` FK instead of a text key: the readable key is what the operator, the constitution pin and the audit payloads use. A surrogate adds a join everywhere for nothing. Rejected.
  - Bitmask permissions on the role row: unreadable in policies and in the operator's SQL. Rejected.
- **Gives up**: one enum-to-text column change in 002 tables (F8), and a pinned enum test in `010` is replaced.

## R2. Role definition fields beyond FR-001's list (display only)

- **Decision**: Besides FR-001's fields (key, label, description, needs MFA, scope, invitable, retired, permissions), a role row has:
  - `plural_label`, for section headings: "Coaches", "Admins";
  - `head_label` and `assistant_label`, the position names ("Head coach", "Assistant"). They are null for a role without positions;
  - `sort_order`, the order on the Staff page, in Invite step 1 and on the team page.
- **Rationale**: The spec says the screens show the role's label from its definition and that a new role needs no app release (US5-1, FR-003). The Staff page's "Coaches" heading, the team page's "Coaches" card, "As: Head coach / Assistant" and "Teams without a coach" all contain words that would otherwise be hard-coded in the app for one role key. With these fields a "Team manager" role (US5) renders as "Team managers" with no positions, and the app never names `coach`. This is plan default **SI-2**.
- **Alternatives**: hard-code the coach words in the app (breaks SC-005: a team manager would show "Coaches"); make positions a separate table (no second positional role is in sight).
- **Gives up**: four display columns. The "a"/"an" in "Teams without a coach" comes from a first-letter vowel rule in `@sm/domain` (`withArticle`), which is wrong for words like "umpire". That is acceptable for now and noted in the code.

## R3. Access asks about permissions: one family of `authz` functions, MFA per permission

- **Decision**: These new `authz` functions are all `stable security definer set search_path = ''`. They read memberships, `role_permission` and `permission` live:

  | Function | Returns | MFA |
  |---|---|---|
  | `authz.my_org_ids_with(p app.permission_key)` | orgs where I hold `p` | applied when `p` needs MFA |
  | `authz.my_org_ids_holding(p)` | orgs where I hold `p` | ignored (used to choose 404 vs 403) |
  | `authz.has_permission(org, p)` / `authz.holds_permission(org, p)` | boolean, never null | as above |
  | `authz.my_admin_area_org_ids()` / `_mfa()` | orgs where I hold **any** permission whose `area = 'admin'` | ignored / applied |
  | `authz.my_admin_area_league_ids_mfa()` | leagues of the above | applied |
  | `authz.my_team_ids_with(p)` | teams I'm actively assigned to through a role holding `p`, team and season not archived | applied when `p` needs MFA |
  | `authz.my_staff_adult_ids()` | adults with an active membership in orgs where I have `staff.read` | applied |
  | `authz.my_mfa_managed_adult_ids()` | adults in a role that needs MFA, in orgs where I have `admin_mfa.manage` | applied |

  Commands call one new helper, `app.require_permission(p_org, p)`. It returns `SM001` when I don't hold `p` (existence not revealed), locks the org row, checks again, then returns `SM016` when `p` needs MFA and the session isn't fresh. This is the same order as 002's `require_org_admin_mfa`. The API's gate becomes `requirePermission(tx, orgId, p)`: 404 when not held, 403 `mfa_required` when held but not usable.

  The old functions are dropped in the last migration: `my_admin_org_ids`, `my_admin_org_ids_mfa`, `my_admin_league_ids_mfa`, `my_co_admin_adult_ids`, `is_org_admin`, `is_org_admin_mfa`, `app.require_org_admin`, `app.require_org_admin_mfa`, and the enum overload of `app.role_requires_mfa`. Nothing can call a role-shaped check by accident (FR-003).
- **Rationale**:
  - FR-003 and FR-007: each check names the capability it needs. FR-008: the freshness clause depends on the permission, not on the role that grants it. FR-004 (R5) keeps the two consistent.
  - Admins hold all seven permissions. Six need MFA, so an admin without a fresh check still reads nothing from any org-data table. That keeps "admins exactly unchanged", which `032_mfa_gate` pins. `own_teams.read` doesn't need MFA, so it gives an unchecked admin nothing: an admin has no team assignments unless they also hold a coach membership (Marcus).
  - "Area" (R4) is the one place where a check asks about a property of permissions rather than a single permission. The organization and league rows and the Admin tab belong to whoever uses the Admin area, whatever the mix of admin-area permissions. Naming one permission there would be wrong for 006b's treasurer, who has no `staff.read` but needs the org's name.
- **Performance** (these run in every policy):
  - Policies keep the set form `col in (select authz.f(…))`. The subquery is uncorrelated and the function is `security definer`, so it is never inlined. Postgres evaluates it once per statement as a hashed subplan, as 002 does today.
  - `authz.mfa_fresh()` is evaluated in a `with f as materialized (select authz.mfa_fresh())` CTE inside each MFA-aware function. That is at most once per call instead of once per joined membership row.
  - New indexes: `role_permission_by_permission (permission_key, role_key)`. On `team_assignment`: `(adult_id) where status = 'active'`, `(team_id) where status = 'active'`, `(organization_id)`. `membership_active_by_adult (adult_id, organization_id) where status = 'active'` already exists (002).
  - **Unmeasured**: the cost of the extra joins per statement. T-VERIFY runs `explain (analyze, buffers)` on the season-detail and org-detail reads as hal on the seeded world before and after 006 (quickstart §4). A slowdown above 2× is reported to the user, not silently accepted.
- **Alternatives**:
  - One function per permission (`authz.my_season_setup_read_org_ids()`): seven near-copies. Adding a permission would mean a new function and a new grant. Rejected.
  - `authz.has_permission(organization_id, 'x')` per row in policies: a correlated call per row, which Supabase's RLS guidance warns against (ADR 0002). Rejected.
  - Permission claims in the JWT: revocation lags (ADR 0002). FR-017 says access ends at once. Rejected.
  - Keep `require_org_admin_mfa` and add `require_permission` beside it: two ways to gate a command, and FR-003 forbids one of them. Rejected.
- **Gives up**: every command body is rewritten to call `require_permission` (migration 44 is long, but each change is one line), and several pinned pgTAP lists change (plan "Pinned lists").

## R4. "Admin area" and "admin role" are defined by permissions, not by the key `org_admin`

- **Decision**:
  - **Admin area**: an org is in my Admin area when I hold any permission whose `area = 'admin'`. This drives the Admin tab (`me.admin.orgCount`), `GET /v1/admin/orgs`, notice targets, and read access to the organization and league rows.
  - **Admin role**: a role is an admin role when it holds `staff.manage` (`app.role_is_admin(key)`). Every 002 rule that today says `role = 'org_admin'` now says "admin role":
    - the Admins card and `OrgDetail.admins` / `openInvites`;
    - the 10 admins-plus-invites limit;
    - the last-admin invariant (`SM018`, `SM021`);
    - Remove admin, Leave, and the decider of an acceptance;
    - `notify_org_admins` recipients and "org contacts" on the coach team page;
    - `ops.list_orgs`, `ops.org_overview`, `ops.remove_admin` and `ops.restore_admin`.
  - Staff are memberships in **non-admin** roles. The 100 limit, Remove from staff and the Staff page's sections count only these.
- **Rationale**:
  - FR-003: "Every access check MUST ask about a permission, never a role key." Facts F1, F3, F4 and F5 show that "admin" was implicitly "any membership". It has to become explicit. Expressing it through a permission keeps SC-005 true: a new role "co-president" holding `staff.manage` would behave as an admin without code changes, and a team manager would not.
  - In this slice exactly one role (`org_admin`) holds `staff.manage`, so every 002 behaviour is unchanged on today's data. 002's tests keep passing with only the pinned-name changes.
- **Alternatives**:
  - Keep `role = 'org_admin'` in structural rules: simpler, but a later admin-like role would silently fall outside the last-admin and limit rules.
  - A boolean `is_admin` column on the role: a second source of truth that could disagree with the permissions.
- **Gives up**: "admin" now means "can manage staff". ADR 0015 records this so that 006b doesn't give a non-admin role `staff.manage` by accident.

## R5. FR-004 in the database: a deferred check across role, role_permission and permission, plus a named pin

- **Decision**:
  - A `check (key not in ('org_admin', 'treasurer') or needs_mfa)` on `app.role`. This pins the constitution's two named roles even before `treasurer` exists.
  - A deferred constraint trigger `app.assert_role_definitions()`. It fires after insert or update on `app.role` and on `app.role_permission`, and after update of `needs_mfa` or `area` on `app.permission`. At commit it raises `SM031 role_definition_invalid` when:
    - (a) a role with `needs_mfa = false` holds a permission with `needs_mfa = true`;
    - (b) a team-scoped role holds a permission whose `area = 'admin'`.
  - `app.role.key` is immutable (a `before update` trigger, `SM009`).
  - A role referenced by a membership or invite can't be deleted (FK `on delete restrict`). Its `role_permission` rows cascade with it.
- **Rationale**:
  - FR-004 must hold "when saved", whoever saves. An operator writes the role row and its permissions in one transaction, so the check runs at commit (deferred), the same pattern as 001's `assert_*` triggers.
  - Rule (b) isn't in the spec. Without it, a team-scoped role holding `staff.read` would let a coach of one team read the whole org's staff, which defeats Principle II for team roles. It is recorded as plan default **SI-3**.
  - Checking every role on each change is cheap: there are a handful of rows.
- **Alternatives**: a row-level CHECK (it can't see other tables); checking only in `ops.define_role` (a migration that inserts directly would bypass it).
- **Gives up**: nothing measurable.

## R6. Who changes roles in this slice: migrations calling two owner-only `ops` functions

- **Decision**: `ops.define_role(…)` (insert or update, including the permission set) and `ops.retire_role(p_key)`. Each writes exactly one audit entry (`role.defined`, `role.changed` or `role.retired`) with `actor_kind 'operator'`, `organization_ids` null and before/after holding the full definition. In 006 they are **granted to no role**: only the migration owner runs them. Migration 38 seeds `org_admin` and `coach` through `ops.define_role`. pgTAP `039` defines a "team manager" through it inside the test transaction.
- **Rationale**: FR-005 says operator only, platform-wide, audited with the operator as actor. Spec Assumptions say a migration does it in this slice and CLI commands are a follow-up. Putting the logic in `ops` now means the follow-up is only `ops.require_operator()` plus a grant to `sm_operator`, with no logic change. Null `organization_ids` keeps role changes out of every org's activity (FR-021).
- **Alternatives**: plain `insert` statements in migrations (the audit entry and the permission replacement would be repeated by hand in every future migration); a CLI now (the spec lists it as out of scope).

## R7. Team-level roles go through `app.team_assignment`, not a `team_id` on membership (ADR 0010 amended)

- **Decision**: `app.team_assignment(id, organization_id, team_id, membership_id, adult_id, role_key, position, status, created_*, updated_*, version, ended_at, ended_by_adult_id, ended_reason, source_invite_id)`.
  - **Composite FKs**: `(team_id, organization_id) → team (id, organization_id) on delete restrict` (005 left that key for this), and `(membership_id, organization_id, adult_id, role_key) → membership (id, organization_id, adult_id, role)`. The second uses a new unique key on membership.
  - **Partial unique indexes**: `team_assignment_one_head (team_id, role_key) where status = 'active' and position = 'head'` (SC-007) and `team_assignment_once (team_id, adult_id, role_key) where status = 'active'`.
  - **Ended rows are kept** (history). Deleting a team removes its ended rows first (R12).
- **Rationale**:
  - FR-010/011: one membership per adult, org and role must cover any number of teams in any seasons. A nullable `team_id` on membership would need one membership per team, which breaks `membership_one_active`, the 100 limit, Remove from staff ("ends that staff membership and all its assignments at once"), and "a coach without a team stays on staff".
  - The composite FKs make "an assignment's org, adult and role are its membership's", and "its team is in the same org", database facts, the same technique as 005 R1. The denormalised `adult_id` and `role_key` exist so that the two partial unique indexes can be plain indexes.
  - A team moved to another division keeps its rows, because only `team.division_id` changes (spec Edge "Team moved").
- **Alternatives**: `team_id` on membership (0010's sketch; see above); one assignment table without `membership_id` (then "end the membership and all its assignments" is a join on adult and role, and nothing ties an assignment to the membership it depends on).
- **Gives up**: two redundant columns per assignment and one extra unique key on membership.

## R8. Limits: 6 per team per role and the single head slot count open invites; 100 staff per org

- **Decision**:
  - **Team limit**: trigger `app.enforce_team_staff_limit()` fires before insert on `team_assignment`, and before insert or update of status on `admin_invite` when the invite has a team. It locks the team row and counts active assignments plus open invites for that `(team, role)`. At 6 → `SM034 team_staff_limit`.
  - **Head slot**: trigger `app.enforce_one_head()` on both tables. Under the same lock, an active head assignment or an open head invite for `(team, role)` already present → `SM035 position_taken`. The unique index (R7) is the pure-table backstop.
  - **Org limits**: `app.enforce_admin_limit()` keeps its name and triggers and gets a new body that counts two pools. Admin roles: 10 memberships plus open invites (002, `SM017`). Other roles: 100 (`SM033 staff_limit`). "Open" is 002's effective status (`pending` or `awaiting_confirmation`).
  - The confirm path closes the invite **before** inserting the membership and the assignment (002's "net zero" rule), so a confirm never trips a limit it was already counted in.
- **Rationale**: FR-011 and FR-012 count pending invites. US1-4 treats a pending head invite as holding the head slot. "Per role" (6 coaches and, separately, up to 6 team managers) is plan default **SI-4**. The spec only has coaches.
- **Alternatives**: limits in commands only (a bypassing caller could exceed them); a column for the per-team limit on the role (no second team role yet; adding it later is additive).

## R9. Invites: extend `app.admin_invite` in place; no rename

- **Decision**: `app.admin_invite` gains `team_id uuid` (composite FK to team, `on delete set null (team_id)`) and `position app.team_position`, and `close_reason` admits `'already_on_team'`. The table, the view `app.admin_invite_v`, the routes (`/v1/admin/orgs/{orgId}/invites`, `/v1/admin/invites/{id}/…`, `/v1/admin-invites/…`), the notice kinds `admin_*` and the audit actions `admin_invite.*` all keep their names. Audit payloads gain `role`, `team`, `seasonName` and `position` snapshots. `app.create_admin_invite` gains `p_id` (client id), `p_role`, `p_team` and `p_position`, through a drop and recreate with defaults.
- **Rationale**:
  - FR-013: "002's invite flow, extended", with link rules, revoke, Share again, decline, confirm, notices and audit unchanged.
  - Renaming would touch every 002 query, test, notice FK (`app.notice.admin_invite_id`) and route.
  - Audit action names are **history**: append-only rows can't be renamed (Principle IV). A rename would split one event type across two names forever.
  - The cost of keeping the names is a misleading "admin" in a few identifiers. Comments and ADR 0015 explain it.
- **Edge cases** (FR-006, FR-014, spec Edge Cases):
  - **Retired role**: `create` → `SM036 role_retired`. `lookup` → `invalid`. `accept` → `SM007`. `confirm` → `SM036`. `revoke` and `reshare` work as before.
  - **Accept by someone already on that team in that role**: the invite closes with `close_reason = 'already_on_team'` and one audit entry `admin_invite.closed_already_on_team`. The state returned is `already_on_team`. Someone who already coaches *another* team goes on to `awaiting_confirmation` as normal.
  - **Confirm**:
    - the invite closes first;
    - then the person's active membership in that role is reused, or a new one is made;
    - then one assignment is inserted;
    - all in one transaction with one `admin_invite.confirmed` entry.
  - **Confirm when the head slot was taken meanwhile**: without an override → `SM035 position_taken`, and the app offers "Confirm as assistant" or reject. With `p_position = 'assistant'` → it proceeds and the audit records `requestedPosition: "head"`.
  - **Confirm when the team (or its season) is archived**: membership only, no assignment. The audit records `team: null, teamArchived: true`.
  - **Confirm when the accepter got onto that team meanwhile** → `SM037 already_on_team`. The admin rejects. This is plan default **SI-11**.
  - **Deleting a team with an open invite is refused** (R12), so `team_id` is never nulled on an open invite. `set null` only touches closed invites.
  - **Limits**: the team limit and the head slot are checked on create (R8). The 100 limit is checked by the shared limit trigger.
- **Alternatives**: a new `app.staff_invite` table (duplicates the state machine, token handling, notices and the confirm screen); renaming (above).
- **Gives up**: identifiers say "admin_invite" for coach invites.

## R10. Retrying an invite create: client id, and a replay returns no link

- **Decision**: `AdminInviteCreateRequest` gains `id` (optional; the staff flow always sends it). A replay (same id, same org) returns `200` with `{ invite, inviteUrl: null, shareMessage: null, replayed: true }` and writes nothing. The app then calls 002's `POST /v1/admin/invites/{id}/reshare` and opens the share sheet with that link. The reshare writes 002's `admin_invite.link_reissued` entry, as Share again always has.
- **Rationale**: FR-022 requires a safe retry with client-chosen ids. Only the token's hash is stored (F7), so no replay can return the first link. Re-issuing on replay inside the create command would write a second entry under "create". Making the client choose the token would move token generation, a security-sensitive part of 002, into the app. Reshare already exists, is audited, and kills the lost link.
- **User-visible**: after a lost response and a retry, the activity shows "Dana Whitfield shared a coach invite link again" after the invite line. This is plan default **SI-10**.
- **Alternatives**: client-generated tokens (security review risk); a stored-response table (ADR 0014 rejected it for setup data).

## R11. Coaches read through narrow definer functions; table policies stay closed to them

- **Decision**:
  - **Read functions**: `app.my_coached_teams()` and `app.my_team_people(p_team)` are `stable security definer` and granted to `authenticated`.
    - Both require `own_teams.read` (through `authz.my_team_ids_with`).
    - They return exactly FR-009's columns: org and league names; season name, dates, as-of date and archived flag; division name, basis, range and weight limit; team name; the caller's assignment id, version, role and position; co-staff first and last names, roles and positions; admin-role holders' first and last names.
    - An org where the caller holds `own_teams.read` but has no team returns one row with null team columns. The Teams empty state uses it ("An admin of Boerne Youth Chargers can add you to one").
  - **Table policies**: only one is opened to coaches, `team_assignment_select`, for their own teams' rows. Key Entities: "Readable … by the coaches of that team for its own rows". A coach reads zero rows from league, organization, admin_invite, admin_invite_contact, season, division, team, audit.entry and other adults' rows. Through the existing self clause they read their own membership rows.
- **Rationale**:
  - FR-009 is column-level: division name, range and weight limit, but not `created_by_adult_id`; admins' names, but not their MFA status or phone. RLS is row-level. Opening `season_select`, `division_select`, `team_select` and `adult_select` to coaches would expose every column of those rows, including the adult ids of who created them.
  - SC-004's isolation proof becomes simple: a coach persona reads 0 rows from every org-data table except their own membership rows and their team's assignment rows. The two functions are the only exposure, and each has its own named pgTAP checks.
  - This follows 002's `app.lookup_admin_invite` and `app.get_admin_acceptance`, which are definer reads returning exact columns.
- **Alternatives**: widen each table policy with `or id in (select authz.my_team_ids_with('own_teams.read'))` plus column grants (column grants can't tell an admin from a coach, ADR 0002); a `security_invoker` view (it would still need the table policies opened).
- **Gives up**: the coach reads are two SQL functions to maintain. They return names, never ids of other adults.

## R12. Deleting a team with staff; archived teams and seasons freeze assignments

- **Decision**:
  - **Delete**: `app.delete_team` (replaced) refuses while the team has any **active** assignment or **open** invite: `SM032 team_has_staff`, with the count in `detail`. When it proceeds, it deletes the team's **ended** assignment rows in the same transaction, before the team. They are kept in the audit trail through every `staff.*` entry, and `team.deleted.before.endedStaffCount` records how many there were. Closed invites lose their `team_id` through the FK (`set null`).
  - **Freeze**: in an archived team or an archived season, assignments are frozen by trigger (`SM030` / `SM026`). The one exception is the change Remove from staff makes: ending an assignment with `ended_reason = 'left_staff'`.
- **Rationale**:
  - Spec Edge: "Deleting a team is refused while it has any coach or pending coach invite: 'Remove 3rd–4th Navy's coaches first, or archive it.'" This settles 005 FR-013.
  - Keeping ended rows as history would otherwise make a team undeletable forever after one coach stepped down. That isn't what "any coach" means. Deleting history rows is safe because they are operational rows whose every change already has an audit entry. This is plan default **SI-12**.
  - Spec Edge: "Archived team … coaches stay recorded, read-only", and "Archived season … read-only team pages". Remove from staff must still "end all of his team assignments in the same change" (US2-6), including frozen ones. Otherwise an ended membership would keep active assignments.
- **Alternatives**: cascade-delete all assignments with the team (would delete active coaches without the refusal); refuse while any row, ended included, exists (above).

## R13. The phone learns permissions from `me` and from each org page

- **Decision**:
  - **`MeResponse`**:
    - `admin.orgCount` is now "orgs in my Admin area" (R4). The Admin tab shows while it is above 0, as in 002.
    - New `teams.count` is my active assignments to non-archived teams in non-archived seasons through roles holding `own_teams.read`. The Teams tab shows while it is above 0 (FR-019).
  - **Org responses**: `OrgSummary` and `OrgDetail` gain `permissions: PermissionKey[]`, the permissions usable now in that org. The org page shows each card for its permission:
    - Seasons: `season_setup.read`;
    - Admins card and Staff row: `staff.read`;
    - Activity: `activity.read`.
  - **Buttons** use the `can` objects the API already returns, now computed from the permission as well as the state (for example `can.addTeam` needs `season_setup.manage`; `can.invite` needs `staff.manage`).
  - **Permission keys**: the app knows the fixed list (`PERMISSION_KEYS` in `@sm/contracts`). Role keys never appear in app code. A jest test, `apps/mobile/test/no-role-keys.test.ts`, reads every file under `apps/mobile/src` and fails on the string literals `"org_admin"` and `"coach"`; it runs in `scripts/verify --quick`.
- **Rationale**: FR-003 covers "which tabs, cards and buttons the app shows". Permissions are product-defined, so the app may name them. Roles are data, so it may not. One `me` call already decides the tabs on every app focus (002 `_layout.tsx`).
- **Alternatives**: a separate `GET /v1/me/permissions` (one more round trip on launch for the same data); returning role keys and mapping them in the app (breaks SC-005).

## R14. Mobile structure

- **Decision**:
  - **Team page**: the admin team page takes `…/teams/[teamId]/index.tsx`. 005's `teams/[teamId].tsx` (the edit form or view) moves to `…/teams/[teamId]/edit.tsx` with `git mv`. This is 005 R6's pattern again: Expo Router can't hold both a file and a directory of the same name.
  - **Picker**: `…/teams/[teamId]/add-staff.tsx?roleKey=`.
  - **Coach-on-team sheet**: an in-page modal, as 002's `InviteRowActions`.
  - **Staff screens**: `admin/[orgId]/staff/index.tsx` (Staff page), `staff/[adultId].tsx` (staff member page), `staff/invite/index.tsx` (step 1), `staff/invite/[roleKey].tsx` (step 2 for team-scoped roles). For an org-scoped role, step 1 pushes 002's `admin/[orgId]/invite.tsx` with `roleKey`.
  - **Teams tab**: `app/(tabs)/teams/{_layout,index,[teamId]}.tsx`.
  - **Feature folders**: `features/staff` (admin side) and `features/coach` (Teams tab).
- **Rationale**:
  - The spec's navigation table puts the team page "between division page and Edit team".
  - Static `invite` wins over `[adultId]`, as `seasons/new` does over `[seasonId]`.
  - Step 2 for team roles is new; step 2 for admins is "002's invite form, unchanged" (spec table).
- **Gives up**: 10 of 005's flows and two 005 jest files change their tap path (plan "005 tests that change").

## R15. e2e: written and validated, not run

- **Decision**: new `admin-staff-*`, `coach-*` and `a11y-05-staff-tour` flows, plus edits to 005's flows for the new tap path. Only `pnpm --filter @sm/e2e e2e:validate` runs. Coach invite flows get their link the way 002's do: swipe the share sheet down, open the pending row's sheet, **Share again**, swipe down, **Copy link**, `pbpaste`. Two-person flows (admin invites, coach accepts) use 002's `_lib/sign-out.yaml` / `_lib/switch-user.yaml` on one phone.
- **Rationale**: the user paused simulator and Maestro runs on 2026-12-01 (spec Assumptions "Tests"; memory). 004 and 005 merged on the same terms.
- **Gives up**: navigation, focus and the share-sheet dance are proven only by jest and static validation until runs resume (plan risk R1, release blocker 18).
