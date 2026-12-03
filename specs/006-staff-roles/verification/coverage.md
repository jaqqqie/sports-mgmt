# 006 staff roles: coverage matrix (audit)

Status key: **covered** = a test exists and passed. **e2e-unrun** = only an unrun Maestro flow pins it. **device-only** = needs a device. **UNCOVERED** = no test.

Evidence:
- pgTAP (6502), API integration (609), unit and jest: the `VERIFY_E2E=0 scripts/verify` run. pgTAP and integration were NOT re-run in this audit; existence was confirmed by reading.
- Re-run here: 16 mobile jest suites (staff-page, staff-member, staff-invite-step1/2, team-page, staff-picker, coach-sheet, my-teams, coach-team, tabs-teams, teams-notifications-prompt, invite-row-actions, admin-confirm, admin-accept-invite, admin-org-page, no-role-keys): 518 tests passed.
- e2e flows exist and are written and validated but unrun. They are listed as extra pins only; none is the sole cover for anything below.

Abbreviations. API = `apps/api/test/integration/`. pg = `supabase/tests/database/`. M = `apps/mobile/test/screens/`. Tests carry requirement tags in their titles (`[FR-017]`, `[US2-4]`), so they are greppable.

## Totals

108 items: **99 covered, 0 e2e-unrun, 4 device-only, 5 UNCOVERED.**

## Functional requirements

| ID | Pinning tests | Status |
|---|---|---|
| FR-001 | pg 024_role_invariants, 039_role_as_data; API role-as-data "a new team-scoped role..."; contracts staff.test "a role round-trips" | covered |
| FR-002 | pg 024 (permission list and needs-MFA flags); contracts staff.test "PERMISSION_KEYS are the 7 keys" | covered |
| FR-003 | pg 037, 039 (policy and function body hashes unchanged with a new role); API role-as-data "no RLS policy and no authz function mentions a role key"; M no-role-keys (scanner proved on the real `apps/mobile/src`, with a "scans the app" guard against a wrong path); staff-page "hides Invite staff without staff.manage"; admin-org-page "hides each card without its permission" | covered |
| FR-004 | pg 024, 039; API role-as-data "[FR-004, US5-3] refused when saved", "team-scoped role may not hold an admin-area permission", "org admin and treasurer must always need MFA" | covered |
| FR-005 | pg 044; API role-as-data "an org admin has no route to define roles"; staff-events "[FR-020, FR-005] operator actor, in no org's activity" | covered |
| FR-006 | pg 024, 025, 037, 039, 069; API role-as-data "a retired role...", staff-invite "[FR-006, US5-3] a retired role", staff-assign "a retired role cannot be assigned"; M staff-invite-step1 "a retired role is not offered" | covered |
| FR-007 | pg 038, 037; API coach-isolation, org-isolation "a coach touches no org route", sc005-admin-gate "a coach caller is refused on every route" plus the positive control for the owner | covered |
| FR-008 | pg 037, 032; API role-as-data "'viewer' ... only after its own second step", org-isolation "an admin without a fresh check is 403 mfa_required", me-teams "[R13] a pure coach needs no second step" | covered |
| FR-009 | pg 038; API coach-teams "[US3-3, FR-009]", coach-isolation "what a coach's own team page shows names nothing of other teams..."; M coach-team "a team that is not the caller's answers 404" | covered |
| FR-010 | pg 025, 037, 039; API staff-assign "[SI-19, Marcus]", me-teams "Marcus has both" | covered |
| FR-011 | pg 025, 069; API staff-invite "[FR-011] six in the role on a team", "a pending head invite blocks a second head", staff-race; M staff-invite-step2 "[FR-011] 'Full (6 coaches)'", team-page "at 6 coaches Add is hidden"; domain staff.test "STAFF_LIMITS" | covered |
| FR-012 | pg 025; API staff-invite "[FR-012] 100 staff memberships plus open staff invites; admins limited separately"; staff-invite-step2 "409 staff_limit" | covered |
| FR-013 | pg 025, 044, 069; API staff-invite "[US1-1] GET /v1/roles", "[FR-013] create"; M staff-invite-step1/2 | covered |
| FR-014 | pg 069; API staff-invite "[US1-6, US1-7, FR-014] lookup, accept, confirm", "head slot filled meanwhile: 409 position_taken ... confirms as assistant", "[Edge archived team] adds the coach with no team"; M admin-confirm "[FR-014] head place filled" and "an archived team ... will join with no team" | covered |
| FR-015 | domain staff.test "pickStaffSeason" (3 rules, archived excluded); API staff-page "[FR-015]" (one test per rule, plus no-season and ?seasonId=); M staff-page "[FR-015] season" | covered |
| FR-016 | pg 069; M team-page "[FR-016] what the team page shows" (Coaches card order, placeholder, Edit team), division-page and archived-teams updated to open the team page | covered |
| FR-017 | API staff-assign, staff-position, staff-remove "[US2-6]"; pg 069, 037; M coach-sheet, staff-picker, staff-member. "Access ends at once on signed-in phones" is pinned in staff-remove "access ends at once on every session" and me-teams | covered |
| FR-018 | pg 038, 069; API coach-teams "[US3-4, FR-018] Step down"; M coach-team "Step down" | covered |
| FR-019 | API me-teams "[FR-019]" (6 cases); M tabs-teams "[FR-019] the Teams tab"; pg 038 | covered |
| FR-020 | pg 044 (67 assertions); API staff-events "[SC-006, FR-020, FR-021] one audit entry and one activity line per change" and "[FR-020, FR-005] role definitions" | covered |
| FR-021 | pg 044, 071; API staff-events (the seven lines); M notice and activity text (admin-notices, notice-detail); domain staff.test | covered |
| FR-022 | API staff-position "stale data is refused (409 edit_conflict)", staff-remove "stale list of teams", staff-invite and staff-assign replay tests, staff-race; M coach-sheet, staff-picker, staff-member, staff-invite-step2 "lost response: Retry sends the same id" | covered |
| FR-023 | M `itIsAccessible` (light and dark, phone and small) on every new screen; `itIsAccessibleLargest` on 11 of 13 screens; focus targets asserted in each screen's "[FR-023] focuses ..." test | covered. Gap: admin-accept-invite and admin-confirm (changed screens) have no largest-text variant. |
| FR-024 | API role-as-data (a role that exists only as data works end to end); pg 039; staff-invite-step1 "a role that exists only as data continues the same way". The follow-up slices themselves (league scope, background checks) are out of scope. | covered |
| FR-025 | API staff-notices "[FR-025] each event", "who is NOT told", "[Principle VII, ADR 0009] the staff_notices consent" (5 cases); pg 071; unit push-message "[006 Q2] fixed body list"; M teams-notifications-prompt, admin-accept-invite "[D19]", notice-detail "[FR-025]", account "[FR-025] team notifications switch" | covered |

