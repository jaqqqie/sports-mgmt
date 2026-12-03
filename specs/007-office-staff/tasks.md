# Tasks: Office staff (registrar and treasurer)

**Input**: `specs/007-office-staff/` (spec, plan, research, data-model, contracts/api.md, quickstart).

**Tests**: required by the pipeline (stage 4: tests first, by the tester). Test tasks come before implementation in each story and must fail for the right reason before the implementation tasks start.

**Format**: `- [ ] T### [P?] [US?] description (path)`. [P] means a different file with no unfinished dependency.

**Lanes** (plan "Implementation lanes"). Each file has a single owner:

| Lane | Owns |
|---|---|
| DB | `supabase/migrations/20261203000050`–`54*`, `supabase/tests/database/**` |
| Contracts and domain (CD) | `packages/contracts/**`, `packages/domain/**` |
| API | `apps/api/**` |
| Mobile (M) | `apps/mobile/**`, `e2e/flows/*007*`, `e2e/runner/plans-007.ts` |

Migrations are split one per story (52 for US1, 53 for US4, 54 for polish), so lanes never share a file.

---

## Phase 1: Setup

- [x] T001 Exclude the stage-4 acceptance tests from verify while their modules don't exist, each exclusion marked `TEMPORARY (stage 4 → 6)`:
  - the Vitest ignore lists and tsconfig excludes for `apps/api/test/integration/office-staff*.test.ts`;
  - the new domain and contracts test files, if they import names that don't exist yet (their `tsconfig.json` excludes and `package.json` test globs; neither package has a vitest config).

  pgTAP files can't be excluded, so the DB lane lands `072`/`073` together with migrations 50–51 (T004–T005). Paths: `apps/api/vitest.config.ts`, `apps/api/tsconfig.json`, and the domain and contracts vitest configs.

---

## Phase 2: Foundational (blocks every story)

**Purpose**: the role rows, the CHECK, the new enum labels, the contract shapes, and the pinned tests they break.

- [x] T002 [P] DB: migration 50. `alter type app.notice_kind add value 'staff_role_removed'`, and re-create `audit.entry_action_check` as 006's list plus `'staff.role_removed'` (data-model §1). File: `supabase/migrations/20261203000050_50_enums_007.sql`.
- [x] T003 DB: migration 51. Add the `permission_admin_area_needs_mfa` CHECK, and make the two `ops.define_role` calls for registrar and treasurer, verbatim from data-model §2. File: `supabase/migrations/20261203000051_51_office_roles.sql`.
- [x] T004 DB: update the pinned pgTAP counts and the treasurer tests:
  - `024_role_invariants.sql:76`: 2 → 4 roles. At `:122-126`, test the pin by updating the existing `treasurer` row to `needs_mfa = false` (expect `23514`) instead of inserting a fresh key. Add CHECK tests: insert an admin-area permission without MFA, and update `season_setup.read` to `needs_mfa = false`, both `23514`. Bump `plan()`.
  - `038_coach_isolation.sql:84`: `'7/2/8'` → `'7/4/10'`.
  - `061_admin_consent.sql:16`: 33 → 34 notice kinds; fix the message text too.
  - `044_audit_006.sql:188`: the action list adds `staff.role_removed`, if the assertion is exhaustive.
- [x] T005 DB: add `tests.seed_office()` to `supabase/tests/database/00001_helpers.sql` (research R13). It adds registrar Priya (also assistant on Chargers K–2nd Navy) and treasurer Tom (with an active MFA factor) to Chargers, Rams and Mustangs. It never changes `seed_world()`.
- [x] T006 [P] CD: contract shapes, verbatim from contracts/api.md §1:
  - `MeResponse.admin.receivesUpdates`, and the new meaning of `teams.memberOrgCount` (doc comment);
  - `StaffMember.memberships[].secondStep`, `can.removeRole`, `can.resetSecondStep`;
  - `RemovePersonFromStaffRequest`;
  - `AdminInvitePreview.role.description` and `.scope`;
  - `NoticeKind` and the push kind lists gain `staff_role_removed`; the activity action list gains `staff.role_removed`;
  - `RecordConsentRequest`'s wording-version enum gains `push.staff_notices.invite_org.v1` (stage-4 gap 2);
  - `STAFF_PUSH_BODIES` in `push.ts` gains `staff_role_removed: "Your staff role changed. Open the app to see it."` (constant, no names; analyze C1).

  Files: `packages/contracts/src/api/{account,staff,admin,notices}.ts`, `packages/contracts/src/push.ts`.
