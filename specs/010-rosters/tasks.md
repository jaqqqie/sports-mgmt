# Tasks: 010 Rosters

**Input**: `specs/010-rosters/` (spec, plan with "Plan gate answers", research, data-model, contracts/api.md, quickstart)
**Tests**: required (spec SC-004–SC-006; constitution I, II, IV). Stage 4 (tester, write mode) writes the tasks marked 🧪 before implementation. Each implementing lane makes them pass and removes its own `TEMPORARY (stage 4 → 6)` exclusion as its modules land; T047 removes whatever is left.

Format: `- [ ] Txxx [P?] [USn?] description (file path)`. [P] = different files, no dependency on an unfinished task. Foundational and Polish tasks carry no story label.

Only the orchestrator edits this file.

## Lanes (single owner per file; plan "Implementation lanes")

| Lane | Owns | Starts |
|---|---|---|
| **Contracts + domain** | `packages/contracts/**` (owns `api/index.ts`, `NOTICE_KINDS`, `PERMISSION_KEYS`, `ORG_AUDIT_ACTIONS`, `SM_CODES`, `API_ERROR_CODES`, `ApiErrorSchema`), `packages/domain/**`; **one exception:** the three `ageOn` call sites in `apps/api/src/db/queries/registrations.ts` (T007), so `ageOn`'s removal compiles in one commit | first; one commit (T005–T008) |
| **DB** | `supabase/**`: migrations 64–66, `supabase/tests/database/**` including `00001_helpers.sql`, `supabase/tests/pending-010/**` once handed over | after T001; in parallel with the contracts lane |
| **API** | `apps/api/**` except T007's lines (owns `src/app.ts`, `src/db/errors.ts`, `src/routes/withConflict.ts`, `vitest.config.ts`, `tsconfig.json`), `scripts/checks/no-role-literals.sh` | after the contracts commit |
| **Mobile** | `apps/mobile/**` (owns `src/app/(tabs)/admin/_layout.tsx`, `src/api/keys.ts`, `jest.config.js`, `tsconfig.json`, every `wording.ts`, `features/notices/noticeText.ts`) | after the contracts commit |
| **E2E** | `e2e/**` (owns `runner/plans.ts`, `runner/validate.ts`, `runner/temporary-010.ts`) | after the contracts commit; shrinks its allowlist as mobile test ids land |
| **Docs** | `docs/**`, `specs/010-rosters/plan.md` "Measurements", `specs/010-rosters/verification/**` | wrap-up |

Order: the contracts and domain commit goes first. Then DB, API, mobile and e2e run in parallel. The first task of the API lane (T013) and of the mobile lane (T015) brings their existing tests back in line with the new response shapes. Until each lands, `scripts/verify --quick` is red only in that lane's own files.

### Stage-4 exclusions (each marked `TEMPORARY (stage 4 → 6)`)

| Exclusion | Added by | Removed by |
|---|---|---|
| `apps/api/vitest.config.ts` `exclude` + `apps/api/tsconfig.json` `exclude`: `test/integration/rosters-*.test.ts`, `test/integration/_roster-util.ts` | T003 (tester) | API lane, per file: `rosters-org`, `rosters-bulk`, `rosters-race` (T020); `rosters-notices` (T021); `rosters-coach` (T032); `rosters-guardian` (T036); `rosters-consistency` (T039); `rosters-isolation` (T042); `_roster-util` with the first of them |
| `packages/contracts/vitest.config.ts` and `packages/domain/vitest.config.ts` (temporary files, `test.exclude` for `test/rosters.test.ts` and `test/rosterActivity.test.ts`), plus the same paths in each package's `tsconfig.json` `exclude` | T004 (tester) | contracts lane, T008 (deletes both temporary config files) |
| `apps/mobile/jest.config.js` `testPathIgnorePatterns` + `apps/mobile/tsconfig.json` `exclude`: `test/fake-api/rosters.ts`; `test/screens/{team-roster,add-players,roster-stack,roster-notice-text}.test.tsx` (T018); `test/screens/{assign-sheet,team-choice,registrations-list-teams,registration-view-team,division-page-roster}.test.tsx` (T026); `test/screens/coach-roster.test.tsx` (T033); `test/screens/child-seasons-team.test.tsx` (T036); `test/screens/team-form-players.test.tsx` (T038). Every new 010 case lives in one of these **new** files, never in an existing test file, so nothing tests-first runs unexcluded (analysis F3) | T018, T026, T033, T036, T038 (tester) | mobile lane, per file: `fake-api/rosters.ts` (T015); `team-roster` (T023); `add-players`, `roster-stack` (T024); `roster-notice-text` (T025); `division-page-roster`, `assign-sheet` (T028); `registration-view-team`, `team-choice` (T029); `registrations-list-teams` (T030); `coach-roster` (T034); `child-seasons-team` (T037); `team-form-players` (T040) |
| `e2e/runner/temporary-010.ts`: test ids the four flows use that no screen renders yet, read by `e2e/runner/validate.ts` | T019 (tester) | E2E lane shrinks it as mobile ids land; T044 deletes it |
| pgTAP: no exclusion. The tester writes into `supabase/tests/pending-010/`, which `scripts/verify` doesn't run | T002 (tester) | DB lane moves the files in T012 |

## Pinned tests the new names hit (stage-3 grep, 2026-12-05)

**Grep for the new names** in `supabase/tests`, `apps/api/test`, `apps/mobile/test`, `packages/*/test`, `e2e` and `scripts/checks`. Names searched: `rosters.manage`, `own_team_rosters`, `team_spot`, `registration_team`, `SM046`, `team_has_players`, `age_on`, `my_team_roster`, `fromTeamName`, `playerCount`, `noTeamCount`, `teamChoices`, `staffGroups`. Result: **0 hits**, so no test uses one as a "doesn't exist" example. `team_id` on registrations: 0 hits (the one `team_id` hit in `082` is on `app.notice`, row 20 below).

