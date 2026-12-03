# Implementation Plan: Office staff (registrar and treasurer)

**Branch**: `007-office-staff` (from `main` at aa47dda) | **Date**: 2026-12-03 | **Spec**: [spec.md](spec.md) (approved 2026-12-03)

**Status**: Approved 2026-12-03. Q1–Q3 taken as recommended (reset from the staff page; replay answers 410; the 006 path is kept).

**Artifacts**:
- [research.md](research.md): facts F1–F18 read in the code, and decisions R1–R13.
- [data-model.md](data-model.md): migrations 50–54, commands, reads, audit payloads and activity, tests.
- [contracts/api.md](contracts/api.md): changed schemas, the new removal route, wording.
- [quickstart.md](quickstart.md): run and check locally.
- **ADR:** [0015](../../docs/adr/0015-roles-and-permissions-as-data.md) gets an amendment (R2): admin-area permissions need MFA, so the Admin gate may assume MFA; it also records the path for a non-MFA registrar.

## Summary

006 already handles an org-wide staff role for most of the path (F1–F3, F12, F16). This slice:
- **Adds two role rows:** Registrar and Treasurer. They are org-wide, need MFA, and hold only `season_setup.read`.
- **Adds one database rule:** an admin-area permission must need MFA.
- **Closes the gaps an org-wide non-admin role exposes:**
  - subject notices on confirm and reject use admin wording and the admin consent (F3, F4);
  - the Admin gate's admin-updates prompt and Account's toggles key on the wrong facts (F7, F8);
  - the alerts prompt after Accept talks about teams (F9);
  - two write controls show without `season_setup.manage` (F10, F11);
  - the Staff page subtitle reads "no team this season" for a registrar (F2).
- **Removal:**
  - **Remove as <role>** reuses 006's `remove_staff`, which now records "removed … as registrar" when the person keeps another staff role.
  - A new **Remove from staff** command ends every staff role in one change.
  - The staff member page gets one card per role, with second-step status.
- **Tidy-up:** `ops.rename_league`, the last live function naming a role key, is fixed.

## Technical Context

**Language/Version**: unchanged (TypeScript ~6.0.3, Node 22.23.5, SQL/PL/pgSQL on Postgres 17).

**Primary Dependencies**: none new.

**Storage**: Supabase Postgres. No new table or column. The changes:
- 1 enum label (`staff_role_removed`) and 1 audit action (`staff.role_removed`);
- 1 CHECK (`permission_admin_area_needs_mfa`) and 2 role rows;
- functions: 1 new command (`remove_person_from_staff`), 4 re-created (`remove_staff`, `confirm_admin_invite`, `reject_admin_acceptance`, `ops.rename_league`);
- migrations 50–54.

**Testing**: as 006:
- pgTAP: `024`, `037` and `039` changed, plus new `072` and `073`;
- Vitest: domain unit tests, and API integration against the local stack;
- jest-expo with the fake API;
- Maestro flows written and validated statically, **not run** (simulator paused since 2026-12-01).

**Target Platform / Project Type**: unchanged (iOS 16.4+ and Android 7+ app, API, database; monorepo).

**Performance Goals**: no new policy and no new per-row function in policies. `remove_person_from_staff` touches at most 20 memberships and 200 assignments. No measurement needed. 006's RLS probe still applies; its policies don't change.

**Constraints**:
- no role key in policies, the API or the app (006 FR-003, `scripts/checks/no-role-literals.sh`, pgTAP scan);
- no simulator or Maestro runs;
- release blockers 16–20 stay open.

**Scale/Scope**:
- 2 role rows and 3 migrations;
- about 4 SQL functions and 2 API routes touched;
- 6 contract fields;
- about 8 app files changed and no new screen.

## Constitution Check

