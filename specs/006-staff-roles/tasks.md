# Tasks: Staff roles, starting with coaches

**Input**: `specs/006-staff-roles/`:
- spec.md (approved 2026-12-02, with "Changed after approval": FR-025 coach notices, SI-20 wording, board I2 descriptions, merge rule);
- plan.md (approved 2026-12-02: Q1–Q4 answered, D19 the acceptance-screen push ask, SI-1..SI-20 except SI-5);
- research.md, data-model.md, contracts/api.md, quickstart.md.

ADRs: 0015 (new), 0010 (amended), 0008 and 0009 (amendments), 0011, 0014.

**Prerequisites**: the local stack per CLAUDE.md (Docker) for the DB and integration tasks. **No simulator, Maestro or e2e run** (paused since 2026-12-01): flows are written and `e2e:validate`d only (Q1).

**Tests**: required by the constitution.
- **Stage 4 (tests first)**: tasks marked **(tests-first)** are written by `tester` agents from spec, plan, data-model and contracts. They are tagged `[FR-xxx]`/`[USn-m]`/`[SC-00x]` and must fail for the right reason before the matching implementation lands.
- **Lanes that edit existing pinned test files** (plan §"Pinned lists" and "Stage-3 findings" below) make those edits themselves, inside their own task and before their code, so no pinned file goes red early for the other lanes.

## Format: `- [ ] T### [P?] [USn?] [Lane] Description with file paths`

- **[P]**: parallel with other [P] tasks in the same phase (different files, no unfinished dependency).
- **[USn]**: the spec's stories:
  - US1 = invite a coach to a team;
  - US2 = put staff on teams and change their place;
  - US3 = a coach sees their teams (with FR-025 notices);
  - US4 = the Staff page and the gaps;
  - US5 = roles change without rebuilding access.
- **[Lane]**: plan §"Lanes and sequencing": C1, T-DB-1a, T-DB-1b, T-DB-2, T-API-1, T-API-2, T-MOB-1, T-MOB-2a, T-MOB-2b, T-MOB-2c, T-MOB-2d, T-E2E-1, T-VERIFY, T-DOC.

## TEMPORARY (stage 4 → 6) exclusions

T001 adds these, each line marked `// TEMPORARY (stage 4 → 6)` (`-- ` in SQL, `#` in YAML).
- Each implementing lane removes the lines for its own test files as soon as its modules land, and runs the typecheck on them then (004 retro).
- T080 removes whatever is left, with exact edits (no regex).

| Runner | Exclusion |
|---|---|
| API Vitest (`apps/api/vitest.config.ts` `test.exclude`) and `apps/api/tsconfig.json` `exclude` | `test/integration/{staff-invite,staff-assign,staff-position,staff-race,staff-remove,staff-page,staff-events,staff-notices,coach-teams,coach-isolation,role-as-data,me-teams}.test.ts` |
| Mobile jest (`apps/mobile/jest.config.js` `testPathIgnorePatterns`) and `apps/mobile/tsconfig.json` `exclude` | `test/screens/{staff-page,staff-member,staff-invite-step1,staff-invite-step2,team-page,staff-picker,coach-sheet,my-teams,coach-team,tabs-teams,teams-notifications-prompt}.test.tsx`, `test/no-role-keys.test.ts` |
| e2e:validate id check | `e2e/runner/pending-ids-006.txt` lists the Appendix A ids whose screens aren't built yet, and `runner/validate.ts` skips them in a marked TEMPORARY block. T080 deletes the file and the block, and `e2e:validate` must then pass on rendered ids alone. |
| pgTAP | New files go to `specs/006-staff-roles/pending-tests/pgtap/` (nothing runs it). The DB task that makes a file pass moves it into `supabase/tests/database/` with `git mv`. T080 checks the folder is empty and deletes it. |

**Not excluded**: changed existing tests (`team-form`, `archived-teams`, `division-page`, `admin-org-page`, `admin-accept-invite`, `admin-confirm`, `confirm-acceptance`, `admin-invite`, `admin-tabs`, `admin-notices`, `account`, `notice-detail`; API `admin-invites`, `teams`, `teams-edit`, `sc005-admin-gate`, `org-isolation`, `operator-cli`, `push-message`; the pinned pgTAP files). The lane that changes the behaviour edits them in the same task.

## Single owners for shared files