**`ageOn`**: 1 file, `packages/domain/test/registration.test.ts` (row 36).

**Prefix greps that catch the new names without naming them**: `registration%` and `registration_` (rows 20–23, 43).

| # | Pin | Where | Owner |
|---|---|---|---|
| 1 | org admin's permission list ("all nine") | `supabase/tests/database/024_role_invariants.sql:85-87` | DB T012: add `rosters.manage`, "all ten" |
| 2 | coach holds only `own_teams.read` | `024_role_invariants.sql:88-89` | DB T012: add `own_team_rosters.read` |
| 3 | `enum_range(null::app.permission_key)` list | `024_role_invariants.sql:90-92` | DB T012: +2 labels, in order |
| 4 | `'12/12'` permission rows | `024_role_invariants.sql:93-94` | DB T012: `'14/14'` |
| 5 | "needs_mfa false only for own_teams.read" | `024_role_invariants.sql:95` | DB T012: + `own_team_rosters.read` |
| 6 | "own_teams.read is the only teams-area permission" | `024_role_invariants.sql:96` | DB T012: two teams-area permissions; the admin-area count in the message moves |
| 7 | `notice_kind` labels | `010_catalog_guards.sql:43-52` | DB T012: +3 |
| 8 | `permission_key` labels | `010_catalog_guards.sql:60-62` | DB T012: +2 |
| 9 | "35 relations" (grants, column grants, service_role, sm_operator) | `010_catalog_guards.sql:6, 91, 99, 114, 382` | DB T012: 36 |
| 10 | authenticated may execute exactly these app functions (two lists) | `010_catalog_guards.sql:278-290`, `293-306` | DB T012: + `set_registration_team`, `add_registrations_to_team`, `my_team_roster`, `age_on`, `season_roster_counts` |
| 11 | audit action check lists the eight registration actions | `010_catalog_guards.sql:532-536` | DB T012: still passes; add a sibling assertion for the three `registration.team_*` |
| 12 | policy list for registration tables | `010_catalog_guards.sql:537` | DB T012: add `team_spot_select` (new assertion; existing unchanged) |
| 13 | every `matrix_tables()` relation exists | `010_catalog_guards.sql:625` | DB T012 (check: `app.team_spot` row 36) |
| 14 | matrix size 3640 | `030_isolation_matrix.sql:4, 12, 85-86` | DB T012: 3744 (26 × 36 × 4) |
| 15 | `matrix_tables()` list | `00001_helpers.sql:1537-1554` | DB T012: + `(36, 'app.team_spot')` |
| 16 | every persona's `permission \| role \| role_permission` = `'12','5','15'`, and the arrays' column count | `00001_helpers.sql:1628-1636` (comments), `1641-1662` (26 rows) | DB T012: `'14','5','17'` and one more column (`team_spot`: `0` for every session persona) |
| 17 | 40 notice kinds; kind → purpose map | `061_admin_consent.sql:16, 20` | DB T012: 43; the three new kinds → `guardian_notices` |
| 18 | `season_registration` index list | `079_registration_invariants.sql:60` | DB T012: + `season_registration_by_team`, `season_registration_id_season_org_key` |
| 19 | `season_registration` trigger list | `079_registration_invariants.sql:207-208` | DB T012: + `season_registration_sync_team_spot` |
| 20 | registration notices are all guardian, child-targeted, `team_id is null`: `'0/5'` over `kind like 'registration%'` | `082_registration_audit_notices.sql:131` (also `:22`) | DB T012, check only: the new kinds match the prefix, but `082`'s world (`seed_all_009`) makes no roster change. Must not switch to `seed_rosters` |
| 21 | registration audit counts over `action like 'registration%'` | `080_registration_isolation.sql:21, 236, 265-269` | DB T012, check only: same reason; `080` stays on `seed_all_009` |
| 22 | `audit_entry_select` policy text pinned (with `registration%`) | `078_league_audit.sql:206` | DB, check only: 010 must leave the text unchanged (data-model §2.7) |
| 23 | `my_child_registrations` result type; attributes; the 13-function lists | `083_registration_reads.sql:34-36, 52, 61-71` | DB T012: new result type with `team_name text, team_staff jsonb`; `0/13` unchanged |
| 24 | role-key scans of policies and authz functions | `037_permission_gate.sql:189-195`; area admin needs MFA `:216` | DB, check only: they cover the new policy and functions |
| 25 | `archive_team`/`delete_team` call helpers and refusals | `067_commands_teams.sql:65, 71, 218-250` | DB T012: add the `SM046` cases (data-model §8) beside them |
| 26 | callers of re-created functions (`update_team`, `archive_team`, `delete_team`, `notify`, `place_registration`, `bump_version`, `assert_role_definitions`) | `025_staff_invariants`, `035_team_gate`, `036_team_isolation`, `038_coach_isolation`, `043_audit_005`, `044_audit_006`, `068_copy_teams`, `069_commands_staff`, `071_staff_notices`, `072_office_access`, `073_office_removal`, `077_league_scope_guards`, `081`, `082` | DB T012, check only: signatures are unchanged; re-run after T011 |
| 27 | `notice_kind` / purpose lists | `060_consent.sql`, `071_staff_notices.sql`, `072_office_access.sql` | DB T012, check only |
| 28 | `SM_CODES` length 45; "SM001..SM045" | `packages/contracts/test/errors.test.ts:12-13, 121` | Contracts T008: 46, SM046 |
| 29 | `API_ERROR_CODES` length 45 | `packages/contracts/test/errors.test.ts:39` | Contracts T008: 46 |
| 30 | `NOTICE_KINDS` length 40; `slice(35)` = the five registration kinds | `packages/contracts/test/league-optional.test.ts:98-105` | Contracts T008: 43; `slice(35, 40)` |
| 31 | `ORG_AUDIT_ACTIONS` length 48 | `packages/contracts/test/league-optional.test.ts:150-153` | Contracts T008: 51 |
| 32 | `NOTICE_KINDS.slice(35)` = the five registration kinds | `packages/contracts/test/api.test.ts:296-302` | Contracts T008: `slice(35, 40)` |
| 33 | `SeasonDetail` fixture (Team without `playerCount`, Division without `noTeamCount`) | `packages/contracts/test/api.test.ts:831-870` | Contracts T008: add both (`null` / a number) |
| 34 | `PERMISSION_KEYS` exact list (12) | `packages/contracts/test/staff.test.ts:60-73` | Contracts T008: +2 |
| 35 | `PERMISSION_KEYS.slice(-2)` = registrations keys, length 12; `NOTICE_KINDS.slice(-5)` = registration kinds; Division/RegistrationRow/Detail/ChildRegistration fixtures | `packages/contracts/test/registrations.test.ts:218, 259, 391-403` | Contracts T008: `slice(10, 12)`, length 14; `slice(35, 40)`; fixtures gain `noTeamCount`, `team`, `teamChoices`, `can.setTeam` |
| 36 | `ageOn` import and its describe block | `packages/domain/test/registration.test.ts:3, 98-113` | Contracts+domain T007: remove; the cases move to pgTAP `088` (T002) |
| 37 | `PERMISSION_KEYS.slice(0, 7)` | `packages/contracts/test/leagues.test.ts:48` | check only |
| 38 | the one-registration body's exact key list | `apps/api/test/integration/registrations-isolation.test.ts:342-352` | API T013: + `team`, `teamChoices` |
| 39 | a non-reader's body must not mention `registeredCount\|needsDivision` | `registrations-isolation.test.ts:332` | API T013, check only (the new keys aren't in the regex; `rosters-isolation` adds its own) |
| 40 | `Team.can` exact objects; whole `SeasonDetail` equal to a re-read | `teams-copy.test.ts:190-199`, `teams-edit.test.ts:331-337, 531-538`, `teams.test.ts:296-302`, `teams-division-remove.test.ts:291` | API T013, check only: `can` is unchanged; both sides of the re-read gain the same fields |
| 41 | `registeredCount` null for a registrar | `office-staff-access.test.ts:299` | API T013, check only (`rosters-isolation` asserts `playerCount`/`noTeamCount` null) |
| 42 | every API test that parses `SeasonDetail`, `SeasonRegistrationsResponse`, `RegistrationDetail`, `ChildRegistrationsResponse`, `CoachTeamDetail`, `ActivityResponse`, `OrgActivityResponse` with `parsed(...)` (`seasons*`, `teams*`, `staff-page`, `registrations-*`, `coach-*`, `office-staff-*`, `role-as-data`) | `apps/api/test/integration/**` | API T013: emitting every new field makes them parse again (contracts T006 lands first) |
| 43 | `registrationNotices` keeps every kind starting `registration_` | `apps/api/test/integration/_registration-util.ts:220` | API, check only: 009's tests make no roster change; 010's `_roster-util.ts` filters `registration_team_` |
| 44 | SM mappings | `apps/api/test/unit/db-errors.test.ts` | API T014: `SM046` → `playerCount`; `SM009 needsDivision` → `fields.divisionId` |
| 45 | push body for every `NOTICE_KINDS` entry | `apps/api/test/unit/push-message.test.ts:139` | API T014, check only (the new kinds get `PUSH_BODY`) |
| 46 | the dashed roster placeholder text | `apps/mobile/test/screens/team-page.test.tsx:13, 200` | Mobile T023: replaced by Roster card assertions |
| 47 | the coach roster placeholder text | `apps/mobile/test/screens/coach-team.test.tsx:12, 147` | Mobile T034: replaced by roster assertions |
| 48 | "Team not assigned yet" on the Seasons row | `apps/mobile/test/screens/child-seasons.test.tsx:4, 42-49` | Mobile T037, check only (still the no-team text); add the team cases |
| 49 | Team/Division builders | `apps/mobile/test/fake-api/seasons.ts:85, 126-131, 683-689`; `apps/mobile/test/seasons-support.ts:82-88` | Mobile T015: `playerCount`, `noTeamCount` |
| 50 | Division, RegistrationRow/Detail and ChildRegistration builders | `apps/mobile/test/fake-api/registrations.ts:51, 75, 102, 253, 274-280, 346, 449` | Mobile T015: `noTeamCount`, `team`, `teamChoices`, `can.setTeam`, `ChildRegistration.team` |
| 51 | `registeredCount` override in a Division | `apps/mobile/test/screens/division-page.test.tsx:82, 315` | Mobile T028: also `noTeamCount` |
| 52 | `CoachTeamDetail` builder | `apps/mobile/test/fake-api/coach.ts` | Mobile T015: `roster: null` by default |
| 53 | `NOTICE_KINDS` slice by `indexOf` | `apps/mobile/test/screens/admin-notices.test.tsx:22-24` | check only |
| 54 | "the five registration notices" | `apps/mobile/test/screens/registration-notice-text.test.ts:24` | check only: the new cases live in the new `roster-notice-text.test.ts` (T018) |
| 55 | flow plan imports; `REAL_SIGN_IN` list | `e2e/runner/plans.ts:18`; `e2e/runner/validate.ts:17` | E2E T019: import `PLANS_010`; add the new flows to `REAL_SIGN_IN` only if they use real sign-in |
| 56 | no role keys in the app or in code | `apps/mobile/test/no-role-keys.test.ts`; `scripts/checks/no-role-literals.sh` | check only: the two role keys appear only in migration 65 |
| 57 | `OrgActivityItem` builders (`registration` object gains `teamName`, `fromTeamName`) | `apps/mobile/test/fake-api/admin.ts`, `apps/mobile/test/admin-fixtures.ts` | Mobile T015 |
| 58 | `ActivityItem` builders in the fake activity route | `apps/mobile/test/fake-api/children.ts` (activity route) | Mobile T015 |
| 59 | notice fixtures (new kinds, `fromTeamName`) | `apps/mobile/test/fake-api/notices.ts`, `apps/mobile/test/fixtures.ts` | Mobile T015 |
| 60 | child activity items with `registration` | `apps/mobile/test/screens/child-activity.test.tsx` | Mobile T015 (fixtures gain the two null fields) |
| 61 | org activity items with `registration` | `apps/mobile/test/screens/admin-activity.test.tsx` | Mobile T015 |
| 62 | registration activity items and notices compared or parsed (`ActivityResponse`, `OrgActivityResponse`) | `apps/api/test/integration/registrations-notices.test.ts` | API T013 (assert `teamName`/`fromTeamName` null on 009 actions) |

