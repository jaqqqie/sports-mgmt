# Tasks: Seasons and divisions

**Input**: `specs/004-seasons-divisions/`. That is spec.md (approved 2026-12-01, with "Changed after approval"), plan.md (approved by the user 2026-12-01: Q1 merge without e2e, Q2 calendar picker, Q3 copy preselected), research.md, data-model.md, contracts/api.md and quickstart.md, plus ADR 0013 and 0014 (Proposed until the wrap-up).
**Prerequisites**: the local stack per CLAUDE.md (Docker) for the DB and integration tasks. **No simulator, Maestro or e2e run** (the user paused them on 2026-12-01). T-E2E-1 waits for PR #4 (003) to merge.

**Tests**: required by the constitution.
- **Stage 4 (tests first):** tasks marked **(tests-first)** are written by `tester` agents from the spec, plan, data-model and contracts. They are tagged `[FR-xxx]`/`[USn-m]`/`[SC-00x]` and must fail for the right reason before the matching implementation lands.
- **Lanes that edit existing pinned test files** make those edits themselves, tests before code, inside their own task. An edit to a pinned file would turn `scripts/verify --quick` red for every other lane if it landed early.

## Format: `- [ ] T### [P?] [USn?] [Lane] Description with file paths`

- **[P]**: parallel with other [P] tasks in the same phase (different files, no unfinished dependency).
- **[USn]**: user story. US1 = set up a season and its divisions. US2 = copy last season. US3 = correct, archive or remove.
- **[Lane]**: the plan's lane id (C1, T-DB-1, T-DB-2, T-API-1, T-API-2, T-MOB-1, T-MOB-2a, T-MOB-2b, T-E2E-1, T-VERIFY, T-DOC).

## TEMPORARY (stage 4 → 6) exclusions

Stage-4 tests import modules and call routes that don't exist yet. T001 adds these exclusions, each line marked `// TEMPORARY (stage 4 → 6)` (or `-- ` in SQL, `#` in YAML). T060 removes them with exact edits (no regex). Until then, the tests stay runnable by explicit path.

| Runner | Exclusion |
|---|---|
| API Vitest (`apps/api/vitest.config.ts` `test.exclude`) and `apps/api/tsconfig.json` `exclude` | `test/integration/seasons.test.ts`, `test/integration/seasons-copy.test.ts`, `test/integration/seasons-edit.test.ts`, `test/integration/seasons-idempotency.test.ts`, `test/integration/sc004-season-events.test.ts` |
| Mobile jest (`apps/mobile/jest.config.js` `testPathIgnorePatterns`) and `apps/mobile/tsconfig.json` `exclude` | `test/screens/seasons-card.test.tsx`, `test/screens/season-wizard.test.tsx`, `test/screens/season-page.test.tsx`, `test/screens/season-edit.test.tsx`, `test/screens/division-form.test.tsx`, `test/screens/archived-seasons.test.tsx`, `test/ui/stepper.test.tsx`, `test/ui/date-field.test.tsx` |
| pgTAP (`supabase test db` runs every file in `supabase/tests/database/`) | New pgTAP files are written to `specs/004-seasons-divisions/pending-tests/pgtap/`, which nothing runs. The DB task that makes a file pass moves it into `supabase/tests/database/` (`git mv`), and T060 checks the folder is empty and deletes it. |

## Single owners for shared files

A lane edits only its own files. A file with two owners has them **in sequence**: the second starts after the first reports.

| File(s) | Owner |
|---|---|
| `packages/domain/src/{season,orgActivity,index}.ts`, `packages/domain/test/{season,orgActivity}.test.ts` | T003 (C1) |
| `packages/contracts/src/api/{seasons,admin,index}.ts`, `packages/contracts/src/errors.ts`, `packages/contracts/test/{api,errors}.test.ts` | T004 (C1) |
| TEMPORARY compile shims after the contract change: `apps/api/src/db/queries/admin.ts` (stub `seasons` + `season/division/copied: null`), `apps/mobile/test/admin-fixtures.ts` (`seasons` member) | T004, then handed to T030 (api file) and T040 (fixture) |
| `apps/api/vitest.config.ts`, `apps/api/tsconfig.json` | T001 (adds exclusions), then T060 (removes them) |
| `apps/mobile/jest.config.js`, `apps/mobile/tsconfig.json` | T001 (adds), T040 (removes its three mobile lines), T060 (removes the rest) |
| `specs/004-seasons-divisions/pending-tests/pgtap/*` | T010 (writes), then T020–T022 (move into `supabase/tests/database/`) |
| `supabase/migrations/20261202000024_*` … `_28_*` | T020 (T-DB-1) |
| `supabase/migrations/20261202000029_29_commands_seasons.sql` | T021 (T-DB-1) |
| `supabase/tests/database/{00001_helpers,010_catalog_guards,030_isolation_matrix,031_org_isolation,032_mfa_gate}.sql` | T022 (T-DB-2) |
| `apps/api/test/integration/*` new 004 files and the edits to `sc005-admin-gate.test.ts`, `org-isolation.test.ts`, `_util.ts` | T011 (tests-first), then T031 (fixes only) |
| `apps/api/src/{app.ts, routes/seasons.ts, db/queries/seasons.ts, db/queries/admin.ts, db/errors.ts, middleware/errors.ts}`, `apps/api/test/unit/{db-errors,log-redaction}.test.ts` | T030 (T-API-1) |
| `apps/mobile/test/screens/{seasons-card,season-wizard,season-page,season-edit,division-form,archived-seasons}.test.tsx`, `apps/mobile/test/ui/{stepper,date-field}.test.tsx` | T012 (tests-first), then the lane implementing the screen (fixes only) |
| `apps/mobile/package.json`, `pnpm-lock.yaml`, `apps/mobile/test/fake-api/{setup.ts, mocks/datetimepicker.tsx, admin.ts, seasons.ts, index.ts}`, `apps/mobile/test/admin-fixtures.ts`, `apps/mobile/src/ui/{Stepper,DateField,dateFieldValue,index}.ts(x)`, `src/features/common/{useDiscardGuard.tsx,leaveViaTab.ts}`, `src/app/(tabs)/_layout.tsx`, `src/api/{client,keys}.ts`, `src/features/seasons/{seasonsApi,useSeasonQueries,wording}.ts`, `src/features/seasons/SeasonsCard.tsx`, `src/features/admin/OrgPage.tsx` | T040 (T-MOB-1) |
| `apps/mobile/src/features/seasons/{NewSeasonWizard,SeasonFields,CopyChoice}.tsx`, `apps/mobile/src/app/(tabs)/admin/[orgId]/seasons/new.tsx` | T-MOB-2a: T050 → T053 |
| `apps/mobile/src/features/seasons/{SeasonPage,DivisionForm,ArchivedSeasons,ConflictBanner}.tsx`, `apps/mobile/src/app/(tabs)/admin/[orgId]/seasons/{archived.tsx,[seasonId]/index.tsx,[seasonId]/edit.tsx,[seasonId]/divisions/new.tsx,[seasonId]/divisions/[divisionId].tsx}` | T-MOB-2b: T051 → T054 → T056 → T057 |
| `e2e/**` (flows, `_lib`, `TESTIDS.md`, `runner/{plans,plans-004,harness,run}.ts`) | T070 (T-E2E-1) only |
| `docs/release-blockers.md`, `specs/004-seasons-divisions/verification/*`, ADR status lines | T082 (T-DOC) |
| `specs/004-seasons-divisions/{tasks,spec}.md` | orchestrator only |

