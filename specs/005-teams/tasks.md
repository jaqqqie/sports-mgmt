# Tasks: Teams in a division

**Input**: `specs/005-teams/`: spec.md (approved 2026-12-02, with "Changed after approval"), plan.md (approved 2026-12-02: Q1 merge without e2e, Q2 archive/delete notices, SI-1..SI-10 defaults), research.md, data-model.md, contracts/api.md, quickstart.md. ADR 0013, 0014 apply; no new ADR.
**Prerequisites**: the local stack per CLAUDE.md (Docker) for the DB and integration tasks. **No simulator, Maestro or e2e run** (paused since 2026-12-01): flows are written and `e2e:validate`d only.

**Tests**: required by the constitution.
- **Stage 4 (tests first):** tasks marked **(tests-first)** are written by `tester` agents from spec, plan, data-model and contracts, tagged `[FR-xxx]`/`[USn-m]`/`[SC-00x]`, and must fail for the right reason before the matching implementation lands.
- **Lanes that edit existing pinned test files** (plan §"Pinned lists") make those edits themselves inside their own task, tests before code, so no pinned file goes red early for the other lanes.

## Format: `- [ ] T### [P?] [USn?] [Lane] Description with file paths`

- **[P]**: parallel with other [P] tasks in the same phase (different files, no unfinished dependency).
- **[USn]**: US1 = add teams to divisions; US2 = rename, move, archive, delete; US3 = divisions once they have teams; US4 = carry teams into next season.
- **[Lane]**: plan §"Lanes and sequencing" (C1, T-DB-1, T-DB-2, T-API-1, T-API-2, T-MOB-1, T-MOB-2a, T-MOB-2b, T-MOB-2c, T-E2E-1, T-VERIFY, T-DOC).

## TEMPORARY (stage 4 → 6) exclusions

T001 adds these, each line marked `// TEMPORARY (stage 4 → 6)` (`-- ` in SQL). Each implementing lane removes the lines for its own test files as soon as its modules land and runs the typecheck on them then (004 retro); T060 removes whatever is left with exact edits (no regex).

| Runner | Exclusion |
|---|---|
| API Vitest (`apps/api/vitest.config.ts` `test.exclude`) and `apps/api/tsconfig.json` `exclude` | `test/integration/teams.test.ts`, `teams-edit.test.ts`, `teams-division-remove.test.ts`, `teams-copy.test.ts`, `teams-idempotency.test.ts`, `teams-events.test.ts` |
| Mobile jest (`apps/mobile/jest.config.js` `testPathIgnorePatterns`) and `apps/mobile/tsconfig.json` `exclude` | `test/screens/division-page.test.tsx`, `test/screens/team-form.test.tsx`, `test/screens/archived-teams.test.tsx`, `test/ui/checkbox-row.test.tsx` |
| pgTAP | New files go to `specs/005-teams/pending-tests/pgtap/` (nothing runs it). The DB task that makes a file pass moves it into `supabase/tests/database/` with `git mv`; T060 checks the folder is empty and deletes it. |

Changed 004 tests (`season-page`, `division-form`, `season-wizard` jest files; `seasons-copy.test.ts`) are **not** excluded: the lane that changes the behaviour edits them in the same task.

## Single owners for shared files

