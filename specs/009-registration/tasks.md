# Tasks: 009 Registration

**Input**: `specs/009-registration/` (spec, plan, research, data-model, contracts/api.md, quickstart)
**Tests**: required (spec SC-003–SC-005; constitution I, IV, VII). Stage 4 (tester, write mode) writes the tasks marked 🧪 before implementation. Each implementing lane makes them pass and removes its `TEMPORARY (stage 4 → 6)` exclusion as its modules land.

Format: `- [ ] Txxx [P?] [Story?] description (file path)`. [P] = different files, no dependency on an unfinished task.

**Lanes** (single owner per file; plan "Implementation lanes"):
- DB = `supabase/**`.
- Contracts + domain = `packages/contracts/**`, `packages/domain/**` (owns `api/index.ts`, `NOTICE_KINDS`, `PERMISSION_KEYS`, error codes, `links.ts`).
- API = `apps/api/**`, `scripts/checks/no-role-literals.sh`.
- Mobile = `apps/mobile/**` (owns the three `_layout.tsx` files and `app.config.ts`).
- E2E = `e2e/**`.
- Docs = `docs/**`.

Only the orchestrator edits this file.

## Pinned lists and tests the new names hit (stage 3 grep, 2026-12-05)

Grep of the tests for the new names (`season_registration`, `registration_window`, `registrations.read`, `registrations.manage`, `school_grade`, `registration_placed|moved|removed|withdrawn|made`): no hits, so no test uses one as a "doesn't exist" example. ("registration" alone hits only push registrations.) The pins below move.

| Pin | Where | Owner |
|---|---|---|
| `enum_range(null::app.permission_key)` list, "10/10" permission rows, org_admin's permission list, "the other six are admin-area" | `supabase/tests/database/024_role_invariants.sql:85-96` | DB (T006) |
| registrar/treasurer permission list (must stay `season_setup.read` only), "every admin permission needs MFA" | `037_permission_gate.sql:212-216` | DB (T006, check only: 009 gives them nothing) |
| enum labels, tables with RLS, grants, function lists, audit actions, `matrix_tables()` coverage | `010_catalog_guards.sql` | DB (T006) |
| `entry_action_check` audit action list | `044_audit_006.sql:190` | DB (T006) |
| `notice_kind` lists and the notice purpose map | `010`, `060_consent.sql`, `061_admin_consent.sql`, `071_staff_notices.sql`, `072_office_access.sql`, `00001_helpers.sql` | DB (T006) |
| matrix cell count (3640 after 009) | `030_isolation_matrix.sql`; `00001_helpers.sql` `matrix_tables()` | DB (T006) |
| `remove_division`, `delete_season`, `archive_season`, `bump_version`, `app.notify(` callers and error pins | `033_season_gate.sql`, `042_audit_004.sql`, `043_audit_005.sql`, `068_copy_teams.sql`, `025`, `032`, `038`, `039`, `064`, `065`, `072` | DB (T006, re-run; edit only the pins) |
| `PERMISSION_KEYS` count and order (10 → 12) | `packages/contracts/test/leagues.test.ts:46`, `packages/contracts/test/staff.test.ts` | Contracts (T007) |
| `NOTICE_KINDS` / `SeasonDetail` exact objects, push notice kinds | `packages/contracts/test/{api,push,league-optional}.test.ts` | Contracts (T007) |
| whole `SeasonDetail` / `Division` assertions (new `registration`, `registeredCount`) | `apps/api/test/integration/{seasons,seasons-edit,seasons-copy,seasons-idempotency,teams,teams-copy,teams-edit,teams-events,teams-idempotency,teams-division-remove,me-teams,coach-teams,coach-isolation,org-isolation,league-isolation,office-staff-access,office-staff-remove,staff-remove,role-as-data,sc005-admin-gate}.test.ts` | API (T016) |
| org admin's exact `permissions` list in `OrgDetail` / role lists | `apps/api/test/integration/{role-as-data,staff-page,staff-invite,office-staff-remove,office-staff-access}.test.ts`, `_util.ts` | API (T016) |
| notice kinds in push text | `apps/api/test/unit/push-message.test.ts` | API (T016) |
| AASA / Android link paths (`/r` added, `/a` fixed) | `apps/api/test/unit/aasa.test.ts` | API (T016) |
| `SeasonDetail` fixtures parsed by the fake API | `apps/mobile/test/{seasons-support,admin-fixtures,office-support,staff-support}.ts`, `test/fake-api/{seasons,admin,staff}.ts`, and the screen tests that build them (`season-page`, `division-page`, `division-form`, `season-wizard`, `team-page`, `team-form`, `archived-teams`, `coach-sheet`, `staff-*`, `office-readonly`, `scroll-and-repress`) | Mobile (T017) |
| notice kinds in the admin notices screen | `apps/mobile/test/screens/admin-notices.test.tsx` | Mobile (T017, check only) |
| error code count 38 → 45 | `packages/contracts/test/errors.test.ts:13,39` | Contracts (T007) |
| `ORG_AUDIT_ACTIONS` 40 → 48 | `packages/contracts/test/api.test.ts:715`, `league-optional.test.ts:142` | Contracts (T007) |
| `PERMISSION_KEYS` length 10 → 12 | `packages/contracts/test/leagues.test.ts:62` | Contracts (T007) |
| "33 relations" and table counts | `supabase/tests/database/010_catalog_guards.sql` | DB (T006) |
| SM039–SM045 mappings | `apps/api/test/unit/db-errors.test.ts` | API (T016) |
| REAL_SIGN_IN flow count | `e2e/test/validate.test.ts` (covered by `temporary-009.ts` until stage 6) | E2E (T025) |
| no role keys in the app | `apps/mobile/test/no-role-keys.test.ts`, `scripts/checks/no-role-literals.sh` | Mobile / API (check only) |

