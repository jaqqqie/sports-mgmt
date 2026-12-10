# Tasks: Choose API integration tests from a branch's changes

**Input**: [spec.md](spec.md), [plan.md](plan.md) (D1–D7). One user story (US1). Tests are node:test in `e2e/test/selection/`,
run by `pnpm --filter @sm/e2e test:unit` (each new file must be added to that script's explicit list).

## Phase 1: Tests first (tester, write mode)

- [x] T001 [US1] `e2e/test/selection/integ.test.ts`: `selectInteg` (D2, D3) with synthetic inputs, one test per case:
  area file → that area's files + `INTEG_CORE`; phone-only file (`apps/mobile/src/...`, `packages/theme/...`,
  `e2e/package.json`) → `none`; docs → `none`; `shared` server file, root build file (`pnpm-lock.yaml`), helper
  (`apps/api/test/integration/_util.ts`, `setup.ts`), `apps/api/vitest.config.ts` → `all`; changed test file → itself
  (plus core); `apps/api/test/unit/...` → `none`; two areas → union, each file once; reverse-import expansion adds an
  importing area; a selected choice whose areas have no files still runs the core set and says so; the report names
  file → area. FR-001–FR-003, FR-005, FR-009.
- [x] T002 [P] [US1] `e2e/test/selection/integfiles.test.ts`: reads `// areas: a, b` from line 1 of each
  `apps/api/test/integration/*.test.ts` in a temp root (`SM_SELECTION_ROOT` style); helpers (`_*.ts`, `setup.ts`,
  `global-lock.ts`) are not test files; a missing or later-line comment gives no areas. FR-001.
- [x] T003 [P] [US1] Extend `e2e/test/selection/check.test.ts`: `check` reports `integration file without areas: <f>`,
  `integration file with unknown area: <f> (<area>)`, and `INTEG_CORE names a missing file: <name>`; the core check
  runs only when `apps/api/test/integration/` exists (temp repos in other tests have none). `checkFiles` reports a
  changed test file's missing areas. FR-001, FR-009.
- [x] T004 [P] [US1] Extend `e2e/test/selection/verify-wiring.test.ts`: `--e2e-plan` with `E2E_ALL=1` prints
  `would run: turbo test:integration --concurrency=1` before the e2e line; plain `--e2e-plan` prints
  `verify: integration tests:` on stderr and a `would run:` line or `no integration tests`; `cli.ts select` in a temp
  repo prints `INTEG_MODE=` and `INTEG_FILES=` after the four `E2E_*` lines. FR-004–FR-006.
- [x] T005 [US1] (Done: T003/T004 landed as new files `integ-check.test.ts` and `integ-wiring.test.ts`; the four new files are excluded in `e2e/tsconfig.json`, marked TEMPORARY, and not yet in `test:unit`.) Add T001/T002 to `e2e/package.json` `test:unit`, and confirm all four fail for the right reason
  (missing module/export or missing output), with the existing 146 tests still green.

## Phase 2: Implementation

Lane L1, selection code (`e2e/selection/**` only):
- [x] T006 [US1] `select.ts`: extract the import-expansion loop into exported `expandAreas(areaFiles, importers)`;
  `select()` uses it. Existing select tests must pass unchanged.
- [x] T007 [US1] `areas.ts`: `INTEG_CORE` (D3) next to `CORE`.
- [x] T008 [US1] `integfiles.ts`: `readIntegFiles(root) → { name, areas }[]` (T002).
- [x] T009 [US1] `integ.ts`: `selectInteg({ changed, files, importers? })` (D2, D3; T001).
- [x] T010 [US1] `check.ts`: integration declarations and `INTEG_CORE` in `check` and `checkFiles` (T003).
- [x] T011 [US1] `cli.ts select`: compute both choices from one diff and one importer map; print the integration
  report (`verify: integration tests: …`) and `INTEG_MODE=` / `INTEG_FILES=` (T004).

