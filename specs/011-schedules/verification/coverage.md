# 011 schedules: coverage matrix (audit, 2026-12-06, task T079)

Key. API = `apps/api/test/integration/schedules-*.test.ts` (abbreviated: org, ccd = change-cancel-delete, coach, consistency, guardian, isolation, notices, push, race, repeat); U = `apps/api/test/unit/` (`push-urgent`, `schedule-errors`); M = `apps/mobile/test/screens/`; DB = `supabase/tests/database/` (089 invariants, 090 isolation, 091 commands, 092 audit and notices, 093 reads, 094 position permissions; patched 010, 024, 030, 037-039, 044, 053, 061, 064, 067, 071, 072); C = `packages/contracts/test/schedules.test.ts`; D = `packages/domain/test/{schedule,scheduleActivity}.test.ts`.
Run today (jest and vitest only; no DB, no API integration, no pgTAP, per the lane rule): M 15 files run (6 + 9 suites, 121 + 266 tests) pass; C 77 pass; D 85 pass; U 46 pass. API integration and pgTAP were NOT run in this audit; their rows rest on reading the assertions, not on a fresh pass.
E2E flows (`e2e/flows/sched-011-*`, 7 files, plus changed `coach-notices-01`) are written and UNRUN (release blocker 27(a), `verification/e2e-unrun.md`). They are never counted as proof below.
Line numbers are the `it(`/`describe(` lines at this audit.

## Acceptance scenarios