- [x] T007 [P] CD: update pinned contract tests. `packages/contracts/test/api.test.ts:291` (notice kinds) and `:656` (actions) gain the new names. Add parse tests for the new fields in `packages/contracts/test/staff.test.ts`.
- [x] T008 API: update the treasurer tests in `apps/api/test/integration/role-as-data.test.ts:366-389`. Treasurer now exists: update the row to `needs_mfa = false` and expect a refusal. Check the org-scoped 'viewer' test (`:189-250`) for subject-notice expectations that R3 changes.
- [x] T009 [P] M: the fake API and fixtures learn the new shapes, with registrar and treasurer role definitions, Priya (registrar + coach) and Tom (treasurer). Files: `apps/mobile/test/fake-api/{staff,admin,account}.ts`, `apps/mobile/test/fixtures.ts`, `apps/mobile/test/staff-support.ts`, `e2e/runner/plans-006.ts` (the `memberOrgCount` meaning).

- T045 (migration 54, `ops.rename_league`) moves here and is done by the DB lane right after T003. `037`'s widened role-literal scan is red until it lands (stage-4 gap 5).

**Checkpoint**: the roles exist and every pinned test is green again (`scripts/verify --quick` with the stack up).

---

## Phase 3: User Story 1 - Invite a registrar or treasurer (P1) 🎯 MVP

**Goal**: an admin invites, the person accepts and is confirmed, gets the right notice and alerts prompt, and passes the Admin gate without the admin-updates prompt.

**Independent test**: spec US1 "Independent Test". API steps in quickstart §4 (1–3).

### Tests (tester, stage 4)

- [x] T010 [P] [US1] pgTAP `supabase/tests/database/072_office_access.sql`, part 1. For an org-wide non-admin role:
  - confirm sends the subject `staff_confirmed` (params `roleLabel`, `needsMfa`, no team);
  - reject sends `staff_invite_rejected`;
  - admins still get `admin_acceptance_confirmed` and `_rejected`;
  - an admin-role subject is unchanged (002);
  - purposes: the subject's push goes under `staff_notices`;
  - an existing registrar accepting a registrar invite closes as already held (SM007 or `already_admin` result, as 006).
- [x] T011 [P] [US1] API `apps/api/test/integration/office-staff-invite.test.ts`:
  - invite registrar (share text "to be a registrar on");
  - lookup returns `role.description` and `scope: "org"`;
  - accept, confirm, and the notices with their text keys;
  - `GET /v1/me` → `admin.orgCount 1`, `receivesUpdates false`, `memberOrgCount 1`. An admin gets `receivesUpdates true`; an admin who is also a registrar gets true.
- [x] T012 [P] [US1] Domain and app wording tests: `noticeText` for `staff_confirmed` org-wide, with and without `needsMfa`, and `staff_invite_rejected` org-wide (`apps/mobile/test/...notice-detail.test.tsx` or the noticeText unit test).
- [x] T013 [P] [US1] jest:
  - `admin-accept-invite.test.tsx`: description line, second-step line, and the org-wide alerts prompt wording with version `push.staff_notices.invite_org.v1`;
  - `admin-invite.test.tsx`: title "Invite a registrar" from `roleKey`;
  - `admin-gate.test.tsx` and a `gateState` unit test: `receivesUpdates: false` goes check → open with no prompt; admin and admin+office keep the prompt;
  - `account.test.tsx`: Admin updates toggle only with `receivesUpdates`, Staff notices toggle with `memberOrgCount > 0` for an office-only person;
  - a11y checks on the changed accept screen in both themes at the largest text size (FR-017).

### Implementation