| Principle | How this plan meets it | Evidence |
|---|---|---|
| I. Tenant isolation | No new table or policy. Office staff reach org data only through `season_setup.read` policies (006) and the gated routes | pgTAP `072` isolation over 3 orgs in 2 leagues, `037` matrix, API `office-staff.test.ts` (SC-003) |
| II. Data minimisation | Nothing new stored. Office staff see no contacts, MFA status, activity or child data. Second-step status is shown only to holders of `admin_mfa.manage`, through the existing RLS | data-model §4, isolation tests |
| IV. Append-only audit | One entry per change: `role.defined` ×2 (operator), `staff.role_removed`, `staff.removed` (multi-role), invite events as 006 | `072`, SC-005 |
| VII. Consent | Office staff notices push under `staff_notices`. The prompt after Accept describes only confirmation and removal, with its own wording version. Admin updates are asked only of admin roles | R3, R7, R8 |
| XI. Accessibility | Changed screens keep the 001 bar. Focus contract per changed view (spec). Screen-reader pass recorded or listed as a release blocker | jest a11y checks, SC-006 |
| Additional constraints: org admins and treasurers use MFA | `role_mfa_named_pin` (006), the new admin-area CHECK, and registrar defined with `needs_mfa` | `024`, quickstart §3 |
| Roles stay abstract (memory note, 006 FR-003) | Keys appear only in migration 51 and tests. The app reads labels, scope, `isAdmin`, `needsMfa` and server flags | `no-role-literals.sh`, pgTAP role-literal scan widened (R12), jest `no-role-keys` |

No violations. Nothing for Complexity Tracking.

## Project Structure

### Documentation (this feature)

```text
specs/007-office-staff/
├── spec.md  plan.md  research.md  data-model.md  quickstart.md
├── contracts/api.md
├── checklists/requirements.md
└── tasks.md            (stage 3)
```

### Source code touched

```text
supabase/migrations/2026120300005{0..4}_*.sql      # 50 enums+audit; 51 CHECK+roles; 52 confirm/reject; 53 removals; 54 rename_league
supabase/tests/database/{024,037,039}_*.sql, 072_office_staff.sql, the 006 world helper
packages/contracts/src/api/{account,staff,admin,notices}.ts, src/push.ts
packages/domain/src/{orgActivity,staff}.ts (+ tests)
apps/api/src/routes/staff.ts, db/queries/{staff,me,admin-invites or admin}.ts (+ integration tests)
apps/mobile/src/features/staff/{StaffPage,StaffMemberPage,staffApi,wording}.tsx|ts
apps/mobile/src/features/admin/{gateState,AdminGate}.ts(x), app/(tabs)/account/index.tsx
apps/mobile/src/app/admin-invite/accept.tsx, features/coach/{StaffNotificationsPrompt,wording}.ts(x)
apps/mobile/src/features/seasons/SeasonsCard.tsx, features/staff/TeamPage.tsx
apps/mobile/src/features/notices/noticeText.ts
e2e/flows/admin-staff-007-*.yaml, office-007-*.yaml (written, validated, not run)
docs/adr/0015-roles-and-permissions-as-data.md (amendment)
```

**Structure Decision**: the existing monorepo layout. No new package or screen.

## Flows (app)

- **Staff page (US3, R11):** no structural change. `RoleSection`'s person subtitle calls `officeRowText` for org-wide roles. Team-role rows append "· also <org-wide labels>".
- **Invite (US1):**
  - step 2 for an org-wide role is 002's form; its title comes from `Invite ${withArticle(lower(label))}`;
  - the accept screen shows `role.description` and the second-step line, and picks the org-wide alerts prompt variant (R8).
- **Admin gate (FR-009, R7):** `gateStateFor` takes `receivesUpdates`. When it is false the flow goes check → open with no prompt state. Account shows Admin updates only when `receivesUpdates` is true, and Staff notices when `memberOrgCount > 0`.
- **Staff member page (US4, R9):**
  - one `Card` per non-admin membership, in role order, with the heading as the role label;
  - an org-wide card shows the description and the `secondStep` line;
  - a team card shows 006's seasons and teams;
  - **Remove as <label>** shows per card when `can.removeRole`;
  - **Remove from staff** stays at the bottom when `can.removeFromStaff`.
- **Remove as:**
  - confirm dialog, then `staffApi.removeRole(membershipId, expectedAssignmentIds)`;
  - **204:** invalidate the person and the staff page, announce "Removed Priya Natarajan as registrar." in the page's live region, and focus the first remaining card's heading;
  - **409:** refetch, and the dialog reopens with what is current;
  - **410:** "Priya Natarajan is no longer a registrar.", then refetch.
- **Remove from staff:**
  - `staffApi.removePersonFromStaff(adultId, { expectedMembershipIds, expectedAssignmentIds })`;
  - **204:** 006's `dismissTo` the Staff page with the notice;
  - **409:** refetch and reopen;
  - **410:** "… is no longer on staff." and `dismissTo` the Staff page.
- **FR-005 (R10):** `SeasonsCard` hides **New season**, and `TeamPage` hides **Edit team**, without the permission or `can.*`.
- **Notices (R3):** `noticeText` renders `staff_confirmed` with no team ("confirmed you as registrar of …"), `staff_role_removed`, and `staff_removed` as before.

