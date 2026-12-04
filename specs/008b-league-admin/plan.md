# Implementation Plan: League layer, slice 008b: league admin

**Branch**: `008b-league-admin` (from `main` at e6fee52) | **Date**: 2026-12-04 | **Spec**: [spec.md](spec.md) (approved 2026-12-04)

**Status**: Approved 2026-12-04 (gate questions 1–3 as recommended)

**Artifacts**:
- [research.md](research.md): facts F1–F16 read in the code, decisions R1–R14.
- [data-model.md](data-model.md): migrations 58–60, tables, triggers, policies, functions, audit, personal data, the step-5b function list, pgTAP.
- [contracts/api.md](contracts/api.md): endpoints, zod schemas, the path of each new key to the screen, wording, operator CLI.
- [quickstart.md](quickstart.md): run and check locally.
- **ADRs:** amendments to 0010, 0011 and 0015, drafted below; written into `docs/adr` at wrap-up.

## Summary

- **League roles are held in `app.league_membership`**, invited through `app.league_invite` (+ contact table). A trigger keeps league-scoped roles in league tables and org/team roles in org tables (R1, R5).
- **Three league permissions** (`league.read`, `league_admins.read`, `league_activity.read`), area `league`, all needing the second step. One role row, `league_admin`, holds all three. The database refuses cross-scope role definitions (R2, R9).
- **The operator invites, shows and cancels** with `league:invite-admin`, `league:show`, `league:revoke-invite`. The link and the accept screen are 002's; the API dispatches by `app.invite_target` (R1, R8).
- **The Admin tab and gate count leagues**: `me.admin.leagueCount`, `MfaStatus.adminLeagueCount`, league-aware MFA enrolment (R3).
- **League views read names through two definer functions**, so no org-data or adult policy changes. Activity comes from a new `audit.entry.league_ids` column, written by every league-related event, including both leagues of a move and MFA events of league role holders. No backfill (R2, R4).
- **The app gets a sectioned Admin root, a league page, a member list and a league activity page** under `(tabs)/admin/league/[leagueId]/` (R7).

## Technical Context

**Language/Version**: unchanged (TypeScript ~6.0, Node 22.23.5, SQL/PL/pgSQL on Postgres 17, Expo SDK 58 / RN 0.88).

**Primary Dependencies**: none new.

**Storage**: Supabase Postgres. Migrations 58–60. 3 new tables (`league_membership`, `league_invite`, `league_invite_contact`); 1 new column (`audit.entry.league_ids`); 4 enum labels (1 `role_scope`, 3 `permission_key`); 5 audit actions; 1 role row; 5 new authz functions; 14 functions re-created (data-model §6, one of them `authz.my_admin_area_league_ids_mfa`); 13 new `app`/`ops` functions; 2 policies added; `audit_entry_select` unchanged (league activity through `app.league_activity`, research R4a).