## Acceptance scenarios

| ID | Pinning tests | Status |
|---|---|---|
| US1-1 | API staff-invite "[US1-1] GET /v1/roles"; M staff-invite-step1 "[US1-1] step 1" (labels, descriptions, Admin continues unchanged) | covered |
| US1-2 | M staff-invite-step2 "[US1-2] what step 2 shows" (name, contact, team by division with current coaches or "No coach", season default, As) | covered |
| US1-3 | M staff-invite-step2 "[US1-3] from a team page the team is preset"; M staff-picker "Invite a new coach goes to step 2 with the team preset"; e2e admin-staff-us1-02 (unrun) | covered |
| US1-4 | API staff-invite "[US1-4, FR-011]"; M staff-invite-step2 "[US1-4] Head coach is not offered where it is held", names the holder and the pending inviter; pg 025, 069 | covered |
| US1-5 | API staff-invite "[US1-5, FR-013, FR-022] create"; M staff-invite-step2 "[US1-5] creating the invite"; team-page "invite pending" | covered |
| US1-6 | API staff-invite "lookup shows the inviter, role, team, position and MFA need"; M admin-accept-invite "[US1-6] a team-role invite" | covered |
| US1-7 | API staff-invite "confirm makes the coach"; staff-events (activity line); pg 069; M admin-confirm "[US1-6] a team-role acceptance". The Teams tab appearing on next load is covered by tabs-teams and me-teams. | covered |
| US1-8 | API staff-invite "[US1-8, 002 lifecycle] revoke, decline, reject"; M invite-row-actions "still a pending-invite sheet"; pg 044 | covered |
| US2-1 | API staff-assign "[US2-1] refusals"; M staff-picker "[US2-1] the picker" (list, admins included, already on this team) | covered |
| US2-2 | API staff-assign "[US2-2] assign an existing coach"; M staff-picker "[US2-2] picking and adding", team-page notice | covered |
| US2-3 | API staff-remove "[US2-3] Remove from this team", staff-position "demoting the head"; M coach-sheet "[US2-3] the sheet"; staff-member "a team row opens that team's page" | covered |
| US2-4 | API staff-position "[US2-4] make Kendra head: a swap in one change"; M coach-sheet "[US2-4]" (the swap question text); pg 044, 069 | covered |
| US2-5 | API staff-remove "[US2-5] the staff member page"; M staff-member "[US2-5] what the page shows" | covered |
| US2-6 | API staff-remove "[US2-6] Remove from staff"; M staff-member "[US2-6]", including the name-not-pronoun dialog text | covered |
| US3-1 | API coach-teams "[US3-1] GET /v1/teams"; M my-teams "[US3-1]", tabs-teams | covered |
| US3-2 | API coach-teams "[US3-2, Marcus]"; M tabs-teams "an admin who also coaches sees all five tabs", my-teams "[US3-2]" | covered |
| US3-3 | API coach-teams "[US3-3, FR-009]"; M coach-team "[US3-3]" (the "(you)" mark, admins by name only, placeholder) | covered |
| US3-4 | API coach-teams "[US3-4, FR-018] Step down"; staff-notices "stepping down sends nothing"; M coach-team "[US3-4] Step down", my-teams "[US3-4] the empty state and the notice" | covered |
| US3-5 | API coach-isolation (every org route, the foreign teams, nothing of invites, contacts or activity in the team page), sc005-admin-gate; pg 038; M coach-team "nothing is editable". Child and family data: pg 038 "guardian-who-coaches" and "[Principle I]". | covered |
| US4-1 | API staff-page "[US4-1, US4-2] the spec's example world" (5 coaches, 3 teams without a coach); domain "staffRowText"; M admin-org-page "[US4-1] the Staff row" | covered |
| US4-2 | API staff-page example world; M staff-page "[US4-2] By role" (7 tests) | covered |
| US4-3 | M staff-page "[US4-3] By team" | covered |
| US4-4 | M staff-page "[US4-4] taps"; API staff-page (pending invite row carries team and position) | covered |
| US5-1 | API role-as-data "[SC-005, US5-1]"; pg 039; M staff-invite-step1 "a role that exists only as data" | covered |
| US5-2 | API role-as-data "[US5-2] changing a role's permissions ... next request" (takes it away, puts it back, operator audited); pg 039 | covered |
| US5-3 (retired role) | API role-as-data "[US5-2, FR-006] a retired role"; staff-invite "[FR-006, US5-3] a retired role" (invite refused, accept refused, revoke works, confirm refused, reject works); pg 039. The tests tag the retired-role rule US5-2 or US5-3, and the MFA rule US5-3. The spec numbers them US5-3 and US5-4. This is a labelling slip, not a gap. | covered |
| US5-4 (MFA rule) | API role-as-data "[FR-004, US5-3]" (3 tests, including org admin and treasurer pinned before treasurer exists); pg 024, 039 | covered |