| File(s) | Owner |
|---|---|
| `packages/domain/src/{team,season,orgActivity,index}.ts`, `packages/domain/test/{team,season,orgActivity}.test.ts` | T003 (C1) |
| `packages/contracts/src/api/{seasons,admin}.ts`, `packages/contracts/src/errors.ts`, `packages/contracts/test/{api,errors}.test.ts` | T004 (C1) |
| TEMPORARY compile shims after T004: `apps/api/src/db/queries/{admin,seasons}.ts` (`team: null`, team members on divisions), `apps/mobile/test/admin-fixtures.ts`, `apps/mobile/test/seasons-support.ts` | T004, handed to T030 (api) and T040 (mobile) |
| `apps/api/vitest.config.ts`, `apps/api/tsconfig.json`, `apps/mobile/jest.config.js`, `apps/mobile/tsconfig.json` | T001 adds; each implementing lane removes its own lines; T060 removes the rest |
| `specs/005-teams/pending-tests/pgtap/*` | T010 writes; T020/T022 move |
| `supabase/migrations/20261202000030_30_*` … `_34_*` | T020 (T-DB-1) |
| `supabase/tests/database/{00001_helpers,010_catalog_guards,030_isolation_matrix,031_org_isolation,032_mfa_gate,034_season_isolation,042_audit_004}.sql` | T022 (T-DB-2) |
| `apps/api/test/integration/teams*.test.ts` and the edits to `sc005-admin-gate.test.ts`, `org-isolation.test.ts`, `_util.ts` | T011 (tests-first), then T031 (fixes only) |
| `apps/api/src/{app.ts, routes/seasons.ts, routes/teams.ts, routes/withConflict.ts, db/queries/{teams,seasons,admin}.ts, db/errors.ts, middleware/errors.ts}`, `apps/api/test/unit/{db-errors,log-redaction}.test.ts`, `apps/api/test/integration/seasons-copy.test.ts` | T030 (T-API-1) |
| `apps/mobile/test/screens/{division-page,team-form,archived-teams}.test.tsx`, `test/ui/checkbox-row.test.tsx` | T012 (tests-first), then the implementing lane (fixes only) |
| `apps/mobile/src/ui/{Choice,ConfirmDialog,ListItem,Button,index}.tsx`, `src/a11y/focus.ts`, `src/api/client.ts`, `src/features/teams/{teamsApi,wording,useDivision,divisionNotice}.ts`, `test/seasons-support.ts`, `test/fake-api/seasons.ts`, `test/admin-fixtures.ts` | T040 (T-MOB-1) |
| `src/features/teams/{DivisionPage,RemoveDivision}.tsx`, `src/features/seasons/{SeasonPage,DivisionForm}.tsx`, routes `divisions/[divisionId]/{index,edit}.tsx` (and the `git mv` of `divisions/[divisionId].tsx`), `test/screens/{season-page,division-form}.test.tsx` | T050 (T-MOB-2a) |
| `src/features/teams/{TeamForm,DivisionChoice,TeamView,ArchivedTeams}.tsx`, routes `divisions/[divisionId]/teams/{new,archived,[teamId]}.tsx` | T051 (T-MOB-2b) |
| `src/features/seasons/{CopyChoice,NewSeasonWizard,wording}.tsx/ts`, `test/screens/season-wizard.test.tsx` | T052 (T-MOB-2c) |
| `e2e/**` (flows, `_lib`, `TESTIDS.md`, `runner/{plans,plans-005,harness,run}.ts`) | T070 (T-E2E-1) only |
| `docs/release-blockers.md`, `specs/005-teams/verification/*` | T082 (T-DOC) |
| `specs/005-teams/{tasks,spec,plan}.md` | orchestrator only |

---

## Phase 1: Setup

- [x] T001 [Setup] Add the TEMPORARY (stage 4 → 6) exclusions above to `apps/api/vitest.config.ts`, `apps/api/tsconfig.json`, `apps/mobile/jest.config.js`, `apps/mobile/tsconfig.json`; create `specs/005-teams/pending-tests/pgtap/README.md` ("TEMPORARY (stage 4 → 6): pgTAP files waiting for their migrations; moved by T020/T022"). `scripts/verify --quick` stays green.

## Phase 2: Foundational (blocks every story)

**Purpose**: contracts, the whole database layer, the whole API, the shared mobile pieces, and the stage-4 tests. Migrations, the API router and the fake API serve all four stories and have one owner each, so they live here.

**Gate**: `scripts/verify --quick` green; with the stack up, `pnpm exec supabase test db` green including the moved 005 files; `pnpm --filter @sm/api test:integration` green including the 005 files by explicit path.

### C1: contracts and domain (first; small)

