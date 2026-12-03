# 007 office staff: coverage matrix (audit)

Status key: **COVERED** = a test exists and passed. **COVERED-UNRUN** = only a validated but unrun Maestro flow pins it. **DEVICE-ONLY** = needs a device (timing, screen reader). **UNCOVERED** = no test. "(weak)" = covered, but see "Weak or partial" below.

Evidence:
- `VERIFY_E2E=0 scripts/verify` passed on this tree (reported by the caller before this audit). That run covers pgTAP (`072` 88 assertions, `073` 71, and the changed `024`, `037`, `038`, `061`), API integration, domain, contracts and jest.
- Re-run here to confirm the mappings, all green:
  - mobile jest: the 8 `office-*` suites, `no-role-keys`, `staff-invite-step1`, `admin-invite` (11 suites, 337 tests);
  - domain vitest: `office`, `orgActivity007`, `orgActivityOneRole` (31 tests);
  - API integration against the local stack: `office-staff-access`, `office-staff-invite`, `office-staff-remove`, `staff-page` (49 tests, 74 s).
- pgTAP was not re-run here (API tests leave rows behind). Its mapping is from reading the files plus the verify run.
- e2e: four 007 flows plus 006's `admin-staff-us2-03-remove-from-staff` are validated, unrun (`specs/007-office-staff/verification/e2e-unrun.md`, release blocker 21). Where a flow is the only pin it is marked COVERED-UNRUN. None is the sole pin for a requirement below, except where stated.

Abbreviations. API = `apps/api/test/integration/`. pg = `supabase/tests/database/`. M = `apps/mobile/test/screens/`. D = `packages/domain/test/`. C = `packages/contracts/test/`. Tests carry requirement tags in their titles (`[FR-009]`, `[US4-3]`), so they are greppable.

## Totals

51 items: **44 COVERED (4 of them weak or partial), 0 COVERED-UNRUN, 3 DEVICE-ONLY, 4 UNCOVERED** (the three DEVICE-ONLY are SC-001, SC-002 and the screen-reader half of SC-006; the four UNCOVERED are in "Gaps").

## Functional requirements