- [x] T014 [US1] DB: migration 52. Re-create from their live bodies:
  - `app.confirm_admin_invite` (migration 49) and `app.reject_admin_acceptance` (migration 47): the subject-notice branch uses `app.role_is_admin(v.role)` instead of scope (data-model §3.3);
  - `app.accept_admin_invite`: no subject notice for a non-admin role (admins still get theirs), as for coaches (stage-4 gap 1);
  - `app.record_consent_for`: allow wording version `push.staff_notices.invite_org.v1` for `staff_notices` (stage-4 gap 2). Take the live text with `pg_get_functiondef` and diff it in the PR description (plan risk R1). File: `supabase/migrations/20261203000052_52_office_notices.sql`.
- [x] T015 [P] [US1] API: `me` query computes `receivesUpdates` and the new `memberOrgCount` (data-model §4); the invite lookup returns `role.description` and `scope`. Files: `apps/api/src/db/queries/me.ts`, and the invite lookup query in `apps/api/src/db/queries/admin.ts`.
- [x] T016 [P] [US1] M: `gateStateFor` takes `GateInput.receivesUpdates: boolean`; `AdminGate` reads it from `me`. Account toggles use `receivesUpdates` and `memberOrgCount`. Give 006's `admin-gate.test.tsx` and `account.test.tsx` admin `me` fixtures `receivesUpdates: true` (stage-4 gap 6). Files: `apps/mobile/src/features/admin/{gateState.ts,AdminGate.tsx}`, `apps/mobile/src/app/(tabs)/account/index.tsx`.
- [x] T017 [US1] M: the accept screen shows `role.description` and the second-step line, and picks the alerts variant by `role.scope`. The "already" outcome reads "You're already a registrar of this organization" from the role label (admin wording unchanged; stage-4 gap 3). The mobile consent type takes the new wording version. Add `INVITE_ORG_ALERTS_PROMPT` and its wording version, and a prompt variant `invite_org`. Files: `apps/mobile/src/app/admin-invite/accept.tsx`, `apps/mobile/src/features/coach/{wording.ts,StaffNotificationsPrompt.tsx}`.
- [x] T018 [P] [US1] M: invite form title for an org-wide non-admin role. File: `apps/mobile/src/app/(tabs)/admin/[orgId]/invite.tsx`.
- [x] T019 [US1] M: `noticeText` renders `staff_confirmed` with no team ("confirmed you as registrar of …" plus the second-step sentence when `needsMfa`). File: `apps/mobile/src/features/notices/noticeText.ts`.
- [x] T020 [P] [US1] M: e2e flow `e2e/flows/admin-staff-007-us1-invite-registrar.yaml`, with its plan in `e2e/runner/plans-007.ts`. Validate with `pnpm --filter @sm/e2e e2e:validate`. **Not run.**

**Checkpoint**: US1 works through the API and jest. The flow is validated.

---

## Phase 4: User Story 2 - A registrar or treasurer sees the club's setup (P1)

**Goal**: read-only season setup after MFA; nothing else readable, nothing writable.

**Independent test**: spec US2; quickstart §4 step 4.

### Tests

- [x] T021 [P] [US2] pgTAP `072_office_access.sql`, part 2 (SC-003). As Priya and as Tom in each of the 3 orgs (2 leagues), before and after a fresh MFA check:
  - seasons, divisions and teams are visible only after the check;
  - no rows from membership-of-others, invites or invite contacts, `mfa_factor` of others, the audit log, activity or children;
  - every 004/005/006 write command refuses (SM001), including `assign_staff`, invites and removals.
- [x] T022 [P] [US2] pgTAP `037_permission_gate.sql`: registrar and treasurer rows in the gate matrix. Widen the role-literal scan from `authz` to `app` and `ops` functions (research R12).
- [x] T023 [P] [US2] API `apps/api/test/integration/office-staff-access.test.ts`: as a registrar, every GET under `/v1/admin/orgs/{org}/seasons…` answers 403 `mfa_required` before the check and 200 after. Staff, people, activity, admins and invites answer 404. Every season/division/team/staff POST and PATCH answers 404. `OrgDetail` has `permissions: ["season_setup.read"]`, `staff: null`, no admins and no activity.
- [x] T024 [P] [US2] jest:
  - `seasons-card.test.tsx`: no **New season** without `season_setup.manage`;
  - `team-page.test.tsx`: no **Edit team** when `can.edit`, `can.archive` and `can.delete` are all false, and no Coaches card when `staff` is null;
  - `season-page.test.tsx`, `division-page.test.tsx` and `admin-org-page.test.tsx` with a registrar fixture: no write controls, no coach rows, Seasons card only;
  - a registrar whose role ends while on the org page (404 on refetch) gets 002's lost-access path (spec Navigation; analyze C3).