- [x] T003 [P] [C1] Domain, tests first. `packages/domain/src/team.ts` (new) + `test/team.test.ts`: `TEAM_LIMITS {nameMax: 40, maxPerDivision: 20}`, `compareTeamNames` (natural, case-insensitive, then raw, then id), `validateTeamName` (`"required" | "too_long"`, trimmed), `teamCountLabel`, `seasonTeamsLine`. `src/season.ts` + test: `divisionLimitsLine`. `src/orgActivity.ts` + test: the 5 team sentences and "copied N divisions and M teams" exactly as contracts/api.md (full name, "You" for the caller; FR-011 as changed after approval), `OrgActivityItemInput.team`, `copied.teamCount` (0/missing → 004 sentence). Export from `src/index.ts`. Plan §"Domain unit".
- [x] T004 [C1] Contracts, tests first. → T003. `packages/contracts/src/api/seasons.ts`: `TeamParams`, `Team`, `Division` gains `teams`/`teamCount`/`archivedTeamCount`/`can`, `SeasonDetail.teamCount`, `limits.maxTeamsPerDivision`, `CopySource` team counts, `TeamCreateRequest`, `TeamUpdateRequest` (at least one of `name`/`divisionId`), `SeasonCreateRequest.copyTeams`. `src/api/admin.ts`: `ORG_AUDIT_ACTIONS` +5 (32), `ActivityChangeField` gains `"division"`, `OrgActivityItem.team`, `copied.teamCount`. `src/errors.ts`: `SM028 team_limit`, `SM029 division_not_empty`, `SM030 team_archived` (SM_CODES 30, API_ERROR_CODES 32), `ApiErrorSchema.error.teamCount`. Update `packages/contracts/test/{api,errors}.test.ts` pinned values per plan §"Pinned lists". TEMPORARY compile shims (marked `// TEMPORARY (T004 → T030/T040)`) in the files listed under "Single owners".

### Stage 4: tests first (parallel, after T004)

- [x] T010 [P] (tests-first) pgTAP to `specs/005-teams/pending-tests/pgtap/`: `023_team_invariants.sql`, `035_team_gate.sql`, `036_team_isolation.sql`, `043_audit_005.sql`, `067_commands_teams.sql`, `068_copy_teams.sql`, per plan §"pgTAP" and data-model §5, §6, §9. `023`, `067`, `068` build their own org with names outside the §9 seed; `035`, `036`, `043` use the §9 world (`tests.seed_teams()`, lookups `tests.team_id`/`team_version`).
- [x] T011 [P] (tests-first) API integration: `apps/api/test/integration/{teams,teams-edit,teams-division-remove,teams-copy,teams-idempotency,teams-events}.test.ts` per plan §"API"; add the 5 routes and a team to `sc005-admin-gate.test.ts` and `org-isolation.test.ts` (`ROUTES`), and `addTeam` to `_util.ts`. The two existing files' new cases may fail until T030; say so in the report.
- [x] T012 [P] (tests-first) Mobile jest: `apps/mobile/test/screens/{division-page,team-form,archived-teams}.test.tsx`, `test/ui/checkbox-row.test.tsx`, per plan §"Mobile" and the navigation and focus contract in spec.md, test ids from plan Appendix A. Fixtures through local helpers in each file, or the builders T040 will add (names from plan §"Pinned lists": `team()`, `division()` members).

### T-DB-1 (parallel with C1)

- [x] T020 [T-DB-1] Migrations `supabase/migrations/20261202000030_30_teams.sql` … `20261202000034_34_commands_teams.sql` exactly per data-model §2–§8 (table, `division (id, season_id, organization_id)` key, FK `on delete restrict`, RLS `team_select`, invariants and triggers, `audit.entry.team_id` + action check, `app.create_season` drop + 9-argument create with `p_copy_teams boolean default false` and grants, `remove_division` SM029 with count detail, the 5 team commands). Move `023`, `067`, `068` from pending into `supabase/tests/database/` (`git mv`) once green on `supabase db reset`. Must not break 004's pgTAP (the 8-argument `create_season` calls).

### T-DB-2 (after T020)