| File(s) | Owner |
|---|---|
| `packages/domain/src/{staff,orgActivity,index}.ts`, `packages/domain/test/{staff,orgActivity}.test.ts` | T002 (C1) |
| `packages/contracts/src/api/{staff,admin,seasons,account,notices,push-registrations,index}.ts`, `src/{errors,push}.ts`, `packages/contracts/test/{api,errors,push,staff}.test.ts` | T003 (C1) |
| TEMPORARY compile shims after T003 (marked `// TEMPORARY (T003 → T030/T040)`): `apps/api/src/db/queries/{admin,seasons,me}.ts` (`staff: null`, `permissions: []`, `teams: {count: 0, memberOrgCount: 0}`, `Team.staff: null`, `can.addStaff: false`), `apps/api/src/push/build-message.ts`, `apps/mobile/test/{admin-fixtures,seasons-support}.ts`, `apps/mobile/test/fake-api/*` | T003, handed to T030 (api) and T040 (mobile) |
| `apps/api/vitest.config.ts`, `apps/api/tsconfig.json`, `apps/mobile/jest.config.js`, `apps/mobile/tsconfig.json` | T001 adds; each lane removes its own lines; T080 removes the rest |
| `specs/006-staff-roles/pending-tests/pgtap/*` | T010 writes; T020/T021/T022 move |
| `supabase/migrations/20261202000036_*` … `_43_*` | T020 (T-DB-1a) |
| `supabase/migrations/20261202000044_*` … `_46_*` | T021 (T-DB-1b) |
| `supabase/tests/database/{00001_helpers,010_catalog_guards,021,030,031,032,033,034,035,036,042,043,053,056,057,059,060,061,062}*.sql` | T022 (T-DB-2), except the gate lines of `032`/`033`/`035` and `tests.make_admin_invite` in `00001`, which T021 edits when migrations 44–45 land (else the suite is red between them) |
| `apps/api/test/integration/{staff-*,coach-*,role-as-data,me-teams}.test.ts`; the additions to `sc005-admin-gate`, `org-isolation`, `_util.ts` | T011 (tests-first), then T031 (fixes only) |
| `apps/api/src/**` (`app.ts`, routes, queries, errors, push), `apps/api/test/unit/{db-errors,log-redaction,push-message}.test.ts`, `apps/api/test/integration/{admin-invites,teams,teams-edit,operator-cli}.test.ts` (output changes) | T030 (T-API-1) |
| `apps/mobile/src/api/{keys,client}.ts`, `src/features/staff/{staffApi,wording,useStaff,useRoles,staffNotice,teamNotice}.ts`, `src/features/coach/{coachApi,wording,useMyTeams,teamsNotice,StaffNotificationsPrompt}.ts(x)`, `src/push/registration.ts`, `src/auth/secure-storage.ts`, `test/{staff-support,admin-fixtures,seasons-support}.ts`, `test/fake-api/*`, `test/no-role-keys.test.ts` | T040 (T-MOB-1) |
| `src/features/admin/{OrgPage,AdminsCard}.tsx`, `src/features/staff/{StaffPage,StaffMemberPage}.tsx`, routes `admin/[orgId]/staff/{index,[adultId]}.tsx`, `test/screens/admin-org-page.test.tsx` | T052 then T057 (T-MOB-2a) |
| `src/features/staff/{InviteStep1,StaffInviteForm}.tsx`, routes `staff/invite/*`, `admin/[orgId]/invite.tsx`, `confirm/[inviteId].tsx`, `app/admin-invite/accept.tsx`, `src/features/admin/{InviteRowActions,adminApi}.ts(x)`, `src/features/notices/noticeText.ts`, `app/(tabs)/activity/[noticeId].tsx` (targets), the changed `admin-*`/`confirm-acceptance`/`notice-detail` jest files | T050 (T-MOB-2b) |
| `src/features/staff/{TeamPage,StaffCard,StaffPicker,CoachSheet,DeleteRefused}.tsx`, `src/features/teams/*`, routes under `…/teams/[teamId]/` (incl. the `git mv`), `test/screens/{team-form,archived-teams,division-page}.test.tsx` | T051 (T-MOB-2c) |
| `app/(tabs)/_layout.tsx`, `app/(tabs)/teams/*`, `src/features/coach/{MyTeams,CoachTeamPage,TeamsGate}.tsx`, `app/(tabs)/account/index.tsx`, `test/screens/{admin-tabs,account}.test.tsx` | T055 (T-MOB-2d) |
| `e2e/**` (flows, `_lib`, `TESTIDS.md`, `runner/{plans,plans-006,harness,run}.ts`) | T070 (T-E2E-1) only |
| `docs/release-blockers.md`, `specs/006-staff-roles/verification/*` | T083 (T-DOC); `verification/rls-cost.md` by T080 |
| `specs/006-staff-roles/{tasks,spec,plan}.md` | orchestrator only |

## Stage-3 findings (grep of the tests; each item is owned by the named task)

**Pinned lists the new names hit** (plan §"Pinned lists", plus what the grep found):