That is 62 pins: 40 need edits and 22 are check-only.

---

## Phase 1: Setup

- [x] T001 DB lane (plan Risk R1). Run `pnpm exec supabase db reset` on main's migrations through 63, then dump `pg_get_functiondef` to scratch (not to the repo) as the copy source for T011. Never copy from migration files. The functions:
  - `app.bump_version`, `app.assert_role_definitions`, `app.notify`;
  - `app.withdraw_registration`, `app.remove_registration`, `app.place_registration`;
  - `app.update_team`, `app.archive_team`, `app.delete_team`;
  - `app.my_child_registrations`.

  Also dump `app.write_registration_audit` (the template for `write_roster_audit`) and the `audit_entry_select` policy text (to prove it is unchanged).

## Phase 2: Foundational (blocks every story)

### Tests first (stage 4, tester, write mode)

- [x] T002 🧪 pgTAP into `supabase/tests/pending-010/`:
  - `084_roster_invariants.sql`, `085_roster_isolation.sql` (SC-005, persona table in data-model §8), `086_commands_roster.sql`, `087_roster_audit_notices.sql` (SC-006; the `registration%` audit gate), `088_roster_reads.sql` (pinned result types; the `ageOn` cases from `packages/domain/test/registration.test.ts:98-113`);
  - `helpers-010.sql`: the `matrix_tables` row, the new matrix column for 26 personas, `tests.seed_rosters()`, `seed_rosters_or_diag()`, `seed_all_010()`, `reg_version()`;
  - `patches.md`: the exact edits to `010`, `024`, `030`, `032`, `037`, `039`, `067`, `072`, `079`, `081`, `082`, `083` (pins 1–27).