- [x] T022 [T-DB-2] `00001_helpers.sql`: `tests.seed_teams()` (stage 4 of `seed_world`/`seed_world_or_diag`), lookups, matrix column 26 and `ext` length 12, cells per data-model §9. Edit `010`, `030`, `031`, `032`, `034`, `042` per plan §"Pinned lists" (`plan(156)`, the 13 new assertions). Move `035`, `036`, `043` into `supabase/tests/database/`. Full `pnpm exec supabase test db` green on a clean reset.

### T-API-1 (after T004)

- [x] T030 [T-API-1] `apps/api/src/db/queries/teams.ts`, `routes/teams.ts` (5 routes, contracts/api.md, order of refusals), `routes/withConflict.ts` (moved out of `seasons.ts`), mount in `app.ts` after `seasonsRoutes`; `queries/seasons.ts` (`getSeasonDetail` with teams/counts/`can`, copy sources with team counts, `createSeason(copyTeams)`, `conflictFor` for teams); `queries/admin.ts` (`teamParts`, `"division"` change, `copied.teamCount`); `db/errors.ts`, `middleware/errors.ts` (SM028–SM030 messages, SM023 `detail divisionId` → 410 `fields.divisionId`, SM029 detail → `error.teamCount`); unit tests `db-errors`, `log-redaction`; `seasons-copy.test.ts` gains `teamCount: 0`. Remove the T004 api shims and the API exclusions for any integration file that typechecks.

### T-API-2 (after T020 + T030)

- [x] T031 [T-API-2] Run the T011 integration files against the stack; fix implementation (not the tests, unless a test contradicts contracts/api.md: report that) until green. Remove the remaining API exclusions.

### T-MOB-1 (after T004)

