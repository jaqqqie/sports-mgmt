# 010 rosters: coverage matrix (audit, 2026-12-05)

Key. API = `apps/api/test/integration/`; M = `apps/mobile/test/screens/`; DB = `supabase/tests/database/`; C = `packages/contracts/test/rosters.test.ts`.
Run today by explicit path: the 8 `rosters-*` API files (99 tests) pass; the 12 mobile roster files (222 tests) pass; contracts `rosters.test.ts` (23) and domain `rosterActivity.test.ts` (11) pass. pgTAP 084-088 passed in the full run (63 files / 9109 tests) and were not rerun.
E2E flows (`e2e/flows/roster-010-*`, 4 files + changed `coach-us3-01-teams-tab`) are written and UNRUN (release blocker 26); they are never counted as proof below.

## Acceptance scenarios

| ID | Status | Tests |
|---|---|---|
| US1-1 Roster card | COVERED | M team-roster (heading, no-team line, sort, Grade/Age, Outside range, Remove, empty, name opens registration); API rosters-org "example's numbers", "players ordered" |
| US1-2 picker | COVERED | M add-players "what the picker shows" (title focus, filters, rows, needs-division line) |
| US1-3 add two | COVERED | API rosters-org "Add players, move and Remove", rosters-notices (entries, activity, notices); M add-players "button and what a save sends"; DB 086, 087 |
| US1-4 add and move | COVERED | API rosters-org "Add 1, move 1", rosters-bulk mixed save; M add-players "Add 2, move 1"; rosters-notices "moved" lines |
| US1-5 remove | COVERED | M team-roster "Remove"; API rosters-org "taking a child off", rosters-notices |
| US1-6 conflict | COVERED | M add-players "another admin changed a ticked child"; API rosters-org stale-save cases, rosters-bulk all-or-none |
| US1-7 read-only | COVERED | M team-roster "read-only" (archived season, archived team, no manage); API rosters-consistency FR-009 |
| US2-1 list, filters, counts | COVERED | M registrations-list-teams; API rosters-org "Registrations list" (38 / 9 = 2+3+4) |
| US2-2 Team card | COVERED | M registration-view-team, team-choice; API rosters-org "Team choice on one registration" |
| US2-3 Save team | COVERED | M registration-view-team "Save team"; API rosters-org Lily on White then No team |
| US2-4 division page | COVERED | M division-page-roster; API rosters-org "counts follow an Assign" |
| US2-5 Assign sheet | COVERED | M assign-sheet |
| US2-6 concurrent | COVERED | API rosters-org "two admins ... at once", rosters-race (50 parallel pairs); M registration-view-team, assign-sheet 409 |
| US3-1 coach roster | COVERED | M coach-roster; API rosters-coach "exactly four fields", rosters-org Luis's Navy |
| US3-2 coach cannot see | PARTIAL | API rosters-coach/isolation cover other teams, other orgs, the 4-key shape, no birth date or guardian. "No word about children with no team" is a text scan (see weak tests) |
| US3-3 admin and coach | COVERED | API rosters-coach "[US3-AS3, Marcus]" |
| US3-4 rights end | COVERED | API rosters-coach "no longer readable" (step down, season archived, team archived, child leaves) |
| US4-1 Seasons row | COVERED | M child-seasons-team; API rosters-guardian |
| US4-2 notice and line | COVERED | API rosters-guardian "notice opens the child", rosters-notices; M roster-stack 11, roster-notice-text; DB 087 |
| US4-3 rename and coach change | COVERED | API rosters-guardian "[US4-AS3]" |
| US4-4 others cannot read | COVERED | API rosters-guardian "[US4-AS4]", rosters-isolation guardians; DB 085, 088 |
| US5-1 withdraw/remove | COVERED | API rosters-consistency FR-006/017 (one entry, one 009 notice) |
| US5-2 division move | COVERED | API rosters-consistency "[FR-007]"; M roster-notice-text (fromTeamName) |
| US5-3 team with players refused | COVERED | API rosters-consistency "[FR-008]" (move, archive, delete, count); M team-form-players (including stale view) |
| US5-4 empty team as today | COVERED | API rosters-consistency "[US5-AS4]"; M team-form-players |
| US5-5 archived season | COVERED | API rosters-consistency "[FR-009, US5-AS5]" |
| US5-6 re-registration | COVERED | API rosters-consistency "[FR-018 of 009, US5-AS6]" |

## Edge cases

| Edge case | Status | Tests |
|---|---|---|
| Needs a division | COVERED | API rosters-org "what a team can take" (422, SM009); M add-players, division-page-roster, registration-view-team |
| Outside range | COVERED | API rosters-org "[FR-002]" and "[SC-004]"; M team-roster; M coach-roster (no mark) |
| Child in two orgs | COVERED | API rosters-guardian "each row shows its own"; M child-seasons-team |
| Child's name changes | PARTIAL | No test renames a child after a team put-on. Add to rosters-org: rename the child, assert the admin roster, coach roster and notice text show the new name |
| Division range edited | UNCOVERED | Add to rosters-org: change Ella's division range, assert team and spot are unchanged and `outsideRange` flips |
| Team renamed | COVERED | API rosters-guardian "[US4-AS3]", rosters-consistency "a rename is still fine" |
| Coach also guardian | COVERED | API rosters-coach "[Edge]" |
| Coach steps down | COVERED | API rosters-coach, rosters-guardian |
| Team has no coach | COVERED | API rosters-guardian "a team with no coach"; M child-seasons-team |
| Two admins, two teams | COVERED | rosters-race "fifty parallel pairs" |
| Large divisions | COVERED | API rosters-bulk 25 children; rosters-org 500-row cap |
| Org leaves or changes league | UNCOVERED | Add to rosters-isolation: move the org between leagues, assert rosters and spots are unchanged |
| Registrar or treasurer | COVERED | API rosters-isolation "[FR-010]" (404; counts null); M team-roster "registrar" |