### Implementation

- [x] T025 [P] [US2] M: `SeasonsCard` shows **New season** only with `season_setup.manage`; the org page passes it in. Files: `apps/mobile/src/features/seasons/SeasonsCard.tsx`, `apps/mobile/src/features/admin/OrgPage.tsx`.
- [x] T026 [P] [US2] M: `TeamPage` shows **Edit team** only when `team.can.edit || team.can.archive || team.can.delete`. File: `apps/mobile/src/features/staff/TeamPage.tsx`.
- [x] T027 [P] [US2] M: e2e flow `e2e/flows/office-007-us2-readonly.yaml` with its plan. Validate; **not run.**

**Checkpoint**: SC-003 holds in pgTAP and API tests.

---

## Phase 5: User Story 3 - See office staff on the Staff page (P2)

**Goal**: O2. Registrars and Treasurers cards, with the right subtitles.

**Independent test**: spec US3 "Independent Test".

### Tests

- [x] T028 [P] [US3] Domain: `packages/domain/test/staff.test.ts` for `officeRowText` ("Also a coach", "Also a coach · also an admin", "Also an admin", "Treasurer") and for the team-row suffix "· also registrar".
- [x] T029 [P] [US3] jest `staff-page.test.tsx`:
  - card order Registrars, Treasurers, Coaches;
  - Jordan "Invite pending";
  - Priya in both cards with the right subtitles;
  - org-wide cards unchanged when the season changes;
  - Back focus returns to a row in an org-wide card (stack-sim);
  - a11y checks in both themes at the largest text size (FR-017).
- [x] T030 [P] [US3] API `apps/api/test/integration/staff-page.test.ts` (extend): the staff page lists Priya with both memberships and Jordan's invite with role `registrar` regardless of `seasonId`. The org page staff summary still counts coaches only. `limits.used` counts Priya's two memberships and Jordan's invite (FR-006; analyze C6).

### Implementation

- [x] T031 [P] [US3] CD: `officeRowText` and the team-row suffix helper in `packages/domain/src/staff.ts`.
- [x] T032 [US3] M: `RoleSection` uses `officeRowText` for org-wide roles and appends `teamRowSuffix` for team roles. Cards follow 006's rule (every invitable role, empty ones "No registrars yet"; user ruling). File: `apps/mobile/src/features/staff/StaffPage.tsx`.
- [x] T033 [P] [US3] M: e2e flow `e2e/flows/admin-staff-007-us3-office-cards.yaml` with its plan. Validate; **not run.**

---

## Phase 6: User Story 4 - Remove one staff role, or all of them (P2)

**Goal**: role cards on the staff member page, Remove as, Remove from staff over every role, second-step status and reset (Q1).

**Independent test**: spec US4 "Independent Test".

### Tests

- [x] T034 [P] [US4] pgTAP `supabase/tests/database/073_office_removal.sql`:
  - `remove_staff` writes `staff.role_removed` and `staff_role_removed` when another non-admin role remains, and `staff.removed` otherwise;
  - `remove_person_from_staff` ends all non-admin memberships and assignments with one entry (`roles[]`, `teams[]`) and one `staff_removed` notice;
  - it returns 409 (SM022) on changed membership or assignment sets and 410 (SM023) on none;
  - it never touches an admin membership, and the last-admin rule is unaffected;
  - a repeat gives SM023 with no second entry;
  - it is refused without `staff.manage` or a fresh MFA check.