- [x] T040 [T-MOB-1] Mobile foundations: `src/ui/Choice.tsx` `CheckboxRow` (+ `index.ts`), `ConfirmDialog` with optional `cancelLabel` (OK-only), `ListItem`/`Button` ref forwarding, `src/a11y/focus.ts` `useReturnFocus`, `src/api/client.ts` `ApiError.teamCount`; `src/features/teams/{teamsApi,wording,useDivision,divisionNotice}.ts` (wording verbatim from plan's Wording table); test kit `test/seasons-support.ts` (`team()`, division defaults), `test/fake-api/seasons.ts` (team endpoints, copy teams, `division_not_empty`, 410 with fields), `test/admin-fixtures.ts`. Remove the T004 mobile shims; un-exclude `checkbox-row.test.tsx` and make it pass.

---

## Phase 3: User Story 1: Add the season's teams (P1) 🎯 MVP

**Goal**: season page shows counts; the division page lists teams; Add a team works. **Independent test**: spec US1.

- [x] T050 [US1] [T-MOB-2a] Division page and season page. `git mv` `apps/mobile/src/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId].tsx` → `divisions/[divisionId]/edit.tsx`; new `divisions/[divisionId]/index.tsx`; `src/features/teams/{DivisionPage,RemoveDivision}.tsx`; `SeasonPage.tsx` (rows always open the division page, count in subtitle, `season-teams-line`); `DivisionForm.tsx` (Remove deleted; save → `back()` to the division page; gone → `dismissTo` the season page). Update `test/screens/{season-page,division-form}.test.tsx` per plan §"004 tests that change"; un-exclude `division-page.test.tsx` and make it pass. (Also delivers US3's screens.)
- [x] T051 [P] [US1] [T-MOB-2b] Team screens: `src/features/teams/{TeamForm,DivisionChoice,TeamView,ArchivedTeams}.tsx`; routes `divisions/[divisionId]/teams/{new,archived,[teamId]}.tsx`. Add with a client id kept across retries; edit = rename + move in one PATCH, archive/restore/delete with confirmations and notices (SI-2, SI-3), conflict banner, background refetch never replaces typing. Un-exclude `team-form.test.tsx`, `archived-teams.test.tsx` and make them pass. Links to the division page by path only, so it runs alongside T050. (Also delivers US2.)

**Checkpoint**: US1 jest and the `teams.test.ts` integration file green.

## Phase 4: User Story 2: Rename, move, archive or delete (P1)

Server side is in T020/T030; screens in T051.

- [x] T053 [US2] Check (orchestrator, inline): `teams-edit.test.ts`, `teams-events.test.ts`, `team-form.test.tsx`, `archived-teams.test.tsx` and pgTAP `067`/`043` pass, and US2-1..7 each map to a passing test (plan §"Acceptance scenario → test location").

## Phase 5: User Story 3: Divisions once they have teams (P2)

Server side in T020/T030; screens in T050.

- [x] T054 [US3] Check (orchestrator, inline): `teams-division-remove.test.ts`, `division-page.test.tsx` (refusal dialog, remove empty → `dismissTo`, stale view), `division-form.test.tsx` and pgTAP `023`/`067` pass; SC-006 covered.

## Phase 6: User Story 4: Carry teams into next season (P2)

- [x] T052 [P] [US4] [T-MOB-2c] Wizard: `src/features/seasons/{CopyChoice,NewSeasonWizard}.tsx` and `wording.ts` (`STEP2.copyTeams`, `copyTeamsHint`): checkbox shown only for a source with active teams, ticked by default, choice kept across sources (SI-6), "You'll get" team counts while ticked, `copyTeams` in the request and its retries. Update `test/screens/season-wizard.test.tsx` per plan. → T040.
- [x] T055 [US4] Check (orchestrator, inline): `teams-copy.test.ts`, `teams-idempotency.test.ts`, pgTAP `068`, `season-wizard.test.tsx` pass.

---

## Phase 7: Polish, e2e (written only), verify, docs

- [x] T070 [P] [T-E2E-1] e2e, written and validated only (→ T004, plan Appendix A): the 10 flows in plan §"Maestro e2e" (`e2e/flows/admin-teams-*.yaml`, `a11y-04-teams-tour.yaml`), `_lib/add-team.yaml`; the three changed 004 flows (`admin-seasons-us2-01-copy`, `admin-seasons-us3-01-edit-remove`, `admin-seasons-us3-03-conflict`) per plan §"004 tests that change"; `e2e/runner/plans-005.ts` + `plans.ts` import, `run.ts` `SE_SMOKE`, `harness.ts` helpers (`addTeam`, `updateTeamAs`, `teamCommandAs`, `removeDivisionAs`); `TESTIDS.md` "005 Teams" section and the retired `division-remove*` ids. `pnpm --filter @sm/e2e e2e:validate` green. Do **not** run Maestro or a simulator.
- [x] T060 [T-VERIFY] Remove every remaining TEMPORARY (stage 4 → 6) line with exact edits; check `specs/005-teams/pending-tests/pgtap/` is empty and delete it; `grep -rn "TEMPORARY (stage 4 → 6)\|TEMPORARY (T004" apps packages supabase` is empty. Then `scripts/verify --quick` and `VERIFY_E2E=0 scripts/verify` (not green by definition; Q1) plus `e2e:validate`.
- [x] T061 [T-VERIFY] `speckit-converge`; tester audit (every FR, US scenario and SC maps to a passing test, or is listed as e2e-unrun).
- [x] T062 Review gate: `security-reviewer` + `principal-engineer` in parallel; fix round; `VERIFY_E2E=0 scripts/verify` again.
- [x] T082 [T-DOC] `docs/release-blockers.md`: add blocker 17 (plan §"Release blockers", items a–d) with the recorded screen-reader pass of every new screen (SC-007, Principle XI) as its item (c); blocker 16 stays open. Write `specs/005-teams/verification/e2e-unrun.md` listing every new and changed flow. → T062.

---

## Dependencies

- T001 → everything else.
- T003 → T004 → {T010, T011, T012, T030, T040, T070}.
- T020 can start with T003 (no dependency on contracts); T020 → T022; {T020, T030} → T031.
- T040 → {T050, T051, T052}. T050 and T051 run in parallel (separate files; T051 links to the division page by path).
- {T022, T031, T050, T051, T052, T070} → T060 → T061 → T062 → T082.
- Shared local DB: one lane at a time runs `supabase db reset`, pgTAP or integration tests (T020/T022/T031 in sequence on the stack); others use `scripts/verify --quick`.

## Parallel execution

- **Wave A**: T003 ∥ T020.
- **Wave B** (after T004): T010 ∥ T011 ∥ T012 ∥ T030 ∥ T040 ∥ T070 (T020 continuing).
- **Wave C**: T022 (after T020) ∥ T031 (after T020+T030) ∥ T050 ∥ T051 ∥ T052 (after T040).
- **Wave D**: T060 → T061 ∥ T062 reviewers (read-only, alongside converge and the tester audit, as 004) → fixes → T082.

## Implementation strategy

MVP is US1 (add teams + division page), but the server lanes build all four stories at once because the migrations and router have single owners. Stories become usable as their mobile lane lands: T050+T051 give US1–US3, T052 gives US4. Nothing is user-visible until the PR merges; there is no partial release.

---

## Phase 8: Review fixes (from converge, tester audit, security and principal reviews, 2026-12-02)

Doc-only decisions (orchestrator, done): contracts/api.md add-order `team_limit` before `name_taken` (code + 067 already do this); data-model §3.4 copied-teams order is case-insensitive name then id; plan accepts the body Cancel button on Add team; `season-new-copy-teams-hint` retired (the hint is the checkbox's accessibility hint). Not fixed, with reason: a true two-connection add-vs-remove race test (the FK `on delete restrict` plus the division row lock make the outcome safe; sequential outcomes are tested in 067 and the API).

- [x] T090 [P] [T-FIX-MOB] Mobile + e2e review fixes (one implementer; files under apps/mobile and e2e only):
  - season-page jest: row subtitles end with the team count; `season-teams-line` "8 teams in 4 divisions" / "No teams yet"; hidden with no divisions (converge 1, audit 1).
  - TeamForm: a service `team_limit` on an edit/move shows `TEAM_ERRORS.targetFull(<target>)` under the Division choice (`team-division-error`) and refreshes the season; test (converge 2).
  - DivisionPage: "Archived teams (N)" row inside the Teams card; test (converge 3).
  - TeamView and the edit form: a team removed by someone else while open (seen on refetch) announces "This team was removed." and leaves as `useTeamGone` does, without touching typing; test (converge 7).
  - useDivision acts only when its screen is focused, so "This division was removed." is announced once; test with two stacked screens (principal 2).
  - RemoveDivision: the 410 path leaves even when the division was already missing before the request (principal 9).
  - Use `team.can.*` / `division.can.*` flags instead of re-deriving from archived state (principal 7).
  - Cleanups: shared teams fixtures into test/seasons-support.ts (principal 4); delete unused `resetDivisionNotices`/`getDivisionNotice` (principal 5); replace the three `as never` router casts with literal typed routes (principal 6); export one `localDay`; `STEP2.copyTeams` uses `teamCountLabel`; drop the redundant sort in ArchivedTeams; move `findTeam`/`useTeamGone` to `features/teams/teamLookup.ts` (principal 8).
  - division-form test: Edit division save returns to the division page (assert the route, not only `back()`), fix the stale "season page" title (audit 2).
  - Flake: team-form "[Audit] no longer an admin" stable under the full jest run (audit 7).
  - e2e: drop the `season-new-copy-teams-hint` assertion in `admin-teams-us4-01-copy.yaml` and the id in `TESTIDS.md`; `e2e:validate` green (principal 1).
- [x] T091 [P] [T-FIX-DB] DB review fixes (supabase/ only):
  - `068_copy_teams.sql`: scope the "no team.added" count (and any other global count) to the test's own org (converge 8, audit 4, principal 3).
  - `create_season` copy of teams: insert all copied teams in one statement (one snapshot), so a concurrent rename in the source can't produce a duplicate name and a 500 (security note). New forward migration `20261202000035_35_copy_teams_snapshot.sql` that replaces the function; keep grants; 068 + 033/064 still pass.
- [x] T092 Rerun `VERIFY_E2E=0 scripts/verify` after T090 + T091; `scripts/verify --stress` if wired.