---

## Phase 1: Setup

- [x] T001 DB: on a fresh `supabase db reset` (migrations through 60), dump `pg_get_functiondef` of the six functions to re-create (`bump_version`, `notify`, `remove_division`, `delete_season`, `archive_season`, `assert_role_definitions`; data-model §3.6) to scratch as the copy source (plan risk R1).

## Phase 2: Foundational (blocks every story)

- [x] T002 [P] Contracts + domain: `packages/contracts/src/api/registrations.ts` (new) and changes to `api/{index,seasons,notices,children,admin,staff}.ts`, `src/errors.ts` (new error codes), `src/links.ts` (`/r#c=` build and parse, `InternalRoute` kind `registration`), all verbatim from contracts/api.md. Lands first, as one commit.
- [x] T003 [P] Contracts + domain: `packages/domain/src/registration.ts` (grade, age on the as-of date, school year, recommend/preselect, `isOutsideRange`, sharing wording `registration.sharing.v1`) plus the activity sentences in `packages/domain/src/{activity,orgActivity}.ts`, exported from `index.ts` (contracts/api.md "@sm/domain", "Wording").
- [x] T004 DB: migration `supabase/migrations/20261205000061_61_enums_009.sql` (data-model §1).
- [x] T005 DB: migration `supabase/migrations/20261205000062_62_registration_schema.sql`:
  - types, permissions and the org admin role grant (one `ops.define_role`), and `assert_role_definitions`;
  - tables `registration_window` and `season_registration`, with triggers, grants, RLS and audit actions (§2).
- [x] T005b DB: migration `supabase/migrations/20261205000063_63_registration_commands.sql`:
  - helpers (§3.1);
  - window, guardian and admin commands (§3.2–3.4);
  - the six reads with exact columns (§3.5);
  - the six re-created functions copied from T001 (§3.6), with the lock order written into each header comment.
- [x] T006 DB: move T010's files from `supabase/tests/pending-009/` into `supabase/tests/database/` as soon as migrations 61–63 exist, then delete the folder:
  - paste `helpers-009.sql` into `00001_helpers.sql` (`matrix_tables` rows, expectations, `tests.seed_registrations()`);
  - apply the patch notes to `010`, `024`, `030`, `032`, `037`, `039`, `064`, `065`, `072`;
  - update every DB pin in the table above.
- [x] T007 Contracts + domain: update the contracts pins above (`PERMISSION_KEYS` 12, `NOTICE_KINDS` +5, `SeasonDetail` exact objects) in `packages/contracts/test/*.test.ts`, and make 🧪 T011 pass.

## Phase 3: Tests first (stage 4, tester, write mode)