| Hit | Owner |
|---|---|
| `packages/contracts/test/errors.test.ts` l.94 `isSmCode("SM031")` is the "doesn't exist" example; `SM_CODES`/`API_ERROR_CODES` lengths | T003: becomes `SM039`; lengths 38/38 |
| `packages/contracts/test/api.test.ts` l.506 iterates `AdminInviteLookupResponse` states; `ORG_AUDIT_ACTIONS` length; notice kinds; `MeResponse`/`OrgDetail`/`SeasonDetail` fixtures | T003: + `already_on_team`; 38 actions; + 6 kinds; new members |
| `packages/contracts/test/push.test.ts`, `apps/api/test/unit/push-message.test.ts` (`PUSH_BODY`, l.21/29/96 literal body) | T003 (contracts test), T030 (unit test): body is now `z.enum(PUSH_BODIES)`; non-staff kinds keep "You have a new update." |
| `supabase/tests/database/010` l.54 `enum_has_labels('app','membership_role',…)`; l.205–213, l.301 helper lists (`notice_purpose`, `subject_org_ids`, `assert_org_admins`, `require_org_admin*`); `tables_are`, RLS/DML counts, authz list | T022 |
| `010` l.281–299 and `061` l.115 pin `app.dispatch_claim(int)`'s grants and **result** (`pg_get_function_result`) | T022 (result gains `notice_kind`) |
| `057` l.110, `056` l.153 and l.250 call `authz.my_admin_org_ids()`; `030` l.108–116 `authz.is_org_admin*`; `032` `my_co_admin_adult_ids`; `00001` l.1071 comment | T022: rewrite on `authz.my_admin_area_org_ids()` / `holds_permission` / `has_permission`, same expected values |
| `032` ~l.145–156, `033` ~l.120, `035` ~l.104 "each command starts with `require_org_admin_mfa`" | T021: `require_permission(` + the literal per data-model §7.2 |
| `056`, `058`, `032` `admin_org_count` | T022: values unchanged on the seed (meaning: orgs with an MFA role) |
| `apps/api/test/integration/operator-cli.test.ts` l.502 `select authz.is_org_admin(null)` (the operator role can't run authz) | T030: `select authz.has_permission(null, 'staff.read')` |
| `adminOrgCount` in `apps/api/test/integration/{mfa-verify,mfa-enroll,admins}.test.ts`, `apps/mobile/test/{fake-api/mfa.ts, screens/admin-*.test.tsx}` | no change (meaning unchanged for admins); T040's fake MFA keeps it |
| route lists `ROUTES` in `log-redaction`, `sc005-admin-gate`, `org-isolation` | T011 adds the new routes and the coach caller; T030 keeps them green |
| `TABS` (`(tabs)/_layout.tsx`) and `admin-tabs.test.tsx` l.23 `toEqual([...tab names])` | T055 |
| e2e `MAIN` regex, `SE_SMOKE`, `PLANS`, `TESTIDS.md` | T070 |
| `NOTICE_KINDS`, consent purposes (`RecordConsentRequest` discriminator), `noticeSentence` exhaustive switch | T003 (contracts), T050 (`noticeText.ts`) |

**New names in tests**: `grep -rn` for `staff_notices`, `staff_confirmed`, `team_assignment`, `role_permission`, `permission_key`, `require_permission`, `team_has_staff`, `staff_limit`, `position_taken`, `role_retired`, `already_on_team`, `memberOrgCount`, `tab-teams`, `"coach"` over `supabase/tests`, `apps/*/test`, `packages/*/test` and `e2e` found **no** hit. Only `SM031` is used, as a "doesn't exist" example (above).

**Whole-output comparisons on outputs this feature changes**:

| Comparison | Output that changes | Owner |
|---|---|---|
| `apps/api/test/integration/admin-invites.test.ts` l.61 and l.217: lookup `toEqual({state, inviteId, inviter, orgName, leagueName, needsConfirmation})` | lookup gains `role` and `team` | T030 |
| `apps/api/test/integration/teams.test.ts` l.295; `teams-edit.test.ts` l.330, l.520, l.526: `Team.can` `toEqual({edit, archive, delete, restore})` | `can` gains `addStaff` | T030 |
| `admins.test.ts` l.106–107: `OrgDetail.limits`/`can` exact | unchanged (admin pool only), but now filtered to admin roles: keep passing | T030 (check) |
| `apps/mobile/test/screens/admin-tabs.test.tsx` l.23 tab names array | + `teams` after `kids` | T055 |
| `packages/domain/test/orgActivity.test.ts` sentence equality for `admin_invite.*` | must stay identical when `staff` is null | T002 |
| `supabase/tests/database/061` l.115 `pg_get_function_result('app.dispatch_claim(integer)')` | + `notice_kind` | T022 |
| `042`/`043` payload equalities (`copiedFrom - 'divisions'`, team payloads) | `team.deleted.before` gains `endedStaffCount` | T022 (043) |

No snapshot or golden files exist in `apps/*/test` or `packages/*/test` (`__snapshots__` / `toMatchSnapshot`: none).

**005 tests on the moved team path (old test names)**:
- Imports. `apps/mobile/test/screens/team-form.test.tsx` l.22 and `archived-teams.test.tsx` l.18 import `@/app/.../teams/[teamId]`. After the `git mv` that path resolves to the **new team page** (`[teamId]/index.tsx`), silently changing what they test. T051 changes both imports to `…/teams/[teamId]/edit`.
- Renamed or changed expectations (T051):
  - `team-form` "[US2-6] [FR-004] delete › asks 'Delete 5th Navy?' / 'This can't be undone.'; Delete posts the version, **goes back** and posts 'Deleted 5th Navy.'" → "…`dismissTo` the division page…" (SI-14);
  - `team-form` "[Edge] … › Save after the team was deleted: 'This team was removed.' and **back to the division page**" → `dismissTo` the division page (the team page under it is gone too);
  - `team-form` "[US2-4] archive › … goes back (not dismissTo) …" is unchanged: back is now the team page;
  - `archived-teams` "a row opens that team read-only (under this division)" → "a row opens the team page (read-only)";
  - `archived-teams` "a row opens the view, and returning focuses that row" → the team page;
  - `archived-teams` "[US2-5] the read-only team view of an archived team" is reached through `team-page-edit`;
  - `division-page` "[US2-1] [US2-5] [SC-003] rows open their views › a team row opens that team" → the team page (same href string);
  - `division-page` "[SI-8] its active team rows open the read-only team view" → the team page, read-only.
- Seven 005 flows (plan §"005 tests that change"): T070.

---

## Phase 1: Setup

- [x] T001 [Setup] Add the TEMPORARY (stage 4 → 6) exclusions above to `apps/api/vitest.config.ts`, `apps/api/tsconfig.json`, `apps/mobile/jest.config.js` and `apps/mobile/tsconfig.json`. Create `specs/006-staff-roles/pending-tests/pgtap/README.md` ("TEMPORARY (stage 4 → 6): pgTAP files waiting for their migrations; moved by T020/T021/T022"). `scripts/verify --quick` stays green.

## Phase 2: Foundational (blocks every story)

**Purpose**: contracts, the whole database layer, the whole API, the shared mobile pieces, and the stage-4 tests. Migrations, the API router, the fake API and the consent plumbing serve all five stories and have one owner each, so they live here.

**Gate**:
- `scripts/verify --quick` green;
- with the stack up, `pnpm exec supabase test db` green, including the moved 006 files;
- `pnpm --filter @sm/api test:integration` green, including the 006 files by explicit path.

### C1: contracts and domain (first; small)

- [x] T002 [P] [C1] Domain, tests first.
  - `packages/domain/src/staff.ts` (new) + `test/staff.test.ts`: `STAFF_LIMITS {maxPerTeam: 6, maxStaffAndInvites: 100}`, `pickStaffSeason` (FR-015), `withArticle`, `positionPhrase`, `staffRowText`, `personRolesLine`, `personTeamsLine`, `teamsWithout`, `myTeamCaption`, `removeFromStaffMessage` (SI-20), with exactly the plan's Wording rows.
  - `src/orgActivity.ts` + test: `OrgActivityItemInput.staff`; the staff sentences and the role-noun variants of 002's invite sentences per contracts "Org activity". 002 sentences must be unchanged when `staff` is null.
  - Export from `src/index.ts`.
- [x] T003 [C1] Contracts, tests first. → T002.
  - New `packages/contracts/src/api/staff.ts`: every schema in contracts §"Shared shapes", "Staff page…", "Staff routes", "Coach routes".
  - Edits per contracts:
    - `admin.ts`: invite create/response, lookup `role{…isAdmin}`/`team`/`already_on_team`, acceptance, `AdminConfirmRequest`, `OrgDetail.permissions`/`staff`, `OrgSummary.permissions`, `ORG_AUDIT_ACTIONS` (38), `OrgActivityItem.staff`;
    - `seasons.ts`: `Team.staff`, `can.addStaff`, `limits.maxStaffPerTeam`;
    - `account.ts`: `teams{count, memberOrgCount}`;
    - `notices.ts`: 6 staff kinds, params, `NoticeTarget` `my_team`/`my_teams`;
    - `push-registrations.ts`: `staff_notices` member with both wording versions (D19);
    - `push.ts`: `STAFF_PUSH_BODIES`, `PUSH_BODIES`, `pushBodyFor`, `PushMessage.body` enum;
    - `errors.ts`: SM031–SM038, six API codes, `staffCount`.
  - Update `packages/contracts/test/{api,errors,push}.test.ts` per "Stage-3 findings". Add `test/staff.test.ts`, which also pins that `PERMISSION_KEYS` is the 7 keys in data-model order.
  - TEMPORARY compile shims as listed under "Single owners".

### Stage 4: tests first (parallel, after T003)

- [x] T010 [P] (tests-first) pgTAP to `specs/006-staff-roles/pending-tests/pgtap/`: `024_role_invariants.sql`, `025_staff_invariants.sql`, `037_permission_gate.sql`, `038_coach_isolation.sql`, `039_role_as_data.sql`, `044_audit_006.sql`, `069_commands_staff.sql`, `071_staff_notices.sql`, per plan §"pgTAP" and data-model §3–§8, §11.
  - `024`, `025` and `069` build their own org, with names outside the §11 seed.
  - `037`, `038`, `039`, `044` and `071` use the §11 world (`tests.seed_staff()`, personas luis/kendra/ray/cody/rex, lookup `tests.assignment_id(persona, org, team)`).
- [x] T011 [P] (tests-first) API integration: `apps/api/test/integration/{staff-invite,staff-assign,staff-position,staff-race,staff-remove,staff-page,staff-events,staff-notices,coach-teams,coach-isolation,role-as-data,me-teams}.test.ts` per plan §"API" (SC-004 coach caller over every route; SC-005 via an owner connection running `ops.define_role`; SC-007 20-round race; D19 both wording versions accepted).
  - Add the new routes and a coach caller to `ROUTES` in `sc005-admin-gate.test.ts` and `org-isolation.test.ts`.
  - Add `inviteCoach`, `acceptAs`, `assignStaff`, `coachUser` to `_util.ts`.
  - The two existing files' new cases may fail until T030; say so in the report.
- [x] T012 [P] (tests-first) Mobile jest: `apps/mobile/test/screens/{staff-page,staff-member,staff-invite-step1,staff-invite-step2,team-page,staff-picker,coach-sheet,my-teams,coach-team,tabs-teams,teams-notifications-prompt}.test.tsx`, plus `test/no-role-keys.test.ts`.
  - Write them per plan §"Mobile", the spec's navigation and focus contract, and plan Appendix A test ids. Every new screen asserts `expectAccessible()` in light and dark at the largest text size, plus initial focus [FR-023, SC-008].
  - Include a "Team manager" role fixture in `staff-invite-step1` (SC-005: no app change).
  - Fixtures come from local helpers, or the builders T040 will add (`staffPerson()`, `teamStaffEntry()`, `role()`, `myTeams()`).

### T-DB-1a: schema, authz, RLS, invariants (parallel with C1)

- [x] T020 [T-DB-1a] Migrations `supabase/migrations/20261202000036_36_enums_006.sql` … `20261202000043_43_invariants_006.sql`, exactly per data-model §2–§6 and §10 (36–43) [FR-001, FR-002, FR-004, FR-005, FR-007, FR-008, FR-010, FR-011, FR-012]. Covers:
  - the enums, including `consent_purpose 'staff_notices'` and the 6 notice kinds;
  - the audit action check and `notice.team_id`;
  - `permission`/`role`/`role_permission` + `ops.define_role`/`ops.retire_role` + the seed with board I2's descriptions (data-model §3.2);
  - the enum-to-text change with the trigger and view drop and recreate (F8);
  - `team_assignment`;
  - the authz functions + `app.require_permission` + `app.role_is_admin`;
  - every policy in data-model §4;
  - the §6 triggers.

  Move `024`, `025` from pending into `supabase/tests/database/` (`git mv`) once green on `supabase db reset`. 002/004/005 pgTAP must stay green at this point: old functions still exist until migration 46.

### T-DB-1b: commands (after T020)

- [x] T021 [T-DB-1b] Migrations `…_44_commands_permissions.sql`, `…_45_commands_staff.sql`, `…_46_drop_role_checks.sql` per data-model §7, §3.8 and §10. Covers:
  - every existing command re-created with its permission, generated from `pg_get_functiondef` with the gate-line-only diff check (plan risk R3), with the diff summary in the PR;
  - `notice_purpose`, `record_consent_for` (both staff wording versions), `dispatch_claim` drop and create with `notice_kind`;
  - `notify_staff`, the new commands and reads, the re-signed invite functions, `delete_team`;
  - dropping the old functions and `app.membership_role`.

  Update the gate lines of `032`, `033`, `035` and `tests.make_admin_invite`'s call in `00001` (needed for the suite to stay green after 44/45). Move `069` from pending once green.

### T-DB-2: world and pinned tests (after T021)

- [x] T022 [T-DB-2] `00001_helpers.sql`:
  - personas and `tests.seed_staff()` (stage 5 of `seed_world`/`seed_world_or_diag`);
  - lookups;
  - matrix 26 personas × 30 relations, with the hand counts written into data-model §11 **before** editing the tests.

  Edit `010`, `021`, `030`, `031`, `032`, `034`, `036`, `042`, `043`, `053`, `056`, `057`, `059`, `060`, `061` and `062` per plan §"Pinned lists" and "Stage-3 findings" (including `061` l.115 and the `authz.my_admin_org_ids()` calls). Update `plan(N)` here and in plan.md.

  Move `037`, `038`, `039`, `044` and `071` into `supabase/tests/database/`. Full `pnpm exec supabase test db` green on a clean reset.

### T-API-1 (after T003)

- [x] T030 [T-API-1] `apps/api/src`:
  - **New**: `db/queries/{authz,staff,coach}.ts`, `routes/{staff,coach}.ts`, mounted in `app.ts` after `teamsRoutes`.
  - **The gate swap**: `requirePermission` on every route in contracts §"The gate", across `routes/{admin,seasons,teams}.ts`; delete `requireOrgAdminMfa`.
  - **`queries/admin.ts`**: admin-role filters (F4), `requireAdminMembershipInOrg`, `OrgDetail.permissions`/`staff`, invite create (id/replay, roleKey/team/position, share text), lookup/acceptance/confirm body, `staffParts`.
  - **Other queries**: `queries/seasons.ts` (`Team.staff`, `can` with permissions), `queries/teams.ts` (`team_has_staff`), `queries/me.ts` (`teams`), `queries/notices.ts` (admin-area function; `my_team`/`my_teams` targets), `routes/notices` + the consent route (`staff_notices`).
  - **Elsewhere**: `push/{build-message,dispatcher}.ts` (body by `notice_kind`), `db/errors.ts`, `middleware/errors.ts`, `withConflict.ts` (staff target), `kickDispatcher` after staff writes.
  - **Tests**: unit `db-errors`, `log-redaction`, `push-message`; the output-change edits in `admin-invites`, `teams`, `teams-edit` and `operator-cli` ("Stage-3 findings").
  - Remove the T003 API shims and the API exclusions for any integration file that typechecks.

### T-API-2 (after T021 + T030)

- [x] T031 [T-API-2] Run the T011 integration files against the stack. Fix the implementation (not the tests, unless a test contradicts contracts/api.md: report that) until green. Then run the whole integration suite, including the 002/004/005 files, unchanged in expectation. Remove the remaining API exclusions.

### T-MOB-1 (after T003)

- [x] T040 [T-MOB-1] Mobile foundations:
  - `src/api/{keys,client}.ts`;
  - `src/features/staff/{staffApi,wording,useStaff,useRoles,staffNotice,teamNotice}.ts` (wording verbatim from plan's Wording table);
  - `src/features/coach/{coachApi,wording,useMyTeams,teamsNotice}.ts`;
  - the shared staff consent pieces: `src/features/coach/StaffNotificationsPrompt.tsx` (variants `invite`, wording `push.staff_notices.invite.v1`, and `teams`, wording `push.staff_notices.v1`; test ids per Appendix A), `src/push/registration.ts` (`recordStaffNoticesConsent`, `getStaffNoticesConsent`), `src/auth/secure-storage.ts` (`ADULT_KEYS.staffPushPromptAnswered`);
  - the test kit: `test/staff-support.ts` (new builders), `test/fake-api/{staff,seasons,admin,notices,mfa}.ts` (staff, coach, roles, consent endpoints; `Team.staff`; `permissions`; `teams` on `me`), `test/admin-fixtures.ts`, `test/seasons-support.ts`.

  Remove the T003 mobile shims. Un-exclude `no-role-keys.test.ts` and make it pass.

---

## Phase 3: User Story 1: Invite a coach to a team (P1) 🎯 MVP

**Goal**: Invite staff steps 1–2, the share sheet, the acceptance screen (with D19's push ask), and confirm with FR-014's edges. **Independent test**: spec US1.

- [x] T050 [US1] [T-MOB-2b] Invites and notices, → T040.
  - **Screens**: `src/features/staff/{InviteStep1,StaffInviteForm}.tsx`; routes `app/(tabs)/admin/[orgId]/staff/invite/{index,[roleKey]}.tsx`.
  - **002 screens changed**:
    - `admin/[orgId]/invite.tsx` sends `roleKey` and handles a replay by resharing;
    - `confirm/[inviteId].tsx`: will-join sentence, no team, head taken → Confirm as assistant, `already_on_team`/retired → reject only;
    - `app/admin-invite/accept.tsx`: role line, MFA line, `already_on_team`, and D19's `StaffNotificationsPrompt variant="invite"` after Accept on a non-admin role, before the waiting state;
    - `InviteRowActions` team line.
  - **Notices**: `noticeText.ts` (role-aware admin sentences; the six staff sentences and `noticeNote`), and the notice detail's `notice-open-team`/`notice-open-teams` (`app/(tabs)/activity/[noticeId].tsx`).
  - **Tests**: un-exclude and pass `staff-invite-step1`, `staff-invite-step2`. Update `admin-accept-invite` (D19 cases per plan), `admin-confirm`, `confirm-acceptance`, `admin-invite`, `admin-notices`, `notice-detail`.
- [x] T056 [US1] Check (orchestrator, inline): `staff-invite.test.ts`, `staff-events.test.ts` (invite rows), pgTAP `069`/`044`, and the T050 jest files pass. US1-1..8 each map to a passing test (plan §"Acceptance scenario → test location").

## Phase 4: User Story 2: Put staff on teams and change their place (P1)

**Goal**: the team page, picker, coach sheet, staff member page and Remove from staff. **Independent test**: spec US2.

- [x] T051 [P] [US2] [T-MOB-2c] Team page [FR-016, FR-017, FR-022], → T040.
  - **Route move**: `git mv apps/mobile/src/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId].tsx` → `…/teams/[teamId]/edit.tsx`; new `…/teams/[teamId]/{index,add-staff}.tsx`.
  - **New screens**: `src/features/staff/{TeamPage,StaffCard,StaffPicker,CoachSheet,DeleteRefused}.tsx`.
  - **005 screens changed**:
    - `src/features/teams/TeamForm.tsx`: delete → `dismissTo` the division page; `team_has_staff` → OK-only refusal before any request; gone → `dismissTo` the division page;
    - `DivisionPage.tsx`: rows → the team page; focus return;
    - `ArchivedTeams.tsx`: rows → the team page.
  - **Tests**: un-exclude and pass `team-page`, `staff-picker`, `coach-sheet`. Edit `team-form`, `archived-teams`, `division-page` per "Stage-3 findings" (imports and the renamed cases).
- [x] T052 [P] [US2] [T-MOB-2a] Staff member page, → T040: `src/features/staff/StaffMemberPage.tsx`, route `admin/[orgId]/staff/[adultId].tsx`. Covers the roles line, seasons, Remove from staff (SI-20 text, `expectedAssignmentIds`, 409 refresh, `dismissTo` the Staff page with the notice). Un-exclude and pass `staff-member`.
- [x] T053 [US2] Check (orchestrator, inline): `staff-assign`, `staff-position`, `staff-race` (SC-007), `staff-remove`, pgTAP `025`/`069`, and the T051/T052 jest files pass.

## Phase 5: User Story 3: A coach sees their teams (P1), with coach notices (FR-025)

**Goal**: the Teams tab, the coach team page, Step down, the Teams-tab fallback push ask and the Account switch. **Independent test**: spec US3; FR-025.

- [x] T055 [US3] [T-MOB-2d] Teams tab, → T040.
  - **Tab bar**: `app/(tabs)/_layout.tsx` (`TABS` + `teams` after `kids`; `href: null` unless `me.teams.count > 0`; hidden while focused → Kids).
  - **Teams stack**: `app/(tabs)/teams/{_layout,index,[teamId]}.tsx`; `src/features/coach/{MyTeams,CoachTeamPage,TeamsGate}.tsx`. `TeamsGate` shows T040's prompt, variant `teams`, only if this adult wasn't asked on this phone (D19 fallback).
  - **Account**: `app/(tabs)/account/index.tsx` "Team notifications on this phone" while `me.teams.memberOrgCount > 0`.
  - **Tests**: un-exclude and pass `my-teams`, `coach-team`, `tabs-teams`, `teams-notifications-prompt`. Update `admin-tabs` (l.23 tab list) and `account`.
- [x] T058 [US3] Check (orchestrator, inline): `coach-teams`, `coach-isolation` (SC-004), `me-teams`, `staff-notices` (FR-025, Principle VII), pgTAP `038`/`071`, and the T055 jest files pass.

## Phase 6: User Story 4: See the club's staff and the gaps (P2)

- [x] T057 [US4] [T-MOB-2a] Staff page and org page, → T052.
  - `src/features/staff/StaffPage.tsx`, route `admin/[orgId]/staff/index.tsx`.
  - `src/features/admin/{OrgPage,AdminsCard}.tsx`: cards by `permissions`, the `org-staff-row` with `staffRowText`.
  - Un-exclude and pass `staff-page`; update `admin-org-page`.
- [x] T059 [US4] Check (orchestrator, inline): `staff-page.test.ts` (FR-015 season choice; the spec's example world), the T057 jest files and `staff.test.ts` pass.

## Phase 7: User Story 5: Roles can change without rebuilding access (P2)

Server-side and structural, delivered by T020/T021/T030 and pinned by tests.

- [x] T060 [US5] Check (orchestrator, inline): pgTAP `024` (FR-004 trigger + named pin, SI-3) and `039` (SC-005: zero policy or function changes; FR-006 retire rules), `037` (FR-003 catalog: no role key in policies or authz bodies), API `role-as-data.test.ts`, jest `no-role-keys` and the "Team manager" fixture in `staff-invite-step1` pass.

---

## Phase 8: Polish, e2e (written only), verify, docs

- [x] T070 [P] [T-E2E-1] e2e, written and validated only (→ T003, plan Appendix A).
  - **New flows**: the 12 flows in plan §"Maestro e2e" (`admin-staff-*`, `coach-*`, `coach-notices-01` with D19's prompt on acceptance, `a11y-05-staff-tour`).
  - **Sub-flows**: `_lib/{open-team,invite-coach,accept-coach,copy-reshared-link}.yaml`.
  - **Changed 005 flows**: the seven listed in plan §"005 tests that change".
  - **Runner**: `e2e/runner/plans-006.ts` + `plans.ts` import; `run.ts` (`MAIN` gains `coach-`, `SE_SMOKE`); `harness.ts` helpers.
  - **`TESTIDS.md`**: "006 Staff and coaches" section, and the 005 note.

  `pnpm --filter @sm/e2e e2e:validate` green. Do **not** run Maestro or a simulator.
- [x] T080 [T-VERIFY] Remove every remaining TEMPORARY line with exact edits. Check `specs/006-staff-roles/pending-tests/pgtap/` is empty and delete it. `grep -rn "TEMPORARY (stage 4 → 6)\|TEMPORARY (T003" apps packages supabase` must be empty.
  - Then `scripts/verify --quick`, `VERIFY_E2E=0 scripts/verify` (the agreed merge rule, Q1) and `e2e:validate`.
  - Run the RLS cost probe (quickstart §4) on `main` and on the branch into `specs/006-staff-roles/verification/rls-cost.md`. Over 2× → report to the user.
- [x] T081 [T-VERIFY] `speckit-converge`; tester audit (every FR, US scenario and SC maps to a passing test, or is listed as e2e-unrun).
- [x] T082 Review gate: `security-reviewer` + `principal-engineer` in parallel, with focus on migration 44's diff (R3), the coach read functions (R11), push bodies (R11 in plan) and consent; fix round; `VERIFY_E2E=0 scripts/verify` again.
- [x] T083 [T-DOC] `docs/release-blockers.md`: add blocker 18 (plan items a–f), blocker 19 (screen-reader pass of every new screen, SC-008), blocker 20 (`push.staff_notices.v1`, `push.staff_notices.invite.v1` and `STAFF_PUSH_BODIES` approved as product copy). Write `specs/006-staff-roles/verification/e2e-unrun.md` listing every new and changed flow. → T082.

---

## Orchestrator decisions during implementation

Binding for the lanes named.

- **D-I1 (T051, T070):** Edit team now returns to the team page.
  - **Saves:** after a save there, the notices 005 showed on the division page are shown and announced on the team page, in `team-page-notice`: "Moved 5th White to 5th.", "Renamed …", "Archived 5th Gold."
  - **Delete:** still goes to the division page, with 005's notice.
  - **Flows:** T070's 005 flows restore their notice checks against `team-page-notice`.
- **D-I2 (T055):** "You're no longer a coach of 3rd–4th Navy." and "You're no longer on this team." are shown and announced in `my-teams-notice`, on the Teams root.
- **D-I3 (all mobile lanes, T070):** the Wording table and contracts are binding text, as written. Activity lines and role lines say "assistant of" (SI-8), and coach notices say "an assistant on" (contracts "Staff notices"). Flows assert exactly that text.
- **D-I4 (T031):** the binding conflict body is `error.conflict` (`EditConflict`), including for `position_taken`. T031 fixes `_util.ts` `conflictBody` to read it.
- **D-I5 (contracts, API, T055):** coaches don't read role definitions, so `CoachTeamDetail.staff[].role` carries `pluralLabel`. The coach team page groups staff by role and titles each group with that plural ("Coaches"); no literal is used (SC-005). The orchestrator made the contract and API change, and T055 makes the mobile change.
- **D-I6 (T022):** the db lint gate (`--fail-on warning`) flagged the coach read functions as STABLE but VOLATILE. This is fixed in a new migration 47; 36 to 46 are left unchanged.
- **D-I7 (T022, T050 follow-up):** notice params gain `position` ('head' | 'assistant' | null) and `isAdminRole` (true when the role holds `staff.manage`). Notice text reads these, never label text: T050 first compared labels with "head…" and "Admin". The database side is in migration 47; contracts and mobile are changed by the T050 lane.
- **D-I8 (orchestrator):** migration 48 fixes `app.my_coached_teams`. An org now keeps its empty row (`seasons: []`) when none of the coach's assignments are visible, for example because the team was archived, which is what contracts "GET /v1/teams" requires. Before the fix, the row stayed only when the coach had no active assignment at all. `038` is updated to the contract, with one new assertion.

## Dependencies

- T001 → everything else.
- T002 → T003 → {T010, T011, T012, T030, T040, T070}.
- T020 can start with T002 (no dependency on contracts). T020 → T021 → T022. {T021, T030} → T031.
- T040 → {T050, T051, T052, T055}. T052 → T057 (same lane, 2a).
- {T022, T031, T050, T051, T052, T055, T057, T070} → story checks T056/T053/T058/T059/T060 → T080 → T081 → T082 → T083.
- Shared local DB: one lane at a time runs `supabase db reset`, pgTAP or integration tests (T020 → T021 → T022 and T031 in sequence on the stack); others use `scripts/verify --quick`.

## Parallel execution

- **Wave A**: T002 ∥ T020.
- **Wave B** (after T003): T010 ∥ T011 ∥ T012 ∥ T030 ∥ T040 ∥ T070 (T020 → T021 continuing).
- **Wave C**: T022 (after T021) ∥ T031 (after T021+T030) ∥ T050 ∥ T051 ∥ T052 ∥ T055 (after T040), then T057 (after T052).
- **Wave D**: story checks → T080 → T081 ∥ T082 reviewers (read-only, alongside converge and the tester audit) → fixes → T083.

## Implementation strategy

MVP is US1 + US2 + US3 (all P1: invite, assign, the coach's view). The server lanes build every story at once, because migrations, the router and the fake API have single owners. Stories become usable as their mobile lane lands: T050 (US1), T051+T052 (US2), T055 (US3), T057 (US4). US5 is proven by tests only. There is no partial release; nothing is user-visible until the PR merges.

## Task count

27 tasks:
- Setup: 1.
- Foundational: 11 (C1 2, tests-first 3, DB 3, API 2, MOB-1 1).
- US1: 2. US2: 3. US3: 2. US4: 2. US5: 1.
- Polish: 5 (E2E 1, VERIFY 2, review 1, DOC 1).
