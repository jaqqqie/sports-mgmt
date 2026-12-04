# Tasks: League layer, slice 008b: league admin

**Input**: `specs/008b-league-admin/` (spec, plan, research, data-model, contracts/api.md, quickstart)
**Tests**: required (spec SC-002–SC-005; constitution I and IV). Stage 4 (tester, write mode) authors the tasks marked 🧪 before implementation; each implementing lane makes them pass and removes its `TEMPORARY (stage 4 → 6)` exclusion as its modules land.

Format: `- [ ] Txxx [P?] [Story?] description (file path)`. [P] = different files, no dependency on an unfinished task.

**Lanes (single owner per file, plan "Implementation lanes")**: DB = `supabase/**`; API = `packages/contracts/**`, `packages/domain/**`, `apps/api/**`, `scripts/checks/no-role-literals.sh`; Mobile = `apps/mobile/**`, `e2e/**`; Docs = `docs/**`. Only the orchestrator edits this file.

## Pinned lists and tests the new names hit (stage 3 grep, 2026-12-04)

Grep of the tests for the new names (`league_admin`, `league_membership`, `league_invite`, `league.read`, `league_admins.read`, `league_activity.read`, `leagueCount`, `adminLeagueCount`, `valid_league`, `invite_target`, `league_ids`): only the two catalog lists below; no test uses one as a "doesn't exist" example.

| Pin | Where | Owner |
|---|---|---|
| authz function list "all nineteen authz functions" | `supabase/tests/database/010_catalog_guards.sql:245-249` | DB (T005) |
| enum labels, tables with RLS, column grants, audit actions and `audit.entry` columns, `app` grants to `authenticated`, `ops` function list and grants, `matrix_tables()` coverage | `010_catalog_guards.sql` (incl. :577) | DB (T005) |
| dropped role-shaped function names (must stay absent; `my_admin_league_ids_mfa` ≠ the new names) | `037_permission_gate.sql:199` | DB (check only) |
| `role_mfa_named_pin`, `permission_*` CHECK names and policy/role-key scans | `037_permission_gate.sql`, `024_role_invariants.sql` | DB (T005) |
| `enum_range(null::app.role_scope)` / `role_scope` values | `024_role_invariants.sql`, `025_staff_invariants.sql`, `039_role_as_data.sql`, `044_audit_006.sql`, `069_commands_staff.sql`, `010_catalog_guards.sql` | DB (T005) |
| `entry_action_check` | `044_audit_006.sql` | DB (T005) |
| `my_mfa_status` result type and counts | `032_mfa_gate.sql`, `058_mfa_attestation.sql` (23 hits), `063_mfa_hardening.sql` | DB (T005) |
| `write_org_audit`, `ops.reset_mfa`, `reset_admin_mfa`, `mfa_after_failure`, `mfa_record_enrollment`, `ops.define_role` callers and signatures | `041_audit_002.sql`, `057_commands_admins.sql`, `059_operator.sql`, `021`, `031`, `033`, `035`, `056`, `072` | DB (T005, re-run; edit only signature pins) |
| matrix "26 personas x 30 relations x 4 operations = 3120 cells" | `030_isolation_matrix.sql:12, 85-86`; `00001_helpers.sql` `matrix_tables()` | DB (T005) |
| `PERMISSION_KEYS` "are the 7 keys, in data-model order" | `packages/contracts/test/staff.test.ts:59-60` | API (T006) |
| `MeResponse` / `MfaStatus` exact objects | `packages/contracts/test/api.test.ts` | API (T006) |
| exact `admin: { orgCount, receivesUpdates }` / `adminOrgCount` objects | `apps/api/test/integration/{me-teams,mfa-enroll,office-staff-invite,office-staff-remove,org-isolation}.test.ts` | API (T015) |
| `ops.*` / `mfa_*` helper calls | `apps/api/test/integration/_util.ts`, `sc005-admin-gate`, `sc006-admin-events`, `role-as-data`, `operator-cli` (usage list) | API (T015) |
| `GET /v1/roles` result lists | `apps/api/test/integration/{staff-page,staff-invite,role-as-data}.test.ts` (league role must be absent) | API (T014, re-run) |
| `MeResponse.admin` / `MfaStatus` fixtures (zod-parsed by the fake API) | `apps/mobile/test/{fixtures,office-support,admin-fixtures}.ts`, `test/fake-api/mfa.ts`, `test/screens/{admin-confirm,admin-invite,admin-org-page,admin-root,admin-tabs,tabs-teams,office-gate-account}.test.tsx` | Mobile (T016) |
| `/v1/roles` fakes | `apps/mobile/test/{fake-api/staff,staff-support,office-support,admin-fixtures}.ts` | Mobile (check only) |
| e2e `orgCount` reads | `e2e/runner/plans-00{2,6,7}.ts`, `e2e/flows/TESTIDS.md`, `admin-us2-04-invalid-link.yaml` | Mobile (T022, check only) |

---

## Phase 1: Setup