- [x] T035 [P] [US4] API `apps/api/test/integration/office-staff-remove.test.ts`:
  - both routes, with 204/409 (`error.conflict` with `changedBy`/`changedAt`)/410;
  - `StaffMember.memberships[].secondStep`: null for coach; set_up or not_set_up for registrar/treasurer; null for a caller without `admin_mfa.manage`;
  - `can.removeRole` and `can.resetSecondStep`;
  - reset-mfa on Tom's treasurer membership (204, factor removed);
  - **race:** concurrent Remove as on Priya's two roles leaves exactly one `staff.role_removed` and one `staff.removed`, with no deadlock (`apps/api/test/integration/staff-race.test.ts` pattern).
- [x] T036 [P] [US4] Domain: `packages/domain/test/orgActivity.test.ts`:
  - `staff.role_removed`, org-wide and team role;
  - `staff.removed` with `roles[]`: one role equals the 006 line; two gives "(was registrar, and coach of K–2nd Navy)"; three gives "A, B, and C";
  - 006's single-`role` entries are unchanged.
- [x] T037 [P] [US4] jest `staff-member.test.tsx` (and `staff-stack.test.tsx` for navigation):
  - role cards in order, with the description and second-step line;
  - Remove as per card only with `can.removeRole`;
  - confirm texts (contracts §3);
  - after Remove as: stays on the page, announces, focuses the first remaining card heading;
  - Remove from staff calls the new endpoint with both id lists and `dismissTo`s the Staff page from both openers;
  - 409 reopens with what is current;
  - 410 messages and destinations;
  - reset second step: 002's dialog, only with `can.resetSecondStep`;
  - a11y checks (`apps/mobile/test/a11y.ts`) on the page in light and dark themes at the largest text size (FR-017; analyze C4).

### Implementation