- [x] T003 🧪 [P] API test scaffolding:
  - `apps/api/test/integration/_roster-util.ts`: URLs, `addPlayers`, `setTeam`, `divisionRoster`, and `rosterNotices` filtering `registration_team_`;
  - the stage-4 exclusion entries in `apps/api/vitest.config.ts` and `apps/api/tsconfig.json`.
- [x] T004 🧪 [P] Contracts and domain tests:
  - `packages/contracts/test/rosters.test.ts`: `DivisionRoster`; `AddPlayersRequest` refusing 0, 501 and duplicate ids; `CoachRosterPlayer` refusing a fifth key; `SetTeamRequest` with null; `ChildTeam`; `SM046` mapping;
  - `packages/domain/test/rosterActivity.test.ts`: the three child and three org sentences, "You …", and `registration_moved`'s note;
  - the two temporary `vitest.config.ts` files and `tsconfig.json` exclusions.

### Contracts and domain (one commit, lands first)

- [x] T005 [P] Contracts: new `packages/contracts/src/api/rosters.ts`, verbatim from contracts/api.md, exported from `packages/contracts/src/api/index.ts`.
- [x] T006 Contracts: the changed schemas from contracts/api.md "Changed schemas":
  - `packages/contracts/src/api/staff.ts`: `PERMISSION_KEYS` +2, `CoachTeamDetail.roster`;
  - `api/seasons.ts`: `Team.playerCount`, `Division.noTeamCount`;
  - `api/registrations.ts`: `RegistrationRow.team`, `noTeamTotal` and `noTeamCount`, `RegistrationDetail.team`/`teamChoices`/`can.setTeam`, `ChildRegistration.team`;
  - `api/notices.ts`: `NOTICE_KINDS` +3, `NoticeParams.fromTeamName`;
  - `api/children.ts` and `api/admin.ts`: the `registration` objects gain `teamName`/`fromTeamName`; `ORG_AUDIT_ACTIONS` +3;
  - `src/errors.ts`: `SM046`, `team_has_players`, `ApiErrorSchema.error.playerCount`.
- [x] T007 Domain:
  - remove `ageOn` from `packages/domain/src/registration.ts` and `index.ts`, and pin 36;
  - in the same commit, move the three API call sites in `apps/api/src/db/queries/registrations.ts` to `app.age_on(...)` in SQL; the list and link selects drop `date_of_birth` (contracts/api.md "Age");
  - add the three child cases to `packages/domain/src/activity.ts` and the three org cases to `orgActivity.ts`, keeping each `default`.
- [x] T008 Contracts:
  - update pins 28–35 and 37 in `packages/contracts/test/*.test.ts`;
  - make T004 pass;
  - delete `packages/{contracts,domain}/vitest.config.ts` and their `tsconfig.json` exclusions.

### Database

- [x] T009 DB: `supabase/migrations/<date>000064_64_enums_010.sql` (data-model §1), with a timestamp that sorts after `20261205000063`.
- [x] T010 DB: `supabase/migrations/<date>000065_65_roster_schema.sql` (data-model §2):
  - the new type and the two permission rows; `assert_role_definitions` re-created from T001;
  - the three unique keys; `team_id` with its FK, two CHECKs and index; the `team_spot` table;
  - the triggers `sync_team_spot` and `enforce_team_spot_transition`, the require-audit trigger, and `bump_version` re-created from T001;
  - RLS and the `team_spot_select` policy; the `entry_action_check` superset; `app.age_on`;
  - the two `ops.define_role` calls, last.