---

## Phase 1: Setup

**Purpose**: keep `scripts/verify --quick` green while stage-4 tests exist.

- [x] T001 [Setup] Add the TEMPORARY (stage 4 → 6) exclusions in the table above.
  - Edit `apps/api/vitest.config.ts`, `apps/api/tsconfig.json`, `apps/mobile/jest.config.js` and `apps/mobile/tsconfig.json`.
  - Create `specs/004-seasons-divisions/pending-tests/pgtap/README.md`: "TEMPORARY (stage 4 → 6): pgTAP files waiting for their migrations; moved into supabase/tests/database/ by T020–T022".
  - `scripts/verify --quick` stays green.

---

## Phase 2: Foundational (blocks every story)

**Purpose**: shared contracts, the whole database layer, the whole API, the shared mobile pieces, and the stage-4 tests. The API router and the migrations serve all three stories and have one owner each, so they live here instead of being split per story.

**Gate**:
- `scripts/verify --quick` is green.
- With the stack up, `pnpm exec supabase test db` is green, including 004's moved files.
- `pnpm --filter @sm/api test:integration` is green, including the 004 files run by explicit path.

### C1: contracts and domain (first; small)

- [x] T003 [P] [C1] `packages/domain/src/season.ts` (new) and `packages/domain/test/season.test.ts`, tests written first.
  - **Exports**: `SPORTS`, `SPORT_LABELS`, `DIVISION_BASES`, `BASIS_LABELS`, `SEASON_LIMITS`, `gradeLabel`, `rangeLabel`, `weightLabel`, `divisionSummary`, `compareDivisions`, `seasonStatus`, `statusLabel`, `compareSeasonsForCard`, `formatShortDate`, `formatDateRange`, `isCalendarDate`, `validateSeasonFields`, `validateDivisionFields` and `nextDivisionDefaults`. Rules are in contracts/api.md and plan §Testing strategy "Domain unit". No `Intl`.
  - `packages/domain/src/orgActivity.ts`:
    - eight new cases (the wording table in contracts/api.md, including SI-4's "(Fall 2028)");
    - `OrgActivityChangeInput` values widened to `string | number | {basis, from, to} | null`;
    - `OrgActivityItemInput` gains `season`, `division` and `copied`.
  - Add the new cases to `packages/domain/test/orgActivity.test.ts`; export from `packages/domain/src/index.ts`.
  - Pinned: the `orgActivitySentence` switch.
- [x] T004 [C1] `packages/contracts/src/api/seasons.ts` (new) with every schema in contracts/api.md "Shared shapes", "CopySourcesResponse", `ArchivedSeasonsResponse` and the request bodies; export it from `src/api/index.ts`. → T003
  - `src/api/admin.ts`:
    - `OrgDetail.seasons: SeasonsSummary`;
    - `ORG_AUDIT_ACTIONS` gains 8 (length 27);
    - `OrgActivityItem` gets `ActivityChangeField`, `ActivityChangeValue`, `season`, `division` and `copied`.
  - `src/errors.ts`:
    - `SM022`–`SM027` (length 27);
    - six API codes (length 29);
    - `ApiErrorSchema.error.conflict: EditConflict.optional()` (`seasons.ts` must not import `errors.ts`).
  - Tests first, in `packages/contracts/test/errors.test.ts`:
    - the length 21 check becomes 27;
    - the name "SM001..SM021" becomes "SM001..SM027";
    - `isSmCode("SM022")` false becomes `isSmCode("SM027")` true and `isSmCode("SM028")` false;
    - the `API_ERROR_CODES` length 23 check becomes 29.
  - Tests first, in `packages/contracts/test/api.test.ts`:
    - `ORG_AUDIT_ACTIONS` length 19 becomes 27;
    - the `OrgDetail` fixture gains `seasons`;
    - the activity fixture gains `season/division/copied: null`;
    - new seasons round-trips, including `EditConflict` and the request refinements.
  - TEMPORARY compile shims so the other workspaces still typecheck, each marked `// TEMPORARY (T004 → T030/T040)`:
    - `apps/api/src/db/queries/admin.ts`: `getOrgDetail` returns `seasons: { today: "1970-01-01", items: [], archivedCount: 0 }`, and `toActivityItem` returns `season: null, division: null, copied: null`;
    - `apps/mobile/test/admin-fixtures.ts`: `chargers()`, `colts()` and `chargersAtLimit()` get `seasons: { today: "2026-12-01", items: [], archivedCount: 0 }`.

### Stage 4: tests first (parallel, after T004)

- [x] T010 [P] (tests-first) pgTAP, written to `specs/004-seasons-divisions/pending-tests/pgtap/`.
  - **Files**: `022_season_invariants.sql`, `033_season_gate.sql`, `034_season_isolation.sql`, `042_audit_004.sql`, `064_commands_seasons.sql`, `065_commands_divisions.sql` and `066_org_today.sql`, as plan §Testing strategy "pgTAP" and data-model §5, §6, §9.
  - `022`, `064`, `065` and `066` build their own org and persona, with names outside the §9 seed.
  - `065` also asserts that what the spec allows is accepted:
    - overlapping divisions (3rd–4th and 4th–5th in one season; Edge Cases);
    - a season whose "as of" date lies outside its start–end (Edge Cases), in `064`.
  - `033`, `034` and `042` use the §9 world through `tests.seed_world_or_diag()` and the lookups `tests.season_id`, `tests.division_id`, `tests.season_version` and `tests.division_version`. Those are written by T022, so these files can't pass before then.
  - Each file fails for the right reason when run by explicit path against the current stack: missing tables and functions.
- [x] T011 [P] (tests-first) API integration (Vitest).
  - **New files** (excluded by T001): `apps/api/test/integration/seasons.test.ts` [US1], `seasons-copy.test.ts` [US2], `seasons-edit.test.ts` [US3], `seasons-idempotency.test.ts` [US1 edge] and `sc004-season-events.test.ts` [SC-004], as plan §Testing strategy "API".
  - **Edits**:
    - `apps/api/test/integration/_util.ts` gets `createSeason`, `addDivision` and `updateSeasonAs` (over HTTP as an MFA-checked admin);
    - `sc005-admin-gate.test.ts`: `ROUTES` gains the 11 season routes, and `Scene` gains a `seasonId` and a `divisionId`;
    - `org-isolation.test.ts`: `ROUTES` gains the 11 routes, and `OrgFixture` gains a season and a division.
  - `seasons.test.ts` also covers what the spec allows: overlapping divisions (3rd–4th and 4th–5th) both save (201), and a season with `ageAsOf` before its `startDate` (Sep 1 for a Sep 15 start) and one after its `endDate` both save (Edge Cases).
  - These edits are pinned lists. They aren't excluded, because integration tests run only in the full check (stage 6).
  - Fails on 404/missing routes.
- [x] T012 [P] (tests-first) Mobile jest (excluded by T001).
  - **Screen tests**: `apps/mobile/test/screens/seasons-card.test.tsx` [US1], `season-wizard.test.tsx` [US1, US2], `season-page.test.tsx` [US1, US3], `season-edit.test.tsx` [US3], `division-form.test.tsx` [US1–US3] and `archived-seasons.test.tsx` [US3].
  - **UI tests**: `apps/mobile/test/ui/stepper.test.tsx` and `apps/mobile/test/ui/date-field.test.tsx`. The second covers the `Platform.OS` ios/android paths, `process.env.TZ` UTC−6/UTC+13, and the picker props `display`, `timeZoneName: "UTC"`, `minimumDate` and `maximumDate`.
  - Cases the reviews asked for:
    - `season-edit.test.tsx` and `division-form.test.tsx` conflict cases. The time wording and the name are two separate choices:
      - `changedAt` exactly 5 minutes ago → "… changed this a moment ago."; 5 minutes 1 second ago → "… changed this at <formatWhen(changedAt)>.";
      - `changedBy` set → "Marcus Lee …"; `changedBy: null` → "Another admin …" (asserted at both time wordings).
    - `seasons-card.test.tsx`, SC-002: render the org page, tap a season row (`org-season-row`), and assert that the season page shows that season's division rows (`season-division-row`, in FR-008 order). That is one tap from the org page to the divisions.
  - Each screen test asserts initial focus, `expectAccessible()` in light/dark at phone/iPad widths, the test ids in plan Appendix A, and the Admin-tab-tap-without-dialog case.
  - They import modules that don't exist yet.

### T-DB-1: schema and commands

- [x] T020 [T-DB-1] Migrations `supabase/migrations/20261202000024_24_enums_004.sql`, `…25_seasons_divisions.sql`, `…26_audit_004.sql`, `…27_rls_004.sql` and `…28_invariants_004.sql`, per data-model §2–§5 and §8. → T010
  - Migration 26 replaces `audit.entry`'s action check: migration 17's list plus the 8 actions (pinned).
  - `git mv` `022_season_invariants.sql` from `pending-tests/pgtap/` to `supabase/tests/database/` once it passes. (`066` needs `app.org_today`, from migration 29, so it moves in T021.)
  - Expect `010` to fail on its pinned counts until T022. Report it, don't edit it.
- [x] T021 [T-DB-1] Migration `supabase/migrations/20261202000029_29_commands_seasons.sql`, per data-model §6: helpers, `app.org_today`, the 8 commands and the grants. → T020
  - `git mv` `064`, `065` and `066` into `supabase/tests/database/` once each passes.

### T-DB-2: the shared test world and pinned pgTAP files

- [x] T022 [T-DB-2] Tests first, then make them pass. → T021
  - `supabase/tests/database/00001_helpers.sql`:
    - add `tests.seed_seasons()` per data-model §9;
    - `tests.seed_world()` calls it;
    - `tests.seed_world_or_diag()` gets a third stage, "# 004 SEED FAILED";
    - add the lookups `tests.season_id`, `tests.division_id`, `tests.season_version` and `tests.division_version`;
    - `tests.matrix_tables()` gets rows 24 `app.season` and 25 `app.division`;
    - the `ext` arrays grow from 9 to 11 and every `array_fill(…, array[9])` becomes `array[11]`;
    - the SELECT cells follow data-model §9, with `audit.entry` for hal 16 → 22, ida 19 → 27 and dana 11 → 13;
    - the hand-computation comment is updated.
  - `010_catalog_guards.sql`, every pinned item in plan "Pinned lists": `tables_are` + season/division; RLS `'21'` → `'23'`; `'0 of 276'` → `'0 of 300'`; `'0 of 138'` → `'0 of 150'`; service_role `'0 of 23'` → `'0 of 25'`; sm_operator `'0 of 115'` → `'0 of 125'`; `pg_tables` `'21'` → `'23'`; `'0/21'` ×2 → `'0/23'`; `'0/105'` → `'0/115'`; plus:
    - `enum_has_labels` for `app.sport` and `app.division_basis`;
    - the 8 commands + `org_today` in the name lists ("exists", "authenticated can execute", "nothing else");
    - a new assertion that the 8 commands are SECURITY DEFINER and volatile;
    - the internal helpers and trigger functions in the "granted to no role" list;
    - a new 8-action audit check;
    - `require_entry` on season/division;
    - `columns_are` and `has_index` for the new objects;
    - a new assertion that `app.org_today` is STABLE SECURITY DEFINER with `search_path = ''`. It is not in the volatile list, which holds only the 8 commands;
    - the `select plan(…)` count: 127 + 16 = **143** (the 16 new assertions are listed in plan "Pinned lists").
  - `030_isolation_matrix.sql`: the header text says 25 relations.
  - `031_org_isolation.sql`: `'7/4'` → `'9/4'`, and `'0/0/17'` → `'0/0/23'` with its description.
  - `032_mfa_gate.sql`: the "no other app function demands the MFA gate" exclusion list gets the 8 commands; the control/boundary `audit_org_entries` `'16'` → `'22'` (×2 + comment).
  - `git mv` `033`, `034` and `042` into `supabase/tests/database/` and make them pass. The whole `supabase test db` run is green.

### T-API-1: router, queries, errors

- [x] T030 [T-API-1] Tests first in `apps/api/test/unit/db-errors.test.ts` (SM022–SM027; SM024 sets `fields.name`) and `apps/api/test/unit/log-redaction.test.ts` (`ROUTES` + the 11 routes, pinned). Then build the router. → T004
  - **Router**: `apps/api/src/routes/seasons.ts` (new), mounted in `apps/api/src/app.ts` after `adminRoutes` (pinned mount list). All 11 routes per contracts/api.md, with the refusal order 404 → 403 → 410, `201`/`200` on replay, and the conflict re-read in a second `asCaller`.
  - **Queries**: `apps/api/src/db/queries/seasons.ts` (new), with every function in plan Lane API.
  - `apps/api/src/db/queries/admin.ts`:
    - replace T004's TEMPORARY shims with the real `seasonsSummary` in `getOrgDetail`;
    - `toActivityItem` builds `season`, `division`, `copied` and `changes` for the 8 actions;
    - `KNOWN_ACTIONS` derives from `ORG_AUDIT_ACTIONS` and needs no edit.
  - `apps/api/src/db/errors.ts`: `ERROR_MESSAGES` gets six entries; `mapDbError` maps SM024 to `fields`.
  - `apps/api/src/middleware/errors.ts`: `ApiProblem` gets an optional `conflict`, which `errorHandler` writes into the body.
  - Unit tests green.
- [x] T031 [T-API-2] Make the integration tests green: run the T011 files by explicit path (`pnpm --filter @sm/api exec vitest run test/integration/seasons.test.ts …`) and `sc005-admin-gate` / `org-isolation` against the stack (serialised DB use). Fix route bugs in T030's files, which T030 hands over after reporting. Test files change only when a test contradicts the contract; say so if one does. → T021, T030, T011

### T-MOB-1: shared mobile pieces

- [x] T040 [T-MOB-1] → T004, T012
  - **Picker install**: `pnpm --filter @sm/mobile exec expo install @react-native-community/datetimepicker`. Expect exactly `9.2.1`, Expo SDK 58's pin (research R8). Commit `apps/mobile/package.json` and `pnpm-lock.yaml` together. Confirm pnpm reports no install script, and leave `pnpm-workspace.yaml` `allowBuilds` unchanged.
  - **Jest mock**: `apps/mobile/test/fake-api/mocks/datetimepicker.tsx` (default export a `View` recording props, with an `onChange` trigger; `DateTimePickerAndroid.open`/`dismiss` as `jest.fn`), registered in `apps/mobile/test/fake-api/setup.ts`.
  - **UI primitives**:
    - `apps/mobile/src/ui/Stepper.tsx`;
    - `apps/mobile/src/ui/DateField.tsx`: iOS sheet with the inline calendar plus Done/Cancel; Android `DateTimePickerAndroid.open`; label "<field>, <date>", hint "Opens a calendar";
    - `apps/mobile/src/ui/dateFieldValue.ts` (UTC calendar-day conversion);
    - exports in `src/ui/index.ts`.
    - Tokens only, with `minTapTarget`.
  - **Discard guard**: `src/features/common/useDiscardGuard.tsx` gets optional `{ title, message }` and skips the dialog when `isLeavingViaTab()`. Add `src/features/common/leaveViaTab.ts` and a `listeners={{ tabPress: markLeavingViaTab }}` on the `admin` tab in `src/app/(tabs)/_layout.tsx`.
  - **API client**: `src/api/client.ts` adds `ApiError.conflict`; `src/api/keys.ts` adds `season`, `archivedSeasons` and `copySources` (pinned).
  - **Seasons feature**: `src/features/seasons/{seasonsApi,useSeasonQueries,wording}.ts`, with `handleSeasonGone` for 410 in `useSeasonQueries.ts`, and `src/features/seasons/SeasonsCard.tsx`.
  - **`wording.ts` and the fake API are single-owner (T040).** T040 writes everything below up front. The screen tasks (T050–T057) import them and **never edit them**. If a screen needs a string or behaviour that isn't here, the lane reports it to the orchestrator, who queues a T040 follow-up, rather than editing.
  - **Strings in `src/features/seasons/wording.ts`**. These are the binding strings. Functions take the names and dates shown; dates are formatted with `@sm/domain` `formatShortDate`/`formatDateRange`, times with `formatWhen`.
    - **Seasons card**:
      - "Seasons", "No seasons yet", "New season";
      - "No divisions" / "1 division" / "<n> divisions";
      - status "Current" / "Upcoming" / "Ended <date>";
      - "Archived seasons (<n>)".
    - **Wizard and edit-season fields**:
      - "New season", "Step 1 of 2", "Step 2 of 2", "Edit season";
      - labels: "Season name", "Sport" (the options from `SPORT_LABELS`), "Start date", "End date", "Grades and ages as of";
      - "Choose a date", "Cancel", "Next: divisions", "Save".
    - **Wizard step 2**:
      - "Divisions for <name>", "Start empty", "Copy <source>'s divisions", "Choose another season", "Archived";
      - "You'll get", "No divisions to copy", "You can copy divisions once a season has some.";
      - "Create season", "That season was deleted. Choose again.".
    - **Discard dialogs**:
      - wizard: "Discard this season?" with "What you entered hasn't been saved.", "Discard", "Keep editing";
      - edit forms: the existing default.
    - **Season field errors**:
      - "Enter a season name.", "Use 60 characters or fewer.", "Choose a sport.";
      - "Choose a start date.", "Choose an end date.", "Choose the date grades and ages count from.";
      - "The end date can't be before the start date.";
      - "Another season in this organization is called <name>.".
    - **Season page**:
      - "Grades and ages as of <date>", "Divisions", "No divisions yet", "Add a division", "A season can have up to 30 divisions.";
      - "Edit season", "Archive season", with confirm "Archive <name>?", "It leaves the Seasons card and can't be changed until you restore it.", "Archive";
      - "Delete season", with confirm "Delete <name>?", "This can't be undone.", "Delete";
      - "Archived <date>", "Restore season";
      - "This season was deleted.";
      - `season_archived`: "This season is archived. Restore it to make changes.";
      - `season_not_empty`: "Remove its divisions first, or archive the season instead.".
    - **Division form**:
      - titles "Add a division" / "Edit division";
      - labels "Division name", "Who can play" ("By grade" / "By age" from `BASIS_LABELS`), "From", "To", "Weight limit in pounds (optional)", "Save";
      - "Enter a division name.", "Use 40 characters or fewer.";
      - "The “to” grade can't be below the “from” grade." / "The “to” age can't be below the “from” age.";
      - "Enter a whole number from 40 to 300, or leave it empty.";
      - "Another division in this season is called <name>.";
      - "Remove division", with confirm "Remove <division> from <season>?", "Remove";
      - "This division was removed.";
      - `division_limit`: the card's 30-division text.
    - **Conflict**: two separate choices, then joined, with "Here's what's saved now." appended.
      - **who**: the name, or "Another admin" when `changedBy` is null;
      - **when**: "a moment ago" when `now − changedAt ≤ 5 min`, else "at <formatWhen(changedAt)>";
      - joined: "<who> changed this <when>.".
    - **Archived list**: "Archived seasons".
    - **Offline and generic failures**: the existing 001 wording; nothing new.
  - **Fake-API behaviours in `test/fake-api/seasons.ts`**, contract-checked like the other fake areas:
    - **World state**: per-org seasons and divisions, and a settable `today` (default `"2027-08-10"`).
    - **Org page**: `GET org` fills `seasons` (status and order from `@sm/domain`, `archivedCount`).
    - **Reads**: `GET season` (FR-008 division order, `can`), `GET archived`, and `GET copy-sources` (only seasons with divisions, plus `preselectedId` per contracts/api.md).
    - **`POST season`**:
      - `201`; `200` on a replayed id;
      - `name_taken`, case-insensitive with archived included;
      - `410` for a copy source that's gone;
      - copying copies the divisions.
    - **`PATCH season`**: version bump, `edit_conflict` (with `changedBy`/`changedAt`/`current`), `season_archived`, `name_taken`.
    - **Archive, restore, delete**: `season_archived`, `season_not_empty`, `422` when not archived.
    - **Divisions**:
      - `POST division`: `201`/`200` replay, `division_limit` at 30, `name_taken` within the season, `season_archived`;
      - `PATCH division` / `POST remove`: version and `edit_conflict`, `410`.
    - **Error ids**: `410 gone` for an unknown season or division id in a known org; `404` for an unknown org.
    - **Test controls**:
      - `failNext(route, "network" | "mfa_required" | status)`;
      - `commitThenDropResponse(route)` (the create commits, then the client sees a network error; the retry test);
      - `changeAsOtherAdmin(seasonOrDivisionId, { by: {name, isMe:false} | null, at })` (bumps the version for conflict tests; `by: null` for "Another admin");
      - `removeAsOtherAdmin(id)` (410 tests);
      - `requests` (a log, to assert the retried create sent the same `id`).
  - **Org page**: `src/features/admin/OrgPage.tsx` renders the Seasons card after the backup-admin prompt and before `AdminsCard` (SI-1).
  - **Fake API**: `test/fake-api/seasons.ts` (new) has every season endpoint, including replay by id, version conflicts, 410, the 30 limit and `today`. `test/fake-api/admin.ts` `recomputeOrg` fills `seasons`, `test/fake-api/index.ts` registers them, and `test/admin-fixtures.ts` replaces T004's shim with real `seasons` fixtures (pinned).
  - **Green**: un-exclude and pass `stepper.test.tsx`, `date-field.test.tsx` and `seasons-card.test.tsx`. Remove those three lines from T001's exclusions, each as an exact edit.

**Checkpoint**: database, API and shared mobile pieces are done. Each story below is screens plus the story's tests going green.

---

## Phase 3: User Story 1: Set up a season and its divisions (P1) 🎯 MVP

**Goal**: an admin creates a season with Start empty, adds grade and age divisions, and sees it on the org page with its status and division count.

**Independent test**: spec US1, as five checks:
- an org with no seasons, then create Fall 2027 empty;
- add the four HCYFL divisions;
- the org page shows "4 divisions" and a status;
- the season page lists them in grade order;
- the activity has one line per change.

Automated by `seasons.test.ts`, `seasons-idempotency.test.ts`, `season-wizard` (US1 cases), `season-page` (US1 cases) and `division-form` (add cases).

- [x] T050 [P] [US1] [T-MOB-2a] Wizard, steps 1 and 2, with Start empty only (US2 adds Copy in T053). → T040
  - **Route**: `apps/mobile/src/app/(tabs)/admin/[orgId]/seasons/new.tsx`.
  - **Components**:
    - `src/features/seasons/NewSeasonWizard.tsx`: `step` state, `seasonId` from `expo-crypto` `randomUUID` on mount, `usePreventRemove(step === 2)`, "Discard this season?", focus per plan, and retry with the same id;
    - `src/features/seasons/SeasonFields.tsx`: name, sport, three `DateField`s;
    - `src/features/seasons/CopyChoice.tsx`, with only the Start empty option rendered for now.
  - **Landing order**: `SeasonFields.tsx` first; then tell the orchestrator (T056 needs it).
  - Make the US1 cases of `season-wizard.test.tsx` pass.
- [x] T051 [P] [US1] [T-MOB-2b] Season page and Add a division. → T040
  - **Routes**: `apps/mobile/src/app/(tabs)/admin/[orgId]/seasons/[seasonId]/index.tsx`, `…/[seasonId]/divisions/new.tsx`.
  - **Components**:
    - `src/features/seasons/SeasonPage.tsx`: heading focus, meta, status, "Grades and ages as of …", division rows via `divisionSummary`, Add a division, the 30-limit text, 410 → `handleSeasonGone`;
    - `src/features/seasons/DivisionForm.tsx` in create mode: name, basis, From/To `Stepper`s, weight, defaults from `nextDivisionDefaults`, `name_taken` as a field error, `division_limit`, a stable id per form.
  - Make the US1 cases of `season-page.test.tsx` and `division-form.test.tsx` pass.
- [x] T052 [US1] Run `seasons.test.ts` and `seasons-idempotency.test.ts`, plus the US1 cases of `season-wizard`, `season-page` and `division-form`, by explicit path, and confirm each passes. Their exclusion lines stay until T060. → T031, T050, T051

**Checkpoint**: US1 works end to end on the API and in jest (MVP).

---

## Phase 4: User Story 2: Start next season from last season's divisions (P1)

**Goal**: step 2 preselects copying from the most recently started season that has divisions, shows "You'll get", and creates the season and its copies together. The copies are independent of the source. Activity gets one line.

**Independent test**: spec US2, in order:
1. with Fall 2027's four divisions, create Fall 2028 by copy;
2. Fall 2028 has the four;
3. edit 5th to 125 lb;
4. Fall 2027's 5th still says 120 lb.

Automated by `seasons-copy.test.ts`, `season-wizard` (copy cases) and `division-form` (edit cases).

- [x] T053 [P] [US2] [T-MOB-2a] `src/features/seasons/CopyChoice.tsx` in full. → T050
  - `GET …/copy-sources`.
  - Copy is preselected when `items` is non-empty (Q3), with "Choose another season" (archived marked), the "You'll get" preview rows and Start empty.
  - With no sources, only Start empty plus "You can copy divisions once a season has some."
  - `gone` from the source: refetch and "That season was deleted. Choose again."
  - Wire it into `NewSeasonWizard.tsx`. Make the copy cases of `season-wizard.test.tsx` pass.
- [x] T054 [P] [US2] [T-MOB-2b] `DivisionForm.tsx` in edit mode and the route `apps/mobile/src/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId].tsx`. → T051
  - Prefill and focus the name field; `PATCH` with `expectedVersion`; basis switch resets the range; "Discard changes?".
  - Make the edit cases of `division-form.test.tsx` pass.
- [x] T055 [US2] Confirm `seasons-copy.test.ts` passes by explicit path. → T031

**Checkpoint**: US1 and US2 both work independently.

---

## Phase 5: User Story 3: Correct, archive or remove (P2)

**Goal**: an admin can edit a season, remove a division, archive, restore and delete. A stale save is refused, naming who changed it.

**Independent test**: spec US3, in order:
1. edit Fall 2027's end date and a division range;
2. remove a division;
3. archive Fall 2026, which moves to "Archived seasons";
4. restore it;
5. each step wrote one activity entry.

Automated by `seasons-edit.test.ts`, `sc004-season-events.test.ts`, `season-edit`, `season-page` (US3 cases), `division-form` (remove/conflict cases) and `archived-seasons`.

- [x] T056 [US3] [T-MOB-2b] Edit season, the conflict banner and the season page's archive controls. → T054, and T050's `SeasonFields.tsx`
  - **Edit season**: route `apps/mobile/src/app/(tabs)/admin/[orgId]/seasons/[seasonId]/edit.tsx` using `SeasonFields`, `PATCH` with `expectedVersion`, and `season_archived` handling.
  - **Conflict banner**: `src/features/seasons/ConflictBanner.tsx` uses `wording.ts`'s conflict function. Two separate choices:
    - **when**: "a moment ago" when `now − changedAt ≤ 5 minutes`, else "at <formatWhen(changedAt)>";
    - **who**: the name, or "Another admin" when `changedBy` is null.
    - So it reads "<who> changed this <when>. Here's what's saved now."
    - It loads `conflict.current` into the form and calls `setQueryData`.
  - **Season page**: `SeasonPage.tsx` gets Archive (with confirm), Delete (only when `can.delete`, with confirm), and the archived banner + Restore (read-only, SI-11).
  - Make `season-edit.test.tsx` and the US3 cases of `season-page.test.tsx` pass.
- [x] T057 [US3] [T-MOB-2b] Remove division, conflict and gone handling in the division form, and the archived list. → T056
  - **Division form**: `DivisionForm.tsx` gets Remove division with confirm "Remove 5th from Fall 2027?", `ConflictBanner`, and 410 → "This division was removed." then back.
  - **Archived list**: `src/features/seasons/ArchivedSeasons.tsx` + route `apps/mobile/src/app/(tabs)/admin/[orgId]/seasons/archived.tsx` (title focus, rows open the read-only season page).
  - Make the remaining cases of `division-form.test.tsx` and `archived-seasons.test.tsx` pass.
- [x] T058 [US3] Confirm `seasons-edit.test.ts` and `sc004-season-events.test.ts` pass by explicit path. → T031

**Checkpoint**: all three stories work; every jest and integration test passes by explicit path.

---

## Phase 6: Polish, e2e (written only), verify, review, docs

- [x] T060 [T-VERIFY] Remove every TEMPORARY (stage 4 → 6) exclusion with exact edits (not a regex). The edits are in `apps/api/vitest.config.ts`, `apps/api/tsconfig.json`, `apps/mobile/jest.config.js` and `apps/mobile/tsconfig.json`. Also confirm `specs/004-seasons-divisions/pending-tests/pgtap/` is empty and delete it, and `git grep "TEMPORARY (T004"` finds nothing. Run `scripts/verify --quick`. → T022, T052, T055, T057, T058
- [ ] T070 [P] [T-E2E-1] **Waits for PR #4 (003) to merge.** Nothing else waits for it: T071–T082 go ahead without it. Once 003 merges, ask the user to commit the 004 work, then `git merge main` into the branch (not a rebase: a rebase needs a clean tree and, once pushed, a force-push, which the guard blocks), and write the flows on 003's conventions. → T004 (test ids in plan Appendix A), 003 merged
  - **003's conventions**: `_lib/start-signed-in.yaml` with `# RUNNER: session link for $EMAIL -> SESSION_LINK`; `e2e/runner/plans-004.ts` exporting `PLANS_004`, imported by `e2e/runner/plans.ts`; `tags: [admin, seasons]`.
  - **Write the 11 flows** in plan §Maestro e2e: `e2e/flows/admin-seasons-us1-01-create-empty.yaml` … `admin-seasons-edge-limit.yaml`, plus `e2e/flows/a11y-03-seasons-tour.yaml`.
  - **Write the subflows** `e2e/flows/_lib/{new-season,add-division,pick-date}.yaml`. `pick-date` taps calendar days by accessibility label: UNVERIFIED (plan R6).
  - **Plans**: one entry per flow in `plans-004.ts` (pinned: `planFor` throws on a missing flow).
  - **Harness**: `e2e/runner/harness.ts` gets `createSeason`, `addDivision`, `updateSeasonAs` and `orgToday`.
  - **Runner**: `e2e/runner/run.ts` `SE_SMOKE` + `admin-seasons-us2-01-copy` (`MAIN` already matches `admin-`).
  - **Test ids**: `e2e/flows/TESTIDS.md` + plan Appendix A.
  - **Done when** `pnpm --filter @sm/e2e e2e:validate` and `pnpm --filter @sm/e2e typecheck` are green. **Do not run Maestro or a simulator.**
- [x] T071 [T-VERIFY] Run the full check without e2e, with no agent running tests beside it. → T060
  - `VERIFY_E2E=0 scripts/verify` must be green apart from its documented exit 4, "e2e skipped — NOT green".
  - Then run `speckit-converge` and the `tester` audit (no UNCOVERED apart from the e2e-only items, recorded as release blocker 1).
- [ ] T072 [T-VERIFY] The user-approved merge check (Q1), after `main` (with 003) is merged in. → T070, T081
  - `pnpm --filter @sm/e2e e2e:validate` and `pnpm --filter @sm/e2e typecheck` must be green.
  - `VERIFY_E2E=0 scripts/verify` again (003 changed shared test infrastructure), green apart from exit 4.
  - The PR opens only after this.
- [x] T080 [P] Stage-7 reviews, in parallel. → T071
  - **`security-reviewer`**:
    - RLS, grants and the definer hygiene of migrations 24–29;
    - FR-011/SC-003 coverage;
    - no personal data in audit payloads or logs;
    - client-supplied ids (ADR 0014);
    - **the new dependency's supply chain**: `@react-native-community/datetimepicker` 9.2.1 (version source `node_modules/expo/bundledNativeModules.json`, MIT, registry metadata, no install scripts, provenance, native code compiled in, no network, no config plugin, `allowBuilds` unchanged; research R8).
  - **`principal-engineer`**: layering against 002, the pinned lists, the conflict/gone contract, ADRs 0013/0014, FR-015 future-proofing.
- [x] T081 Apply the review fixes, then run T071's check again. → T080
- [x] T082 [T-DOC] → T081
  - `docs/release-blockers.md`: add plan "Release blockers this slice adds" item 1, verbatim in substance. That covers the unrun 004 flows and `a11y-03` (004 runs **first** when simulator runs resume), rebuilding the dev clients (the native picker), timing SC-001/SC-002, and the manual date-picker checks (a)–(e). Fold 004's screens into existing blocker 2 (the screen-reader pass).
  - Write `specs/004-seasons-divisions/verification/e2e-unrun.md`: the flow list and the picker checks, ready for the bulk run.
  - ADRs `docs/adr/0013-org-local-dates.md` and `docs/adr/0014-edit-conflicts-and-idempotent-creates.md` stay **Proposed** until the user approves them at the wrap-up. Note that in the wrap-up message.
  - Record R7 (006 must narrow org-data policies per role) for 006's plan.

---

## Dependencies

- **Phase order**: Setup (T001) → Foundational (T003 → T004 → {T010, T011, T012} → {T020 → T021 → T022}, T030 → T031, T040) → US1 → US2 → US3 → Polish.
- **Within Foundational**:
  - T003 → T004.
  - T004 → T010, T011, T012, T030, T040.
  - T010 → T020 → T021 → T022.
  - T030 + T021 + T011 → T031.
  - T012 → T040.
- **Stories**:
  - US1 needs T031 and T040 (T050 and T051 need only T040; T052 needs T031).
  - US2 needs US1's T050 (wizard) and T051 (division form).
  - US3 needs US2's T054 and US1's `SeasonFields.tsx` (T050).
  - US2 and US3 can be built and tested on their own once US1's screens exist. US1 is the MVP.
- **Tests first is strict**:
  - T020/T021 start only after T010's files exist and fail;
  - T030 after T011;
  - T040/T050/T051 after T012.
- **003**: T070 and T072 (the final merge check) depend on PR #4 merging. T071 and T080–T082 don't, so reviews and fixes proceed while 003 is open.
- **Shared local DB**: T020–T022, T031, T052, T055, T058 and T071 use the stack. The orchestrator runs them one at a time, and no simulator runs at all.

## Parallel execution

| Group | Tasks (run together) | Why it's safe |
|---|---|---|
| P1 | T003 ‖ T001 | different workspaces |
| P2 | T010 ‖ T011 ‖ T012 (tester ×3) | pgTAP pending folder / API test files / mobile test files |
| P3 | T020 ‖ T030 ‖ T040 | migrations / API source / mobile shared files; T020 is the only DB user |
| P4 | T021 → T022 (DB lane, in sequence) ‖ T050 ‖ T051 | DB files / wizard files / season page and division files |
| P5 | T031 (DB user) ‖ T053 ‖ T054 | API fixes / wizard / division form |
| P6 | T056 → T057 (T-MOB-2b, in sequence) ‖ T070 (if 003 has merged) | mobile season files / e2e files |
| P7 | T080: security-reviewer ‖ principal-engineer | read-only reviews |

Example dispatch for P3 (one message, three implementers):
- T020: "migrations 24–28; files only `supabase/migrations/20261202000024–28*` and moving 022 out of pending";
- T030: "files only `apps/api/src/{app.ts,routes/seasons.ts,db/queries/{seasons,admin}.ts,db/errors.ts,middleware/errors.ts}`, `apps/api/test/unit/{db-errors,log-redaction}.test.ts`";
- T040: "files in the T040 row of the owners table".

Each brief says: run `scripts/verify --quick` before reporting; if it's red only outside your boundary, report it instead of editing.

## Implementation strategy

1. **MVP**: Setup + Foundational + US1, which covers creating a season and adding divisions, the org page card, status and the full access gate. Check: US1's independent test on the API and in jest.
2. **US2**: copy. It reuses the wizard and the division form.
3. **US3**: edits, archive/restore/delete, conflicts.
4. **Polish**:
   - e2e written and validated after 003 merges;
   - the approved merge check (`VERIFY_E2E=0` + `e2e:validate`);
   - reviews;
   - release blocker 1, so 004's flows and the picker checks run first when simulator runs resume.

## Phase 7: Convergence

- [x] T083 Return to the org page without pushing a new one after Archive, Delete and "season gone": `router.back()` after Archive/Delete in `apps/mobile/src/features/seasons/SeasonActions.tsx`, and in `handleSeasonGone` (`useSeasonQueries.ts`) dismiss to the Admin stack's org page whether it is the root (`admin/index.tsx`, one org) or `admin/[orgId]` (several), as 002 did with `dismissTo`; add a jest case for the single-org root and note it for e2e `nav-02` per plan "Flow: edit, archive…" (contradicts)
- [x] T084 When `copy-sources` fails, hide `CopyChoice` and disable **Create season**, showing only the `ActionError` with Retry, in `apps/mobile/src/features/seasons/NewSeasonWizard.tsx`; add a wizard jest case with `failNext("copy-sources", 500)` per FR-002 / SI-3 (partial)
- [x] T085 Refresh on focus: `useRefreshOnFocus` in `apps/mobile/src/features/seasons/SeasonPage.tsx` and `ArchivedSeasons.tsx` per plan R9 (partial)