Navigation tests (stack-sim, 006 pattern):
- Remove as stays on the page;
- Remove from staff ends where 006's does from each opener (stage-4 tests pin 006's behaviour);
- a 410 on either removal ends where the spec's contract says;
- the gate without the prompt lands on the Admin root;
- Back from the staff member page returns focus to the opening row in an org-wide card.

## Implementation lanes (for stage 5)

| Lane | Files (single owner) | Depends on |
|---|---|---|
| **DB** | migrations 50–54, pgTAP `024`/`037`/`038`/`044`/`061`/`072`/`073`, `tests.seed_office()` | none |
| **Contracts + domain** | `packages/contracts/*`, `packages/domain/*` (+ tests) | none (shapes are in contracts/api.md verbatim) |
| **API** | `apps/api/src/**` (+ integration tests incl. `role-as-data.test.ts`) | DB, contracts |
| **Mobile** | `apps/mobile/src/**` (+ jest), `e2e/flows/*007*` | contracts, domain |
| **Docs** | ADR 0015 amendment, `docs/release-blockers.md` (wrap-up) | none |

DB and Contracts+domain run in parallel first. API and Mobile run in parallel after contracts land. Mobile uses the fake API, so it doesn't wait for the API lane. Tests-first (stage 4) goes to the tester.

## Phone flows (written and validated, not run)

1. `admin-staff-007-us1-invite-registrar`: Invite staff, Registrar, step 2, share sheet, Staff page "Invite pending".
2. `office-007-us2-readonly`: a seeded registrar passes MFA and sees the org page with Seasons only; Fall 2027, a division and a team show no write controls and no coach rows.
3. `admin-staff-007-us3-office-cards`: By role shows Registrars, Treasurers, Coaches, with subtitles.
4. `admin-staff-007-us4-remove-as`: Priya, Remove as registrar, then Remove from staff.
5. `admin-staff-us2-03-remove-from-staff` (006): unchanged text for one role. Re-validated for the new endpoint (no flow change expected).

They join release blocker 18's unrun set at wrap-up.

## Risks

| # | Risk | Likelihood / impact | Mitigation |
|---|---|---|---|
| R1 | Re-creating `confirm_admin_invite` / `reject_admin_acceptance` from their latest bodies (49, 47) drops a later fix | Low / high | Copy from the live definition (`pg_get_functiondef` on the local DB after migration 49), change one condition, diff against it in review. `039` hashes every app function before and after a test role (catches a role-specific path, not drift), so review diffs the bodies |
| R2 | Deadlock between Remove as and Remove from staff on one person | Low / medium | All removal commands lock the person's non-admin memberships by id first (data-model §3.1). A pgTAP or API race test pins it |
| R3 | `memberOrgCount`'s new meaning shifts the D19 fallback (the Teams-tab alerts prompt) | Low / low | The fallback keys on the Teams tab opening (`teams.count`), not `memberOrgCount`. A jest test pins it |
| R4 | Gate change lets an admin skip the admin-updates prompt | Low / medium | `receivesUpdates` is true for any admin role. `gateState` unit tests cover admin, office-only and admin+office |
| R5 | Tests that pin "two roles" or insert `treasurer` fail in lanes that don't own them | Medium / low | Listed in data-model §6, owned by the DB lane (`024`) and the API lane (`role-as-data`). Stage 3 greps for more |
| R6 | A registrar holding `season_setup.read` reaches a season write through a route that checks only read | Low / high | Every write route checks `season_setup.manage` (006 contracts). The `072` and API matrices call every write as a registrar |

## Questions for the gate

- **Q1. Reset a registrar's or treasurer's second sign-in step from their staff page?** The service already allows it (F13), and the app would reuse 002's reset dialog on the role card, behind `can.resetSecondStep`. Without it, a treasurer with a lost phone waits for the operator. **Recommended: yes.** It adds to the approved spec, so it would be recorded in "Changed after approval".
- **Q2. A repeated removal answers 410, not "already done" (R6).** No duplicate entry, and the same screen as success. This refines the spec's edge case. **Recommended: yes**, as 006 does.
- **Q3. 006's `POST …/memberships/{id}/remove-from-staff` keeps its path** although the app now uses it for Remove as. Renaming it would break nothing outside this repo, but it would churn 006's tests. **Recommended: keep the path**, and add a comment and a contract note.

## Complexity Tracking

None.