- [x] T001 DB: on a fresh `supabase db reset` (migrations through 57), dump `pg_get_functiondef` of the 14 "must change" functions (data-model §6) to scratch as the copy source; grep `apps/api/src` for every caller of `write_org_audit` and `my_mfa_status` before either is dropped (plan risk R2).

## Phase 2: Foundational (blocks every story)

- [x] T002 DB: migration `supabase/migrations/20261204000058_58_enums_008b.sql` (data-model §1).
- [x] T003 DB: migration `supabase/migrations/20261204000059_59_league_admin_schema.sql`: permission CHECKs and rows, `role_mfa_named_pin`, `assert_role_definitions`, tables `league_invite`, `league_invite_contact`, `league_membership`, triggers (§2.3), grants and policies (§2.4), `audit.entry.league_ids` and actions (§2.5), authz functions (§2.6), the `league_admin` role row.
- [x] T004 DB: migration `supabase/migrations/20261204000060_60_league_admin_commands.sql`: `write_org_audit` + `subject_league_ids` (§3.1), MFA functions (§3.2), `ops` functions (§3.3), invitee functions and definer reads (§3.4), including `app.league_activity` (the only path to league activity; `audit_entry_select` gets no league branch).
- [x] T005 DB: move T008's files from `supabase/tests/pending-008b/` into `supabase/tests/database/` (helpers pasted into `00001_helpers.sql`) as soon as migrations 58–60 exist, then delete the folder; update the pins listed above in `supabase/tests/database/{00001_helpers,010,024,025,030,032,037,039,044,058,063,069}_*.sql`; add the three tables to `matrix_tables()` in `00001_helpers.sql`. (The `tests.seed_leagues*` and `league_admin_token` helpers are written in T008 by the tester, so the tests-first files fail for the missing schema, not missing helpers.)
- [x] T006 [P] API: contracts per contracts/api.md: new `packages/contracts/src/api/leagues.ts` exported from `api/index.ts`; `PERMISSION_KEYS` + 3 (`api/staff.ts`); `MeResponse.admin.leagueCount` (`api/account.ts`); `MfaStatus.adminLeagueCount` (`api/mfa.ts`); `AdminInviteLookupResponse` + `valid_league`, `already_league_admin` and `AdminInviteAcceptResponse` + `already_league_admin` (`api/admin.ts`); update `packages/contracts/test/{api,staff}.test.ts` pins.
- [x] T007 [P] API: `packages/domain/src/leagueActivity.ts` (`leagueActivitySentence`, data-model §4) reusing `withArticle`, `methodPhrase`, `renamed` exported from `orgActivity.ts`; export from `packages/domain/src/index.ts`; unit tests in `packages/domain/test/`.

## Tests first (stage 4, tester)