- [x] T011 DB: `supabase/migrations/<date>000066_66_roster_commands.sql` (data-model §3; version check first in both commands, then the archived season, then "unchanged"; `app.season_roster_counts`; `my_child_registrations` staff filtered by `app.role_holds_permission(role, 'own_teams.read')`):
  - `write_roster_audit`, `apply_team_change`, `set_registration_team`, `add_registrations_to_team` (lock order in each header comment), `my_team_roster`;
  - drop and re-create `my_child_registrations`;
  - re-create `notify`, `withdraw_registration`, `remove_registration`, `place_registration`, `update_team`, `archive_team` and `delete_team`, each copied from T001's dump, with every changed line marked `-- 010`;
  - the grants (data-model §3.5).
- [x] T012 DB: move T002's files into `supabase/tests/database/` once 64–66 exist, then delete `supabase/tests/pending-010/`:
  - paste `helpers-010.sql` into `00001_helpers.sql`;
  - apply `patches.md`, then update pins 1–27;
  - run `scripts/verify --quick` with the stack up.

### API and mobile: bring existing responses and fakes in line (first tasks of each lane)

- [x] T013 API: emit every new field on existing responses, so the parse pins (38–42) pass:
  - one helper `rosterCounts(tx, orgId, seasonId)` in new `apps/api/src/db/queries/rosterCounts.ts` over `app.season_roster_counts`, the only source of counts (no array counting in TypeScript; analysis F5);
  - `apps/api/src/db/queries/seasons.ts` `getSeasonDetail`: `playerCount` and `noTeamCount` from `rosterCounts`, null without `registrations.read`;
  - `queries/registrations.ts` `listSeasonRegistrations`: `team` per row; `noTeamTotal`, per-division `noTeamCount` from `rosterCounts`;
  - `getRegistrationDetail`: `team`, `teamChoices` (counts from `rosterCounts`), `can.setTeam`;
  - `listChildRegistrations`: group `team_staff` into `staffGroups` [US4];
  - `queries/coach.ts` `myTeam`: `roster` through `authz.my_team_ids_with('own_team_rosters.read')` and `app.my_team_roster` [US3];
  - `queries/activity.ts` and `queries/admin.ts`: `teamName`/`fromTeamName` (null for 009 actions) and `ORG_ACTED` +3; pin 62.
- [x] T014 API: in `apps/api/src/db/errors.ts`, add `team_has_players` (message, `MappedError.error.playerCount`), the `SM046` detail and `SM009 needsDivision` → `fields.divisionId`. Update pins 44–45 in `apps/api/test/unit/{db-errors,push-message}.test.ts`.
- [x] T015 Mobile:
  - fakes and fixtures for the new fields (pins 49, 50, 52, 57–61): `apps/mobile/test/fake-api/{seasons,registrations,coach,admin,children,notices}.ts`, `test/{seasons-support,admin-fixtures,fixtures}.ts`, `test/screens/{child-activity,admin-activity}.test.tsx`;
  - `apps/mobile/test/fake-api/rosters.ts` is **authored by the tester** in T018 (stage 4); from T015 on the mobile lane owns it: register it in `fake-api/index.ts` and make later edits (analysis F9);
  - `apps/mobile/src/api/client.ts`: `ApiError.playerCount`, read in the error parse beside `staffCount` and `registrationCount` (analysis F2);
  - query keys in `apps/mobile/src/api/keys.ts`;
  - remove the `fake-api/rosters.ts` exclusion.

## Phase 3: User Story 1 — an admin builds a team from the team page (P1) 🎯 MVP

**Goal**: the Roster card, Add players (several at once, all or nothing), Remove; one audit entry, activity line and guardian notice per child.
**Independent test**: spec US1 "Independent Test": a division with three teams; add two children, remove one.

- [x] T016 🧪 [US1] API: `apps/api/test/integration/rosters-org.test.ts` (US1 and US2 describe blocks) and `rosters-bulk.test.ts`.
  - SC-004's numbers: Registrations `total` 38 and `noTeamTotal` 9 (2 need a division, 3 in 3rd–4th, 4 in K–2nd); Navy roster 5; picker `noTeamCount` 3 and other teams' `playerCount` summing to 6; Ella `outsideRange: true` for the admin, and Luis's `GET /v1/teams/<navy>` row for Ella has exactly the four coach keys (no mark);
  - version first (analysis F1): a save with a stale version whose team equals the current one → 409; Add players with one stale row among three → 409 and nothing saved; the same save with current versions and no change → 200, `result.unchanged`, no audit entry; an archived season refuses even an unchanged save (409 `season_archived`);
  - all or nothing, 501 → 422, the conflict body naming who changed which row, archived team;
  - `AddPlayersResponse.result` counts `added`/`moved`/`unchanged` from the database's per-row changes.
- [x] T017 🧪 [P] [US1] API: `apps/api/test/integration/rosters-race.test.ts` (two admins put one child on two teams, 50 parallel pairs → one 200 and one 409 each, one current spot) and `rosters-notices.test.ts` (FR-015/FR-016/SC-006: entries, org and child activity lines, notices to every guardian but the acting one, none to coaches or admins, `PUSH_BODY`).
- [x] T018 🧪 [P] [US1] Mobile: `apps/mobile/test/fake-api/rosters.ts` (authored here), `apps/mobile/test/screens/{team-roster,add-players,roster-stack,roster-notice-text}.test.tsx`:
  - roster-stack covers plan "Navigation-stack tests" 1–4, 6, 8, 9 and 11;
  - focus returns to the Roster heading after Add or Cancel, and to the row, or the heading when the row is gone, after a registration; Remove confirm: Cancel → the row's Remove, confirm → the Roster heading;
  - the announcement is built from the response's `result`, not the ticks (a fake response with `unchanged: 1` for a ticked row says "Added 1 player…");
  - a11y (analysis F10): the Roster heading and card titles are headers; each picker row is a checkbox with its checked state and a label naming the child; the filters expose `selected`; Remove and Add have labels naming the child or count;
  - `roster-notice-text.test.ts`: the three new kinds and `registration_moved` with and without `fromTeamName`;
  - exclusions added.