- [x] T010 🧪 pgTAP into `supabase/tests/pending-009/`:
  - `079_registration_invariants`, `080_registration_isolation` (SC-004, the persona set in data-model §8), `081_commands_registration`, `082_registration_audit_notices` (SC-005; `organization_id` null on guardian notices; purpose `guardian_notices` for all five kinds), `083_registration_reads` (pinned result types; ended registrations give nothing);
  - `helpers-009.sql`, plus patch notes for the existing files.
  Control writes run inside a rolled-back block.
- [x] T011 🧪 [P] Vitest, contracts and domain:
  - `packages/domain/test/registration.test.ts`: SC-003's four children; Leo in 5th is outside range; the two-fit case preselects nothing; the school-year boundary (Aug 1); a Feb 29 birthday;
  - `packages/domain/test/sharing.test.ts`: the wording is pinned to its version;
  - activity sentence tests;
  - `packages/contracts/test/registrations.test.ts`: schemas, and `/r` links parse and build (a bad code → unknown).
- [x] T012 🧪 [P] API integration, each test tagged with FR/SC ids, excluded from verify `TEMPORARY (stage 4 → 6)`, in `apps/api/test/integration/`:
  - `registrations-window`, `registrations-register`, `registrations-race` (50 parallel pairs → exactly one 201 and one 409 each);
  - `registrations-org`, `registrations-withdraw-remove`, `registrations-isolation`, `registrations-notices`.
- [x] T013 🧪 [P] jest-expo, with `apps/mobile/test/fake-api/registrations.ts`, in `apps/mobile/test/screens/`:
  - screen tests: `registration-card`, `registration-sheet`, `registrations-list`, `registration-view`, `sign-up`, `register-form`, `child-seasons`;
  - `registration-stack.test.tsx`: the six navigation-stack cases in plan "Navigation-stack tests".
- [x] T014 🧪 [P] E2E: the four flows `e2e/flows/reg-009-{us1-open-register,us2-place-move,us3-withdraw-close,nav-01-link-signed-out}.yaml`, `e2e/runner/plans-009.ts`, the `plans.ts` entry, and a temporary test-id allowlist for `e2e:validate` (marked `TEMPORARY (stage 4 → 6)`). Validated statically, not run.

## Phase 4: User Story 1 — open registration and register a child (P1) 🎯 MVP

**Goal**: an admin opens registration and shares the link; a guardian registers a child, choosing any division.
**Independent test**: spec US1, "Independent Test".

- [x] T015 [US1] API: in `apps/api/src/routes/registrations.ts` (new) and `apps/api/src/db/queries/registrations.ts` (new), mounted in `src/app.ts`:
  - window endpoints (open, close, close date) and the `SeasonDetail.registration` / `Division.registeredCount` additions in `routes/seasons.ts` and `queries/seasons.ts`;
  - guardian endpoints (link lookup with its rate limit, register with replay, child registrations, withdraw);
  - `db/errors.ts` mappings; `links/aasa.ts` and `routes/links.ts` for `/r`.
  Remove T012's exclusion for `registrations-window` and `registrations-register` once they pass.
- [x] T016 [US1] API: update the API pins in the table above, then run `registrations-race`.
- [x] T017 [P] [US1] Mobile, org side: the Registration card on the season page (`features/seasons/SeasonPage.tsx`, new `features/registration/{RegistrationCard,RegistrationSheet}.tsx`), the sheet route `admin/[orgId]/seasons/[seasonId]/registration.tsx` declared in `admin/_layout.tsx`, the share sheet, and "N registered" on division rows. Also the mobile pins above.
- [x] T018 [US1] Mobile, guardian side:
  - link capture in `src/app/+native-intent.tsx`, `src/auth/pendingInvite.ts`, `src/onboarding/{captureInvite,next}.ts` (`kind: "registration"`);
  - `kids/sign-up/index.tsx` (link page) and `kids/sign-up/[childId].tsx` (register form with grade, division choice, sharing wording);
  - after Register, `dismissTo` the Kids list and then push the child page with `registered=<id>`;
  - the Seasons card and confirmation banner on `kids/[childId]/index.tsx`;
  - `tabPress: markLeavingViaTab` for `kids` in `(tabs)/_layout.tsx`;
  - `app.config.ts`: Android intent filter for `/r` and the missing `/a` (plan gate Q3).