- [x] T008 🧪 [P] DB: helpers `tests.seed_leagues()`, `tests.seed_leagues_or_diag()`, `tests.league_admin_token(label)` in `00001_helpers.sql` (research R11), then pgTAP `supabase/tests/database/075_league_invites.sql`, `076_league_isolation.sql`, `077_league_scope_guards.sql`, `078_league_audit.sql`, including the I1 checks: no league admin reads another org's ids or another org's admin's name or id through `audit.entry` or `app.league_activity` (data-model §8; spec FR-001–FR-006, FR-012, FR-013, FR-015–FR-018, SC-002–SC-004). Written in `supabase/tests/pending-008b/` (pgTAP can't be excluded from verify); the DB lane moves them in (T005). Fail until T002–T004.
- [x] T009 🧪 [P] API: integration `apps/api/test/integration/league-admin.test.ts` (US1, US3: an SC-001 walk-through counting the steps from `league:invite-admin` to the league detail; endpoints, lookup/accept/decline states, `me.admin.leagueCount`, MFA enrolment for a league-only admin, roles list without league roles, CLI commands and exact output lines) and `league-isolation.test.ts` (FR-015, FR-016, SC-002: three orgs in two leagues + a standalone org; league-only admin per league, dual-role, org admin not league admin; 404 before 403); contracts and domain unit tests for T006–T007.
- [x] T010 🧪 [P] Mobile: jest `apps/mobile/test/screens/{admin-league-root,admin-league-page,admin-league-stack,admin-accept-league}.test.tsx` (navigation and focus contract, the stack-sim cases in plan "Flows" including 5b (a link to an unreadable league), wording, counts, no seasons card, rows that open nothing aren't buttons, a11y checks).
- [x] T011 🧪 [P] Mobile: e2e flows `e2e/flows/admin-008b-us1-league-admin.yaml`, `admin-008b-us2-dual-role.yaml`, runner plan `e2e/runner/plans-008b.ts` (+ `plans.ts`, `harness.ts` registration, `league:invite-admin` seed step); a marked `TEMPORARY (stage 4 → 6)` test-id allowlist read by `e2e:validate`; validated statically, not run.

## Phase 3: User Story 1 - The first league admin runs their league's page (P1)

**Goal**: operator invite → accept → second step → league page and member list. **Independent test**: spec US1.

- [x] T012 [US1] API: `apps/api/src/db/queries/leagues.ts` (`listLeagues`, `getLeagueDetail`, `listLeagueActivity` over `app.league_activity`, data-model §7), `requireLeaguePermission` in `src/db/queries/authz.ts`, `apps/api/src/routes/leagues.ts` mounted in `src/app.ts` (404 hidden, then 403 `mfa_required`).
- [x] T013 [US1] API: `src/db/queries/me.ts` (`leagueCount` from `authz.my_league_area_ids()`), `src/db/queries/mfa.ts` (`adminLeagueCount`), `src/mfa/service.ts` (`requireAdmin`: org or league count above zero).
- [x] T014 [US1] API: `src/routes/admin-invites.ts`: dispatch by `app.invite_target`; league lookup, accept and decline (contracts states); `src/db/queries/staff.ts` `listRoles` filters `scope in ('org','team')`; `scripts/checks/no-role-literals.sh` covers the new files.
- [x] T015 [US1] API: existing test pins in the table above (`apps/api/test/integration/{me-teams,mfa-enroll,office-staff-invite,office-staff-remove,org-isolation,sc005-admin-gate,sc006-admin-events,role-as-data}.test.ts`, `_util.ts` league helpers).
- [x] T016 [P] [US1] Mobile: data layer: `src/features/admin/adminApi.ts`, `src/api/keys.ts`, new `src/features/admin/useLeagueQueries.ts` (incl. `handleLeagueGone`); fakes `test/fake-api/{leagues (new),admin,mfa,index}.ts`; fixtures and screen-test pins in the table above (`leagueCount: 0`, `adminLeagueCount: 0`).
- [x] T017 [US1] Mobile: `src/app/(tabs)/_layout.tsx` (`orgCount + leagueCount > 0`); `src/features/admin/LeaguePage.tsx`; routes `src/app/(tabs)/admin/league/[leagueId]/{index,members,activity}.tsx`; `src/features/admin/ActivityCard.tsx` split (`ActivityLines`, `title`, `testIDPrefix`; org ids unchanged).
- [x] T018 [US1] Mobile: `src/app/admin-invite/accept.tsx` league states (`valid_league`, `already_league_admin`) and strings in `src/features/staff/wording.ts` (spec FR-005, "Changed after approval" second-step line).

**Checkpoint**: US1 independently testable through the API and jest.

## Phase 4: User Story 2 - Dual role, no cross-over (P1)

**Goal**: H3 root; isolation both ways. **Independent test**: spec US2.

- [x] T019 [US2] Mobile: sectioned Admin root `src/app/(tabs)/admin/index.tsx` (both queries settled before render; total 1 → that page as root; League/Leagues then Organizations; `rememberOpener` on each row); update `test/screens/{admin-root,admin-tabs}.test.tsx`.
- [x] T020 [P] [US2] Mobile: `test/no-role-keys.test.ts` covers `league_admin` and the new files.

## Phase 5: User Story 3 - Operator sees and manages league admin invites (P2)

- [x] T021 [US3] API: `apps/api/src/operator/commands.ts` (`league:invite-admin`, `league:show`, `league:revoke-invite`, output lines per contracts/api.md; names only from `ops` functions) and the usage list in `src/operator/cli.ts`; update `apps/api/test/integration/operator-cli.test.ts` usage pins.

## Phase 6: Polish and cross-cutting

- [x] T022 Mobile: shrink the e2e test-id allowlist as screens render ids; delete it at stage 6; `e2e:validate` green.
- [x] T023 [P] Docs: ADR amendments 0010, 0011, 0015 from plan.md "ADR amendments" into `docs/adr/`.
- [x] T024 (done 2026-12-04; a clean full run is still owed, see spec "Out of Scope / Follow-ups") Stage 6: remove every `TEMPORARY (stage 4 → 6)` exclusion with exact edits; `VERIFY_E2E=0 scripts/verify`; compare pgTAP time with 008a's (plan risk R7) and report.
- [x] T025 Wrap-up: `docs/release-blockers.md` item 24: the two unrun 008b flows and a screen-reader pass of the new views; say which of 16–23 are unchanged.

## Dependencies

- T001 → T002 → T003 → T004 → T005 (one DB lane, sequential migrations).
- T006, T007 land first in the API lane (contracts commit); Mobile starts from it.
- T008–T011 (stage 4) after T006–T007 exist as shapes; each fails for the missing module or behaviour.
- US1 API tasks T012–T015 need T004 for integration tests; Mobile T016–T018 need T006 only (fake API).
- US2 T019 needs T016–T017. US3 T021 needs T004.
- Polish last.

## Parallel examples

- After T006–T007: DB lane (T002–T005), API lane (T012–T015, T021), Mobile lane (T016–T020) run at once; each touches only its own files.
- Stage 4: T008, T009, T010, T011 split across lanes' test folders.

## Implementation strategy

MVP is US1 (a league admin gets a working league page). US2 adds the sectioned root and the cross-over proofs; US3 is the operator's view. All three ship in one PR, as the slice is one story for the user.