- [x] T019 🧪 [P] [US1] E2E:
  - `e2e/flows/roster-010-us1-add-players.yaml`;
  - new `e2e/runner/plans-010.ts`, imported in `e2e/runner/plans.ts` (pin 55);
  - new `e2e/runner/temporary-010.ts` allowlist, read by `e2e/runner/validate.ts`.
- [x] T020 [US1] API:
  - new `apps/api/src/routes/rosters.ts` and `src/db/queries/rosters.ts`: `GET …/divisions/{divisionId}/roster` (`getDivisionRoster`) and `POST …/teams/{teamId}/players` (`app.add_registrations_to_team`, answering `AddPlayersResponse` with `result` from the per-row `change`);
  - `withRosterConflict` in `src/routes/withConflict.ts`;
  - `POST …/registrations/{registrationId}/team` in `src/routes/registrations.ts` (`app.set_registration_team`, response `SetTeamResponse`);
  - mount in `src/app.ts`; `deps.kickDispatcher()` after each write;
  - remove the exclusions for `rosters-org`, `rosters-bulk`, `rosters-race` and `_roster-util.ts`.
- [x] T021 [US1] API: check that `queries/activity.ts` and `queries/admin.ts` (T013) map the three actions as contracts/api.md "Path of each key" says; remove the `rosters-notices` exclusion.
- [x] T022 [P] [US1] Mobile: new `apps/mobile/src/features/rosters/{rosterApi.ts,useDivisionRoster.ts,wording.ts}`.
- [x] T023 [US1] Mobile: new `features/rosters/RosterCard.tsx` in `features/staff/TeamPage.tsx`:
  - replaces the placeholder (pin 46); remove `TEAM_PAGE.roster` from `features/staff/wording.ts`;
  - the Remove confirm through `ConfirmDialog`; read-only for an archived season or team;
  - the card is hidden when the roster query 404s;
  - remove the `team-roster` exclusion.
- [x] T024 [US1] Mobile: new `features/rosters/AddPlayersPage.tsx` and route `src/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]/add-players.tsx`, declared `presentation: "fullScreenModal"` in `src/app/(tabs)/admin/_layout.tsx`:
  - filters, button texts, and the announcement built from `result` (plan gate answer 3; analysis F13);
  - conflict: banner and refetch, keeping ticks; lost access: announce, then `back()`;
  - remove the `add-players` and `roster-stack` exclusions.
- [x] T025 [US1] Mobile: in `features/notices/noticeText.ts`, the three new kinds and `registration_moved` + "<child> is no longer on <team>." Remove the `roster-notice-text` exclusion (cases written in T018). Check that `features/children/ActivityList.tsx` and `features/admin/ActivityCard.tsx` render the domain sentences unchanged.

## Phase 4: User Story 2 — who has no team, and assigning from the lists (P1)

**Goal**: Registrations shows teams with the No team filter and counts; the Team card on one registration; the division page's counts, No team yet card and Assign sheet.
**Independent test**: spec US2 "Independent Test".

- [x] T026 🧪 [US2] Mobile:
  - new files only (analysis F3), each excluded: `apps/mobile/test/screens/{assign-sheet,team-choice,registrations-list-teams,registration-view-team,division-page-roster}.test.tsx`;
  - `registrations-list-teams`: filters, "38 registered · 9 have no team", "<division> · N of M have no team", rows with team or "No team"; `registration-view-team`: Team card states, conflict; `division-page-roster`: counts from `DivisionRoster` only, card hidden at 0;
  - stack and focus: plan "Navigation-stack tests" 5, 7 and 10 (in `roster-stack.test.tsx`, which the tester still owns in stage 4);
  - a11y: the Team card's choices are radios with `checked` and the "now" marker in the label; the No team yet heading is a header; Assign buttons are labelled "Assign <First Last>"; filters expose `selected`.
- [x] T027 🧪 [P] [US2] E2E: `e2e/flows/roster-010-us2-no-team-assign.yaml`, with its entry in `e2e/runner/plans-010.ts`.
- [x] T028 [US2] Mobile:
  - new `features/rosters/{NoTeamCard,AssignSheet}.tsx` on `features/teams/DivisionPage.tsx`, with team row counts (pin 51);
  - after saving: focus the No team yet heading, or the Teams heading when the card is gone;
  - remove the `assign-sheet` and `division-page-roster` exclusions; update pin 51 in the existing `division-page.test.tsx`.
- [x] T029 [P] [US2] Mobile: new `features/rosters/TeamChoiceCard.tsx` in `features/registration/RegistrationView.tsx` (Needs a division and archived states, the "is on" announcement). Remove the `team-choice` and `registration-view-team` exclusions.
- [x] T030 [P] [US2] Mobile: `features/registration/RegistrationsList.tsx`:
  - All / No team filters as screen state (kept across push and pop);
  - the heading count; the team on placed rows; the No team grouping;
  - wording in `features/registration/wording.ts`;
  - remove the `registrations-list-teams` exclusion.
- [x] T031 [US2] API: remove nothing new. Confirm the US2 block of `rosters-org.test.ts` passes against T013 and T020 (registrations list, detail Team card, `SeasonDetail` counts).

## Phase 5: User Story 3 — the coach sees the roster (P1)