- [x] T019 [US1] Mobile: the registration notices in `features/notices/noticeText.ts`, and the child and org activity lines in `features/children/ActivityList.tsx` and `features/admin/ActivityCard.tsx`. Remove T013's exclusions for the US1 screens.

## Phase 5: User Story 2 — the org's list; place and move (P1)

**Goal**: admins see registrations by division, with "Needs a division" and "Outside range", and place or move children.
**Independent test**: spec US2, "Independent Test".

- [x] T020 [US2] API: list, one registration and place/move endpoints (409 `edit_conflict` through `routes/withConflict.ts`; 410 `gone`). Remove the `registrations-org` exclusion.
- [x] T021 [P] [US2] Mobile: `admin/[orgId]/seasons/[seasonId]/registrations/index.tsx` and `registrations/[registrationId].tsx`, with `features/registration/{RegistrationsList,RegistrationView}.tsx`:
  - groups in order, 5 rows plus "Show all N";
  - "Outside range" from `@sm/domain`;
  - place/move with the conflict reload;
  - lost access → `goneNotice` and `dismissTo` the org page.
- [x] T022 [US2] API + Mobile: the division removal refusal (`division_has_registrations` with its count) in `apps/api` and `features/teams/RemoveDivision.tsx`; the season delete refusal (`season_has_registrations`, "Archive it instead").

## Phase 6: User Story 3 — withdraw, remove, close (P2)

**Goal**: guardians withdraw before the season starts; admins remove at any time; registration closes by hand, on its close date, at season end, or on archive.
**Independent test**: spec US3, "Independent Test".

- [x] T023 [US3] API: remove endpoint; withdraw refused on or after the start date (`season_started`). Remove the `registrations-withdraw-remove` and `registrations-notices` exclusions.
- [x] T024 [P] [US3] Mobile:
  - the withdraw dialog on the Seasons card (`features/registration/WithdrawDialog.tsx`), with "To withdraw, ask <org>." from the start date;
  - Remove on the registration view (`dismissTo` Registrations with `focusGroup`);
  - the closed and not-open states of the link page.

## Phase 7: Polish and cross-cutting

- [x] T025 E2E: shrink and delete the temporary test-id allowlist as the screens land; `pnpm e2e:validate` passes with all four flows. Flows stay unrun.
- [x] T026 Docs:
  - mark ADR 0016 and the 0009/0015 amendments "Accepted (takes effect when 009 merges)";
  - add release blocker 25 to `docs/release-blockers.md`: the 4 unrun flows; the screen-reader pass of the new views; https links and a `/r` "get the app" page before real families; how long the org may read a past season's families.
- [x] T027 Stage 6 measurements (plan "Measurements"): the list with 600 registrations (median and max of 20 requests); pgTAP suite time before and after `seed_registrations`; the race test. Record them in plan.md.
- [x] T028 Remove every remaining `TEMPORARY (stage 4 → 6)` exclusion with exact edits, then run `VERIFY_E2E=0 scripts/verify`.

## Dependencies

- T002 and T003 (contracts + domain) land first, as one commit. T004 → T005 → T005b → T006 in the DB lane.
- The tests-first tasks T010–T014 run before or alongside T002/T003. Their verify exclusions keep the check green.
- US1 (T015–T019) needs T002/T003 and the DB lane. US2 (T020–T022) and US3 (T023–T024) need US1's routes file and season detail, but are otherwise independent of each other.
- API integration tests need the DB lane's migrations.

## Parallel lanes (stage 5)

- In parallel: the DB lane (T004–T006), the API lane (T015, T016, T020, T022 API part, T023), the Mobile lane (T017–T019, T021, T022 app part, T024), and the E2E lane (T025).
- Shared files have one owner each: `src/app.ts` (API), `admin/_layout.tsx`, `kids/_layout.tsx`, `(tabs)/_layout.tsx` and `app.config.ts` (Mobile), migrations and `00001_helpers.sql` (DB), `api/index.ts` and `NOTICE_KINDS` (Contracts).

## Implementation strategy

MVP = US1 (an org can take sign-ups). US2 makes the list useful to the org and is P1 too, so both ship in 009. US3 is P2 and in the same PR.