## Success criteria

| ID | Pinning tests | Status |
|---|---|---|
| SC-001 | e2e admin-staff-us1-01 (the timing is not asserted, and cannot be off-device) | device-only |
| SC-002 | e2e admin-staff-us2-01 (same) | device-only |
| SC-003 | M my-teams "[SC-003] a row opens that team's coach page" (two taps, structurally); e2e coach-us3-01. The timing is device-only. | device-only |
| SC-004 | pg 038, 037; API coach-isolation, org-isolation (3 orgs in 2 leagues), sc005-admin-gate; M staff-page, staff-member, staff-picker, team-page "shows nothing of the other org" | covered |
| SC-005 | pg 039 (hash of every policy and function body unchanged), API role-as-data, M no-role-keys, staff-invite-step1/2, team-page "a card per team-scoped role", invite-row-actions | covered |
| SC-006 | pg 044; API staff-events "[SC-006, FR-020, FR-021]" | covered |
| SC-007 | API staff-race "[SC-007] 20 rounds, two admins, one head slot"; pg 025, 069 | covered |
| SC-008 | The automated checks are covered: see FR-023 (light and dark, largest text on 11 of 13 screens); e2e a11y-05-staff-tour (unrun). The screen-reader pass needs a device; it must be recorded in the verification, and it becomes a release blocker. | device-only |

## Edge cases