| ID | Pinning tests | Status |
|---|---|---|
| FR-001 | pg 024 "[FR-001, 007] ... exactly four roles"; pg 037 section F ("hold exactly one permission each: season_setup.read", "neither office role is an admin role", "both roles are org-wide, invitable, need MFA", "the roles' order ... sort_order 10, 12, 14, 20"); API staff-page "[FR-001, US1-1] GET /v1/roles lists Admin, Registrar, Treasurer, Coach ... with label, plural label, description and scope" (exact description text from `_office.ts`); M office-staff-page "[FR-003] a role defined later shows up ... with no app change" | COVERED |
| FR-001 (no access rule, check or screen names a role) | pg 037 "no app or ops function body contains a quoted role key" and "no policy of any schema names one"; M no-role-keys (ROLE_KEYS now include registrar and treasurer; scans real `apps/mobile/src`); `scripts/checks/no-role-literals.sh` (names list includes Registrar, Treasurer; runs in verify); M office-invite-form "a role defined later gets its own title"; office-notice-text "the role's data decides, not its name"; D office "the org-wide test is the role's scope, not its name" | COVERED |
| FR-002 | pg 037 "exactly one permission each"; pg 024 / contracts staff.test "PERMISSION_KEYS are the 7 keys" (006, unchanged and green) | COVERED |
| FR-003 | pg 024 "[007 §2] an admin-area permission must need MFA" and "season_setup.read cannot stop needing MFA" (both 23514); pg 037 "[FR-003] every permission used in the Admin tab (area admin) needs MFA" and "the CHECK permission_admin_area_needs_mfa exists"; API role-as-data "org admin and treasurer must always need MFA ... (007: treasurer exists)"; M office-gate-state "[002] everything before the prompt is unchanged" (gate rule untouched) | COVERED |
| FR-004 | pg 037 F (tom and priya before and after the check: exact reads matrix, "no co-staff membership, no invitee contact and nobody else's second step, over three orgs"); pg 072 part 2 (26 probes: invites, contacts, audit, child data, others' MFA, push, consent, over 3 orgs and 2 leagues); API office-staff-access "[US2-1, US2-2, FR-004] ... season setup and nothing else", "Tom: staff, people, activity, admins and invites are 404; every write is 404, and nothing changed", "a registrar with no other role: the same, including her own membership's removal" | COVERED |
| FR-005 | API office-staff-access (every write 404, nothing changed); pg 072 part 2 (every command SM001) and pg 037 F; M office-readonly "[FR-005] has no add-season or copy-season action", "[FR-005] Edit team shows only when one of can.edit, can.archive, can.delete is true", "team page: ... no Coaches card"; "season page / division page: ... no coach names" | COVERED |
| FR-006 | API office-staff-invite "[US1-3, FR-006] the share text names the role and no club", "the invite form sends no team and no position: ... refused", "[FR-006, FR-001] office staff count toward the 100 staff-plus-invites limit, not the 10-admin limit"; API staff-page "[FR-006, analyze C6] limits.used ... = 4"; M office-invite-form "[US1-3] POST ... with the registrar role key, no team and no position"; M staff-invite-step1 (006, unchanged and green: step 1 reads role definitions). Revoke, reshare, decline and expiry for an org-wide non-admin invite: see Gaps G1 | COVERED (weak: lifecycle) |
| FR-007 | API office-staff-invite "[US1-4, FR-007] lookup: label, description (data), needsMfa, isAdmin false and scope org, with no team"; M office-invite-accept "[US1-4, FR-007] shows the role's label and description", "says a second sign-in step is needed", "a role that needs no second step says so (the line follows needsMfa)"; C api.test (AdminInvitePreview role.description and scope) | COVERED |
| FR-008 | API office-staff-invite "[US1-5, FR-008, FR-016] Jordan is confirmed: staff_confirmed (subject), no admin_acceptance_confirmed; params name the role and the second step"; pg 072 part 1A; M office-notice-text "[US1-5, FR-008] staff_confirmed for an org-wide role" (with and without needsMfa; a treasurer) | COVERED |
| FR-009 | M office-gate-state (4 tests: no prompt for receivesUpdates false; admin and admin+registrar keep it); M office-gate-account "[FR-009] a registrar or treasurer ... straight to Admin", "setup -> Face ID -> Admin, with no prompt", "an admin who is also office staff keeps the prompt"; API office-staff-invite "[FR-009, R7] GET /v1/me" (5 tests incl. admin+registrar true, removal drops it) | COVERED |
| FR-010 | API staff-page "[US3, FR-010, FR-006] lists Priya with both roles, Tom, and Jordan's invite as a registrar; org-wide roles do not depend on the season"; M office-staff-page "[US3-1]", "[US3-4] org-wide cards do not change with the season" | COVERED |
| FR-011 | API office-staff-remove "[FR-011, Q1] memberships carry secondStep (null for a coach; set_up or not_set_up ...) and the can flags" and "a caller who can read staff but not manage MFA gets secondStep null and no reset"; M office-staff-member "[US4-1, FR-011] the role cards", "[FR-011] without admin_mfa.manage the second-step lines and the reset are not shown" | COVERED |
| FR-012 | pg 073 A1 to A5; API office-staff-remove "[US4-3, FR-012, R4]" (4 tests: org-wide role, team role, last role, push constant); M office-staff-member "[US4-3, FR-012] Remove as: the outcomes". One entry, one activity line and one notice are counted in the API tests | COVERED |
| FR-013 | pg 073 B; API office-staff-remove "[US4-4, FR-013, R5] ends every non-admin role and the team in one change: 204, ONE entry, ONE activity line, ONE notice", "with one non-admin role it is 006's behaviour ... an admin who is also staff stays an admin"; M office-staff-member "[US4-4, FR-013]" (9 tests) | COVERED |
| FR-014 | pg 073 (SM022 409, SM023 410, repeat writes no second entry); API office-staff-remove "[FR-014] 409 edit_conflict with who and when", "[FR-014, R6] a repeat is 410 gone and writes no second entry", both routes; M office-staff-member "[FR-014] 409 reopens with what is current" (both removals), "410" (both) | COVERED |
| FR-015 | D orgActivity007 (all six sentences: invited, joined, cancelled, role_removed org-wide and team, removed with 1, 2 and 3 roles, 006 unchanged; closed-as-already-held); API office-staff-invite `expect(line).toBe("Jordan Ellis joined as registrar")` and office-staff-remove (one activity line per removal; "(was registrar, and coach of K–2nd Navy)" via the API activity feed); M office-notice-text "[US1-7] the admins' notices ... read 'registrar', not 'admin'" | COVERED |
| FR-016 | API office-staff-invite "[FR-016] the push goes under staff_notices: the invite_org wording is accepted and recorded, the push body is the constant, with no name, org or role"; API office-staff-remove "push: the body is a constant ... under staff_notices"; pg 072 part 1A (purpose staff_notices); C api.test / push.test (STAFF_PUSH_BODIES, wording version); M office-invite-accept "[FR-016, R8]" (5 tests: asks after Accept, wording without teams, yes and no recorded under the org-wide version, team role keeps its own); M office-gate-account "[FR-016, F8] the Account switches" (5 tests) | COVERED |
| FR-017 | `itIsAccessibleLargest` (light and dark, phone, largest text) on: accept (registrar, treasurer, 2 more states), invite form step 2, org page, season page and team page of a registrar, staff page (By role, By team, sheet open), staff member page (6 variants), account of an office-staff member. Focus targets: office-staff-member "[FR-023] focuses the person's name heading", "Cancel ... returns focus to that card's Remove as button", "focuses the first remaining card's heading". Static tree checks only (see Weak). | COVERED (weak: static a11y) |

## Acceptance scenarios

| ID | Pinning tests | Status |
|---|---|---|
| US1-1 | API staff-page "[FR-001, US1-1] GET /v1/roles" (order and exact descriptions). The step 1 screen itself renders any role list from data (006's staff-invite-step1, unchanged); no jest test renders step 1 with the real four roles: Gap G2. e2e admin-staff-007-us1-invite-registrar (unrun) | COVERED (weak: no four-role screen test) |
| US1-2 | M office-invite-form "[US1-2] the form's title comes from the role's label" (it.each registrar and treasurer; "Invite a registrar"), "asks only for the name and a phone number or email: no team, no position"; M admin-invite "Invite a registrar" and "Invite a treasurer" titles | COVERED |
| US1-3 | M office-invite-form "[US1-3] POST ... registrar role key ... and shares the link"; API office-staff-invite "[US1-3, FR-006] the share text names the role and no club; Jordan is pending under the roles regardless of the season"; M office-staff-page "[US3-2] Jordan's pending invite ... 'Invite pending'" | COVERED |
| US1-4 | API office-staff-invite "[US1-4, FR-007] lookup" (2 tests); M office-invite-accept "[US1-4, FR-007]" (7 tests: inviter, org and league; label and description; no team; second-step line; title) and "[US1-4] the waiting state" | COVERED |
| US1-5 | API office-staff-invite "[US1-5, FR-008, FR-016] confirm" (person gets active membership via /me and notices, activity line "Jordan Ellis joined as registrar"); M office-notice-text "[US1-5, FR-008]" (exact text); API "[FR-009, R7] a removed registrar drops back" and "an office-only person: the Admin tab ... on the next load" | COVERED |
| US1-6 | M office-gate-account "[FR-009]" (gate asks setup then check, no admin-updates prompt); M office-gate-state | COVERED |
| US1-7 | Already holding: pg 072 1D, API office-staff-invite "[US1-7] an existing registrar who accepts ... 'already a registrar'", M office-invite-accept "[US1-7]" (4 tests), D orgActivity007 "[US1-7] closed as already held". Reject: API "a rejected registrar invite gives staff_invite_rejected", pg 072 1B, M office-notice-text "[US1-7] staff_invite_rejected". Admin lines: D orgActivity007 (invited, cancelled), M office-notice-text. Revoke, Share again, decline and expiry for a registrar invite: not exercised end to end, see G1 | COVERED (weak: revoke, reshare, decline, expiry only by the role-independent 002 and 006 tests) |
| US2-1 | API office-staff-access "Tom (treasurer): every season-setup read is 200; the org page has only season data" (`permissions: ["season_setup.read"]`, `staff: null`, no admins, no activity); M office-readonly "[US2-1] the org page: the Seasons card only" (4 tests) | COVERED |
| US2-2 | M office-readonly "[US2-2]" (season, division, team pages, "[FR-004] the archived season of a reader is read-only"); API office-staff-access (team detail has no staff) | COVERED |
| US2-3 | API office-staff-access "[US2-3] Priya (registrar and coach): the Admin side is the registrar's, the Teams side is 006's"; pg 037 F "priya after the check: ... the two together and nothing more"; M office-readonly "[US2-3] a registrar who is also a coach" | COVERED |
| US2-4 | pg 072 part 2, pg 037 F; API office-staff-access (every route listed: staff, people, invites, activity, admins, MFA, writes), "[SC-003, Principle I] tenant isolation" | COVERED |
| US2-5 | API office-staff-access "[US2-5, FR-004] before the second-step check: season setup is 403 mfa_required, everything else is 404" ("Priya (no second step set up at all) and Tom on a session with no check", "a check older than 7 days is no check"); pg 037 F (reads before the check) | COVERED |
| US3-1 | M office-staff-page "[US3-1]" (6 tests: order Registrars, Treasurers, Coaches; plural titles; empty "No treasurers yet"; retired role with nobody has no card; retired role with holders shows) | COVERED |
| US3-2 | D office "officeRowText [US3-2, R11]" (7 tests); M office-staff-page "[US3-2]" (5 tests: "Also a coach", "Also a coach · also an admin", "Treasurer", Jordan's "Invite pending" with 002's sheet) | COVERED |
| US3-3 | D office "teamRowSuffix [US3-3, R11]"; M office-staff-page "[US3-3]" ("Assistant, K–2nd Navy · also registrar") | COVERED |
| US3-4 | M office-staff-page "[US3-4] org-wide cards do not change with the season"; API staff-page "lists Priya ... org-wide roles do not depend on the season" (second season) | COVERED |
| US3-5 | M office-staff-page "[US3-5]" (By team has no office roles; Teams without a coach counts coaches only); API staff-page "[US3-5] the org page's Staff row still counts coaches only" | COVERED |
| US4-1 | M office-staff-member "[US4-1, FR-011] the role cards" (7 tests: roles line "Registrar · Coach", description, second-step line, one-role page, admin with two staff roles, admin-only has no card) | COVERED |
| US4-2 | M office-staff-member "[US4-2] Remove as <role> is on each card of a person with two or more non-admin roles" (Priya both buttons; Tom's one-role page has none) | COVERED |
| US4-3 | API office-staff-remove "[US4-3, FR-012, R4]" (access ends at once, one entry, notice); pg 073 A; M office-staff-member "[US4-3] the Remove as confirmation" (5 tests: both exact dialog texts) and "[US4-3, FR-012] outcomes" (stays, announces, focuses the first remaining heading); D orgActivity007 (activity text); M office-notice-text "[US4-3] staff_role_removed" | COVERED |
| US4-4 | API office-staff-remove "[US4-4, FR-013, R5]"; pg 073 B; M office-staff-member "[US4-4, FR-013]" (dialog text, request body, announce, back to Staff page); D orgActivity007 "(was registrar, and coach of K–2nd Navy)"; M office-notice-text "[US4-4] ... 'removed you from the staff of the org'" | COVERED |
| US4-5 | API office-staff-remove "an admin who is also staff stays an admin", "409 not_eligible_target for an admin"; pg 073 B (never touches an admin membership); M office-staff-member "an admin's other roles are not named: Marcus removed as registrar 'stays a coach.'", "an admin who is also staff: only the non-admin memberships are named" | COVERED |
| US4-6 | API office-staff-remove "[FR-014] 409 edit_conflict with who and when" (both routes); pg 073 SM022; M office-staff-member "[FR-014] 409 ... reopens with what is current" (both) | COVERED |

## Success criteria

| ID | Pinning tests | Status |
|---|---|---|
| SC-001 | e2e admin-staff-007-us1-invite-registrar (steps only; the 30-second timing is not asserted and cannot be off-device) | DEVICE-ONLY (flow COVERED-UNRUN) |
| SC-002 | Three taps is structural (Admin, org, season) as in 004 and 005; no 007 test counts taps for a registrar. e2e office-007-us2-readonly (unrun) | DEVICE-ONLY (flow COVERED-UNRUN) |
| SC-003 | pg 072 part 2 and pg 037 F (3 orgs, 2 leagues, tom and priya in every org, before and after the check, direct database access, 26 table probes, every command SM001, plus olga of Chargers only and fay of Rams only for cross-tenant); API office-staff-access "[SC-003, Principle I] tenant isolation" (registrar of org A in org B of another league, and the reverse), every route in the file's route table. "Admins' and coaches' tests from 002 to 006 pass unchanged": the 006 test files are modified only for new fixtures (`receivesUpdates`, role counts), and the full verify is green. API tests call the service by HTTP; direct database calls are pg 072 | COVERED |
| SC-004 | pg 037 F (function bodies and policies of every schema name no role key; the 006 039 hash test is unchanged and green, proving the new roles changed no policy or function); M no-role-keys (real source tree; now includes registrar and treasurer); `scripts/checks/no-role-literals.sh` in verify. The plant-the-fault check was not made: see Gaps G4 | COVERED |
| SC-005 | API office-staff-remove "one entry, one activity line, one notice" for both routes and "[SC-005, R2] concurrent removals" (3 race tests); pg 073 (entry counts); API office-staff-invite (one entry on already-held accept). Invite events (create, accept, confirm, revoke): one audit entry each is pinned by 056 and 069 for 006's roles, not re-asserted for registrar: Gap G1 | COVERED (weak: invite events) |
| SC-006 | The automated checks: see FR-017 (largest text, light and dark, on every changed screen). The screen-reader pass needs a device. It must be recorded in the verification and it is a release blocker (`docs/release-blockers.md`). No screen-reader pass is recorded yet in `specs/007-office-staff/verification/` | DEVICE-ONLY |

## Navigation and focus contract

| Row | Pinning tests | Status |
|---|---|---|
| Staff page (org-wide role cards; focus back to the row) | M office-staff-page "[Navigation] focus and Back" (3 tests: Back from an org-wide row focuses that row; stack pop; invite row returns focus after the sheet). Scroll restore on Back: Gap G3 (same as 006) | COVERED (scroll restore UNCOVERED, G3) |
| Invite staff, step 1 | M staff-invite-step1 (006, unchanged and green) | COVERED |
| Invite staff, step 2, org-wide role: focus on the name field | M admin-invite (002's form; the focus test is 002's, the title tests are 007's). Discard question: M office-invite-form "Back asks to discard once something is typed (nothing typed: leaves at once)" | COVERED |
| Invite step 2: "Back to step 1 keeps what was typed" | No test (006 has the same gap; step1 test checks only the role selection) | **UNCOVERED** (G3) |
| Invite acceptance (org-wide role) | M office-invite-accept (all) | COVERED |
| Staff member page: focus on the name heading; returns to the opener at its row | M office-staff-member "[FR-023] focuses the person's name heading"; M office-staff-page "a person row of an org-wide card pushes the staff member page and Back pops to the Staff page"; 006's staff-member and staff-stack tests unchanged and green | COVERED |
| Remove-as confirmation: focus on the dialog title; Cancel returns focus to that card's Remove as button | M office-staff-member "Cancel closes the dialog, sends nothing and returns focus to that card's Remove as button". Focus on the dialog title is not asserted by name | COVERED (weak: dialog title focus) |
| Admin gate, no admin-updates prompt after it | M office-gate-account, office-gate-state | COVERED |
| Org page, season, division and team pages, for office staff | M office-readonly (all) | COVERED |
| After Remove as: stays, announces, focuses the first remaining card's heading | M office-staff-member "204: sends the role's assignments, stays on the page, announces it, and focuses the first remaining card's heading", "Remove as never leaves the page: no navigation call at all" | COVERED |
| After Remove from staff: `dismissTo` the Staff page (from a team page: back as 006, per tasks) | M office-staff-member "[Navigation] Remove from staff returns to the opener that is in the stack (stack-sim)" (opened from the Staff page, opened from a team page's sheet, the 410 path) | COVERED |
| After Create invite link: `dismissTo` the Staff page | 006's staff-invite-step2 test (unchanged and green); M office-invite-form shares the link and sends the request but asserts no navigation call for the org-wide path | COVERED (weak: no 007 assertion on the destination) |
| Control: Admin and every other tab, from every view above, including the confirmation dialogs | 006's staff-member and staff-invite-step2 tab-tap tests (unchanged and green). No 007 test taps a tab with the Remove-as dialog open | **UNCOVERED** (G3) |
| Control: last admin-area role ends while in Admin (lost access) | M office-readonly "[Navigation, analyze C3] a registrar whose role ends while on the org page" and "the same on the season page"; API office-staff-invite "a removed registrar drops back" (the Admin tab goes on the next load) | COVERED |
| Control: a view open on someone else's phone (refetch on focus; stale removal reopens current) | M office-staff-member "[FR-014] 409 ... reopens with what is current"; refetch-on-focus is 006's (unchanged) | COVERED |

## Changed after approval

| Row | Pinning tests | Status |
|---|---|---|
| Reset second sign-in step (Q1) | API office-staff-remove "[Q1] reset a treasurer's second step ...: 204, the factor is gone, the card says not set up, the page no longer offers reset"; pg 072 (`reset_admin_mfa` for tom's treasurer membership is in the refused-command list for office staff); M office-staff-member "[Q1]" (4 tests: shown only when set up, 002's dialog, Cancel sends nothing, Reset calls reset-mfa and stays, not offered without `can.resetSecondStep` or for oneself, failure keeps the page) | COVERED |
| Retried removal (410, no second entry, app ends where success would) | pg 073 (repeat gives SM023, no second entry); API office-staff-remove "[FR-014, R6] a repeat is 410 gone and writes no second entry"; M office-staff-member "410: ... the page refetches and stays" (Remove as) and "410: 'Priya Natarajan is no longer on staff.' and back to the Staff page" (Remove from staff) | COVERED |
| Staff-member page wording (registrar card shows the description; team card shows teams) | M office-staff-member "an org-wide role's card shows its description from the role definition ...", "a team role's card lists the teams by season with the position, as in 006, and has no second-step line" | COVERED |
| Empty role cards ("No registrars yet") | M office-staff-page "[006 rule] every invitable, non-retired role has a card even when empty: Treasurers reads 'No treasurers yet'" | COVERED |
| No "awaiting confirmation" notice at Accept for office staff | pg 072 part 1 (`accept_admin_invite`: no subject notice for a non-admin role; admins still get theirs), API office-staff-invite "[US1-5 ...] confirm" (no admin-worded notice for Jordan); M office-notice-text "never says ... an admin" | COVERED |
| Already holding the role wording | M office-invite-accept "[US1-7]" (4 tests: registrar, treasurer article, admin unchanged, no-role lookup keeps admin wording); D orgActivity007 "[US1-7] closed as already held"; API office-staff-invite "[US1-7] ... the line says 'already a registrar'" | COVERED |

## Quickstart

| Block | Test | Status |
|---|---|---|
| §1 role rows and permissions query | pg 037 F ("exactly one permission each", "the roles' order ... sort_order 10, 12, 14, 20", "both roles are org-wide, invitable, need MFA"); API staff-page "GET /v1/roles" | COVERED |
| §2 verify commands | Process: the full `VERIFY_E2E=0 scripts/verify` run, and `e2e:validate` (88 flows, 0 problems, recorded in e2e-unrun.md). Not re-run by the auditor | COVERED (by the verify run) |
| §3 `update app.permission ... season_setup.read` → 23514 | pg 024 "[007 §2] season_setup.read cannot stop needing MFA" | COVERED |
| §3 `update app.role set needs_mfa = false where key = 'registrar'` → SM031 at commit | No test updates the registrar row. pg 024 pins the treasurer (23514) and the generic SM031 path with other roles. Gap G5 | **UNCOVERED** |
| §3 `... key = 'treasurer'` → 23514 | pg 024 "direct update of the existing treasurer row too (23514)"; API role-as-data | COVERED |
| §4 step 1 (invite, share text) | API office-staff-invite "the share text names the role and no club" | COVERED |
| §4 steps 2 and 3 (accept, confirm, `/v1/me`, notice) | API office-staff-invite confirm test and "[FR-009, R7] GET /v1/me" | COVERED |
| §4 step 4 (403 before the check, 200 after, 404 on staff, activity, people, writes) | API office-staff-access (before/after and the route table) | COVERED |
| §4 step 5 (remove-from-staff 204, activity "(was registrar)", repeat 410) | API office-staff-remove "[US4-4 ...]" and "[FR-014, R6] a repeat is 410" | COVERED |

## Gaps (UNCOVERED, and what closes each)

- **G1 (US1-7, FR-006, SC-005 for invite events): lifecycle of an org-wide non-admin invite.** Revoke, Share again, decline and expiry after 7 days are never run on a registrar invite. Only reject and already-held are. The code is role-independent, and 002 and 006 tests cover the lifecycle for admin and coach invites, but the spec states it as an acceptance scenario for this role. Closing test: API office-staff-invite, on `officeWorld`'s Jordan (pending registrar invite): revoke (204, status revoked, one audit entry, activity "cancelled the registrar invite for Jordan Ellis"), reshare (new token, old link dead), accept then decline, and an invite aged past 7 days answers expired, each leaving exactly one audit entry.
- **G2 (US1-1): no screen test renders step 1 with the real four roles.** Closing test: M staff-invite-step1 (or office-invite-form) with `adminWorld` roles Admin, Registrar, Treasurer, Coach from `office-support`, asserting the order and the two descriptions from the spec; Next on Registrar opens the form titled "Invite a registrar".
- **G3 (navigation contract): three rows.**
  - "Back to step 1 keeps what was typed" (006 has the same gap): type a name in step 2, Back, Next, assert the fields.
  - Scroll restore on Back from the Staff page (006 has the same gap): scroll, open a person, Back, check the offset.
  - Tab tap from the Remove-as and Remove-from-staff dialogs (they must close, and an unsaved invite form must not ask): a stack-sim jest test.
- **G4 (SC-004): plant-the-fault run not made.** The pg 037 body scan and the no-role-keys scanner were not shown to fail with a role literal planted in a throwaway copy. `no-role-keys` has its own positive-control tests ("`treasurer` is caught"), so the scanner is proved; the pg scan is not. Closing: in a scratch copy, add a function with `'registrar'` in its body and run 037.
- **G5 (quickstart §3): registrar `needs_mfa = false` refusal (SM031 at commit)** has no test of its own. Closing test: pg 024, update the registrar row to `needs_mfa = false` and expect SM031 (the role holds an admin-area permission). The same shape as the treasurer test.

## Weak or partial (covered, with a caveat)

- **a11y checks are static** (`itIsAccessibleLargest`: names, roles, target size, font scaling, light and dark rendered). They measure no contrast, and no screen reader was run. The recorded screen-reader pass is still missing for SC-006 (device only; release blocker).
- **Fake-API jest tests** (all the `office-*` jest suites) prove screen logic only. The wire shapes are pinned by the API integration tests and the contracts tests, and the two meet at `apps/mobile/test/office-support.ts` and the fake API, which are hand-kept in step with the contracts.
- **FR-009 on the wire and in the gate** is pinned twice (API `/me` flags, M gate logic), but no test mounts the real `AdminGate` against the real `/v1/me` shape. The contracts parse test in `api.test.ts` bridges them.
- **Remove-as dialog title focus** is not asserted by name, only the return focus on Cancel.
- **Create invite link destination** for an org-wide role is asserted only by 006's test (same code path).
- **staff-race style tests** run 4 rounds with two admins. They prove one entry per removal under real concurrency, with the database serialisation (migration 53 lock order) behind them. A lucky ordering could hide a regression in a single run.
- **Tests that read a 006 file unchanged** (SC-003's "admins' and coaches' tests pass unchanged"): the 006 test files were edited (fixtures, role counts, `receivesUpdates`). Each edit adds a field or bumps a count. None loosens an assertion (checked by reading the diffs of `staff-page`, `role-as-data`, `024`, `037`, `038`, `061`).
- No test was found that cannot fail.