## Functional requirements

| FR | Status | Tests |
|---|---|---|
| FR-001 | COVERED | API rosters-org, rosters-race; DB 084 (one current spot), 086 |
| FR-002 | COVERED | API rosters-org "what a team can take"; DB 084 composite FKs, 086 |
| FR-003 | COVERED | API rosters-bulk (bad row first, middle, last), rosters-org version-first cases; DB 086 |
| FR-004 | COVERED | the four places: M team-roster, registration-view-team, division-page-roster, registrations-list-teams |
| FR-005 | PARTIAL | A negative requirement; the 500-per-save cap is tested, but nothing asserts that no jersey or position field exists. Low value; accept |
| FR-006 | COVERED | API rosters-consistency; DB 084 sync trigger |
| FR-007 | COVERED | API rosters-consistency |
| FR-008 | COVERED | API rosters-consistency; M team-form-players; DB 086 |
| FR-009 | COVERED | API rosters-consistency, rosters-org |
| FR-010 | COVERED | API rosters-coach "permission held as data", rosters-guardian "[analysis F8]" (no code change), rosters-isolation; DB 085, 088 |
| FR-011 | COVERED | API rosters-org "[FR-011]"; M registrations-list-teams, team-roster |
| FR-012 | COVERED | API rosters-coach (strict four keys), rosters-isolation; M coach-roster |
| FR-013 | COVERED | API rosters-guardian "no contact, no id"; M child-seasons-team |
| FR-014 | COVERED | API rosters-isolation (3 orgs, 2 in a league, 1 standalone); DB 085 (persona by table) |
| FR-015 | COVERED | API rosters-notices; DB 087 |
| FR-016 | COVERED | API rosters-notices (every guardian but the actor, push, generic text); DB 087 (consent and push) |
| FR-017 | COVERED | API rosters-consistency; DB 087 |

## Success criteria

| SC | Status | Tests |
|---|---|---|
| SC-001 (7 taps, 30 s) | DEFERRED | Release blocker 26(a); flow written, unrun. The 7-tap count is not unit-tested |
| SC-002 (2 taps) | DEFERRED | Same; M assign-sheet shows one tap saves |
| SC-003 (2 taps) | DEFERRED | Same |
| SC-004 | COVERED | API rosters-org (38/9, 2+3+4, Navy 5, 3 and 6, Ella's mark); M add-players, registrations-list-teams, coach-roster |
| SC-005 | COVERED | API rosters-isolation (including the cross-org scan), rosters-coach; DB 085 |
| SC-006 | COVERED | API rosters-notices, rosters-consistency (no extra entry or notice) |
| SC-007 | PARTIAL / DEFERRED | Each new screen has an "[SC-007]" test (header roles, 44 pt targets, selected state, labels). The screen-reader pass and the largest Dynamic Type check are DEFERRED (blocker 26(b), 26(d)); no test sets a large font scale |

## Navigation and focus contract

| Row | Status | Tests |
|---|---|---|
| Team page, admin | COVERED | M team-roster "focus", roster-stack 1, 3 (including row gone) |
| Remove confirmation | COVERED | M roster-stack 6 |
| Add players | COVERED | M add-players (title focus, No team selected, Cancel), roster-stack 1, 2, 4, 8 |
| Registrations | PARTIAL | roster-stack 10 pins the filter after Back. "Restores its prior scroll" is not tested for 010 (the 009 test registrations-list.test.tsx covers scroll without the filters). Add: scroll offset plus No team filter after Back |
| Registration (Team card) | COVERED | M registration-view-team (focus on the Team heading), roster-stack 3, 9 |
| Division page | COVERED | M roster-stack 5 (card heading, then the Teams heading) |
| Assign sheet | COVERED | M roster-stack 7; M assign-sheet |
| Coach team page | COVERED | M coach-roster focus; M coach-team (006 "Teams" return) |
| Child page, from a notice | COVERED | M roster-stack 11 |
| Leaving controls: Admin from Add players, Assign, registration | COVERED | roster-stack 4, 9; Assign is not a route (stack 5) |
| Leaving controls: Teams from the coach page | COVERED | M coach-team (006) |
| Leaving controls: roster notice for a child the user can't see | UNCOVERED | Add to roster-notice-text or the Activity test: the notice row for an unseen child pushes nothing |
| Leaving controls: lost registrations access | COVERED | M add-players "lost access", team-roster "registrar", roster-stack 8 |

## Counts

Acceptance scenarios: 26 COVERED, 1 PARTIAL (US3-2), 0 UNCOVERED | FR 16 COVERED, 1 PARTIAL | SC 3 COVERED, 1 PARTIAL/DEFERRED, 3 DEFERRED | Edge 10 COVERED, 1 PARTIAL, 2 UNCOVERED | Nav 10 COVERED, 1 PARTIAL, 1 UNCOVERED.
DEFERRED (recorded in release blocker 26): the four phone flows, SC-001..003 timings, the screen-reader pass, Dynamic Type, offline coach roster.

## Weak tests

- API rosters-coach "no word about children with no team" asserts the absence of text in one response. A regex ban cannot prove the field is absent. The strict four-key check beside it does.
- API rosters-isolation "scans each persona's reachable reads" is a broad scan; it needed a 60 s timeout. Its value is the cross-org check, but a scan that stops early would still pass.
- M tests run against `fake-api/rosters.ts`, so they prove screen behavior and wording but not server behavior. The server's coverage is in the API and pgTAP tests.
- The e2e flows prove nothing until they are run.