- [x] T038 [US4] DB: migration 53. Re-create `app.remove_staff` (lock all the person's non-admin memberships by id first, then pick `staff.role_removed` or `staff.removed`), and add `app.remove_person_from_staff` (data-model §3.1–3.2), granted to `api_service` only. File: `supabase/migrations/20261203000053_53_office_removal.sql`.
- [x] T039 [P] [US4] CD: `orgActivity` handles `staff.role_removed` and `staff.removed` with `roles[]` (data-model §5). Add the list joiner "A, and B" / "A, B, and C". `admin_invite.closed_already_admin` for an org-wide non-admin role reads "… opened a registrar invite and was already a registrar" (stage-4 gap 4). File: `packages/domain/src/orgActivity.ts`.
- [x] T040 [US4] API:
  - new route `POST /v1/admin/orgs/{orgId}/people/{adultId}/remove-from-staff` (`staff.manage`, `RemovePersonFromStaffRequest`; maps SM022 to 409 `edit_conflict` with `error.conflict`, SM023 to 410);
  - comment on the 006 route that it is now Remove as (Q3);
  - the person query adds `secondStep` (read in the caller's transaction), `can.removeRole` and `can.resetSecondStep`;
  - activity rows pass `roles[]` through to the domain function (`apps/api/src/db/queries/admin.ts:543`);
  - `STAFF_KINDS` in `apps/api/src/db/queries/notices.ts` gains `staff_role_removed` (analyze C2).

  Files: `apps/api/src/routes/staff.ts`, `apps/api/src/db/queries/staff.ts`, `apps/api/src/db/queries/admin.ts`.
- [x] T041 [US4] M: `staffApi.removeRole` (renamed from 006's `removeFromStaff`), `staffApi.removePersonFromStaff`; wording from contracts §3. Files: `apps/mobile/src/features/staff/{staffApi.ts,wording.ts}`.
- [x] T042 [US4] M: `StaffMemberPage`:
  - one card per non-admin membership;
  - Remove as with its confirm and outcomes;
  - Remove from staff over every membership;
  - the second-step line;
  - reset, reusing 002's reset dialog from `features/admin`;
  - focus per the spec's contract.

  File: `apps/mobile/src/features/staff/StaffMemberPage.tsx`.
- [x] T043 [US4] M: `noticeText` renders `staff_role_removed` ("removed you as registrar of …"). File: `apps/mobile/src/features/notices/noticeText.ts` (after T019).
- [x] T044 [P] [US4] M: e2e flow `e2e/flows/admin-staff-007-us4-remove-as.yaml` with its plan. Re-validate 006's `admin-staff-us2-03-remove-from-staff.yaml` against the new endpoint. **Not run.**

---

## Phase 7: Polish and cross-cutting

- [x] T045 [P] DB: migration 54. Re-create `ops.rename_league` with `app.role_is_admin(m.role)` (research R12), and add a pgTAP assertion that league-rename recipients are unchanged (`061`'s league_renamed case still passes). File: `supabase/migrations/20261203000054_54_rename_league_roles.sql`.
- [x] T046 [P] Run `scripts/checks/no-role-literals.sh` and jest `apps/mobile/test/no-role-keys.test.ts`. Neither may need an exception for registrar or treasurer outside migration 51 and tests.
- [x] T047 Remove the stage-4 exclusions from T001 (exact edits), then run `VERIFY_E2E=0 scripts/verify`. Record the time against 006's 543 s (plan: no new world).
- [x] T048 Wrap-up docs:
  - add the four unrun 007 flows to release blocker 18's list in `docs/release-blockers.md`;
  - add the screen-reader pass for the changed screens (SC-006), and the unmeasured SC-001/SC-002 timings, as a blocker entry (analyze C5);
  - note in `docs/adr/0015-…` that the amendment is Accepted once merged.

---

## Names and shapes fixed by the stage-4 tests

- **Domain (T031):**
  - `officeRowText(person: {memberships: {roleKey}[]}, role: RoleWords, roles: RoleWords[]): string`. Several other roles read "Also a treasurer and a coach", in the roles' order.
  - `teamRowSuffix(person, roles): string` returns `""` or `" · also registrar"`.
  - `RoleWords` gains `scope?: "org" | "team"`.
- **Domain (T039):** activity input `item.staff.roles: {key, label, scope}[]` and `item.staff.teams: {name, roleKey?}[]`.
- **Mobile (T016):** `GateInput.receivesUpdates: boolean`.
- **Mobile test IDs (T042):**
  - `staff-member-role-card`, `staff-member-role-heading`, `staff-member-role-description`, `staff-member-second-step`;
  - `staff-member-remove-as` and `staff-member-remove-as-dialog` / `-confirm` / `-cancel`;
  - `staff-member-reset` and `staff-member-reset-dialog` / `-confirm` / `-cancel`;
  - 006's IDs kept.
- **Fake API (T009):** follow the header of `apps/mobile/test/office-support.ts` exactly. Season, division and team `can.*` follow `season_setup.manage`, and `Team.staff` is null without `staff.read` (today `present()` hard-codes true).
- **Tests live in new files** (`office-*.test.ts(x)`, `orgActivity007.test.ts`, `office.test.ts`, API `office-staff-*.test.ts`, helper `_office.ts`), so 006's tests compile throughout.
- **Navigation:** Remove from staff opened from a team page goes back as 006 does. This supersedes the plan's "dismissTo the Staff page from both openers".
- **Reset second step:** the page stays and refetches.

## Dependencies

- **Phase 2 before every story.** Within it: T002 → T003 → T004/T005 (DB), T006 → T007 (CD), T008 after T003 and T006, and T009 after T006.
- **US1** (T014–T019) needs T002, T003 and T006. **US2** needs only Phase 2. **US3** needs T006 and T009. **US4** needs T002, T003 and T006. T043 follows T019 (same file).
- The stories are otherwise independent and can run in parallel lanes: DB (T014, T038, T045 in that order, since migration numbers are sequential), CD, API and M.
- Polish comes last.

## Parallel examples

- **Phase 2:** T002 (DB) ∥ T006 (CD) ∥ T009 (M, after T006 lands in contracts).
- **Stage 4:** the tester writes T010–T013, T021–T024, T028–T030 and T034–T037 together.
- **Stage 5, after Phase 2:**
  - DB lane: T014 → T038 → T045;
  - CD lane: T031 ∥ T039;
  - API lane: T015 → T040;
  - M lane: T016, T018, T025, T026 in parallel, then T017, T019, T032, T041 → T042 → T043.

## Implementation strategy

- **MVP = Phase 2 + US1 + US2:** office staff can be invited, confirmed and see season setup safely.
- **Then US3 and US4** (P2) in the same PR. The slice is one PR, as 006a was.
- **Simulator runs stay paused.** Flows are validated only, and release blocker 18 lists them.

---

## Phase 8: Converge (appended 2026-12-03, stage 6)

- [x] T049 [US4] Remove as shows "Removed Priya Natarajan as registrar." on the staff member page as visible status text (live region), not only a screen-reader announcement; jest asserts the visible text (spec US4-3, plan Flows). (apps/mobile/src/features/staff/StaffMemberPage.tsx, apps/mobile/test/screens/office-staff-member.test.tsx)
- [x] T050 ADR 0015 header: "Amended by specs/007-office-staff (see Amendment)"; status becomes Accepted when the PR merges, as 0010/0011. (docs/adr/0015-roles-and-permissions-as-data.md)
- [x] T051 Record what was built beyond contracts §1 and data-model §1: lookup `already_admin.role?`, `NoticeParams.needsMfa` and nullable `roleLabel`, activity `staff.roles[]`/`teams[].roleKey`, envelope `conflict.current` optional, and migration 52's extra re-created functions (`accept_admin_invite`, `record_consent_for`, `notify_admin`, `lookup_admin_invite` with `role_is_admin`). (specs/007-office-staff/contracts/api.md, data-model.md)
- [x] T052 [US1] Contracts §3 accept-screen row says "Dana invited you to join …" (first name, as 002/006 and the lookup carry). (specs/007-office-staff/contracts/api.md)
- [x] T053 [US1] Contracts §3: the org-wide accept role line is plain text "Registrar: <description>" (decision: no bold; one Text reads cleanly to screen readers). (specs/007-office-staff/contracts/api.md)
- [x] T054 pgTAP: with `tests.seed_office()`, `ops.rename_league` notifies admins and not registrars or treasurers. (supabase/tests/database/072_office_access.sql)
- [x] T055 Record the full-check time against 006's 543 s, with the per-step split and the 007-added suite times. (specs/007-office-staff/verification/timings.md)
- [x] T056 Record the diff of migrations 52–53's re-created bodies against their previous live definitions. (specs/007-office-staff/verification/migration-52-53-diff.md)

## Phase 9: Review fixes (2026-12-03, stage 7)

- [x] T057 [US4] DB: `remove_staff` and `remove_person_from_staff` compare only non-archived assignments (team and season not archived) with the expected ids; frozen assignments still end in the same change (`left_staff`). pgTAP and API tests with an assignment in an archived season. (supabase/migrations/…053…, 073, apps/api office-staff-remove)
- [x] T058 [US1] DB: `app.invite_notice_params` carries `roleLabel` and `isAdminRole` for every non-admin role, org-wide included, so other admins read "the registrar invite". pgTAP and noticeText tests. (migration 52)
- [x] T059 DB + API + app: cross-org MFA masking (spec "After review"). (migration 55, apps/api activity, contracts, noticeText)
- [x] T060 [US4] API: the 409 `changedBy`/`changedAt` comes from the newest staff-change audit entry about the person in the org (`staff.*`, `admin_invite.confirmed` with that subject), never MFA or invite events. App: `client.ts` keeps `{changedBy, changedAt}` without `current`, and both removal dialogs show 004's conflict line. (apps/api/src/db/queries/staff.ts, apps/mobile/src/api/client.ts, StaffMemberPage.tsx)
- [x] T061 DB + app: `staff_confirmed` for an org-wide role carries `scope: "org"`; `noticeText` branches on it instead of the presence of `needsMfa`. (migration 52, contracts NoticeParams, noticeText.ts)
- [x] T062 Tests from the tester audit: G1 API lifecycle on a registrar invite (revoke, reshare, decline, expiry, one audit entry each); G2 jest step 1 with the four real roles; G3 stack-sim tab tap with a removal dialog open; G5 pgTAP `024` registrar `needs_mfa = false` → SM031.