| Edge | Pinning tests | Status |
|---|---|---|
| Coach without a team | API staff-remove "a coach with no team"; M staff-page "Coach · no team this season"; me-teams | covered |
| Assignments across seasons | API staff-page "another season's page ... none of this season's assignments" | covered |
| Copying a season copies no coaches | grep of seasons-copy, teams-copy, pg 064 and 068 finds no assertion on assignments | **UNCOVERED**. Needs an API integration test: copy a season whose teams have coaches, then assert the new season's team staff and assignment count are zero. |
| Archived team | API coach-teams "[Edge] an archived team ... leave the list and the page; restoring brings it back"; me-teams "an archived team leaves the count" | covered |
| Archived season | API coach-teams (same test), staff-assign "archived season 409"; M team-page "[SI-14] read-only" | covered |
| Deleting a team with a coach or pending invite | API staff-assign "[Edge] team_has_staff", staff-invite "[Edge] deleting a team with a pending coach invite"; M team-form "[US2-6] [FR-004] delete is refused" (4 tests); e2e admin-staff-edge-delete-refused | covered |
| Team moved to another division: coaches move with it | grep finds no test that moves a team that has staff | **UNCOVERED**. Needs an API integration test: PATCH the team's `divisionId`, then check the team page and Staff page still list the coaches and the coach's `/v1/teams` row. |
| Archived while an invite is pending | API staff-invite "[Edge archived team]"; M admin-confirm "an archived team: ... will join with no team" | covered |
| Two admins race for the head slot | API staff-race, staff-position "stale expectedHeadAssignmentId is 409 edit_conflict" | covered |
| Inviting someone already on staff | API staff-invite "[Edge] an existing coach accepting a second invite" and "[Edge] someone already on the team"; M admin-accept-invite "already on the team" | covered |
| An admin coaches (Marcus) | API staff-remove "[Edge, Marcus]", staff-assign "[SI-19, Marcus]"; M staff-member "an admin who coaches: only the coach membership is removed" | covered |
| Retry after a lost connection | API staff-invite, staff-assign replay tests; M staff-invite-step2, staff-picker "Retry sends the same id" | covered |
| Coach of two orgs | API coach-teams "a coach of two orgs in two leagues"; me-teams; M my-teams "several orgs" | covered |
| Guardian who coaches | pg 038 "the guardian-who-coaches case" (2 assertions: household unchanged, no staff or season access); API me-teams "a guardian role adds nothing". There is no mobile Kids-tab assertion, but the household data rule is what the spec means. | covered |

## Navigation and focus contract

| Row | Pinning tests | Status |
|---|---|---|
| Org page, Staff row | M admin-org-page "[US4-1] the Staff row"; counts refresh on Back is not asserted separately | covered |
| Staff page | M staff-page "focuses the Staff heading", "[nav] back from a person row focuses that row; back from Invite staff focuses Invite staff". **Scroll restore on Back: no test** | **UNCOVERED** (scroll restore only). Needs a jest test that scrolls the Staff page, opens a person, goes Back, and checks the scroll offset. The same gap applies to the Teams root and the team page rows. |
| Staff member page | M staff-member "[FR-023] focuses the person's name heading", "a team row opens that team's page" | covered |
| Invite step 1 | M staff-invite-step1 "focuses the title", "[nav] Cancel closes without asking" | covered |
| Invite step 2, coach | M staff-invite-step2 "focuses the name field", "[nav] Cancel and Back: asks 'Discard this invite?'". **"Back to step 1 keeps what was typed": no test** (step1 only checks the role selection survives) | **UNCOVERED**. Needs a jest test: type a name in step 2, Back to step 1, Next, and assert the fields are retained. |
| Invite step 2, admin | M staff-invite-step1 "Admin continues to 002's admin invite form, unchanged" | covered |
| Team page, admin | M team-page "[nav] notice, focus return and gone" (heading focus, Coaches card focus on Back from the picker, Edit team focus on Back) | covered |
| Add a coach picker | M staff-picker "focuses the title", "Invite a new coach comes first" | covered |
| Coach-on-team sheet | M coach-sheet "is modal and focuses its title", "Close ... focus returns to that coach's row" | covered |
| Edit team (moved) | M team-form "back to the team page", team-page "back from Edit team focuses Edit team"; D-I1 | covered |
| Teams tab root | M my-teams "focuses the 'My teams' heading", "[nav] back from a team focuses the row that opened it" | covered |
| Coach team page | M coach-team "focuses the team name heading"; my-teams row focus on return | covered |
| Invite acceptance | M admin-accept-invite "[US1-6]" | covered |
| After a write: picker or sheet closes with `back()` and announces | M staff-picker "goes back and announces", coach-sheet "closes with a notice", team-page "shows what the picker or sheet posted" | covered |
| After a write: Create invite link, `dismissTo` the opener | M staff-invite-step2 "[US1-5]" and "from a team page it returns to that team page" | covered |
| After a write: Remove from staff, `dismissTo` the Staff page | M staff-member "Remove sends the teams ... then dismissTo the Staff page and announces it" | covered |
| After a write: Step down, `dismissTo` Teams | M coach-team "confirming sends ... then dismissTo Teams", my-teams "[US3-4] notice" | covered |
| After a write: team removed or archived while open | M team-page "a team deleted by someone else", archived-teams "[Edge] a team removed by someone else"; coach-team "[Navigation] removed while the page is open" | covered |
| Control: Teams tab re-tap returns to root, then scrolls to top | tabs-teams covers only "keeps its stack when another tab is chosen"; no test for the re-tap behaviour | **UNCOVERED**. Needs a jest or e2e step that taps the Teams tab twice from a team page. |
| Control: coach's last assignment ends while in the org | M coach-team "[Navigation] last place in the org / another team left"; tabs-teams "while Teams is focused and it disappears, the app lands on Kids"; e2e admin-staff-nav-01-gone (unrun) | covered |
| Control: an unsaved form left this way doesn't ask | M staff-invite-step2 "a tab tap leaves without asking, even with something typed" | covered |