**Goal**: the coach's team page lists name, grade and age; nothing else, for their teams only.
**Independent test**: spec US3 "Independent Test".

- [x] T032 🧪 [US3] API: `apps/api/test/integration/rosters-coach.test.ts`:
  - each row parses with `CoachRosterPlayer` (strict, exactly four keys); Ella's row is exactly `{firstName, lastName, grade: "2", ageOnAsOf}` (analysis F7);
  - another team, same org or other, gives 404;
  - the response text holds no birth date, "Outside range", registration date or guardian;
  - ida/Marcus as admin and coach;
  - archived team or season, and an ended assignment, give 404 (US3-4).

  Remove its exclusion once T013's coach part passes.
- [x] T033 🧪 [P] [US3] Mobile: `apps/mobile/test/screens/coach-roster.test.tsx` (exclusion added), with a11y: the Roster heading is a header; rows are plain text, not buttons; no "Outside range" text.
- [x] T034 [US3] Mobile: new `features/rosters/CoachRosterCard.tsx` in `features/coach/CoachTeamPage.tsx` (rows open nothing; empty text names the org). Remove `COACH_TEAM.roster` from `features/coach/wording.ts`, update pin 47 in the existing `coach-team.test.tsx`, and remove the `coach-roster` exclusion.
- [x] T035 🧪 [P] [US3] E2E: `e2e/flows/roster-010-us3-coach-roster.yaml`, with its entry in `plans-010.ts`.

## Phase 6: User Story 4 — the guardian sees the child's team (P2)

**Goal**: the Seasons row shows the team and its coaches by name; roster notices reach every guardian.
**Independent test**: spec US4 "Independent Test".

- [x] T036 🧪 [US4] API: `apps/api/test/integration/rosters-guardian.test.ts`:
  - a child on a team in one org and on none in another;
  - head first, plural label for two;
  - a rename shows on the next load with no notice;
  - no contact keys;
  - another family and a coach can't read it;
  - the notice target is the child;
  - only staff in a role that holds `own_teams.read` appear (a test team role without it is left out; analysis F8).

  Also Mobile: new `apps/mobile/test/screens/child-seasons-team.test.tsx` (excluded): team and staff lines, head first, labels from data.

  The API lane removes the API exclusion when it passes against T013.
- [x] T037 [US4] Mobile: `features/registration/SeasonsCard.tsx`: "Team: <team>", the staff lines from `staffGroups` labels, and "Team not assigned yet" (pin 48). Wording in `features/registration/wording.ts`. Remove the `child-seasons-team` exclusion.

## Phase 7: User Story 5 — rosters stay consistent (P2)

**Goal**: withdraw, remove and division move take the child off the team in the same change; a team with players can't move, archive or delete.
**Independent test**: spec US5 "Independent Test".

- [x] T038 🧪 [US5] Mobile: new `apps/mobile/test/screens/team-form-players.test.tsx` (excluded; analysis F3):
  - move, archive and delete with `playerCount > 0` show the refusal and OK;
  - a server 409 `team_has_players` shows the same refusal with `error.playerCount`.
- [x] T039 🧪 [US5] API: `apps/api/test/integration/rosters-consistency.test.ts`:
  - FR-006/FR-007/FR-017: one entry and one notice, `fromTeamName` only when on a team;
  - FR-008 refusals with the count, and the empty team works;
  - archived season;
  - a re-registration starts with no team.

  Remove its exclusion once it passes.
- [x] T040 [US5] Mobile: new `features/rosters/TeamHasPlayersDialog.tsx`, used by `features/teams/TeamForm.tsx` for the pre-check on `playerCount` and the server refusal, beside 006's `DeleteRefused` (reads `ApiError.playerCount`, T015). Wording in `features/rosters/wording.ts`. Remove the `team-form-players` exclusion.
- [x] T041 🧪 [P] [US5] E2E: `e2e/flows/roster-010-us5-team-refusals.yaml`, with its entry in `plans-010.ts`.

## Phase 8: Polish and cross-cutting

- [x] T042 🧪 API: `apps/api/test/integration/rosters-isolation.test.ts` (SC-005, FR-014). Reuse `registrations-isolation.test.ts`'s 3-org world (hal's org, the Mustangs, standalone Wimberley) with coaches (`addCoachRole`), registrar, treasurer and league admin; no new shared world (feature skill stage 3 step 2). It covers:
  - 0 rosters, spots or team names outside FR-010 to FR-014;
  - `playerCount`/`noTeamCount` null for registrar and treasurer;
  - roster writes 404 for every non-admin.

  The tester writes it in stage 4; the API lane removes its exclusion after T020.
- [x] T043 [P] API: run `scripts/checks/no-role-literals.sh` and `apps/mobile/test/no-role-keys.test.ts` (pin 56, check only).
- [x] T044 E2E: shrink `e2e/runner/temporary-010.ts` as mobile test ids render, then delete it and its read in `validate.ts`; `pnpm --filter e2e test:unit` and `e2e:validate` pass with the four flows. The flows stay **unrun** (simulator paused).
- [x] T045 Docs: add release blocker 26 to `docs/release-blockers.md`:
  - (a) run the four unrun flows on both phones; time SC-001 to SC-003;
  - (b) a screen-reader pass of the Roster card, Add players (checkbox state, filters), Remove confirm, Team card, Registrations filters, No team yet card and Assign sheet, refusal dialog, coach roster and Seasons card lines;
  - (c) **the coach's roster opens with no connection before the first real use at a field** (constitution Additional Constraints; plan gate answer 2);
  - (d) a largest-Dynamic-Type check.

  Confirm the ADR 0015 and 0016 amendments read "Accepted at the 010 plan gate".