**Testing**:
- pgTAP: 4 new files (`075`–`078`), 12 changed (`00001`, `010`, `024`, `025`, `030`, `032`, `037`, `039`, `044`, `058`, `063`, `069`, as tasks.md's pin table); one add-on world `tests.seed_leagues()`.
- Vitest: contracts and domain unit tests; API integration (new `league-admin.test.ts`, `league-isolation.test.ts`; changed `me-teams`, `mfa-enroll`, `office-staff-invite`, `office-staff-remove`, `org-isolation`, `sc005-admin-gate`, `sc006-admin-events`, `role-as-data`, `operator-cli`, `staff-page`, `staff-invite` `.test.ts` and `_util.ts`).
- jest-expo with the fake API, including stack-sim tests.
- 2 Maestro flows written and validated statically, **not run** (simulator paused since 2026-12-01).

**Target Platform / Project Type**: unchanged (iOS 16.4+ and Android 7+ app, API, database; monorepo).

**Performance Goals**: org-data policies unchanged. `league_select` gains one set lookup per statement; `audit_entry_select` is unchanged; unmeasured, no limit set (R12).

**Constraints**: no role key in policies, authz functions, the API or the app (`no-role-literals.sh`, `no-role-keys.test.ts`, pgTAP `037` all add `league_admin`); no simulator or Maestro runs; no notices to league admins (FR-014); release blockers 16–23 stay open.

**Scale/Scope**: 3 migrations; 1 new contracts file + 5 changed; 1 new domain file; 1 new API route file + 1 query file, ~8 API files changed; 4 new mobile routes/screens, ~6 mobile files changed.

## Constitution Check

| Principle | How this plan meets it | Evidence |
|---|---|---|
| I. Tenant isolation | New tables have RLS with policies naming league permissions (`my_league_ids_with`); the contact table is closed. League admins read member org **names** (and their count) only, through `app.league_member_orgs`, never an org table row; no grant table yet (008f). That names-only view without a grant was decided by the user on 2026-12-04 in the settled decisions ("A league admin reads no org data without a grant: only member org names") and re-confirmed at the spec gate (member count shown); no constitution change. League activity has no `audit.entry` policy branch: it is read through `app.league_activity`, which returns projected fields only (research R4a). Org authz functions read `app.membership` only, so a league role reaches no org data, and league functions read `app.league_membership` only (FR-016). | pgTAP `076` (league personas × every relation; SC-002), `030` (3 new relations × 26 personas), `077`; API `league-isolation.test.ts` |
| II. Data minimisation | New personal data: invitee name and the invite contact (separate table, read by no app role, never printed by the CLI), purpose stated in data-model §5. Definer reads return ids, names and dates only; no factor status, no contact. | `010` column grants; `075` |
| IV. Append-only audit | Each invite, accept, decline, cancel and already-admin close writes exactly one entry naming the league; MFA entries name the subject's leagues. The new column is added without touching existing rows; no backfill (R4). | `075`, `078`; `010` (audit actions, mutation triggers unchanged) |
| XI. Accessibility | Card titles are headings; name rows are text, not buttons; rows ≥ 44 pt; focus contract per the spec table (focus on open, Back to the opener); tokens only. **Violation, justified:** the screen-reader pass is deferred to release blocker 24, because simulator runs are paused since 2026-12-01 (user decision). | jest a11y checks on the four new views and the root; stack-sim tests |
| XIII. Mobile-first | Every league admin task in 008b is on the phone; only the operator uses the CLI, as in 002. **Violation, justified:** the phone proof (the two Maestro flows, SC-001's count) is written and validated statically but not run, deferred to release blocker 24 for the same pause. | 2 Maestro flows (unrun) |
| Additional constraints (admin MFA) | Every league permission needs MFA (CHECK); `league_admin` pinned; one factor serves orgs and leagues (ADR 0011 amendment). | `024`, `032`, `mfa-enroll.test.ts` |
| III, V, VI, VII, VIII, IX, X, XII | Not touched: no documents, guardians, messaging to minors, consent, payments, third-party data, league rules or background checks in 008b. | – |
| Roles stay abstract | Access by permission everywhere; the operator invite picks the role from data (`default_league_invite_role`); the app shows role labels from data and gates cards by `LeagueDetail.permissions`. | role-literal scans (shell, jest, pgTAP `037`) extended with `league_admin` |

Two deferrals (XI, XIII) as stated, both tracked in release blocker 24. Nothing for Complexity Tracking.

## Project Structure

### Documentation (this feature)

```text
specs/008b-league-admin/
├── spec.md  plan.md  research.md  data-model.md  quickstart.md
├── contracts/api.md
├── checklists/requirements.md
└── tasks.md            (stage 3)
```

### Source code touched

```text
supabase/migrations/20261204000058_58_enums_008b.sql
supabase/migrations/20261204000059_59_league_admin_schema.sql
supabase/migrations/20261204000060_60_league_admin_commands.sql
supabase/tests/database/{00001_helpers,010,024,025,030,032,037,039,044,058,063,069}_*.sql
supabase/tests/database/{075_league_invites,076_league_isolation,077_league_scope_guards,078_league_audit}.sql
packages/contracts/src/api/{leagues.ts (new),index.ts,admin.ts,account.ts,mfa.ts,staff.ts} (+ tests)
packages/domain/src/{leagueActivity.ts (new),orgActivity.ts (export 3 helpers),index.ts} (+ tests)
apps/api/src/routes/{leagues.ts (new),admin-invites.ts}, src/app.ts
apps/api/src/db/queries/{leagues.ts (new),authz.ts,me.ts,mfa.ts,staff.ts}, src/mfa/service.ts
apps/api/src/operator/{commands.ts,cli.ts}
apps/api/test/integration/{league-admin,league-isolation}.test.ts (new), {me-teams,mfa-enroll,office-staff-invite,office-staff-remove,org-isolation,sc005-admin-gate,sc006-admin-events,role-as-data,operator-cli,staff-page,staff-invite}.test.ts, _util.ts
scripts/checks/no-role-literals.sh
apps/mobile/src/app/(tabs)/_layout.tsx, (tabs)/admin/index.tsx
apps/mobile/src/app/(tabs)/admin/league/[leagueId]/{index,members,activity}.tsx (new)
apps/mobile/src/features/admin/{LeaguePage.tsx,useLeagueQueries.ts (new),ActivityCard.tsx,adminApi.ts}, src/api/keys.ts
apps/mobile/src/app/admin-invite/accept.tsx, src/features/staff/wording.ts
apps/mobile/test/fake-api/{leagues.ts (new),admin.ts,mfa.ts,index.ts}, test/{fixtures,admin-fixtures,office-support}.ts, test/no-role-keys.test.ts
apps/mobile/test/screens/{admin-league-root,admin-league-page,admin-league-stack,admin-accept-league}.test.tsx (new), admin-root.test.tsx, admin-tabs.test.tsx
e2e/flows/admin-008b-us1-league-admin.yaml, admin-008b-us2-dual-role.yaml, e2e/runner/{plans-008b.ts (new),plans.ts,harness.ts}
docs/adr/{0010,0011,0015}-*.md (amendments, at wrap-up), docs/release-blockers.md (wrap-up)
```

**Structure Decision**: the existing monorepo layout. No new package.

## Flows (app)

- **Tab** (`(tabs)/_layout.tsx`): `showAdmin = orgCount + leagueCount > 0`. The gate is 002's: a league-only admin gets setup or check, and never the admin-updates prompt (`receivesUpdates` stays false).
- **Admin root** (`admin/index.tsx`): `useAdminLeagues()` and `useAdminOrgs()` in parallel; render nothing until both have settled. Total 1 → `<LeaguePage root>` or `<OrgPage root>`. Total ≥ 2 → title `Admin`, then the League(s) section, then Organizations, each alphabetical, empty sections hidden. Each row holds a ref and calls `rememberOpener(ref)` (`useReturnFocus`) before `router.push`, so Back focuses it. Total 0 → today's empty card.
- **League page** (`features/admin/LeaguePage.tsx`, used as root and by `league/[leagueId]/index.tsx`): `useLeague(id)` (`GET /v1/admin/leagues/{id}`, refetch on focus). Cards by `permissions`: Member organizations (always, `league.read` opened the page), League admins (`league_admins.read`), League activity (`league_activity.read`). "See all member organizations" and "See all activity" remember their row as opener. Stack title = league name, so the members page's Back bar shows it when it fits; iOS shows "Back" when it doesn't (native header behaviour).
- **Members page** (`league/[leagueId]/members.tsx`): reads `useLeague(id)` (same query; no own endpoint, R6); names as `Text`, not buttons.
- **League activity page** (`league/[leagueId]/activity.tsx`): infinite query over `GET …/activity`, as the org activity page. `ActivityCard.tsx` is split into a generic `ActivityLines({lines: {id, text, at}[]})` used by `OrgActivityList` and a new `LeagueActivityList`; `ActivityCard` takes `title` and `testIDPrefix` (defaults keep the org page's ids).
- **Lost access** (`useLeagueQueries.ts` `handleLeagueGone`): a 404 on a league route → `You no longer have access to <league>.`, drop the league cache, invalidate `me`, `adminLeagues`, `adminOrgs`, go to Kids (as `handleOrgGone`). A 403 `mfa_required` invalidates `mfa` (the gate returns).
- **Accept** (`admin-invite/accept.tsx`): `valid_league` → `LeagueInvitationView` (sentence, role line, second-step line, Accept/Decline); accept `"admin"` → `openAdmin()` (fetch `me`, then the Admin tab: the gate). `already_league_admin` → the closed view with the league wording; the lookup state auto-closes the invite as `already_admin` does today. Decline → Kids.
- **Navigation-stack tests** (`test/screens/admin-league-stack.test.tsx`, `stack-sim.ts`): (1) one league → root is the league page; a second item appears on refetch → the root becomes the list with the stack unchanged (`['/admin']`); back to one → the page again. (2) Root list → league page → Back → `['/admin']`, focus on the league row; same for an org row. (3) League page → members → Back → league page, focus on "See all member organizations"; same for activity. (4) Admin tab pressed on members/activity → `['/admin']`. (5) A link to `/admin/league/<id>` opens over the root. (5b) A link to a league id the person can't read (another league, a standalone org's id, unknown) → the API answers 404 → `handleLeagueGone` shows `You no longer have access to this league.` (no name is cached for it; the league wording, not the org's "You're no longer an admin of …") and lands where `handleOrgGone` lands: Kids (`router.navigate('/(tabs)/kids')`).

## Implementation lanes (for stage 5)

| Lane | Files (single owner) | Depends on |
|---|---|---|
| **DB** | migrations 58–60; every pgTAP file in data-model §8 | none |
| **Contracts + domain + API** | `packages/contracts/*`, `packages/domain/*`, `apps/api/src/**`, `apps/api/test/**`, `scripts/checks/no-role-literals.sh` | contracts: none (land first); API integration tests: DB |
| **Mobile** | `apps/mobile/src/**`, `apps/mobile/test/**`, `e2e/flows/admin-008b-*`, `e2e/runner/{plans-008b,plans,harness}.ts` | the contracts commit (shapes verbatim from contracts/api.md) |
| **Docs** | ADR amendments (0010, 0011, 0015) after the gate; `docs/release-blockers.md` at wrap-up | plan approval |

Order: contracts commit first; then DB, API and mobile in parallel. Tests-first (stage 4) goes to the tester, split the same way. The DB lane owns every pinned list in pgTAP; the Contracts+API lane owns `PERMISSION_KEYS`, the enum tests and the CLI tests.

## Phone flows (written and validated, not run)

1. `admin-008b-us1-league-admin`: operator `league:invite-admin` for HCYFL (four members); open the link, sign in, accept, passkey setup; the Admin root is HCYFL's page (`league-name-heading`, `League · 4 member organizations`); See all member organizations → four names; Back → focus on the See all row. SC-001 counted here.
2. `admin-008b-us2-dual-role`: the Chargers' first admin, then a league invite for the same person; after the check the root shows `League` and `Organizations`; open HCYFL, Back (row focused); open the Chargers, Back.

Both join a new release blocker (24) with the screen-reader pass of the new views at wrap-up.

## Risks

| # | Risk | Likelihood / impact | Mitigation |
|---|---|---|---|
| R1 | Re-creating 14 functions from live bodies drops a later fix | Low / high | Copy from `pg_get_functiondef` after a reset at 57; change only the lines data-model names; review diffs old and new bodies |
| R2 | Dropping and re-creating `write_org_audit` or `my_mfa_status` loses a grant or breaks a caller | Medium / high | `010` pins grants and signatures; `058` pins the result type; grep migrations and `apps/api/src` for every caller before the drop |
| R3 | A policy or read misses a league case (e.g. a league admin reads an org row through `league_select`'s union or an audit row through `league_ids`) | Medium / high | `076` runs every league persona over every relation; `078` pins which actions carry `league_ids` |
| R4 | `GET /v1/roles` or another org read returns the league role and the app shows it in an org picker | Low / medium | API filter + `role-as-data.test.ts`; jest picker test with a league role in the fake world |
| R5 | `030`'s cell count and other pinned lists go red in a lane that doesn't own them | Medium / low | All pgTAP in the DB lane; `PERMISSION_KEYS` tests in the Contracts lane |
| R6 | The root flashes the single page before the second list arrives | Medium / low | Render after both queries settle; jest test with a delayed leagues response |
| R7 | The new pgTAP files lengthen the full check | Medium / low | One add-on world; stage 6 compares pgTAP time with 008a's and reports it |

## ADR amendments (draft; written into `docs/adr` after the gate)

**0010, amendment (2026-12-04, specs/008b-league-admin):**
- (9) **League roles are held in `app.league_membership(league_id, adult_id, role, status, started_at, ended_*, source_invite_id)`**, one active row per person, league and role, kept apart from `app.membership`. Org authz functions read only `app.membership`, league authz functions only `app.league_membership`, so neither role reaches the other's data.
- (10) **League admin invites are `app.league_invite` + `app.league_invite_contact`** (hashed token, separate contact, the invite status enum, 7-day expiry), not rows of `app.admin_invite`. They share the admin invite link and accept screen; `app.invite_target(hash)` says which table holds it. Operator invites need no confirmation; at most 10 league role holders plus open invites per league.
- (11) **A role's scope decides where it may be held**: a trigger refuses a league-scoped role in `membership`, `admin_invite` or `team_assignment`, and any other scope in the league tables.
- (12) **League admins read member organizations' names only**, through `app.league_member_orgs(league)`; the org row's policy is unchanged. Anything more of an org is a grant (008f).
- (13) **Audit**: `audit.entry` gains `league_ids uuid[]`, the leagues whose activity shows the entry (both leagues of a move; each league where an MFA subject holds a role). League activity reads only this column, through the definer read `app.league_activity(league, before_at, before_id, limit)`; `audit_entry_select` has no league branch. Older entries are not backfilled.

**0015, amendment (2026-12-04, specs/008b-league-admin):**
- **A third area, `league`.** `area in ('admin','teams','league')`; `area not in ('admin','league') or needs_mfa`. Permissions `league.read`, `league_admins.read`, `league_activity.read`.
- **Scope and area must match**: `assert_role_definitions` refuses an org- or team-scoped role holding a league permission and a league-scoped role holding any other. `league_admin` is pinned to `needs_mfa` beside `org_admin` and `treasurer`.
- **League checks**: policies `league_id in (select authz.my_league_ids_with('<permission>'))`; API `requireLeaguePermission` (404 not held, 403 `mfa_required`); app cards by `LeagueDetail.permissions`, the tab by `me.admin.orgCount + me.admin.leagueCount`. "League admin area" = leagues where I hold any league-area permission (`authz.my_league_area_ids()`).
- **The operator's league invite takes its role from data** (`default_league_invite_role`: live, invitable, league-scoped, holding `league_admins.read`); 008e re-points it to the league's manage permission.

**0011, amendment (2026-12-04, specs/008b-league-admin):**
- **One factor serves orgs and leagues.** Anyone holding an active role that needs MFA, org- or league-scoped, may enrol (`app.mfa_record_enrollment`); `app.my_mfa_status()` reports `admin_league_count` beside `admin_org_count`; the API refuses `not_admin` only when both are 0.
- **MFA audit names leagues too**: enrolment, lockout and reset entries carry the subject's leagues in `league_ids`, so league activity shows them. Notices are unchanged (org admins only; none to league admins until 008e).
- **A league-only admin's factor is reset only by the operator** (`mfa:reset`) until 008e adds league co-admin reset; org admins' `admin_mfa.manage` still covers org role holders only.

## Questions for the gate

1. **Activity times (FR-012 "dates in America/Chicago").** Org activity shows times in the phone's local time today (`formatWhen`, F13). Recommended: league activity uses the same formatter, so both read alike (same result for anyone in Central time); a Chicago-time formatter for both is a separate change. Alternative: league activity alone in America/Chicago.
2. **Accept screen second-step line for a league invite.** 007's line says "After an admin confirms you…", which is false here (no confirmation). Recommended: "This role needs a second sign-in step. You set it up next, with Face ID or an authenticator app, before you see anything." (007's first sentence + 002's direct-accept sentence.)
3. **An org co-admin resets a dual-role person's factor.** The entry names the person's league, so it shows in league activity. Recommended: the actor reads as 007's "An admin of another organization reset the second sign-in step for Dana Whitfield", so a member org's admin isn't named to the league (FR-015). Alternative: name them.

## Complexity Tracking

None.