| ID | Status | Tests |
|---|---|---|
| US1-1 Schedule card | COVERED | M schedule-card:39-129 (counts as sent, next three, cancelled row, empty, above Roster); API org:91 (28 to come, 9 games) |
| US1-2 Add event form | COVERED | M add-event:62-128 (title focus, header, Game first, labels, Home/Away, chips); API org:158 (form: locations most used first) |
| US1-3 save a game | COVERED | M add-event:129 ("Added a game on Sat, Sep 11.", back()); API notices:96, 417 (one audit, activity line, one notice per person); D scheduleActivity:19; M schedule-notice-text:39; DB 092 §1, §4 |
| US1-4 weekly repeat, 20 | COVERED | M repeat-preview:94, 109, 139; API org:114 (20 practices), notices:136 (one notice per person), repeat:203; D scheduleActivity:49 |
| US1-5 until after season end | COVERED | M repeat-preview:217; add-event:197; API org:167 (422 with field); DB 091 §3 |
| US1-6 end/arrive/date refused | COVERED | M add-event:197-242; API org:167, 232; C schedules:210; DB 089 §2 (CHECKs), 091 §3 |
| US1-7 archived team/season read-only | COVERED | M schedule-card:129, 139; API org:303, 330, ccd:227; consistency:215 |
| US2-1 season card | COVERED | M season-schedule:94-133; API org:494 (274 to come, 1 cancelled) |
| US2-2 season schedule order and rows | COVERED | M season-schedule:140-189; API org:444 (day, start, team name; paging) |
| US2-3 filters and Show past | COVERED | M season-schedule:206-250; API org:472, 498 |
| US2-4 open event, Back keeps filters | PARTIAL | M schedule-stack:296 (stack 5), season-schedule:252 keep the filters. "Back returns to the list at its scroll position" is tested nowhere (no scroll assertion in any 011 test). Missing: season-schedule or stack 5 test: scroll the list, open an event, Back, assert the offset |
| US3-1 event page | COVERED | M event-page:75-181; API ccd:347 (History admin only, oldest first, isMe); DB 093 §6, §8 |
| US3-2 Edit event | COVERED | M add-event:310-359; API ccd:80, 101, 111, 143 (notes only: no notice); D scheduleActivity:81; M schedule-notice-text:96 |
| US3-3 Cancel sheet | COVERED | M cancel-sheet:45-158; API ccd:368 (audience 3 players and 2 coaches) |
| US3-4 cancellation saved | COVERED | M cancel-sheet:160-217 (announces "Cancelled. Families have been told."); API ccd:159, 178; M schedule-notice-text:180; D scheduleActivity:200 |
| US3-5 Delete | COVERED | M event-page:220-270 (both confirm texts, Cancel returns focus); API ccd:269 (removed notice), 178 (cancelled event: 204, no notice, audit entry written); DB 092 §4 |
| US3-6 urgent | COVERED | API org:273, ccd:287, notices:301-416; M cancel-sheet:118 (urgent line from `withinDay`); activity-urgent:66-120; DB 092 §5; U push-urgent:52 (time-sensitive key); API push:157. The OS delivery of time-sensitive is not testable here (assumption) |
| US3-7 ended event refused | COVERED | API ccd:206; M event-page:127, cancel-sheet:220; DB 091 §7 |
| US3-8 edit conflict | COVERED | API ccd:388, race:65 (50 pairs); M event-page:295, add-event:341, cancel-sheet:230 |
| US4-1 coach card | COVERED | M schedule-card:231-285; API coach:104 |
| US4-2 coach team schedule | COVERED | M schedule-card:255, team-schedule:70; API coach:104 |
| US4-3 head coach runs practices | COVERED | API coach:150, 184 (audited as `coach`, notices name "Coach Luis Ortega"); M add-event:268; event-page:182; cancel-sheet:146, 211; DB 091 §5, 094 |
| US4-4 game / assistant refused | COVERED | API coach:244-278; M event-page:193, 201; schedule-card:244; DB 091 §9, 090 §3 |
| US4-5 coach cannot see other team or History | COVERED | API coach:279, isolation:178, 292; M event-page:162; DB 090 §2, 093 §6 |
| US4-6 assignment ends, archived | COVERED | API coach:307, 330; M team-schedule:206; DB 094 §4 |
| US4-7 admin who is head coach | COVERED | API coach:356 and notices:271 (Marcus: coach view on the Teams path, admin view on the Admin path). No M test for the two tab views; the API test pins both |
| US5-1 Next box | COVERED | M next-box:57-186; API guardian:94, 111, 119 |
| US5-2 team schedule by week | COVERED | M team-schedule:94-200 (weeks from server's today, Show past); D schedule:284 (weekGroups); API guardian:135, 152 |
| US5-3 read-only event page | COVERED | M event-page:210; API guardian:162 |
| US5-4 notice with child name, targets, one per save | COVERED | M activity-urgent:120 (subtitle "Leo · time", "Leo and Mia"), 196 (targets), notice-detail-schedule:42; API notices:96 (Ann and Ben: one), 182-270 (targets); DB 092 §4 |
| US5-5 isolation, child leaves | COVERED | API guardian:175, 211-275, isolation:341; M team-schedule:218, schedule-stack:415, 427 (stack 10) |
| US5-6 guardian push text | COVERED | API push:98, 122, 245; U push-urgent:111, 131, 142; C schedules:381 |
| US6-1 archive/move refused with count | COVERED | API consistency:79 (players first, then events), 133; M team-form-events:79-193; DB 091 §10 |
| US6-2 delete refused | COVERED | API consistency:79, 133, 152; M team-form-events:150 |
| US6-3 season dates | COVERED | API consistency:158-214 (eventCount 2, past events count); M edit-season-events:44-112; DB 064 patched |
| US6-4 archived season | COVERED | API consistency:215, org:330; DB 094 §4 |
| US6-5 rename, no notice | COVERED | API guardian:316 (shows on next load, no notice); consistency:209 (season rename). The admin and coach views of the new name are not re-read, but the schedule reads the team name live (DB 093 §8) |

## Edge cases

| Edge case | Status | Tests |
|---|---|---|
| The clock change | COVERED | DB 089 §4:181-199 (02:30 on Mar 14 refused, 01:30 on Nov 7 means the first, 6:00 PM on Nov 4 and Nov 11 read 18:00); D schedule:75. See SC-007 for what is not tested above the DB |
| Midnight | COVERED | DB 089 §2:100 (end not after start refused); C schedules:210; API org:167 |
| "To come" / "ended" by server clock | COVERED | API ccd:206; DB 093 §2 (`p_at`); M team-schedule:104 (weeks follow the response's `today`) |
| Urgent uses the server clock, start before or after | COVERED | DB 092 §5; API org:273, ccd:287 |
| Game between two org teams | UNCOVERED | A "no linking" rule: two events, changing one leaves the other. Add to schedules-org: add the same game to Navy and Gold naming each other, change one, assert the other is unchanged and no cross notice |
| Team with no players / no coach | COVERED | API notices:156; M cancel-sheet:111 ("No one is told") |
| Child on two teams / two orgs | COVERED | API guardian:277; M next-box:138 |
| The actor gets no notice | COVERED | API notices:96, 170; DB 092 §4 |
| Guardian who is also coach: one notice | COVERED | API notices:96 ("a guardian who coaches once as guardian"); DB 092 §4 |
| Free text caps | COVERED | DB 089 §2:129-135 (location 120, notes 500); C schedules:244, 309 (opponent 60, reason 60) |
| Large repeats | COVERED | API repeat:51 (120 ok), 76 (121 refused); M repeat-preview:171, 190 ("That makes 136 practices") |
| Two admins / admin and head coach at once | COVERED | API race:65, 111 |
| Org leaves or changes league | COVERED | API guardian:331 (the schedule reads the same). Admin side: isolation:96 reads a league org; no org move on the admin path (low) |
| Registrar / treasurer: no card | COVERED | API org:368, 512, isolation:397; M schedule-card:145, season-schedule:123, 196 |
| Notices kept as history | COVERED | API notices:209, 241 (deleted event's notice opens the schedule); M activity-urgent:240, notice-detail-schedule:84 |

## Functional requirements

| FR | Status | Tests |
|---|---|---|
| FR-001 | COVERED | DB 089 §1, §2; C schedules:140, 210; API org:167, 232 |
| FR-002 | COVERED | DB 089 §3, §4; API org:167; M add-event:242 |
| FR-003 | COVERED | API repeat:51-203; org:114; DB 091 §1, §3; C schedules:270 |
| FR-004 | COVERED | API org:158; DB 093 §5; M add-event:120 |
| FR-005 | COVERED | API ccd:206, 227, 178; org:303, 330; DB 091 §6-8 |
| FR-006 | COVERED | API race:65, 111; repeat:152; ccd:111; DB 091 §2 |
| FR-007 | COVERED | API ccd:159, 269; DB 092 §1 (audit keeps what it was) |
| FR-008 | PARTIAL | DB 094 §1-3 (one head-position row; head yes, assistant no; position change moves it at once), 024 (rule 8), 039. No test grants the permission to the assistant position by inserting a `role_position_permission` row (or removes the head's row) and shows an assistant gains, or the head loses, access with no code change. Add to 094 or 039 in a rolled-back block |
| FR-009 | COVERED | API guardian:135, 162; isolation:292, 341; C schedules:140 (strict) |
| FR-010 | COVERED | API coach:104; DB 094 §2 (every coach reads, whatever the position) |
| FR-011 | COVERED | API isolation (3 orgs: two in a league, one standalone) :68-397; DB 090, 030 (team_event column), 010 |
| FR-012 | COVERED | API consistency:73-214; M team-form-events, edit-season-events; DB 091 §10; U schedule-errors:18 |
| FR-013 | COVERED | API notices:417, 457; DB 092 §1; D scheduleActivity:287 |
| FR-014 | COVERED | API notices:96-282; ccd:143 (notes only: none), 178 (delete cancelled: none); DB 092 §2-4 |
| FR-015 | COVERED | API notices:301-416, ccd:287, org:273; DB 092 §5; U push-urgent |
| FR-016 | COVERED | API push:98-250 (v1 skipped, opt-out for coach and guardian, v2 on, no text of the event); U push-urgent:111-142; C schedules:381-445; M teams-reask:51-203 (re-ask), teams-notifications-prompt; DB 092 §6-7 |
| FR-017 | COVERED | API org:91, 114, 494, guardian:94; DB 093 §3, §4; M schedule-card:40 and season-schedule:95 (the app shows the counts as sent while `upcoming` holds six rows) |
| FR-018 | COVERED | DB 024:90 (the new description); API staff-invite:89; M staff-invite-step2, staff-page, office-support |

## Success criteria

| SC | Status | Tests |
|---|---|---|
| SC-001 (60 s) | DEFERRED | Release blocker 27(a); flow `sched-011-us1-add-game-and-practices` UNRUN. One-save property is tested: API org:114, M repeat-preview:139 |
| SC-002 (5 taps) | DEFERRED | Flow `sched-011-us4-head-coach` UNRUN. No unit count of the five taps |
| SC-003 (3 taps, next event in 2) | DEFERRED | Flow `sched-011-us5-guardian` UNRUN; M next-box:57 and stack 9 show the path exists |
| SC-004 | COVERED | API org:91, 114, 143 (Gold "was 10:00"), 273 (urgent); M schedule-card:40, 69, repeat-preview:95, next-box:58; D schedule:142 |
| SC-005 | COVERED | API isolation (whole file); coach:244-330; DB 090 (110 checks), 030, 094 |
| SC-006 | COVERED | API notices:96-136, 417; ccd:143; DB 092 |
| SC-007 | PARTIAL | DB 089:197-199 (Nov 4 and Nov 11 6:00 PM both read 18:00 wall clock, one hour apart in UTC) and D schedule:75 (the label code has no Intl or offset) cover storage and formatting. No test reads two Tue/Thu practices across Nov 7 through the API (all API worlds use today + N dates) or renders them on a screen. Add: M team-schedule with Thu Nov 4 and Thu Nov 11 events, both read "6:00 PM"; or an API test with a season and events set by the owner |
| SC-008 | PARTIAL / DEFERRED | Largest-text tests (`itIsAccessibleLargest`) exist in add-event, cancel-sheet, event-page, schedule-card, season-schedule, team-schedule, next-box, edit-season-events, team-form-events, activity-urgent (header roles, 44 pt, selected state). repeat-preview has none (the same form as add-event). The screen-reader pass is a hand check (release blocker 27) |

## Navigation and focus contract

| Row | Status | Tests |
|---|---|---|
| Team page, admin | COVERED | M schedule-card:103 (above Roster); schedule-stack:186 (stack 1), 250 (stack 4: focus on the Schedule heading, "Deleted.") |
| Add event | COVERED | M add-event:62, 129, 170; schedule-stack:186, 207, 583 |
| Edit event | COVERED | M add-event:310-359; schedule-stack:225 (stack 3: "Saved.", focus on the title). Admin tab pressed from Edit is not tested on its own (Add event and the event page are) |
| Season page | COVERED | M schedule-stack:296 (focus on **See schedule**) |
| Season schedule | PARTIAL | M season-schedule:140 (title focus, All divisions selected), stack 5 and 6. "Restores its scroll position" untested (see US2-4) |
| Event page | COVERED | M event-page:75; schedule-stack:225, 250, 326, 468 (from a notice, Back to Activity), 499; activity-urgent:240 and notice-detail-schedule:42 (deleted or unseen event opens the schedule or nothing) |
| Cancel sheet | COVERED | M cancel-sheet:45, 160-193; schedule-stack:526 (not a route) |
| Delete confirmation | COVERED | M event-page:220-259 |
| Coach team page | COVERED | M schedule-stack:348 (stack 7), 546 (006's route still works); schedule-card:231 |
| Team schedule | PARTIAL | M team-schedule:70 (focus, starts at this week); schedule-stack:390, 499. "Restores its scroll position" untested. From an "added" notice: notice-detail-schedule:42 (href) and stack 12 |
| Child page (Next box) | COVERED | M schedule-stack:390 (stack 9: focus on **See schedule**); next-box |
| Leaving: Admin from Add event, event page, season schedule | COVERED | M schedule-stack:326, 583 |
| Leaving: Teams from a coach view | COVERED | M schedule-stack:499 (stack 12) |
| Leaving: Kids from a guardian view | UNCOVERED | Add to schedule-stack: guardian child -> team schedule -> Kids pressed again -> ['/kids'] (stack 9 and 10 end at Kids by Back or lost access, not by the tab) |
| Leaving: lost access, coach | COVERED | M schedule-stack:371 (stack 8), team-schedule:206 |
| Leaving: lost access, guardian | COVERED | M schedule-stack:415, 427; team-schedule:218 |
| Leaving: lost access, admin ("You no longer have access to schedules for <org>.") | UNCOVERED | The sentence is in `apps/mobile/src/features/schedules/wording.ts:251` and `lostAccess.ts` (admin case) and no test references it. Add to schedule-stack (or schedule-card and add-event): an admin whose 404 arrives on the team schedule, an event page and the Add event form announces exactly that sentence with the org name from the last good load, and goes `back()` (not the Admin root). Pair with a seeded present case |

## Changed after approval

| Date and change | Status | Tests |
|---|---|---|
| Gold's practices in the example data; SC-004's urgent example | COVERED | The world seeds Gold's practices (API `_schedule-util.ts`, DB `seed_all_011`); API org:143, 273 |
| Archiving a season with events to come is allowed, schedules read-only | COVERED | API consistency:215; org:330; DB 094 §4 (archive_season) |
| Deleting a cancelled event sends no notice and is never urgent; confirm text | COVERED | API ccd:178 (no notice, audit entry kept); M event-page:236 (text). Never urgent when the cancelled event starts within 24 hours: UNCOVERED in a narrow sense; add to ccd: cancel then delete an event starting within 24 hours, assert no notice and no pinned row. DB 092 §5 may hold it (not re-read line by line) |
| Admin lost-access sentence | UNCOVERED | As the nav row above |
| Account switch also records the v2 wording on the phone | PARTIAL | M teams-reask:205-225 test the Account switch records consent under `push.staff_notices.v2` and shows the new hint. Nothing asserts `ADULT_KEYS.staffPushPromptVersion` is stored by the switch (`account/index.tsx:110`). Add to teams-reask "Account switch": turn it on, then `device.secureStore.get(versionKey())` is V2; turn it off (a no) stores V2 too; then `openGate` shows no prompt. Also no test that a failed record leaves the version unset |

## Known items checked on request

| Item | Result |
|---|---|
| Account switch stores `staffPushPromptVersion` | PARTIAL: see above, no test yet |
| Notice detail's four schedule targets | COVERED: M notice-detail-schedule:52 (`it.each`: team_event, team_schedule, child_event, child_schedule; each button's id, href and origin mark) and :84 (none: no button). Passes (6 suites, 121 tests with the neighbours) |
| Admin lost-access sentence | UNCOVERED |
| Delete of a cancelled event sends no notice | COVERED: API ccd:178 (counts `schedule_event_removed` before and after; audit kept); M event-page:236 |
| Unread urgent beyond 20 stay in items | PARTIAL: API notices:392 pins 20 of 22 and asserts the 20 and their order, but never asserts the two over the cap are in `items`, and R6 (:345) pages only 5 urgent rows. Add: after the 22 saves, assert the two oldest ids are in `items` (this or a later page) and not in `pinned`, and every id appears once. The query comment (`notices.ts:160`) says items exclude exactly the pinned rows |
| Guardian opted out of guardian_notices gets no push | COVERED: API push:223 (Bob: notice in Activity, outbox `skipped_no_consent`, nothing sent; Alice and Kendra in the same save are sent). pgTAP 092 §7 (consent check) not re-run |
| SC-007 clock change | PARTIAL: see SC-007 |

## Counts

Acceptance scenarios (37): 36 COVERED, 1 PARTIAL (US2-4), 0 UNCOVERED.
Edge cases (15): 14 COVERED, 0 PARTIAL, 1 UNCOVERED (game between two org teams).
FR (18): 17 COVERED, 1 PARTIAL (FR-008).
SC (8): 3 COVERED (SC-004, 005, 006), 2 PARTIAL (SC-007, SC-008, the latter also DEFERRED), 3 DEFERRED (SC-001..003).
Navigation and focus (nineteen rows incl. leaving controls): 14 COVERED, 2 PARTIAL (season schedule scroll, team schedule scroll), 2 UNCOVERED (Kids tab re-press, admin lost-access sentence); the Edit-from-Admin-tab note is minor.
Changed after approval (5): 3 COVERED, 1 PARTIAL (Account switch store), 1 UNCOVERED (admin lost-access sentence).
Known items (7): 3 COVERED, 2 PARTIAL (version store, unread urgent over 20), 1 PARTIAL (SC-007), 1 UNCOVERED (admin sentence).

## Gaps, in order of weight

1. UNCOVERED: admin lost-access sentence "You no longer have access to schedules for <org>." (the code is in `lostAccess.ts`; no test). Missing: M test on the admin team schedule, event page and Add event form (404 -> announcement and `back()`).
2. PARTIAL: Account switch records the v2 wording but no test asserts `staffPushPromptVersion` is stored (and a failed record stores nothing). Missing: M teams-reask Account tests.
3. PARTIAL: unread urgent notices beyond 20 stay in `items`: API notices:392 never asserts the overflow is in `items`.
4. PARTIAL: SC-007 above the DB: no screen or API read of Nov 4 and Nov 11 practices.
5. PARTIAL: scroll restoration for the season schedule and the team schedule (nav contract, US2-4).
6. UNCOVERED: Kids tab re-pressed from a guardian schedule view returns to the Kids root.
7. UNCOVERED: a game between two org teams are two independent events.
8. PARTIAL: FR-008 data-driven permission: no test grants the practice permission to the assistant position by data.
9. Narrow: cancel-then-delete within 24 hours is never urgent (check DB 092 §5 for it; no API test).

## Weak tests

- M tests run against `fake-api/schedules.ts`, so they prove screen behavior and wording but not server behavior. The server's coverage is in the API and pgTAP tests.
- The `[...]` headers of several M files still say "Excluded from jest and tsc until T0xx lands"; the files run in jest today (checked), so the notes are stale text, not a hidden exclusion. Check the `scripts/verify` exclusion list and remove the notes.
- `schedules-race` is 100 requests in 10-block `describe`s; it is the sort of test that fails only under load. Re-run alone if it times out; do not raise the limit first.
- The e2e flows prove nothing until run. Time-sensitive delivery is proven by unit message shape only (assumption in the spec).