- [x] T046 Measurements, recorded in `specs/010-rosters/plan.md` "Measurements" on a scratch database seeded through the commands, local stack, no other test load:
  - `GET …/divisions/{id}/roster` with 600 registrations in the season and 150 in the division: median and max of 20 requests;
  - `POST …/teams/{id}/players` with **100 and 500** items, 5 runs each; confirm or lower `ROSTER_ADD_MAX` (plan gate answer 4);
  - the race test's 50 pairs;
  - pgTAP full-suite time with `seed_rosters`, against 009's 23 s.
- [x] T047 Remove every leftover `TEMPORARY (stage 4 → 6)` exclusion with exact edits (no regex), from:
  - `apps/api/vitest.config.ts`, `apps/api/tsconfig.json`;
  - `apps/mobile/jest.config.js`, `apps/mobile/tsconfig.json`;
  - any surviving `packages/*/vitest.config.ts`.

  Then run `VERIFY_E2E=0 scripts/verify`. It is not green (e2e skipped), so report the run's result with the load averages it prints.
- [x] T048 Write `specs/010-rosters/verification/e2e-unrun.md`: the four unrun flows (`roster-010-us1-add-players`, `roster-010-us2-no-team-assign`, `roster-010-us3-coach-roster`, `roster-010-us5-team-refusals`), what each checks, and release blocker 26.

## Phase 9: Convergence (stage 6, 2026-12-05)

- [x] T049 API: in `apps/api/src/db/queries/activity.ts` `teamNamesOf`, return `fromTeamName = before.teamName` for `registration.moved` when present, so the child's activity line ends "… Ella is no longer on 3rd–4th Navy" as the notice does (contracts/api.md Wording "Child activity"; spec US5-2). Org activity unchanged. Fix the contract's "both null on 009 actions" note. Add a case to `apps/api/test/integration/rosters-consistency.test.ts`.
- [x] T050 Mobile: `apps/mobile/src/features/rosters/lostAccess.ts` also shows "You no longer have access to registrations for <org>." as visible text (009's `setGoneNotice` pattern) before `back()` (spec "Leaving controls"). Extend `roster-stack.test.tsx` [stack 8] to assert the visible text.
- [x] T051 DB: confirm `088_roster_reads.sql` passes on a fresh reset — done by the stage-6 full run (pgTAP 63 files, 9109 tests, PASS); the earlier failure was leftover data on the shared database.
- [x] T052 Mobile: add " · Outside range" to the Add players rows (`rosters/wording.ts`) and the division page's No team yet rows (`NoTeamCard`), as spec Edge Cases says the admin's views show the mark; update contracts/api.md's wording table; tests in `add-players.test.tsx` and `division-page-roster.test.tsx`.

- [x] T053 API (tester audit): add to `rosters-org.test.ts` (a) a child renamed after joining a team: admin roster, coach roster and the next notice show the new name; (b) a division range edited: the team and spot stay, `outsideRange` flips; and to `rosters-isolation.test.ts` (c) the org moved between leagues (operator `set_org_league`, as 008a's tests do): rosters and spots unchanged.
- [x] T054 Mobile (tester audit): `roster-stack.test.tsx` pins the Registrations scroll offset together with the No team filter after Back; a roster notice about a child the user can no longer see opens nothing beyond the notice (001's rule).

## Dependencies

- T001 comes before T010 and T011. The DB lane runs T009 → T010 → T011 → T012.
- The tests-first tasks (T002–T004, T016–T019, T026–T027, T032–T033, T035–T036, T038–T039, T041–T042) run before or alongside the contracts commit; their exclusions keep the check green.
- T005–T008 (contracts and domain, one commit) come before every API, mobile and e2e task.
- T013 and T015 are the first tasks of the API and mobile lanes after that commit. The API integration tests also need T012's migrations.
- US1 (T020–T025) needs T013–T015. US2 (T028–T031) reuses US1's `rosterApi`/`useDivisionRoster` (T022) and the team route (T020). US3 (T034) and US4 (T037) need only T013 and T015. US5 (T040) needs T014 and T015. Stories US2 to US5 are independent of each other.
- Polish (T042–T048) comes after every story; T047 is last but T048.

## Parallel lanes (stage 5)

After the contracts commit, in parallel:
- **DB**: T009–T012.
- **API**: T013, T014, then T020–T021, T031, the exclusion removals in T032, T036 and T039, and T042–T043.
- **Mobile**: T015, then T022–T025, T028–T030, T034, T037 and T040. T028, T029 and T030 touch different files ([P]); T034 and T037 can run beside them.
- **E2E**: T019, T027, T035, T041 and T044.

Shared files have one owner each:
- `src/app.ts`, `src/routes/withConflict.ts` and `src/db/errors.ts`: API;
- `admin/_layout.tsx`, `src/api/keys.ts`, `features/notices/noticeText.ts` and every `wording.ts`: Mobile;
- migrations and `00001_helpers.sql`: DB;
- `api/index.ts`, `NOTICE_KINDS`, `PERMISSION_KEYS` and `ORG_AUDIT_ACTIONS`: Contracts;
- `plans.ts` and `validate.ts`: E2E.

## Implementation strategy

The MVP is US1, which gives an org admin working rosters from the team page. US2 and US3 are P1 and ship in the same PR (US3 fulfils 006's placeholder promise). US4 and US5 are P2, also in 010. US5's database rules land with the Foundational migrations regardless, because the FK enforces them, so only its app refusal dialog is story-scoped.

## Task counts

| Phase | Tasks | 🧪 tests-first |
|---|---|---|
| 1 Setup | 1 (T001) | 0 |
| 2 Foundational | 14 (T002–T015) | 3 |
| 3 US1 | 10 (T016–T025) | 4 |
| 4 US2 | 6 (T026–T031) | 2 |
| 5 US3 | 4 (T032–T035) | 3 |
| 6 US4 | 2 (T036–T037) | 1 |
| 7 US5 | 4 (T038–T041) | 3 |
| 8 Polish | 7 (T042–T048) | 1 |
| **Total** | **48** | **17** |