## Tasks decisions

| ID | Pinning tests | Status |
|---|---|---|
| D-I1 | M team-form (back to the team page), team-page "back from Edit team focuses Edit team", archived-teams updated | covered |
| D-I2 | M coach-team "[Navigation] last place in the org / another team left"; my-teams "shows 'You stepped down...' as a polite live region". The flows expect `my-teams-notice`; e2e is unrun, and its location on device is flagged UNVERIFIED in TESTIDS.md. | covered |
| D-I3 | domain staff.test (positionPhrase and others); M teams-notifications-prompt "[FR-025] notice texts", admin-notices "the contracts' phrase rule", notice-detail; API staff-events (activity lines) and staff-notices | covered |
| D-I4 | API staff-position "[FR-022] stale data ... 409 edit_conflict"; staff-invite "head slot filled meanwhile: 409 position_taken"; `conflictBody` in `_util.ts` reads `error.conflict` | covered |
| D-I5 | API coach-teams (the staff `role` carries `pluralLabel: "Coaches"`); contracts staff.test "CoachTeamDetail"; M coach-team "groups the staff by role, titled with each role's plural label" | covered |
| D-I6 | No named test. Enforced by the `db lint --fail-on warning` gate inside `scripts/verify`, which passed. | covered by the verify gate, not by a test |
| D-I7 | pg 071 (params `position` and `isAdminRole`); M admin-notices, notice-detail, teams-notifications-prompt notice texts read the params, not label text | covered |
| D-I8 | pg 038 (the added assertion); API coach-teams `seasons: []` for an org with no visible teams (two cases) | covered |

## Changed after approval

| Row | Pinning tests | Status |
|---|---|---|
| Coach notices, FR-025 and FR-021 | See FR-025 above | covered |
| Remove-from-staff text uses the name | M staff-member "[US2-6] ... SI-20: the name, not a pronoun"; domain "removeFromStaffMessage [SI-20]" | covered |
| Role descriptions use board I2's wording | API staff-invite "[US1-1] lists Admin and Coach with the labels and descriptions of board I2" | covered |
| Merge rule (`VERIFY_E2E=0` plus validated flows) | Process rule: the green full run is the evidence, and `e2e:validate` covers the flows | covered |
| Plan defaults SI-1 to SI-20 | Spot-checked: SI-8, SI-11, SI-14, SI-17, SI-19, SI-20 appear in tagged tests | covered |

## Weak or possibly vacuous tests

- No test was found that cannot fail. The two guards against passing vacuously are present: `no-role-keys` asserts the scan root is not empty, and the SC-005 pg hash comparison runs before and after the new role is created.
- `staff-race` runs 20 rounds with only two admins. It proves "exactly one winner per race" and relies on real concurrency, so a lucky ordering could hide a bug. The DB-level uniqueness in pg 025 and 069 backs it up.
- The `itIsAccessible` checks are static tree checks (names, roles, target size, font scaling). They do not measure contrast; the dark theme is rendered but not contrast-measured. Both are in the e2e a11y flow, which is unrun.
- `admin-accept-invite` and `admin-confirm` run `itIsAccessible` but not `itIsAccessibleLargest`.
- The staff, coach and teams jest tests run on a `fake-api`, so they prove the screen logic only. Real wire behaviour is pinned by the API integration tests.