Lane L2, declarations (`apps/api/test/integration/*.test.ts`, line 1 only), in parallel with L1:
- [x] T012 [P] [US1] Add `// areas: …` as line 1 of all 88 test files. Read each file's routes and assertions; tag what
  it asserts (003 C2 rule). Record the list and any file tagged with 3 or more areas, with the reason, in
  `verification/integ-tags.md`. No other change to the files.

Lane L3, verify and rule text, after T011:
- [x] T013 [US1] `scripts/verify`: call `cli.ts select` once before the `integration` step and keep both results;
  `e2e_dispatch` uses the kept phone result. Integration step per D5: `none` skips with a message, `selected` runs the
  exact paths through `pnpm --filter @sm/api exec vitest run`, `all` and `--all` run as today; count guard; DB reset
  after the step stays. `--e2e-plan` per D6 (T004). `unset` the new variables like the E2E ones. The `pgtap` step stays as it is (FR-007). A failed `cli.ts select` stops the run with its reason (no base: the spec's edge case), never falls back to running nothing.
- [x] T014 [P] [US1] (Done: CLAUDE.md key commands and contract, tester agent, release blocker 6, ADR 0012 amendment; the feature skill already gives the PR check's time.) Rule text per D7: `CLAUDE.md`, `.claude/skills/feature/SKILL.md`, `.claude/agents/tester.md`,
  ADR 0012 amendment, `docs/release-blockers.md` item 6. FR-008.

## Phase 3: Verify and review

- [x] T015 (Done: `verification/selection-trials.md`. Route changes: rosters 5.7, registration 6.8, admin 7.0 min estimated; staff routes 6.2; chat migration 2.2; a phone file none. 23 of 192 server files reach 8–20 min through import expansion; the owner chose to keep it.) `--e2e-plan` on three scratch changes (one rosters route, one staff query, one chat migration) in a temp
  worktree: record each integration file list and its estimated time from `verification/integ-times.md` in
  `verification/selection-trials.md`. Staff over 7 min estimated → report before going on (plan, Budget).
- [x] T016 (Done 2026-12-09: security 4 low, principal 1 high (tags; owner chose "only real gaps") + 1 medium + 2 low, audit 7 gaps; all fixed in one round, 193 tests green.) Reviews in parallel: security-reviewer and principal-engineer on the branch diff; tester audit; converge.
  The principal checks a 20-file sample of T012's tags against the files (SC-004).
- [x] T017 (Done 2026-12-10: green, 22:45→02:19 CST, load 6.2 at start, 5.0/12.6/19.2 at end. Integration `all` 22:44 (selector changed); phone `shared`, 120/120 passed, `admin-staff-edge-delete-refused` on its second attempt.) One PR check (`scripts/verify`) after the fixes, load checked first. This branch changes `scripts/verify`,
  so both choices are `shared`/`all`: about 3.5 h, holding the simulator. Ask the owner for a slot. Timing failures:
  re-run only the failing files or flows.
- [x] T018 (Done 2026-12-09: admin 6:29, registration 6:29, staff 6:03 at load 3–5, all green; `verification/integ-times.md`.) SC-001: time the integration step alone for the three largest areas, using `--e2e-plan`'s commands on the
  trial changes of T015 (`pnpm --filter @sm/api exec vitest run …`), at low load; record in
  `verification/integ-times.md`.
- [ ] T019 After merge: SC-003, one real one-area PR check, measured (tracked here; measured later).

## Dependencies

- T001–T004 → T005 → L1 (T006 → T007–T011) ∥ L2 (T012) → L3 (T013 needs T011; T014 any time) → T015 → T016 → T017,
  T018.
- Pins found in stage 3: `verify-wiring.test.ts` asserts `--e2e-plan`'s exact `would run: E2E_ALL=1 turbo e2e:ios`
  line (T004 keeps it and adds the integration line); temp repos in `check.test.ts` and `verify-wiring.test.ts` have no
  integration directory (T003's core check must skip there); `e2e/package.json` lists test files explicitly (T005).
