# Tasks: 011 Schedules

**Input**: `specs/011-schedules/` (spec, plan with "Answers (user, 2026-12-06)", research F1–F16 and R1–R27, data-model, contracts/api.md, quickstart)
**Tests**: required (constitution: tests first; spec SC-004–SC-007; Principles I, II, IV, V, VII). Stage 4 (testers, write mode) writes the tasks marked 🧪 before implementation, **grouped by layer** in Phase 2 so separate testers can run in parallel. Each implementing lane makes its tests pass and removes its own `TEMPORARY (stage 4 → 6)` exclusions as its modules land; T077 removes whatever is left, and `scripts/verify` refuses any leftover marker (`no_stage4_markers`).

Format: `- [ ] Txxx [P?] [USn?] description (file path)`. [P] = different files, no dependency on an unfinished task. Setup, Foundational, Polish and Stage-6 tasks carry no story label; a Phase 2 test task carries the story it mainly serves.

**No task runs a simulator or Maestro** (paused since 2026-12-01). E2E flows are written and checked statically (`e2e:validate`, `test:unit`), and listed unrun at wrap-up.

Pins are numbered **P1–P98** in "Pins found (stage 3)" at the end. Each task that must edit one names it.

Only the orchestrator edits this file.

## Lanes (single owner per file; plan "Implementation lanes")

| Lane | Owns (file boundary) | Starts |
|---|---|---|
| **Contracts + domain** | `packages/contracts/**` (owns `api/index.ts`, `PERMISSION_KEYS`, `NOTICE_KINDS`, `ORG_AUDIT_ACTIONS`, `SM_CODES`, `SM_MAPPING`, `API_ERROR_CODES`, `ApiErrorSchema`, `push.ts`, `push-registrations.ts`), `packages/domain/**` | first; one commit (T040–T043) |
| **DB** | `supabase/**`: migrations 67–69, `supabase/tests/database/**` incl. `00001_helpers.sql`, `supabase/tests/pending-011/**` once handed over | T001 at once; T044+ in parallel with the contracts lane (enum labels must match the contracts commit) |
| **API-A (schedules)** | `apps/api/src/routes/{schedules,team-schedule,child-schedule,withConflict}.ts`, `apps/api/src/app.ts`, `apps/api/src/db/queries/schedules.ts` (new), `apps/api/src/db/errors.ts`, **`apps/api/vitest.config.ts` and `apps/api/tsconfig.json`**; tests `apps/api/test/integration/{_schedule-util.ts, schedules-{org,repeat,change-cancel-delete,race,consistency,coach,guardian,isolation}.test.ts}`, `apps/api/test/unit/{db-errors,schedule-errors}.test.ts`; pin edits in `apps/api/test/integration/{staff-invite,staff-page,office-staff-access}.test.ts` | after the contracts commit; integration tests need the DB lane's migrations |
| **API-B (notices, push, activity, consent)** | `apps/api/src/db/queries/{notices,admin}.ts`, `apps/api/src/routes/notices.ts` (the `pinned` first page; not named in the plan, see "Plan inconsistencies" 7), `apps/api/src/routes/push-registrations.ts` (consent schema use), `apps/api/src/push/{build-message,dispatcher}.ts`; tests `apps/api/test/integration/schedules-{notices,push}.test.ts`, `apps/api/test/unit/{push-message,push-urgent}.test.ts`; pin edits in `apps/api/test/integration/{staff-notices,office-staff-remove}.test.ts`. Reads `_schedule-util.ts` (API-A's) without editing it. **Does not edit the two API config files**: runs its excluded files by explicit path, and API-A removes its entries (T073) | after the contracts commit; DB |
| **Mobile-A (schedules UI)** | `apps/mobile/src/features/schedules/**` (new), `apps/mobile/src/ui/{TimeField.tsx,index.ts}`, every new route file, `apps/mobile/src/app/(tabs)/admin/_layout.tsx`, `apps/mobile/src/app/(tabs)/teams/_layout.tsx`, the `[teamId].tsx` → `[teamId]/index.tsx` move, `features/staff/TeamPage.tsx`, `features/coach/CoachTeamPage.tsx`, `features/seasons/SeasonPage.tsx`, `features/registration/SeasonsCard.tsx`, `src/api/keys.ts`, **`apps/mobile/jest.config.js` and `apps/mobile/tsconfig.json`**; tests `apps/mobile/test/fake-api/{schedules,index}.ts`, `test/screens/{schedule-card,add-event,repeat-preview,event-page,cancel-sheet,season-schedule,team-schedule,next-box,schedule-stack}.test.tsx`, pin edits in `coach-team`, `coach-roster`, `my-teams`, `child-seasons*`, `season-page`, `team-page` tests | after the contracts commit |
| **Mobile-B (notices, consent, refusals, config)** | `apps/mobile/src/app/(tabs)/activity/{index,[noticeId]}.tsx`, `features/notices/{noticeText,openNotice}.ts` (route strings verbatim from contracts "Routes"), `features/coach/{TeamsGate,StaffNotificationsPrompt}.tsx`, `features/coach/wording.ts`, `src/push/registration.ts`, `src/auth/secure-storage.ts`, `app/(tabs)/account/index.tsx`, `app/admin-invite/accept.tsx`, `features/teams/{TeamForm,TeamHasEventsDialog}.tsx`, `features/seasons/{EditSeason,SeasonEventsOutsideDialog}.tsx`, `src/api/client.ts`, `apps/mobile/app.config.ts`; tests `test/fake-api/{notices,admin}.ts`, `test/{fixtures,admin-fixtures,office-support}.ts`, `test/screens/{schedule-notice-text,activity-urgent,teams-reask,app-config-time-sensitive,team-form-events,edit-season-events}.test.tsx`, pin edits in `teams-notifications-prompt`, `admin-accept-invite`, `office-invite-accept`, `staff-invite-step1`, `staff-invite-step2`, `staff-page` tests. **Does not edit the two mobile config files** (Mobile-A removes its entries, T070) and never edits `features/coach/CoachTeamPage.tsx` | after the contracts commit only |
| **E2E** | `e2e/**`: `e2e/flows/sched-011-*.yaml`, `e2e/runner/{plans-011,plans,validate}.ts`, `e2e/runner/temporary-011.ts`, `e2e/runner/harness.ts` helpers, and `e2e/flows/TESTIDS.md` **after** the mobile tester's T022 hands it over | after T022 (the shared id list); validated statically only |
| **Docs** | `docs/adr/**` status lines, `docs/release-blockers.md`, `specs/011-schedules/plan.md` "Measurements", `specs/011-schedules/verification/**` (T001 writes the first Measurements row in plan.md; Docs owns that section after) | wrap-up |

Order:
1. T001 (DB, setup) at once.
2. Stage 4: Phase 2's testers, by layer, in parallel. **Inside the mobile/e2e pair, T022 (the shared id list) comes first**, then the mobile component tests (T023–T032), then the e2e flows (T033–T039), which use T022's ids and the component tests' ids verbatim (010 retro).
3. The contracts and domain commit (T040–T043).
4. Then **DB ∥ API-A ∥ API-B ∥ Mobile-A ∥ Mobile-B ∥ E2E**. The first task of each app lane (T048–T051) brings that lane's existing tests in line with the contracts commit. Until it lands, `scripts/verify --quick` is red only in that lane's files (a compile error in `noticeText.ts` and `openNotice.ts` after the contracts commit is Mobile-B's, T051).

### Stage-4 exclusions (each marked `TEMPORARY (stage 4 → 6)`)

| Exclusion | Added by | Removed by |
|---|---|---|
| `packages/contracts/vitest.config.ts` and `packages/domain/vitest.config.ts` (temporary files with `test.exclude`), and the same paths in each package's `tsconfig.json` `exclude`: `packages/contracts/test/schedules.test.ts`, `packages/domain/test/{schedule,scheduleActivity}.test.ts` | T002 (tester) | contracts lane, T043 (deletes both temporary files) |
| `apps/api/vitest.config.ts` `exclude` + `apps/api/tsconfig.json` `exclude`: `test/integration/_schedule-util.ts`, `test/integration/schedules-*.test.ts`, `test/unit/{schedule-errors,push-urgent}.test.ts`. New cases live in **new** files only (analysis F3 of 010), never in an existing test file | T010, T021 (tester) | API-A per file: `schedule-errors` (T048); `_schedule-util`, `schedules-repeat` (T052); `schedules-org` (T058); `schedules-change-cancel-delete`, `schedules-race` (T060); `schedules-coach` (T065); `schedules-guardian` (T068); `schedules-consistency` (T071); `schedules-isolation` (T073). API-B's `push-urgent` (T049), `schedules-notices`, `schedules-push` (T061): API-B proves them green by explicit path and API-A removes the three entries in T073 |
| `apps/mobile/jest.config.js` `testPathIgnorePatterns` + `apps/mobile/tsconfig.json` `exclude`: `test/fake-api/schedules.ts` and every new screen test of T024–T032 | T023 (tester) | Mobile-A per file: `fake-api/schedules` (T050); `schedule-card` (T054); `add-event`, `repeat-preview` (T055); `season-schedule` (T059); `event-page`, `cancel-sheet` (T062); `team-schedule`, `next-box` (T069); `schedule-stack` (T070). Mobile-B's files (`schedule-notice-text` T051, `activity-urgent` T063, `app-config-time-sensitive` T064, `teams-reask` T067, `team-form-events`, `edit-season-events` T072): Mobile-B runs each by explicit path with `pnpm --filter @sm/mobile exec jest --testPathIgnorePatterns=/node_modules/ <file>` and Mobile-A removes the entries in T070 |
| `e2e/runner/temporary-011.ts`: the test ids the seven flows select that no screen renders yet, read by `e2e/runner/validate.ts` | T033 (tester) | E2E lane shrinks it as ids render; T075 deletes it and its read |
| pgTAP: no exclusion. The tester writes into `supabase/tests/pending-011/`, which `scripts/verify` doesn't run | T003–T009 (tester) | DB lane moves the files in T047 |

---

## Phase 1: Setup

- [x] T001 DB lane (plan Risk R1; feature skill stage 3 step 2). On a fresh `pnpm exec supabase db reset` at main's migrations through 66 (stack started with the `-x …` set from `CLAUDE.md`):
  - dump `pg_get_functiondef` to the scratchpad (never into the repo, never copied from migration files) for the ten re-created functions: `authz.my_team_ids_with`, `app.assert_role_definitions`, `ops.role_definition_json`, `ops.define_role`, `app.update_team`, `app.archive_team`, `app.delete_team`, `app.update_season`, `app.dispatch_claim`, `app.record_consent_for`; also `app.write_roster_audit` (template for `write_schedule_audit`) and `app.notice_purpose` (proves it is unchanged);
  - dump `pg_get_constraintdef` of `audit.entry`'s `entry_action_check`, and the policy texts of `team`, `team_assignment`, `season_registration`, `notice` and `audit.entry` (must be unchanged after 69; pins P42, P44);
  - **baseline for the new pgTAP world** (`tests.seed_schedules`): time `pnpm exec supabase test db` on this fresh reset, one run, nothing else running tests, with `uptime` load averages at start and end; record it as the first row of a new `## Measurements` section in `specs/011-schedules/plan.md` (010's suite time was not comparable: plan 010 "Measurements"). If the load is high, record the run and call it not comparable; don't re-run the suite to chase a time (memory: no timing reruns under load).

## Phase 2: Tests first (stage 4, testers in write mode, by layer)

Each layer is one tester. Layers run in parallel, except that the e2e tester starts after T022 and reads the component tests' ids.

### 2a. Contracts and domain (tester: packages)

- [x] T002 🧪 [P] Contracts and domain tests, new files only:
  - `packages/contracts/test/schedules.test.ts`: `ScheduleEvent` refuses an extra key (`createdBy`, `startsAt`) and `SeasonScheduleRow` too; `AddEventsRequest` refinements (repeat on a game, `date` with a repeat, no `date` without one, game without opponent or homeAway, practice with opponent); `RepeatRule` duplicate weekday; `CancelEventRequest` Other rule both ways; `EventPatch` empty refused; `PushMessage` with and without `interruptionLevel: "time-sensitive"` (any other value refused); `NoticesResponse` with `pinned` (≤ 20) and without; `NoticeItem` without `urgent` still parses; the four `NoticeTarget` shapes; `SM047`–`SM050` mapping to 409 codes and `ApiErrorSchema.error.eventCount`; `SCHEDULE_PUSH_WORDINGS` equals `["push.staff_notices.v2", "push.staff_notices.invite.v2"]`; the four `STAFF_PUSH_BODIES` texts verbatim from contracts/api.md;
  - `packages/domain/test/schedule.test.ts`: every row of contracts/api.md "Wording" that `schedule.ts` produces (`dayLabel`, `dayLabelLong`, `timeLabel`, `timeRange` with one meridiem and with two, `eventTitle`, `eventLine`, `reasonLabel`, `changedText` per field incl. "no Arrive by time", `historyLine` incl. "You", `weekGroups` Monday–Sunday boundaries with "This week · Sep 6 – 12", "Next week · Sep 13 – 19", "Week of Sep 20"); SC-007: `timeLabel("18:00")` is "6:00 PM" for events dated Nov 4 and Nov 11, 2027 (no `Intl`, no `Date` time-zone math);
  - `packages/domain/test/scheduleActivity.test.ts`: `scheduleNoticeSentence` for all eight kinds (admin "Boerne Youth Chargers …" and coach "Coach Luis Ortega …"; added 1 game, added 1 practice, added n; changed with each field's "now X (was Y)" joined by "; "; cancelled with each reason lower case and Other as typed; removed); `orgActivitySentence` for the four `team_event.*` actions incl. "You …", never "made a change" (P66);
  - the temporary `packages/contracts/vitest.config.ts` and `packages/domain/vitest.config.ts` and the `tsconfig.json` `exclude` entries, each marked `TEMPORARY (stage 4 → 6)`.

### 2b. pgTAP (tester: database), into `supabase/tests/pending-011/`

- [x] T003 🧪 [P] `supabase/tests/pending-011/helpers-011.sql` and `supabase/tests/pending-011/patches.md`:
  - helpers (to paste into `00001_helpers.sql`): `tests.matrix_tables()` rows `(37, 'app.team_event')`, `(38, 'app.role_position_permission')`; the two new matrix columns for all 26 personas (`team_event` 0 and `role_position_permission` 1 for every persona with a session; 42501 for anon, service_role, sm_operator, api_service; writes 42501 everywhere); `permission | role | role_permission` from `'14','5','17'` to `'18','5','20'` in every persona row (P28, P29); `tests.seed_schedules()` (data-model §8 "The 011 world", built only through the public commands, on top of `seed_rosters()`), `seed_schedules_or_diag()`, `seed_all_011()`, `tests.event_id(team text, n int)`, `tests.event_version(uuid)`, `tests.past_event(...)` (inserts an ended event as the owner with its audit entry in the same transaction). The matrix's `team_event` cell is 0 by construction in `seed_world`; 090 runs the persona × `team_event` × 4-ops loop on `seed_schedules` with non-zero expected counts (data-model §8);
  - `patches.md`: the exact edit for every DB pin P1–P53 marked "edit", by file and line, and a one-line "check only" note for the others; plus the new assertions data-model §8 lists for `010`, `024`, `032`, `039`, `044`, `053`, `060`, `061`, `064`, `067`, `071`, `072` (e.g. `067`: move/archive → `SM047` after `SM046`, delete → `SM047` before `SM032`; `064`: `SM048` with the count; `071`: a coach on v1 gets `skipped_no_consent` for schedule kinds and `staff_assigned` still sent).
- [x] T004 🧪 [P] [US1] `supabase/tests/pending-011/089_schedule_invariants.sql`: every CHECK of data-model §2.6; the derive trigger (immutable columns `SM009`, in-season `date:outside_season`, archived season `SM026` / team `SM030`, frozen cancelled `SM050` and ended `SM049` rows); `app.org_local_instant` at 01:59, 02:00, 02:59, 03:00 on 2027-03-14 (the gap: null for 02:00–02:59) and 00:59, 01:00, 01:59, 02:00 on 2027-11-07 (01:30 is the `-05:00` reading), and 18:00 on Nov 4 and Nov 11 (SC-007); `bump_team_event_version` per column (notes bumps the version too; nothing else changes `updated_at`).
- [x] T005 🧪 [P] [US4] `supabase/tests/pending-011/094_position_permissions.sql`: `my_team_ids_with('own_team_practices.manage')` gives luis (head) Navy and not kendra (assistant); `set_staff_position` moves it at once; ended assignment, archived team or season → none; `has_permission`, `holds_permission`, `my_org_ids_with` never return the org for a position-only permission, and every `'org'` command gives luis `SM001`; every other caller of `my_team_ids_with` returns the same rows on `seed_world` as before (plan Risk R3); the `assert_role_definitions` refusals of data-model §2.3: the eight refusals live in `024` (patches.md); 094 doesn't repeat them (`024` also holds rule 8, "`own_team_schedules.read` is never granted by position").
- [x] T006 🧪 [P] [US1] `supabase/tests/pending-011/091_commands_schedule.sql`: each command's checks in research R20's order; replay on `addId` (same org returns `replayed`, writes nothing; another org `SM009`); the repeat (20 dates for SC-004's pattern relative to the seed; 120 accepted; 121 → `untilDate:too_many:121`); `date:past` / `firstDate:past`; coach on a game, assistant, other team → `SM001` (US4-4); coach, stale version, on a game → `SM001` (the game refusal comes in step 1, before the version); version first (a stale unchanged save is `SM022`); an unchanged save writes nothing; `preview_practices` issue order and counts with an issue.
- [x] T007 🧪 [P] [US3] `supabase/tests/pending-011/092_schedule_audit_notices.sql`: one entry per save with data-model §4's columns, payloads and `team_event_ids`; notices one per person, actor excluded, two children → one notice with both `childFirstNames`, guardian-and-coach → only the guardian notice, team with no players / no coach; notes-only → 0 notices and 1 entry; urgent before/after 24 h on change (either side), cancel, delete, never on add; deleting a non-cancelled event to come sends the "removed" notice (urgent within 24 h); deleting an already-cancelled event sends no notice and is never urgent (1 entry, 0 notices); `notice_purpose` of all eight kinds (unchanged function, P31); `dispatch_claim` returns `urgent`; a coach on `push.staff_notices.v1` → `skipped_no_consent` for the schedule kinds and sent for `staff_assigned`; on v2 → sent (SC-006, FR-016).
- [x] T008 🧪 [P] [US2] `supabase/tests/pending-011/093_schedule_reads.sql`: result types pinned for every read in data-model §3.4 (columns E have no adult id and no audit timestamp); counts (`to_come`, `games_to_come`, `cancelled_to_come`, `past`) incl. an in-progress event counted as to come (R5); the Next box with a cancelled first event (`next_open`); `changed_was` hidden once ended; location suggestions top 5 by count, org-scoped, most recent spelling; history oldest first, only this event's changes, `[]` for added and cancelled; season schedule order `(starts_at, lower(team name), raw team name, id)`, keyset paging, `p_past` gives ended and to come in one list, oldest first; `team_event_history.on_date` org-local; `team_event_detail.my_name`/`my_role_label`; `team_event_last_change` hides the name from a coach unless `is_me`.
- [x] T009 🧪 [P] [US5] `supabase/tests/pending-011/090_schedule_isolation.sql`: `seed_schedules` personas × `team_event` × 4 ops and × every read of data-model §3.4 (090 runs the persona × `team_event` × 4-ops loop on `seed_schedules` with non-zero expected counts: the 030 matrix cell is 0 by construction, so this is the non-vacuous proof); SC-005's named checks (data-model §8 "Named checks in `090`") over the three orgs (Chargers and Mustangs in leagues, standalone Wimberley); gus and olga `SM001` everywhere; priya, tom, carla, rex, cody `SM001` from every read and 0 rows; 0 History rows for any coach or guardian.

### 2c. API (tester: API), integration files excluded until their routes land

- [x] T010 🧪 API scaffolding:
  - `apps/api/test/integration/_schedule-util.ts`: `scheduleWorld(w, tag)` built on 010's `rosterWorld` (`_roster-util.ts`) plus `regWorld`'s guardians, with Navy's head (luis) and assistant (kendra), Gold's head (ray) and an admin who is head coach of another team (staff-notices' `marcus` pattern, spec US4-7); dates relative to `org_today`; URL builders for the admin, coach and guardian paths; `addEvents`, `preview`, `changeEvent`, `cancelEvent`, `deleteEvent`, `teamSchedule`, `eventDetail`; `scheduleNotices(actor)` filtering kinds `schedule_event_` and `staff_schedule_event_`; `consentV1(w, actor)` that inserts a `push.staff_notices.v1` consent **through SQL** (`app.record_consent_for` still accepts v1, the API's `RecordConsentRequest` no longer does: P71); `pastEvent(w, …)` (owner insert + audit entry, as quickstart step 7);
  - `_schedule-util.ts` exports `expectHidden(res, control)`: every 404 or 0-row assertion is paired, in the same `it`, with a positive control on the same endpoint (the owner or admin gets 200 with ≥1 event), because an unbuilt route already answers 404 `not_found`;
  - the stage-4 entries in `apps/api/vitest.config.ts` `exclude` and `apps/api/tsconfig.json` `exclude` (table above).
- [x] T011 🧪 [P] [US1] `apps/api/test/integration/schedules-org.test.ts` (describe blocks US1 and US2): SC-004 relative to `orgToday` — Navy card `toCome` 28, `gamesToCome` 9; preview `count` 20 with the server's first and last dates; Gold "Changed: was 10:00" (`changed.was.startTime`); assert the card counts after a non-urgent cancel (more than 24 h ahead); assert urgency on a separate event that starts within 24 h of the fixed clock; every `upcoming[]` item parses with the strict `ScheduleEvent`; `event-form` `locations` most used first; US1-5/US1-6 refusals as 422 `fields` (incl. `untilDate: "after_season_end"`, `endTime: "before_start"`, `arriveTime: "after_start"`); US1-7 archived team or season → `can.addGame/addPractice` false and writes 409; US2 season schedule order, filters, counts following filters (to-come counts with or without past), `?past=true` ended and to come in one list, oldest first, `nextCursor` paging over 200 rows, `summary`; a registrar gets 404 on all of them. Every negative case uses `expectHidden`.
- [x] T012 🧪 [P] [US1] `apps/api/test/integration/schedules-repeat.test.ts`: 120 accepted, 121 → 422 `untilDate: "too_many"` with `eventCount: 121`; all or nothing; replay of the same body → 200 `replayed: true`, one audit entry; the same `addId` in another org → 422; `date:past`/`firstDate:past`; each practice changeable alone afterwards (FR-003).
- [x] T013 🧪 [P] [US3] `apps/api/test/integration/schedules-change-cancel-delete.test.ts`: PATCH / cancel / delete per contracts (versions, `EventVersionResponse`, 204); `event_ended`, `event_cancelled` (delete allowed when cancelled), `season_archived`, `team_archived`; 410 for an event on another team or gone; History oldest first with `isMe`; notes-only change → 200, no notice; `withinDay` and `audience` counts excluding the caller; deleting a cancelled event → 204 and no notice; deleting a non-cancelled event to come → the "removed" notice (urgent within 24 h); `edit_conflict` body `{changedBy: {name, isMe}, changedAt}` and no `current`.
- [x] T014 🧪 [P] [US3] `apps/api/test/integration/schedules-race.test.ts`: 50 parallel pairs (admin and head coach on one practice) → exactly one 200 and one 409 each; 50 pairs of the same `addId` → one 201 and one 200 `replayed`, one set of events.
- [x] T015 🧪 [P] [US4] `apps/api/test/integration/schedules-coach.test.ts`: luis `can.addPractice` true, `can.addGame` false; adds, changes, cancels, deletes a practice incl. one the org added; a game → 404 for every write and `can` all false; coach, stale version, on a game → 404 (not 409); kendra: every write 404, `audience` null, `history` null; Gold → 404 for both; ex-coach (ended assignment), archived team/season → 404 (US4-6); a coach's 409 has `changedBy: null` unless it was them (R24); the admin who is head coach elsewhere gets the coach view on Teams paths and the admin view on admin paths (US4-7); guardians' notice reads "Coach Luis Ortega …" (`actorRoleLabel` from role data, not a literal). Every negative case uses `expectHidden`.
- [x] T016 🧪 [P] [US5] `apps/api/test/integration/schedules-guardian.test.ts`: `GET /v1/children/{id}/schedules` `next` and `nextOpen` with a cancelled first event; `hasPast`; the child's team schedule and event (`history: null`, `audience: null`, every `can` false); another team, another family, the child taken off the team (010 `setTeam` null) or withdrawn (009) → 404 on the next load (US5-5); a child in two orgs has two items; a team rename shows on the next load with no notice (US6-5); after the org changes league (`setOrgLeague`, i.e. `ops.set_org_league`), the schedule is unchanged. Every negative case uses `expectHidden`.
- [x] T017 🧪 [P] [US6] `apps/api/test/integration/schedules-consistency.test.ts`: archive and move with events to come → 409 `team_has_events` with `eventCount` (non-cancelled to come), players first (`team_has_players`); delete with any event → 409 `team_has_events`; a team whose events are all cancelled archives; season date change leaving events outside → 409 `season_events_outside` with `eventCount` (Navy's 2 in the spec example), a change that keeps all inside saves; an archived season's schedules stay readable and refuse writes (US6-4).
- [x] T018 🧪 [P] [US3] `apps/api/test/integration/schedules-notices.test.ts` (SC-006, FR-013–FR-015): per save one notice per guardian and coach, actor excluded, deduplicated; params whitelisted (no contact or birth date); `urgent` sent on every item; `pinned` on the first page only (unread urgent, newest first, ≤ 20), and `items` exclude them on every page: page through 3 pages with pinned rows opened between pages, no duplicates or gaps (plan Risk R6); after `POST /v1/notices/{id}/read` the row is in `items`; targets `team_event` / `team_schedule` / `child_event` / `child_schedule` / `none` per contracts "Notices" (added → schedule, removed → schedule, a coach who is also an admin opens the event, not the org: R17); org activity lines for the four actions with `schedule` and "You …"; assert the admin's activity includes the `team_event.added` line before asserting the registrar's lacks it; `team_event.*` dropped for a reader without `schedules.read`.
- [x] T019 🧪 [P] [US3] `apps/api/test/integration/schedules-push.test.ts`: guardians' push body is `PUSH_BODY`; coaches' the four `STAFF_PUSH_BODIES`; urgent → `interruptionLevel: "time-sensitive"`, non-urgent → the key absent; a coach whose consent is v1 (`consentV1`) gets no schedule push (`skipped_no_consent`) and still gets `staff_assigned`; v2 and invite.v2 → sent; an opt-out stops both; a guardian with `guardian_notices` opted out → `skipped_no_consent` for `schedule_event_*`; no name, team or time in any message (ADR 0008).
- [x] T020 🧪 [P] [US4] `apps/api/test/integration/schedules-isolation.test.ts` (SC-005, FR-011): copy `world()` from `rosters-isolation.test.ts` into `_schedule-util.ts` as `isolationWorld()` (`rosters-isolation.test.ts` untouched), with coaches, registrar, treasurer and league admin, and with the Mustangs joined to hal's league through `setOrgLeague(w, mustOrgId, mustLeagueId, halLeagueId)` (`apps/api/test/integration/_util.ts:940`, `ops.set_org_league` as the operator), so two orgs share a league and Wimberley stays standalone (SC-005); no new shared world beyond this copy (feature skill stage 3 step 2). Every negative case uses `expectHidden`. 0 events outside FR-008–FR-011 on every endpoint; 0 writes from assistants, other teams' coaches, a head coach on a game; 0 History for coaches and guardians; every 200 body parses with the strict schemas; an org admin passing another org's team id under his own org id → 404/410.
- [x] T021 🧪 [P] API unit tests in **new** files (not `db-errors.test.ts` / `push-message.test.ts`, which run unexcluded): `apps/api/test/unit/schedule-errors.test.ts` (`SM047`/`SM048` detail → `eventCount`, a bad detail adds none; `SM049`/`SM050` → 409; the `SM009 field:reason[:n]` regex → 422 `fields` and `eventCount`; 010's `SM009` details `closeDate`, `already_open`, `needsDivision`, `no_default_role` keep their mapping) and `apps/api/test/unit/push-urgent.test.ts` (`buildPushMessage` with `urgent: true` adds exactly `interruptionLevel: "time-sensitive"`; `urgent: false` or absent leaves the 006 message byte-identical; every `NOTICE_KINDS` entry gets `pushBodyFor(kind)`); add both to the exclusions.

### 2d. Mobile (tester: mobile). T022 first; the e2e tester waits for it

- [x] T022 🧪 **Shared test-id list, before any other mobile or e2e test task**: a new `## 011 Schedules test ids` section in `e2e/flows/TESTIDS.md`, in 006/010's style, naming every id the component tests and the seven flows select: the admin and coach Schedule cards (`schedule-card`, `schedule-heading`, `schedule-counts`, `schedule-row` with text, `schedule-add-event`, `schedule-add-practice`, `schedule-see-all`, `schedule-empty`, `schedule-coach-line`), Add/Edit event (segments, every field, repeat switch and day toggles, preview count and summary, location chips, `-save`, `-cancel`, field errors), the event page (title, lines, History card and rows, `event-edit`, `event-cancel`, `event-delete`, delete `ConfirmDialog` ids), the cancel sheet (reasons, Other field, audience line, urgent line, confirm, keep), season page card and season schedule (filters, Show past, day headings, rows), team schedule (week headings, rows, Show past), the Next box, the two refusal dialogs, Activity's urgent label, and the Teams-tab re-ask (006's `teams-notifications-*` ids, unchanged). Ids that list rows use a suffix pattern (`schedule-row-<eventId>`) as 010 did, since Maestro `id` is a full-match regex. The mobile tester owns this section until T075; the E2E lane owns it after.
- [x] T023 🧪 `apps/mobile/test/fake-api/schedules.ts` (authored here; Mobile-A owns it from T050): contract-typed routes for every endpoint in contracts/api.md (admin, coach, guardian, preview computed from the seeded rule's dates **as fixed data**, never a copy of the SQL rule), seeded per test; **by default no schedule state, so the new GETs answer 404 and every existing screen test (team-page, coach-team, coach-roster, season-page, child-seasons, roster-stack, …) renders as today** (P89); `edit_conflict` with `{changedBy, changedAt}`. Add the stage-4 exclusion entries in `apps/mobile/jest.config.js` and `apps/mobile/tsconfig.json` for this file and every new test file of T024–T032.
- [x] T024 🧪 [P] [US1] `apps/mobile/test/screens/schedule-card.test.tsx`: the admin card (heading, "28 to come · 9 games" as sent, `1 game`, omitted at 0, next three incl. a struck cancelled one with "Cancelled · Lightning", Add event, See full schedule, empty text, read-only when archived) and the coach card ("Games are set by <org>." for the head, "<org> sets the schedule." otherwise); a11y: heading is a header, rows say "Cancelled" in text, targets ≥ 44 pt. Each absent or hidden case is paired with a seeded present case in the same test (the fake API answers 404 for unregistered routes).
- [x] T025 🧪 [P] [US1] `apps/mobile/test/screens/add-event.test.tsx` and `repeat-preview.test.tsx`: Game first, Game/Practice segments exposing `selected`; head coach form with no segment; 422 `fields` shown beside each field with contracts' sentences; `addId` made at open and reused on retry; the announcement from `AddEventsResponse.added` then `back()`; the preview debounced 300 ms, "20 practices", the summary line, Save label "Add 20 practices", the issue sentences incl. "That makes 136 practices."; Edit mode (no segments, no repeat; "Saved." announced by the event page). a11y: headings have `accessibilityRole="header"` (History, Next, week headings, card titles); segments, reasons and day toggles expose selected/checked state; cancelled rows say "Cancelled" in text, not only strike-through; tap targets ≥ 44 pt; field errors are part of the field's accessibility label.
- [x] T026 🧪 [P] [US2] `apps/mobile/test/screens/season-schedule.test.tsx`: the season page card ("<n> events to come · <m> cancelled", hidden on 404 for a registrar); the season schedule's title, filters as screen state (`selected` exposed), counts as sent, day headings, rows with Home/Away, Changed and Cancelled, Show past, paging with `nextCursor`. Each absent or hidden case is paired with a seeded present case in the same test (the fake API answers 404 for unregistered routes).
- [x] T027 🧪 [P] [US3] `apps/mobile/test/screens/event-page.test.tsx` and `cancel-sheet.test.tsx`: the three variants (admin with History and buttons; coach with buttons only for a practice and `can`; guardian read-only); History lines incl. "You"; Delete confirm wording; the cancel sheet question by weekday, reasons, Other field (≤ 60), audience line variants incl. the both-zero sentence, the urgent line from `withinDay`, the notice preview from `@sm/domain`, "Cancelled. Families have been told."; 409 `event_ended` / `event_cancelled` sentences and refetch; `ConflictBanner` with a null name for a coach. a11y: headings have `accessibilityRole="header"` (History, Next, week headings, card titles); segments, reasons and day toggles expose selected/checked state; cancelled rows say "Cancelled" in text, not only strike-through; tap targets ≥ 44 pt; field errors are part of the field's accessibility label.
- [x] T028 🧪 [P] [US3] `apps/mobile/test/screens/schedule-notice-text.test.tsx` (all eight kinds through `noticeSentence`), `activity-urgent.test.tsx` (pinned rows first, the "Urgent" label visible and in the accessibility label "Urgent. Unread. …", guardian subtitle "Leo · 4:52 PM" and "Leo and Mia", an opened urgent row moves to its time place still marked Urgent, the four targets open the contracts "Routes" paths with `markOpenedFromActivity` first) and `app-config-time-sensitive.test.ts` (the entitlement `com.apple.developer.usernotifications.time-sensitive` is set for dev, e2e and prod and stripped for `personal`).
- [x] T029 🧪 [P] [US4] `apps/mobile/test/screens/teams-reask.test.tsx`: an adult whose stored `staffPushPromptVersion` is absent or v1 — "Not now" included — is asked again with the v2 text; answering records `push.staff_notices.v2` and stores the version; an adult on v2 or invite.v2 isn't asked; the invite ask records `push.staff_notices.invite.v2`; the Account switch records v2 and shows the new hint (contracts "Wording" rows "Teams-tab ask", "Invite ask", "Account"). The not-asked case seeds only `staffPushPromptVersion`, never `staffPushPromptAnswered`.
- [x] T030 🧪 [P] [US5] `apps/mobile/test/screens/team-schedule.test.tsx` (the three variants' titles and headers, week groups from `today`, rows with Changed and Cancelled, Show past newest first, lost access for coach and guardian with the sentences and `dismissTo` root) and `next-box.test.tsx` (next event line with day, the cancelled-then-`nextOpen` pair, See schedule, empty text, See schedule only with `hasPast`, matched by `registrationId`, nothing for a row with no team). Each absent or hidden case is paired with a seeded present case in the same test (the fake API answers 404 for unregistered routes). a11y: headings have `accessibilityRole="header"` (History, Next, week headings, card titles); segments, reasons and day toggles expose selected/checked state; cancelled rows say "Cancelled" in text, not only strike-through; tap targets ≥ 44 pt; field errors are part of the field's accessibility label.
- [x] T031 🧪 [P] [US6] `apps/mobile/test/screens/team-form-events.test.tsx` and `edit-season-events.test.tsx` (new files; the plan's test list has none for US6, see "Plan inconsistencies" 6): move and archive with a 409 `team_has_events` show "<team> has <n> events to come. …" (`1 event`), delete shows "… Archive it instead.", the players dialog first when both apply, OK only; Edit season with 409 `season_events_outside` shows "<n> events fall outside <Aug 3> – <Nov 7, 2027>. …" with the count from `error.eventCount`. a11y: headings have `accessibilityRole="header"` (History, Next, week headings, card titles); segments, reasons and day toggles expose selected/checked state; cancelled rows say "Cancelled" in text, not only strike-through; tap targets ≥ 44 pt; field errors are part of the field's accessibility label.
- [x] T032 🧪 `apps/mobile/test/screens/schedule-stack.test.tsx` (`stack-sim.ts`): plan "Navigation-stack tests" 1–14, each with its focus target and announcement; 14 also proves 006's `my_team` notice still opens the moved coach team page. Plus stack test 15: Add event → Admin tab re-press → `['/admin']`, nothing saved.

### 2e. E2E (tester: e2e), after T022; ids taken from T022 and the component tests verbatim

- [x] T033 🧪 E2E scaffolding: new `e2e/runner/plans-011.ts` (seeds and harness checks for the seven flows; harness helpers for adding, changing and cancelling events through the public API in `e2e/runner/harness.ts`; the US3 and nav-01 seeds put a season starting today so an event falls within 24 h); import and spread `PLANS_011` in `e2e/runner/plans.ts` (P92); new `e2e/runner/temporary-011.ts` (every id from T022 that no screen renders yet) and its read in `e2e/runner/validate.ts`'s unknown-id check, marked `TEMPORARY (stage 4 → 6)`. None of the seven flows is added to `REAL_SIGN_IN` (they use the session link; P93).
- [x] T034 🧪 [P] [US1] `e2e/flows/sched-011-us1-add-game-and-practices.yaml` (plan "Phone flows" 1; SC-001 asserted as one save).
- [x] T035 🧪 [P] [US2] `e2e/flows/sched-011-us2-season-schedule.yaml` (flow 2).
- [x] T036 🧪 [P] [US3] `e2e/flows/sched-011-us3-change-cancel-delete.yaml` and `e2e/flows/sched-011-nav-01-urgent-notice.yaml` (flows 3 and 7).
- [x] T037 🧪 [P] [US4] `e2e/flows/sched-011-us4-head-coach.yaml` (flow 4; SC-002's five taps counted; answers the Teams-tab re-ask through `_lib/open-teams.yaml`, which already handles it, P95).
- [x] T038 🧪 [P] [US5] `e2e/flows/sched-011-us5-guardian.yaml` (flow 5; SC-003's 3 taps).
- [x] T039 🧪 [P] [US6] `e2e/flows/sched-011-us6-team-refusals.yaml` (flow 6).

  Each flow: front matter with `Covers:` tags, `# RUNNER:` markers matching `plans-011.ts` checks one for one; `pnpm --filter @sm/e2e e2e:validate` and `test:unit` pass with the allowlist. **Not run.**

## Phase 3: Foundational (blocks every story)

### Contracts and domain (one commit, lands first; verbatim from contracts/api.md)

- [x] T040 [P] Contracts: new `packages/contracts/src/api/schedules.ts`, verbatim from contracts/api.md "New file", exported from `packages/contracts/src/api/index.ts`.
- [x] T041 Contracts: the "Changed schemas" rows, verbatim:
  - `packages/contracts/src/api/staff.ts`: `PERMISSION_KEYS` + the four keys in enum order (`RoleDefinition` unchanged);
  - `api/notices.ts`: `NOTICE_KINDS` + eight; `NoticeParams` + ten keys; `NoticeTarget` + four; `NoticeItem.urgent` optional; `NoticesResponse.pinned` optional; `PINNED_NOTICES_MAX = 20`;
  - `api/admin.ts`: `ORG_AUDIT_ACTIONS` + four; `OrgActivityItem.schedule` optional;
  - `src/errors.ts`: `SM047`–`SM050` in `SM_CODES`/`SM_MAPPING`, the four codes in `API_ERROR_CODES`/`HTTP_STATUS_BY_ERROR_CODE` (409), `ApiErrorSchema.error.eventCount`;
  - `src/push.ts`: four `STAFF_PUSH_BODIES` (so `PUSH_BODIES` follows), `PushMessage.interruptionLevel` optional literal;
  - `api/push-registrations.ts`: `STAFF_PUSH_CONSENT_WORDING_VERSION = "push.staff_notices.v2"`, `STAFF_INVITE_PUSH_CONSENT_WORDING_VERSION = "push.staff_notices.invite.v2"`, `SCHEDULE_PUSH_WORDINGS`; `RecordConsentRequest`'s staff variant follows the constants (v1 and invite.v1 now refused: P62, P71, P72).
- [x] T042 Domain: new `packages/domain/src/schedule.ts` (pure, no `Intl`: the "Wording" functions incl. `scheduleNoticeSentence`, `changedText`, `historyLine`, `weekGroups`), exported from `packages/domain/src/index.ts`; `packages/domain/src/orgActivity.ts` gains the four `team_event.*` cases, keeping its `default`.
- [x] T043 Contracts and domain pins: update P54–P63 in `packages/contracts/test/{errors,staff,registrations,api,league-optional,push}.test.ts` (P64–P66 check only); make T002 pass; delete the temporary `packages/{contracts,domain}/vitest.config.ts` and their `tsconfig.json` exclusions. One commit with T040–T042.

### Database (DB lane, sequential 67 → 68 → 69, then the tests)

- [x] T044 DB: `supabase/migrations/<date>000067_67_enums_011.sql` (data-model §1), timestamp sorting after `20261205000066`; the label order must equal T041's lists.
- [x] T045 DB: `supabase/migrations/<date>000068_68_schedule_schema.sql` (data-model §2): the four types; the four `app.permission` rows; `app.role_position_permission` with RLS, policy, grant, both constraint triggers; `assert_role_definitions` re-created from T001's dump with the eight rules; `ops.role_definition_json` and `ops.define_role` re-created (conditional `positionPermissions`), new `ops.define_role_positions` (granted to no role); `app.team_event` with every CHECK, index, the three triggers and `app.org_local_instant`; RLS, `team_event_select`, `grant select`; `audit.entry.team_event_ids` + GIN index; `entry_action_check` re-created as M65's list + four; `notice.urgent`, `notice.team_event_id` and `notice_unread_urgent`; last, the three role calls of data-model §2.5 in one transaction (the coach description is FR-018's text: P1).
- [x] T046 DB: `supabase/migrations/<date>000069_69_schedule_commands.sql` (data-model §3): `authz.my_team_ids_with` re-created from T001 (`-- 011` marks); `authz.my_child_team_ids` and `authz.can_read_team_schedule` **both `stable security definer` with `set search_path = ''`** (P19); `app.require_team_permission`; the four commands, `practice_dates`, `preview_practices`; internal helpers of §3.3; the reads of §3.4; `update_team`, `archive_team`, `delete_team`, `update_season`, `record_consent_for` re-created from T001 with every changed line marked `-- 011`; `dispatch_claim` dropped and created with `urgent` and the wording check, re-granted to `api_service` only in the same migration (plan Risk R2); grants of §3.6. **Grant decision (orchestrator, 2026-12-06: granted to `authenticated, api_service`, stable security definer)** ("Plan inconsistencies" 1): `authz.can_read_team_schedule` is granted to `authenticated` only in data-model §3.6, but pin P20 (`010_catalog_guards.sql:313-315`) requires every authz function to be executable by `api_service`; the default here is to grant it to `authenticated, api_service`, which keeps the invariant and widens nothing (`api_service` runs every request as `authenticated`).
- [x] T047 DB: move T004–T009's files into `supabase/tests/database/`, paste `helpers-011.sql` into `supabase/tests/database/00001_helpers.sql`, apply `patches.md`, then delete `supabase/tests/pending-011/`. Make every DB pin P1–P53 pass (edits as listed; check-only pins re-run unchanged). Run `scripts/verify --quick` with the stack up.

### First task of each app lane: bring existing tests in line with the contracts commit

- [x] T048 API-A: in `apps/api/src/db/errors.ts`, the four `ERROR_MESSAGES` (contracts "Changed schemas"), `MappedError.error.eventCount`, `SM047`/`SM048` detail → `eventCount`, and the `SM009 field:reason[:n]` regex mapping, placed so 010's exact `SM009` details still win (P75); remove the `schedule-errors` exclusion. Update the role pins once T045 is in: P67 (`apps/api/test/integration/staff-invite.test.ts:71-94`, incl. the coach description at :87), P68 (`staff-page.test.ts:280-291`), P69 (`office-staff-access.test.ts:388-393`); P70 check only.
- [x] T049 API-B: `apps/api/src/push/build-message.ts` takes `urgent?: boolean` and adds `interruptionLevel: "time-sensitive"` only when true (the key is **absent** otherwise, so 006's exact message assertions hold: P74); `apps/api/src/push/dispatcher.ts` claim row type + `urgent` passed through. Update consent pins P71 (`apps/api/test/integration/staff-notices.test.ts:395-418`: v2 and invite.v2 → 204 and stored; v1 and invite.v1 → 422) and P72 (`office-staff-remove.test.ts:222` → v2). Prove `push-urgent.test.ts` green by explicit path (`pnpm --filter @sm/api exec vitest run test/unit/push-urgent.test.ts`); API-A removes its entry (T073).
- [x] T050 Mobile-A: register `fake-api/schedules.ts` in `apps/mobile/test/fake-api/index.ts` (AREAS) and remove its exclusion; query keys of contracts "The path of each new key" in `apps/mobile/src/api/keys.ts`; new `apps/mobile/src/ui/TimeField.tsx` (time mode of `@react-native-community/datetimepicker` 9.2.1, beside `DateField.tsx`, tokens only), exported from `apps/mobile/src/ui/index.ts`.
- [x] T051 Mobile-B: make the app compile after the contracts commit — `apps/mobile/src/features/notices/noticeText.ts` (eight cases through `@sm/domain` `scheduleNoticeSentence`; exhaustive switch) and `features/notices/openNotice.ts` (four targets → contracts "Routes" paths verbatim, `markOpenedFromActivity(teamId)` first); `apps/mobile/src/api/client.ts` copies `eventCount` onto `ApiError` beside `playerCount`; builders for `urgent`, `pinned`, the new targets and `OrgActivityItem.schedule` in `apps/mobile/test/fake-api/{notices,admin}.ts`, `apps/mobile/test/{fixtures,admin-fixtures}.ts`; the coach description pins P79–P80 (`apps/mobile/test/office-support.ts:106`, `test/screens/staff-invite-step2.test.tsx:59`, `staff-invite-step1.test.tsx:49,146`, `staff-page.test.tsx:89`) to FR-018's text. Prove `schedule-notice-text.test.tsx` green by explicit path; Mobile-A removes its entry (T070).

## Phase 4: User Story 1 — an admin puts a team's games and practices on the schedule (P1) 🎯 MVP

**Goal**: the admin team page's Schedule card, Add event (game, practice, weekly repeat with the server preview), one audit entry, one activity line and one notice per person per save.
**Independent test**: spec US1 "Independent Test": a team with players and coaches; add one game and a repeating set; the schedule lists them; each guardian and coach has one notice per save.
**Tests**: T004, T006, T011, T012, T024, T025, T034 (and parts of T007, T018).

- [x] T052 [US1] API-A: new `apps/api/src/routes/schedules.ts` and `apps/api/src/db/queries/schedules.ts`: `GET …/teams/{teamId}/schedule` (`teamSchedule(tx, teamId, {past, can})` over `app.team_schedule`, `team_schedule_counts`, `team_schedule_header`, `org_today`), `GET …/event-form`, `POST …/events/preview`, `POST …/events` (201, or 200 when `replayed`; `added` from the rows), gate order of contracts "Admin"; mount in `apps/api/src/app.ts`; `deps.kickDispatcher()` after each write. Remove the `_schedule-util` and `schedules-repeat` exclusions (`schedules-org` waits for T058, its US2 block).
- [x] T053 [P] [US1] API-B: `apps/api/src/db/queries/admin.ts`: `scheduleParts` building `OrgActivityItem.schedule` from the entry payload snapshot (data-model §4), the four actions in `KNOWN_ACTIONS` (from `ORG_AUDIT_ACTIONS`), and `team_event.*` dropped unless `permissionsIn` has `schedules.read`.
- [x] T054 [P] [US1] Mobile-A: new `apps/mobile/src/features/schedules/{scheduleApi.ts,useTeamSchedule.ts,wording.ts,EventRow.tsx,ScheduleCard.tsx}`; the card in `features/staff/TeamPage.tsx` above the Roster card, its heading `Text` holding a ref (focus target), hidden on a 404, read-only when archived; counts shown as sent (FR-017; the app never counts `upcoming`). Remove the `schedule-card` exclusion.
- [x] T055 [US1] Mobile-A: new `features/schedules/{AddEventPage.tsx,RepeatFields.tsx,LocationField.tsx}`; route `apps/mobile/src/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]/add-event.tsx`; declare **both** `…/teams/[teamId]/add-event` and `…/teams/[teamId]/events/[eventId]/edit` as `presentation: "fullScreenModal"` in `apps/mobile/src/app/(tabs)/admin/_layout.tsx` now (004 T035, 010 F10). `addId` per opened form; preview through `scheduleApi.preview` debounced 300 ms; `fields` next to each field; announce from `added`, invalidate team, season, summary and child schedule keys, `back()`. Remove the `add-event` and `repeat-preview` exclusions.
- [x] T056 [US1] Mobile-A: new `features/schedules/TeamSchedulePage.tsx` (week groups from `@sm/domain` `weekGroups` and the response's `today`, Show past) and the admin route `…/teams/[teamId]/schedule.tsx` ("See full schedule"). The event page and team schedule call `useOriginBack(teamId)` so Back returns to Activity (contracts "Routes").

## Phase 5: User Story 2 — an admin sees every team's schedule for the season (P1)

**Goal**: the season page's Schedule card and the season schedule with division, team and past filters.
**Independent test**: spec US2 "Independent Test".
**Tests**: T008, T011 (US2 block), T026, T035.

- [x] T057 [US2] API-A: the season schedule cursor in `apps/api/src/db/queries/schedules.ts`, following `apps/api/src/db/queries/cursor.ts`'s pattern: base64url of `{at, team, id}` (`at` = the row's `starts_at`, used only as an opaque key, never sent as a field), decoded into `app.season_schedule`'s `p_after_at`, `p_after_team`, `p_after_id`; a malformed cursor → 422 `fields.cursor`.
- [x] T058 [US2] API-A: in `apps/api/src/routes/schedules.ts` and `apps/api/src/db/queries/schedules.ts`: `GET …/schedule` (`SeasonSchedule`; T057's cursor, page 200; divisions and teams for the filters under RLS, teams in the same SQL order as the rows (`lower(name)`, then the raw name; the phone doesn't re-sort), archived included) and `GET …/schedule/summary`. Remove the `schedules-org` exclusion.
- [x] T059 [P] [US2] Mobile-A: new `features/schedules/{useSeasonSchedule.ts,SeasonScheduleCard.tsx,SeasonSchedulePage.tsx}`; the card in `features/seasons/SeasonPage.tsx` (hidden on 404); route `apps/mobile/src/app/(tabs)/admin/[orgId]/seasons/[seasonId]/schedule.tsx`; filters as screen state (survive push and pop). Remove the `season-schedule` exclusion; `season-page.test.tsx` check only (P89).

## Phase 6: User Story 3 — an admin changes, cancels or deletes an event (P1)

**Goal**: the event page with History, Edit, the cancel sheet with the notice preview, Delete; urgent notices pinned in Activity and pushed time-sensitive.
**Independent test**: spec US3 "Independent Test".
**Tests**: T007, T013, T014, T018, T019, T027, T028, T036.

- [x] T060 [US3] API-A: in `apps/api/src/routes/schedules.ts` / `queries/schedules.ts`: `GET …/events/{eventId}` (`team_event_detail` first, 410 if missing or on another team; `audience` only for a caller who may cancel; `history` from `team_event_history`; `can` per contracts "EventDetail"), `PATCH …/events/{eventId}`, `POST …/cancel`, `POST …/delete` (204), each with `p_as = 'org'`; new `withEventConflict(deps, c, {eventId}, fn)` in `apps/api/src/routes/withConflict.ts` (second transaction over `app.team_event_last_change`; no row → 410). Remove the `schedules-change-cancel-delete` and `schedules-race` exclusions.
- [x] T061 [US3] API-B: `apps/api/src/db/queries/notices.ts` and `apps/api/src/routes/notices.ts`: `urgent` on every item; `pinned` on the first page only (no `cursor`), unread urgent newest first, limit 20, and `items` excluding those rows on every page; targets from `app.schedule_notice_target` for the eight kinds, **before** the `STAFF_KINDS` and admin-org branches (research F9, R17); `GET /v1/notices/{id}` the same shape. Prove `schedules-notices` and `schedules-push` green by explicit path (they need T052 and T060); API-A removes their entries (T073).
- [x] T062 [US3] Mobile-A: new `features/schedules/{EventPage.tsx,HistoryCard.tsx,CancelSheet.tsx,lostAccess.ts}`; admin routes `…/teams/[teamId]/events/[eventId]/index.tsx` and `…/events/[eventId]/edit.tsx` (`AddEventPage` in edit mode, declared in T055); delete through `ConfirmDialog`, `back()` and the opener announces "Deleted."; conflicts through 009's `ConflictBanner`; 409 `event_ended`/`event_cancelled` sentences and refetch; focus per plan "Flows"; on a saved edit, cancel or delete, invalidate the event, team schedule, season schedule, summary and `['child']` keys. The event page and team schedule call `useOriginBack(teamId)` so Back returns to Activity (contracts "Routes"). Remove the `event-page` and `cancel-sheet` exclusions.
- [x] T063 [P] [US3] Mobile-B: `apps/mobile/src/app/(tabs)/activity/index.tsx` (pinned section first with no extra heading, "Urgent" label visible and in the accessibility label, guardian subtitle `childFirstNames · time`, refetch on refocus) and `activity/[noticeId].tsx` (the four new targets). Prove `activity-urgent` green by explicit path.
- [x] T064 [P] [US3] Mobile-B: `apps/mobile/app.config.ts`: the `com.apple.developer.usernotifications.time-sensitive` entitlement for dev, e2e and prod, stripped by `withoutPaidEntitlements` in `personal` (research F8, R15). Prove `app-config-time-sensitive` green by explicit path; `app-config.test.ts` check only (P88).

## Phase 7: User Story 4 — the head coach runs practices; every coach sees the schedule (P1)

**Goal**: the coach team page's Schedule card; the head coach adds, changes, cancels and deletes practices; assistants read only; the Teams-tab re-ask for wording v2.
**Independent test**: spec US4 "Independent Test".
**Tests**: T005, T015, T020, T024 (coach card), T029, T032 (7, 8, 12, 14), T037.

- [x] T065 [US4] API-A: new `apps/api/src/routes/team-schedule.ts` (contracts "Coach": org id read under RLS from `app.team`, 404 for an ex-coach; `can.addGame` false; `can.addPractice` from `my_team_ids_with('own_team_practices.manage')`; a game → 404 on every write; `history: null`; a 409 with `changedBy: null` unless it was the caller); mount in `apps/api/src/app.ts`. Remove the `schedules-coach` exclusion.
- [x] T066 [US4] Mobile-A:
  - move `apps/mobile/src/app/(tabs)/teams/[teamId].tsx` to `apps/mobile/src/app/(tabs)/teams/[teamId]/index.tsx` (`git mv`; URL unchanged); in `apps/mobile/src/app/(tabs)/teams/_layout.tsx` name `[teamId]/index` and declare `[teamId]/add-practice` and `[teamId]/events/[eventId]/edit` as `fullScreenModal` (keep `TeamsGate` wrapping, which is Mobile-B's file);
  - new coach routes `(tabs)/teams/[teamId]/{schedule,add-practice}.tsx`, `(tabs)/teams/[teamId]/events/[eventId]/{index,edit}.tsx`;
  - `ScheduleCard` (coach variant) in `features/coach/CoachTeamPage.tsx` above the Roster card;
  - update P85: the imports in `apps/mobile/test/screens/coach-team.test.tsx:21` and `coach-roster.test.tsx:13` to `@/app/(tabs)/teams/[teamId]/index`; `my-teams.test.tsx`, `notice-detail.test.tsx` hrefs check only (P86).
- [x] T067 [P] [US4] Mobile-B, the re-ask (research R14, plan gate Q2/Q4):
  - `apps/mobile/src/auth/secure-storage.ts`: `ADULT_KEYS.staffPushPromptVersion`;
  - `features/coach/TeamsGate.tsx`: ask unless the stored version is in `SCHEDULE_PUSH_WORDINGS` ("Not now" to an older version included); `features/coach/StaffNotificationsPrompt.tsx`: variant `teams` → v2, `invite` → invite.v2, store the version on **both** answers; the `invite_org` variant stores `push.staff_notices.invite_org.v1` on both answers (not in `SCHEDULE_PUSH_WORDINGS`, so Teams still asks); `features/coach/wording.ts`: `TEAMS_PROMPT.body`, `INVITE_ALERTS_PROMPT.body`, `ACCOUNT.staffNoticesHint` verbatim from contracts "Wording";
  - `src/push/registration.ts` (`recordStaffNoticesConsent` versions), `app/(tabs)/account/index.tsx` (switch records v2), `app/admin-invite/accept.tsx` (invite.v2; whether "already answered" also needs the version: "Plan inconsistencies" 8 — apply the same version rule as `TeamsGate`);
  - update pins P81–P83 in `apps/mobile/test/screens/{teams-notifications-prompt,admin-accept-invite,office-invite-accept}.test.tsx` (texts, versions, and tests that seed only `staffPushPromptAnswered` also seed the version); P84 check only. Prove `teams-reask` green by explicit path.

## Phase 8: User Story 5 — the guardian sees the child's team schedule (P1)

**Goal**: the Next box on the child's Seasons row, the team schedule by week, the read-only event page; notices name the child.
**Independent test**: spec US5 "Independent Test".
**Tests**: T009, T016, T030, T032 (9, 10, 11), T038.

- [x] T068 [US5] API-A: new `apps/api/src/routes/child-schedule.ts` (contracts "Guardian": `GET /v1/children/{childId}/schedules`, `…/teams/{teamId}/schedule`, `…/teams/{teamId}/events/{eventId}`; the child in `my_active_child_ids()` and an active registration with `team_id = teamId` read under RLS, else 404); mount in `apps/api/src/app.ts`. Remove the `schedules-guardian` exclusion.
- [x] T069 [US5] Mobile-A: new `features/schedules/NextBox.tsx` in `features/registration/SeasonsCard.tsx` under the team and coach lines (key `["child", childId, "schedules"]`, matched by `registrationId`); guardian routes `apps/mobile/src/app/(tabs)/kids/[childId]/teams/[teamId]/schedule.tsx` and `…/events/[eventId].tsx` (push; `kids/_layout.tsx` needs no declaration); guardian variants of `TeamSchedulePage` and `EventPage`; lost access "<child> is no longer on <team>." then `dismissTo('/(tabs)/kids')`. The event page and team schedule call `useOriginBack(teamId)` so Back returns to Activity (contracts "Routes"). Remove the `team-schedule` and `next-box` exclusions; `child-seasons*.test.tsx` check only (P89).
- [x] T070 Mobile-A: after T054–T069 and Mobile-B's T051, T063, T064, T067, T072 report their files green by explicit path: remove the `schedule-stack` exclusion (needs every story's screens) and Mobile-B's six entries from `apps/mobile/jest.config.js` and `apps/mobile/tsconfig.json`; run `scripts/verify --quick`.

## Phase 9: User Story 6 — schedules stay consistent when teams and seasons change (P2)

**Goal**: archive, move and delete a team, and changing a season's dates, refuse with a count.
**Independent test**: spec US6 "Independent Test".
**Tests**: T017, T031, T039, and `067`/`064` patches (T003).

- [x] T071 [US6] API-A: confirm `schedules-consistency.test.ts` passes against T046's re-created commands and T048's mapping through the existing team and season routes (no route change: the codes map in `apps/api/src/db/errors.ts`); remove its exclusion.
- [x] T072 [P] [US6] Mobile-B: new `apps/mobile/src/features/teams/TeamHasEventsDialog.tsx` used by `features/teams/TeamForm.tsx` after 010's `TeamHasPlayersDialog` when both apply; new `features/seasons/SeasonEventsOutsideDialog.tsx` used by `features/seasons/EditSeason.tsx`; counts from `ApiError.eventCount` (T051); OK-only `ConfirmDialog`s. Prove `team-form-events` and `edit-season-events` green by explicit path.

## Phase 10: Polish and cross-cutting

- [x] T073 API-A: after T052, T058, T060, T065, T068 and API-B's T049 and T061 reports: remove the `schedules-isolation` exclusion and API-B's three entries (`push-urgent`, `schedules-notices`, `schedules-push`) from `apps/api/vitest.config.ts` and `apps/api/tsconfig.json`; run `scripts/verify --quick` with the stack up.
- [x] T074 [P] API-A: run `scripts/checks/no-role-literals.sh` and `pnpm --filter @sm/mobile exec jest test/no-role-keys.test.ts` (P97, P90: the role key `coach` appears only in migration 68).
- [x] T075 E2E: shrink `e2e/runner/temporary-011.ts` as Mobile-A and Mobile-B ids render, then delete it and its read in `e2e/runner/validate.ts`; `pnpm --filter @sm/e2e e2e:validate` and `pnpm --filter @sm/e2e test:unit` pass with the seven flows. The flows stay **unrun**. Check only: `e2e/flows/coach-notices-01.yaml` still holds with T067's rule (answering the invite ask stores invite.v2, so Teams doesn't ask again: P94).
- [x] T076 [P] Docs (a check; plan.md already says Accepted): confirm the 0008, 0009, 0013 and 0015 amendments and ADR 0017 read "Accepted (2026-12-06, 011 plan gate)" rather than "Proposed" in `docs/adr/{0008-push-notifications,0009-consent-records,0013-org-local-dates,0015-roles-and-permissions-as-data,0017-permissions-by-team-position}.md`.

## Phase 11: Stage 6 (verify)

- [x] T077 (full run 2, 2026-12-06: all green except one pre-existing harness flake, rosters-isolation.test.ts profile_exists 409 in world setup, which passes alone 9/9; see spec follow-ups) Remove every leftover `TEMPORARY (stage 4 → 6)` exclusion and header note with exact edits (no regex) from `apps/api/vitest.config.ts`, `apps/api/tsconfig.json`, `apps/mobile/jest.config.js`, `apps/mobile/tsconfig.json`, any surviving `packages/*/vitest.config.ts`, and `e2e/runner/temporary-011.ts`. Then run `VERIFY_E2E=0 scripts/verify`. It is **not green** (e2e skipped while the simulator is paused); report its result, duration and the load averages it prints. If another project loads the machine and a file times out, re-run that file alone, not the full check (memory: no timing reruns under load).
- [x] T078 Measurements into `specs/011-schedules/plan.md` "Measurements" (plan "Performance"), on a scratch copy of the database seeded through the commands, the API in-process through the integration harness, one request at a time, load averages recorded, and gotrue's four tables snapshotted into the scratch database before measuring (010 plan "Measurements" pitfall):
  - `GET …/teams/{id}/schedule` with 30 and 150 events (median and max of 20 requests after 2 warm-ups);
  - `GET …/seasons/{id}/schedule` first page with 300 and 1,200 events to come, and with a division filter; `GET …/schedule/summary`; `GET /v1/children/{id}/schedules`;
  - `POST …/teams/{id}/events` with 1 event and with 120 practices on a team of 25 players (about 50 guardians) and 6 coaches (one entry, about 56 notices and their outbox rows), 5 runs each; confirm or lower `SCHEDULE_REPEAT_MAX`;
  - `POST …/events/preview` with a 120-date rule;
  - `GET /v1/notices` first page with 20 pinned and 1,000 notices (`notice_unread_urgent` used: `explain`);
  - `app.dispatch_claim(100)` with the wording check and 1,000 due rows;
  - `schedules-race.test.ts`'s 50 pairs (wall time);
  - pgTAP suite time on a fresh reset with `seed_schedules`, against T001's baseline (the new world's cost, feature skill stage 3 step 2); and the full check's duration from T077 against the last full run on main, if one is recorded with comparable load, else "not comparable".
- [x] T079 Tester in **audit** mode: every FR-001–FR-018 and SC-001–SC-008 mapped to a passing test or to the unrun-flow list; UNCOVERED or failing items fixed, or deferred with the user's agreement in `spec.md` "Out of Scope / Follow-ups".
- [x] T080 Write `specs/011-schedules/verification/e2e-unrun.md`: the seven unrun flows (`sched-011-us1-add-game-and-practices`, `sched-011-us2-season-schedule`, `sched-011-us3-change-cancel-delete`, `sched-011-us4-head-coach`, `sched-011-us5-guardian`, `sched-011-us6-team-refusals`, `sched-011-nav-01-urgent-notice`), what each checks, which SC each times, and release blocker 27.
- [x] T081 Docs (wrap-up), `docs/release-blockers.md`:
  - **26(c) widened**: "the coach's roster **and the team schedule** open with no connection, **and the guardian's child schedule too**", same storage and retention decision;
  - **new 27** (first release to real users; right after blocker 26 when simulator runs resume for (a) and (b)), items (a)–(e) and the checklist exactly as plan "Release blockers (changes at wrap-up)": (a) run the seven flows on both phones and time SC-001–SC-003; (b) screen-reader pass of every new and changed view and the largest Dynamic Type; (c) time-sensitive push: App ID capability, rebuild of the dev and release clients, a real-iPhone Focus/silent check and Android; (d) a coach on v1 gets no schedule push until the re-ask and still gets 006's pushes; (e) product sign-off of `push.staff_notices.v2`, `invite.v2`, the Account hint, the four staff push bodies and the coach role description; checklist `specs/011-schedules/verification/e2e-unrun.md`.

## Phase 12: Convergence (stage 6)

Appended by `speckit-converge`, the stage-7 reviewers and the T079 audit.

- [x] T082 API-B + Mobile-B (converge F1, plan Risk R6, FR-015): every Activity page leaves out the pinned rows, not only the first. `apps/api/src/db/queries/notices.ts` `listNotices`: compute the pinned set (unread urgent, newest first, limit `PINNED_NOTICES_MAX`) on cursor pages too and exclude those ids from `items`; send `pinned` on the first page only. `apps/mobile/src/app/(tabs)/activity/index.tsx`: drop from `items` any id already shown in `pinned`. Add a case to `apps/api/test/integration/schedules-notices.test.ts`: an unread urgent notice older than the first page is in page 1's `pinned` and in no later page's `items`.
- [x] T083 DB (converge F2): fold `supabase/migrations/20261206000070_70_history_is_me.sql` (adds `is_me` to `app.team_event_history`) into the unmerged migration 69 and delete migration 70; add `is_me` to data-model §3.4's `team_event_history` row (already pinned by `093_schedule_reads.sql`). Fix the stale comment at `apps/api/src/routes/team-schedule.ts:33` (the org id comes from `my_team_ids_with` then `team_schedule_header`).
- [x] T084 Mobile (T079 audit 1): test the admin lost-access sentence "You no longer have access to schedules for <org>." on a 404 from the team schedule, the event page and Add event (announce with the org name, then `back()`), each paired with a present case.
- [x] T085 Mobile (audit 2): in `teams-reask.test.tsx`, turning the Account switch on and off each store `push.staff_notices.v2` under `staffPushPromptVersion` and `TeamsGate` then doesn't ask; a failed record stores nothing.
- [x] T086 API (audit 3): in `schedules-notices.test.ts`, with 22 unread urgent notices, the 2 beyond the cap appear in `items` exactly once across pages (with T082).
- [x] T087 Mobile (audit 4, SC-007): a `team-schedule.test.tsx` case with practices on Thu Nov 4 and Thu Nov 11, 2027 (either side of the clock change), both reading "6:00–7:30 PM".
- [x] T088 Mobile (audit 5, US2-4 and nav contract): the season schedule and team schedule restore their scroll offset after opening an event and pressing Back.
- [x] T089 Mobile (audit 6): `schedule-stack.test.tsx` stack 16: the Kids tab re-pressed from a guardian team schedule or event page returns to the Kids root.
- [x] T090 API (audit 7, Edge Cases): the same game added to Navy and Gold is two events; changing one leaves the other unchanged.
- [x] T091 DB (audit 8, FR-008): in 094, grant `own_team_practices.manage` to the coach role's assistant position by data (`ops.define_role_positions`) inside a rolled-back block; the assistant can then add a practice with no code change.
- [x] T092 API (audit 9): cancel then delete an event within 24 h: no notice and nothing urgent (confirm 092 §5 or add the API case). Also remove the stale "Excluded from jest … until T0xx" header notes in the 011 mobile test files.
- [x] T093 DB (security 1, Low): `app.add_team_events`'s replay branch refuses with SM009 unless every row with that `add_id` has `organization_id = p_org`, `team_id = p_team` and, on the coach path, `kind = 'practice'` (a known event id no longer returns another team's event date). pgTAP case in `090_schedule_isolation.sql`; API replay tests still pass.
- [x] T094 DB (security 2, Low): an add whose `add_id` belongs to a deleted event (`audit.entry.team_event_ids` with action `team_event.deleted`) is refused with SM009, so a deleted event can't come back under its old id; `team_event_history` returns only `added`, `changed` and `cancelled` rows. pgTAP cases in 091 and 093.
- [x] T095 Docs (security notes): amend ADR 0013's 011 amendment: recomputing `starts_at`/`ends_at` on a zone change needs a dedicated `ops.` function that bypasses the ended/cancelled/archived guards (a plain `update … set event_date = event_date` raises), with one audit entry per org. Add to `docs/release-blockers.md` 27: (f) retention of event notes kept in delete audit snapshots (free text may name a child), and the `team_event` adult foreign keys that block erasing an adult, both for the retention and erasure work.
- [x] T096 API + Mobile (review PE1, High): a coach's or guardian's event that is deleted or no longer readable answers 410 `gone` once the team gate has passed (`team-schedule.ts`, `child-schedule.ts`, for GET and for the coach's PATCH, cancel and delete before the command runs); missing and foreign events answer the same. The app's `gone` path announces "This event was removed from the schedule." and goes back to the team schedule, never the lost-access sentence. Add the coach and guardian rows to contracts/api.md, and an API and a mobile test each.
- [x] T097 API (review PE3, pre-existing, Medium): keyset cursors lose microseconds because postgres.js serialises a `::timestamptz` parameter through `Date`. Send each cursor timestamp as text (`${t}::text::timestamptz`) in `leagues.ts`, `notices.ts`, `activity.ts`, `admin.ts` and `schedules.ts`; correct the comments in `cursor.ts` and `schedules.ts`; add a test with two rows in the same millisecond across a page boundary (this is the league-admin.test.ts:469 flake).
- [x] T098 Mobile (review PE4): guardian schedule query keys move under `queryKeys.child(childId)` so `handleChildGone` and `LeaveAction` drop them; invalidate with a predicate. Update contracts/api.md's key list.
- [x] T099 Mobile (review PE5): deleting an event opened from Activity doesn't leave the "Deleted." one-shot set (announce directly, or scope the one-shot to the event's scope); a stack test.
- [x] T100 Mobile (review PE8): the season schedule's lost-access sentence reaches a screen that shows it (the season page's notice), not a team notice with an empty id; a test.
- [x] T101 Cleanup (review PE6, PE9):
  - stale comments: `apps/mobile/test/fake-api/schedules.ts:1-5`, `apps/api/test/integration/schedules-coach.test.ts:7`, `schedules-guardian.test.ts:6`;
  - mobile: the inline "Past" heading (`TeamSchedulePage.tsx:135`) and `cancelLabel="Cancel"` move to `wording.ts`; the season schedule's bar title reads "Fall 2027 schedule"; one "a, b and c" joiner (`@sm/domain` `listAnd`) replaces `weekdaysText`'s and Activity's `namesList`; Activity's `clockOf` uses `timeLabel`; `TextField`'s error is in the label or the hint, not both; ScheduleCard's empty state uses the server counts (`toCome + cancelledToCome === 0`); the guardian event page stops fetching the whole schedule for the child's name (read the cache, or add `child.firstName` to the guardian `EventDetail` in contracts/api.md and the zod schema);
  - API: `SEASON_PAGE` uses the contract's `SEASON_SCHEDULE_PAGE`; remove unused `Acting.orgId`/`childId`; `scheduleParts` stops silently defaulting to "1970-01-01"/"practice" (throw or drop the line, with a test).
- [x] T102 API (T078 measurement, Medium): `GET /v1/notices` takes 2.6–3.5 s for a reader with ~1,000 notices because `app.schedule_notice_target` runs for every schedule notice before the sort and limit. Pick the page's ids first (and the pinned ids), then apply the lateral target and other per-row columns to those rows only. Re-measure with the T078 method and record the new number in plan.md "Measurements".
- [x] T103 API (T078 measurement): the admin team schedule read has a fixed ~250 ms the guardian's read of the same data doesn't. Find where it goes (permission or MFA check, a second query); fix it if 011 introduced it, else record the cause in plan.md "Measurements".

---

## Dependencies

- T001 comes before T045 and T046 (copy source) and gives T078 its baseline.
- Phase 2 (T002–T039) runs before or beside the contracts commit; its exclusions keep the check green. **T022 comes before T023–T039.** The e2e tasks T033–T039 come after the mobile component tests T024–T032 where they share an element, and use their ids verbatim.
- T040–T043 (one commit) come before every API, mobile and e2e implementation task.
- DB: T044 → T045 → T046 → T047. API integration tests need T047's migrations.
- T048–T051 are the first tasks of API-A, API-B, Mobile-A and Mobile-B.
- US1 (T052–T056) needs T048–T051. US2 (T057–T059) reuses `queries/schedules.ts` and `scheduleApi.ts`. US3 (T060–T064) needs T052 (the event lives on the team routes) and T055 (edit mode reuses `AddEventPage`). US4 (T065–T067) reuses US1's and US3's components on the coach routes. US5 (T068–T069) reuses `TeamSchedulePage` and `EventPage`. US6 (T071–T072) needs only T046, T048 and T051.
- T070 waits for every mobile task; T073 for every API task; T075 for both mobile lanes' ids.
- Stage 6: T077 → T078 (needs a green-but-for-e2e state) → T079; T080 and T081 at wrap-up.

## Parallel lanes (stage 5)

After the contracts commit, in parallel:
- **DB**: T044–T047.
- **API-A**: T048, then T052, T057, T058, T060, T065, T068, T071, T073, T074.
- **API-B**: T049, then T053, T061 (after API-A's T052 and T060 exist to exercise end to end).
- **Mobile-A**: T050, then T054–T056, T059, T062, T066, T069, T070. T054 and T059 touch different files ([P]).
- **Mobile-B**: T051, then T063, T064, T067, T072 (all [P]: separate files).
- **E2E**: T075 (and fixing flows as ids render).

Shared files have one owner each: `app.ts`, `withConflict.ts`, `db/errors.ts`, the API configs: API-A · `admin/_layout.tsx`, `teams/_layout.tsx`, `src/api/keys.ts`, `fake-api/index.ts`, the mobile configs: Mobile-A · `src/api/client.ts`, `features/coach/wording.ts`, `noticeText.ts`: Mobile-B · migrations and `00001_helpers.sql`: DB · `api/index.ts`, `NOTICE_KINDS`, `PERMISSION_KEYS`, `ORG_AUDIT_ACTIONS`, `SM_CODES`: Contracts · `plans.ts`, `validate.ts`, `TESTIDS.md` (after T022): E2E · `tasks.md`: orchestrator.

## Implementation strategy

The MVP is US1: an admin puts games and practices on a team from the team page, and families and coaches are told once per save. US2–US5 are P1 and ship in the same PR (US4 and US5 are why schedules exist for coaches and families). US6 is P2, also in 011; its database rules land with migration 69 regardless, so only its two app dialogs are story-scoped.

## Task counts

| Phase | Tasks | 🧪 tests-first |
|---|---|---|
| 1 Setup | 1 (T001) | 0 |
| 2 Tests first, by layer | 38 (T002–T039): contracts/domain 1, pgTAP 7, API 12, mobile 11, e2e 7 | 38 |
| 3 Foundational | 12 (T040–T051): contracts+domain 4, DB 4, lane-first 4 | 0 |
| 4 US1 | 5 (T052–T056) | 0 |
| 5 US2 | 3 (T057–T059) | 0 |
| 6 US3 | 5 (T060–T064) | 0 |
| 7 US4 | 3 (T065–T067) | 0 |
| 8 US5 | 3 (T068–T070) | 0 |
| 9 US6 | 2 (T071–T072) | 0 |
| 10 Polish | 4 (T073–T076) | 0 |
| 11 Stage 6 | 5 (T077–T081) | 0 |
| **Total** | **81** | **38** |

By lane (implementation + the layer's stage-4 tests): Contracts+domain 4 + 1; DB 5 + 7; API-A 10 + 12 (the API tester's files include API-B's `schedules-notices`, `schedules-push`, `push-urgent`); API-B 3; Mobile-A 9 + 11 (the mobile tester's files include Mobile-B's six); Mobile-B 5; E2E 1 + 7; Docs 2 (T076, T081); stage 6 orchestrator/tester 4 (T077–T080). 43 implementation + 38 tests = 81.

---

## Plan inconsistencies found (not fixed in the plan; resolved here or flagged)

1. **`authz.can_read_team_schedule` grants.** data-model §3.6 grants it to `authenticated` only; `010_catalog_guards.sql:313-315` pins "api_service can execute all authz functions" and `:169-171` "every authz function is STABLE SECURITY DEFINER", and §3.1 doesn't say it is stable definer. T046 defaults to `stable security definer`, granted to `authenticated, api_service`; the orchestrator confirms before T046.
2. **Consent v1 at the API.** Plan R13 says "`app.record_consent_for` still accepts the v1 versions; only the API stops sending them". With contracts' `RecordConsentRequest` following the constants, the API **refuses** v1 and invite.v1 with 422 (it is the app that stops sending them). Consequences assigned: P71, P72, and API tests that need a coach on v1 insert it through SQL (`consentV1`, T010).
3. **`071_staff_notices.sql:147` uses `push.staff_notices.v2` as its "unknown version" example** (refused, `SM009`). The plan's pgTAP list includes `071` only for `dispatch_claim`; this line must change too (P34).
4. **`errors.test.ts:122` uses `SM047` as a "not a code" example** (P56); not in contracts' exact-object list.
5. **`010_catalog_guards.sql:386-392`**: every ops function must be executable by `sm_operator` except `define_role`, `retire_role`, `role_definition_json`. `ops.define_role_positions` is granted to no role (data-model §2.4), so it must join that exception list (P17); data-model §8's `010` entry doesn't mention it.
6. **No mobile test file for US6's two refusal dialogs** in plan "Testing"/"Source code touched" (010 had `team-form-players.test.tsx`). Added as new files `team-form-events.test.tsx` and `edit-season-events.test.tsx` (T031). Likewise the plan puts new API unit cases in the existing `db-errors.test.ts` / `push-message.test.ts`, which run unexcluded at stage 4; they go in new files `schedule-errors.test.ts` / `push-urgent.test.ts` (T021), and the time-sensitive app-config case in new `app-config-time-sensitive.test.ts` (T028).
7. **File ownership gaps in plan "Implementation lanes"**: `apps/api/src/routes/notices.ts` (the `pinned` first page may need the route, not only the query) and `apps/api/src/routes/push-registrations.ts` are unnamed → API-B. `apps/mobile/test/fake-api/index.ts` (registering `schedules.ts`) is listed under "Source code touched" but in no lane → Mobile-A. The two API config files and the two mobile config files would be edited by two lanes each → one owner (API-A, Mobile-A), the B lanes prove their files by explicit path (T073, T070).
8. **The invite-accept "already answered" rule.** R14 defines the re-ask for the Teams tab only. `admin-invite/accept.tsx` also skips the ask when `staffPushPromptAnswered` is set (`admin-accept-invite.test.tsx:284`, `office-invite-accept.test.tsx:204`). The plan doesn't say whether a v1 answer skips the invite.v2 ask there. T067 applies the Teams rule in both places; the orchestrator may decide otherwise.
9. **US4-7's persona.** The spec's admin who coaches is a **head** coach (Marcus, 6th Navy); data-model §8's pgTAP world has `ida` as an **assistant** on Gold, so the pgTAP world can't show an admin-and-head-coach adding a practice from the Teams tab. T010/T015 cover it in the API world (staff-notices' `marcus` pattern); `090`/`094` keep ida.
10. **data-model §8 `037` "policy count + 2"**: `037_permission_gate.sql` has no total-policy-count pin (only role-key scans that count 0), so `037` is check-only (P39–P40).
11. **Contracts "Exact-object assertions" over-lists notice files**: the grep found no whole-`NoticeItem`/`NoticesResponse` `toEqual` in `staff-notices`, `registrations-notices`, `rosters-notices`, `sc005-events`, `sc006-admin-events` or `admin-consent` (only targets, params, kinds and outbox statuses); check-only (P77). It also omits `office-staff-access.test.ts:389` (a registrar-and-coach's exact `permissions`, P69).
12. **Plan "Testing" lists `030`, `032`, `037`, `039`, `044`, `053`, `060`** among changed pgTAP files but not `061`'s dispatch_claim result-type pin explicitly beside `071`'s (both pin the full `TABLE(...)` text: P32, P35); both are in this list.

---

## Pins found (stage 3, 2026-12-06)

### Greps run (repo root; `node_modules` excluded)

```sh
# current last entries of the appended lists
grep -rn "own_team_rosters.read\|rosters\.manage" supabase/tests apps/api/test apps/mobile/test packages/*/test e2e scripts/checks
grep -rn "registration_team_taken_off" supabase/tests apps/api/test apps/mobile/test packages/*/test e2e
grep -rn "NOTICE_KINDS\|ORG_AUDIT_ACTIONS" apps/api/test apps/mobile/test packages/*/test e2e
grep -rn "enum_range(null::app.notice_kind)\|enum_range(null::app.permission_key)" supabase/tests
grep -rn "SM046\|SM_CODES\|API_ERROR_CODES\|toHaveLength(46)\|team_has_players" packages/*/test apps/api/test apps/mobile/test supabase/tests e2e
grep -rn "STAFF_PUSH_BODIES\|PUSH_BODIES" apps/api/test packages/*/test apps/mobile/test
grep -rn "push\.staff_notices\|STAFF_PUSH_CONSENT_WORDING_VERSION\|STAFF_INVITE_PUSH_CONSENT\|staffPushPromptAnswered" supabase/tests apps/api/test apps/mobile/test packages/*/test e2e
# registered tables, relation counts, function lists
grep -rn "team_spot" supabase/tests/database/{00001_helpers,010_catalog_guards,030_isolation_matrix,037_permission_gate}.sql
grep -n "3744\|36 relations\|'14','5','17'\|14 | 17\|matrix_tables\|of 432\|of 216\|of 180\|0 of 36\|'0/24'\|'0/72'\|'0/34'\|'0/170'\|'24'" supabase/tests/database/*.sql
grep -n "dispatch_claim\|pg_get_function_result" supabase/tests/database/*.sql apps/api/test/integration/admin-consent.test.ts
grep -rn "define_role'\|'define_role\|proname not in ('define_role" supabase/tests/database/*.sql
grep -n "from pg_policies" supabase/tests/database/*.sql
grep -rn "role.changed" supabase/tests/database/*.sql apps/api/test        # count pins
# exact objects and permission arrays
grep -rn "permissions).toEqual\|permissions: \[" apps/api/test apps/mobile/test packages/*/test
grep -n "toEqual\|toStrictEqual" apps/api/test/integration/{staff-notices,registrations-notices,rosters-notices,sc005-events,sc006-admin-events,admin-consent}.test.ts
grep -rn "channelId: \"notices\"\|messages).toEqual" apps/api/test
# the new names themselves
grep -rn "team_event\|schedules\.manage\|schedules\.read\|own_team_practices\|own_team_schedules\|role_position_permission\|staff_schedule_event\|schedule_event_\|team_has_events\|season_events_outside\|event_ended\|event_cancelled\|interruptionLevel\|time-sensitive\|SM047\|SM048\|SM049\|SM050\|notice_wordings\|org_local_instant\|seed_schedules\|pending-011\|temporary-011\|plans-011" supabase/tests apps/api/test apps/mobile/test packages/*/test e2e scripts .github
grep -rni "schedul" supabase/tests apps/api/test apps/mobile/test packages/*/test e2e/flows e2e/runner
# product copy and role data saying "later"
grep -rni "schedul" apps/mobile/src packages/*/src supabase/migrations apps/api/src
grep -rn "come later\|later\." supabase/migrations/*.sql
grep -rn "later\|coming soon\|not yet" apps/mobile/src            # string literals only
grep -rn "Sees only the teams they coach" supabase apps packages e2e docs/adr
grep -rn "changes your position or removes you\|TEAMS_PROMPT\|INVITE_ALERTS_PROMPT\|staffNoticesHint" apps/mobile/test e2e/flows e2e/runner
# functions the migrations re-create
for fn in my_team_ids_with assert_role_definitions role_definition_json "define_role(" update_team archive_team delete_team update_season dispatch_claim record_consent_for notice_purpose; do grep -rlF "$fn" supabase/tests/database apps/api/test apps/api/src; done
# routes and the coach page move
grep -rn "(tabs)/teams" apps/mobile/test; grep -rln "teams/\[teamId\]" apps/mobile/test e2e scripts
grep -rln "teams-notifications\|invite-notifications" e2e/flows e2e/runner
grep -rn "ADULT_KEYS" apps/mobile/test apps/mobile/src
```

Results in short:
- **New names in tests: 1 hit**, `packages/contracts/test/errors.test.ts:122` (`isSmCode("SM047")` false, a "doesn't exist" example: P56). `push.staff_notices.v2` appears as a "refused" example twice (P34, P62, P71). "schedul": 0 hits in tests, 0 in product copy outside a migration comment.
- **"Later" near schedules**: only the coach role description (`supabase/migrations/20261205000065_65_roster_schema.sql:229`, "… Play counts come later."), replaced by FR-018's text in migration 68 (P1). The registrar's "Registrations and eligibility documents come later" (migration 51) is still true (009 gave the registrar nothing) and outside 011.
- **Coach description pins: the plan's seven, all verified** (P1, P67, P79, P80). Five more fixtures use a made-up short text ("Sees only the teams they coach.") and pin no data: `apps/mobile/test/screens/{staff-member:59,team-page:52,staff-picker:58,coach-sheet:50,office-invite-accept:83}.test.tsx`, `apps/mobile/test/fake-api/rosters.ts:212` (check only).
- **Re-created functions' callers** (check only unless listed): `my_team_ids_with` 010, 069, 077; `assert_role_definitions` 010, 077; `role_definition_json` 010; `define_role(` 024, 025, 039, 044, 069, 077, 080, 085, 087, 088, `_util.ts`; `update_team`/`archive_team`/`delete_team` 010, 025, 032, 035, 036, 037, 038, 043, 044, 067, 068, 069, 071, 072, 073, 084, 085, 086, 088, helpers; `update_season` 010, 032, 033, 034, 037, 042, 064, 072; `dispatch_claim` 010, 053, 060, 061, 071, 072, `admin-consent.test.ts`; `record_consent_for` 010, 061, 071, 072; `notice_purpose` 010, 061, 071, 072, 082, 087, `registrations-notices.test.ts`.

### Pins (P1–P98) and owners

"Edit" = the owning task changes the test; "check" = re-run unchanged after the change and confirm it passes.

**Database (DB lane: T003 writes patches.md, T047 applies)**

| # | Pin | Where | Edit / check |
|---|---|---|---|
| P1 | coach role row incl. description | `supabase/tests/database/024_role_invariants.sql:81-84` | edit: FR-018 description |
| P2 | org admin holds "all ten" permissions | `024_role_invariants.sql:85-87` | edit: + `schedules.read`, `schedules.manage`, "all twelve" |
| P3 | coach holds `own_teams.read`, `own_team_rosters.read` | `024_role_invariants.sql:88-89` | edit: + `own_team_schedules.read` (role-wide; `own_team_practices.manage` is by position only, not in `role_permission`) |
| P4 | `enum_range(null::app.permission_key)` order | `024_role_invariants.sql:90-92` | edit: + four, in order |
| P5 | `'14/14'` permission rows | `024_role_invariants.sql:93-94` | edit: `'18/18'` |
| P6 | needs_mfa false only for two keys | `024_role_invariants.sql:95` | edit: + `own_team_schedules.read`, `own_team_practices.manage` |
| P7 | teams-area permissions are two, "the other nine" | `024_role_invariants.sql:96` | edit: four teams-area; message count |
| P8 | `define_role`/`retire_role` executable by no role; count `'2'` | `024_role_invariants.sql:148-152` | check; add a sibling assertion for `ops.define_role_positions` |
| P9 | `tables_are('app', …)` thirty-two tables | `010_catalog_guards.sql:23-31` | edit: + `team_event`, `role_position_permission` (34) |
| P10 | `notice_kind` labels | `010_catalog_guards.sql:43-53` | edit: + eight |
| P11 | `permission_key` labels | `010_catalog_guards.sql:60-63` | edit: + four |
| P12 | RLS on all 34 tables | `010_catalog_guards.sql:82-84` | edit: 36 |
| P13 | no DML grant, `'0 of 432'` (3 × 36 × 4) | `010_catalog_guards.sql:86-92` | edit: `'0 of 456'`, "38 relations" |
| P14 | no column grant, `'0 of 216'` | `010_catalog_guards.sql:94-100` | edit: `'0 of 228'` |
| P15 | service_role, `'0 of 36'` | `010_catalog_guards.sql:111-116` | edit: `'0 of 38'` |
| P16 | sm_operator, `'0 of 180'` (36 × 5) | `010_catalog_guards.sql:380-385` | edit: `'0 of 190'` |
| P17 | every ops function executable by sm_operator except `define_role`, `retire_role`, `role_definition_json` | `010_catalog_guards.sql:386-392` | edit: + `define_role_positions` to the exception |
| P18 | the 24 authz function names; `authz holds exactly 24` | `010_catalog_guards.sql:251-260` | edit: + `my_child_team_ids`, `can_read_team_schedule`; 26 |
| P19 | every authz function STABLE SECURITY DEFINER `'0/24'` | `010_catalog_guards.sql:169-171` | edit: `'0/26'` (T046 makes both new ones stable definer) |
| P20 | authenticated and api_service execute all authz `'0/24'`; `'0/72'` | `010_catalog_guards.sql:310-319` | edit: `'0/26'`, `'0/78'` (needs the T046 grant decision) |
| P21 | authenticated may execute exactly these app functions (two lists) | `010_catalog_guards.sql:276-309` | edit: + `add_team_events`, `change_team_event`, `cancel_team_event`, `delete_team_event`, `practice_dates`, `preview_practices`, `team_schedule`, `team_schedule_counts`, `team_event_detail`, `team_event_audience`, `team_event_history`, `team_schedule_header`, `team_event_last_change`, `season_schedule`, `season_schedule_counts`, `my_child_schedules`, `schedule_locations`, `schedule_notice_target` |
| P22 | internal helpers granted to no role | `010_catalog_guards.sql:341-355` | check; add a sibling assertion (as 010's `:643-646`) for `org_local_instant`, `team_event_derive`, `bump_team_event_version`, `write_schedule_audit`, `event_fields_json`, `notify_schedule`, `team_event_rows`, `notice_wordings`, `require_team_permission` |
| P23 | functions-exist list (001 + 002 + 004) | `010_catalog_guards.sql:225-250` | check |
| P24 | audit action check lists (19, 5, 8, 3) | `010_catalog_guards.sql:523-541`, `:633-636` | check; add a sibling for the four `team_event.*` actions |
| P25 | each table in the matrix: `'0/34'`, `'0/170'`; "34 tables and 2 views" | `010_catalog_guards.sql:620-630` | edit: `'0/36'`, `'0/180'`, 36 |
| P26 | `dispatch_claim(int)` grants api_service only | `010_catalog_guards.sql:320-340` | check (drop and create re-grants) |
| P27 | header comment counts | `010_catalog_guards.sql:6` | edit: 38 relations, 26 authz functions |
| P28 | `tests.matrix_tables()` | `00001_helpers.sql:1773-1793` | edit: + `(37, 'app.team_event')`, `(38, 'app.role_position_permission')` |
| P29 | persona rows `'14','5','17'` and the column count; header comments | `00001_helpers.sql:1860-1905` | edit: `'18','5','20'`, two new columns, "3952 cells = 26 × 38 × 4" |
| P30 | matrix size 3744 | `030_isolation_matrix.sql:4, 12, 85-86` | edit: 3952 |
| P31 | 43 notice kinds; kind → purpose by prefix | `061_admin_consent.sql:16`, `:17-21` | edit: 51 and its message; the purpose map check only (`staff_schedule_*` → `staff_notices`, `schedule_event_*` → `guardian_notices`) |
| P32 | `dispatch_claim` result type `TABLE(…, notice_kind app.notice_kind)` | `061_admin_consent.sql:114-117` | edit: `…, urgent boolean)` |
| P33 | the six 006 staff kinds belong to `staff_notices` | `071_staff_notices.sql:139-140` | check |
| P34 | `push.staff_notices.v2` refused as an unknown version | `071_staff_notices.sql:147` | edit: an unknown version such as `push.staff_notices.v3`; add v2 and invite.v2 accepted |
| P35 | `dispatch_claim` result type | `071_staff_notices.sql:195-196` | edit: + `urgent boolean` |
| P36 | `kind like 'staff\_%'` checks (params keys, audience, org) | `071_staff_notices.sql:52, 125-134, 199` | check (071's world makes no schedule save) |
| P37 | `role.changed` payloads byte for byte | `044_audit_006.sql` (incl. `:181`) | check; add the coach's `positionPermissions` assertion |
| P38 | admins get no `staff_*` notice | `044_audit_006.sql:72`, `073_office_removal.sql:83` | check |
| P39 | no quoted role key in app/ops function bodies, policies, authz | `037_permission_gate.sql:189-196, 244-248` | check (`coach` only in migration 68's top-level calls) |
| P40 | data-model's "policy count + 2" | `037_permission_gate.sql` | check: no total-count pin exists |
| P41 | policy and function hashes before/after a test role | `039_role_as_data.sql:10-24` | check; add data-model §8's two cases |
| P42 | policy md5 of adult, adult_private, child, child_sensitive, guardianship, season_registration, team, team_assignment, audit.entry | `085_roster_isolation.sql:174-180` | check: 011 leaves their text unchanged |
| P43 | `hash085()` over every policy and app/authz function | `085_roster_isolation.sql:189-207` | check (computed in-test) |
| P44 | `audit_entry_select` is migration 63's text | `078_league_audit.sql:204-207` | check |
| P45 | `SM046` refusals and order | `086_commands_roster.sql:176-185` | check (no events in `seed_rosters`) |
| P46 | team commands' refusals | `067_commands_teams.sql` | edit: add `SM047` cases (data-model §8) |
| P47 | `update_season` | `064_commands_seasons.sql` | edit: add `SM048` cases |
| P48 | `rosters.manage`/`own_team_rosters.read` MFA flags | `032_mfa_gate.sql:326-327` | check; add `schedules.*` MFA cases |
| P49 | `dispatch_claim` counts | `053_commands_push.sql:90`, `060_consent.sql:34-98` | check |
| P50 | `dispatch_claim` columns by name; `invite_org.v1` accepted | `072_office_access.sql:75, 87` | check |
| P51 | `registration%` prefixes over notices and audit | `082_registration_audit_notices.sql:22, 131`, `080_registration_isolation.sql:21, 236, 265-269` | check (no schedule kind matches) |
| P52 | `registration_team%` | `087_roster_audit_notices.sql:103-118` | check |
| P53 | callers of the re-created functions (list above) | 025, 033, 034, 035, 036, 038, 042, 043, 068, 069, 077, 084, 088 | check after T046 |

**Contracts and domain (T043)**

| # | Pin | Where | Edit / check |
|---|---|---|---|
| P54 | `SM_CODES` length 46, "SM001..SM046" | `packages/contracts/test/errors.test.ts:12-14` | edit: 50, SM050 |
| P55 | `API_ERROR_CODES` length 46 | `errors.test.ts:39` | edit: 50 |
| P56 | `isSmCode("SM046")` true, `isSmCode("SM047")` false | `errors.test.ts:121-122` | edit: `SM050` true, `SM051` false |
| P57 | `PERMISSION_KEYS` exact 14 | `packages/contracts/test/staff.test.ts:58-77` | edit: 18 |
| P58 | `PERMISSION_KEYS` length 14 | `packages/contracts/test/registrations.test.ts:396-399` | edit: 18 (`slice(10, 12)` unchanged) |
| P59 | `NOTICE_KINDS` length 43 | `packages/contracts/test/api.test.ts:283` | edit: 51 (slices unchanged) |
| P60 | `NOTICE_KINDS` length 43 | `packages/contracts/test/league-optional.test.ts:97-98` | edit: 51 |
| P61 | `ORG_AUDIT_ACTIONS` length 51 | `api.test.ts:723`, `league-optional.test.ts:149-150` | edit: 55; the `slice(-21)` loops (`api.test.ts:1182`, `league-optional.test.ts:193`) check |
| P62 | staff wording constants v1 / invite.v1; `push.staff_notices.v2` refused | `api.test.ts:408-437` | edit: v2 / invite.v2 / invite_org.v1 accepted; v1 refused |
| P63 | `PUSH_BODIES` length 8; `STAFF_PUSH_BODIES` keys (7) | `packages/contracts/test/push.test.ts:52-68` | edit: 12; + four keys; the `pushBodyFor` loop `:74-81` check |
| P64 | `PERMISSION_KEYS.slice(0, 7)`; no `league_invite.` action | `packages/contracts/test/leagues.test.ts:48, 175` | check |
| P65 | `SM046` present, `team_has_players` | `packages/contracts/test/rosters.test.ts:254-272` | check |
| P66 | `orgActivitySentence` loops never "made a change"; the `weird` default | `packages/domain/test/{orgActivity,orgActivity007,rosterActivity}.test.ts` | check; new cases in `scheduleActivity.test.ts` |

**API (API-A: T048; API-B: T049)**

| # | Pin | Where | Owner |
|---|---|---|---|
| P67 | admin role permissions (10); coach description; coach permissions | `apps/api/test/integration/staff-invite.test.ts:71-82, 87, 94` | API-A T048: +2; FR-018; + `own_team_schedules.read` |
| P68 | `OrgDetail.permissions` of an admin | `staff-page.test.ts:280-291` | API-A T048: + `schedules.read`, `schedules.manage` |
| P69 | registrar-and-coach `permissions` exact | `office-staff-access.test.ts:388-393` | API-A T048: + `own_team_schedules.read` |
| P70 | test roles' explicit permissions | `role-as-data.test.ts`, `rosters-coach.test.ts:309-327`, `rosters-guardian.test.ts:279-300`, `league-admin.test.ts:288` | check |
| P71 | consent posts: v1 204, invite.v1 204, v2 422; stored rows | `staff-notices.test.ts:395-418` (constants at `:50, 93, 127, 278` follow automatically) | API-B T049: v2 / invite.v2 204, v1 / invite.v1 422 |
| P72 | posts `push.staff_notices.v1` | `office-staff-remove.test.ts:222` | API-B T049: v2; `:241` check |
| P73 | `invite_org.v1`; `STAFF_PUSH_BODIES.staff_confirmed` | `office-staff-invite.test.ts:234-253` | check |
| P74 | exact push message; body loop over `NOTICE_KINDS` | `apps/api/test/unit/push-message.test.ts:20-40, 115-151` | API-B T049: check, provided `interruptionLevel` is absent when not urgent |
| P75 | `it.each(SM_CODES)`; `SM009` exact details | `apps/api/test/unit/db-errors.test.ts:14-23, 158-181` | API-A T048: check (the four new codes map; the regex never matches 010's details) |
| P76 | a consent wording string in a log fixture | `apps/api/test/unit/log-redaction.test.ts:260` | check |
| P77 | notice targets, params, kinds compared | `staff-notices`, `registrations-notices`, `rosters-notices`, `sc005-events`, `sc006-admin-events`, `admin-consent` | check: no whole `NoticeItem` compared |
| P78 | `registrationNotices` (`registration_`), `rosterNotices` (`registration_team_`) filters | `_registration-util.ts:209-222`, `_roster-util.ts:249` | check |

**Mobile (Mobile-A: T066; Mobile-B: T051, T067)**

| # | Pin | Where | Owner |
|---|---|---|---|
| P79 | coach description | `apps/mobile/test/office-support.ts:106` | Mobile-B T051 |
| P80 | coach description | `apps/mobile/test/screens/staff-invite-step2.test.tsx:59`, `staff-invite-step1.test.tsx:49, 146`, `staff-page.test.tsx:89` | Mobile-B T051 |
| P81 | prompt bodies; v1 and invite.v1; "asked once" seeds only the answered flag | `apps/mobile/test/screens/teams-notifications-prompt.test.tsx:5-8, 44, 60-90, 186-214` | Mobile-B T067 |
| P82 | invite.v1; "already answered" seeds only the flag | `admin-accept-invite.test.tsx:33, 247-290` | Mobile-B T067 |
| P83 | team role invite.v1; "already answered" | `office-invite-accept.test.tsx:194-210` (`:168-190` invite_org.v1 check) | Mobile-B T067 |
| P84 | the staff switch posts `staff_notices` | `account.test.tsx:152-165`, `office-gate-account.test.tsx:126-135` | check (`toMatchObject` on purpose only) |
| P85 | `import CoachTeamPage from "@/app/(tabs)/teams/[teamId]"` | `coach-team.test.tsx:21`, `coach-roster.test.tsx:13` | Mobile-A T066 |
| P86 | hrefs `/(tabs)/teams/<id>`; Teams root | `notice-detail.test.tsx:157-196`, `my-teams.test.tsx:183`, `coach-team.test.tsx:30` | check (URL unchanged) |
| P87 | `NOTICE_KINDS.slice(indexOf…)` admin kinds | `admin-notices.test.tsx:22-24` | check |
| P88 | intent filters only | `app-config.test.ts` | check; new case in `app-config-time-sensitive.test.ts` |
| P89 | screens that will call the new GETs (team page, coach team page, season page, child page, roster stack, …) | `team-page`, `coach-team`, `coach-roster`, `season-page`, `child-seasons*`, `roster-stack`, `team-form` (`callsTo` counts at `:444-450`) | check: the fake's default answers 404, so nothing renders until a test seeds a schedule (T023) |
| P90 | no role keys in the app | `apps/mobile/test/no-role-keys.test.ts` | check (T074) |
| P91 | `ADULT_KEYS` usage; clearing all per-adult keys | `apps/mobile/test/auth/secure-storage.test.ts`, `test/mfa/secure-keys.test.ts` | check (`Object.values(ADULT_KEYS)` covers the new key) |

**E2E and scripts**

| # | Pin | Where | Owner |
|---|---|---|---|
| P92 | plan imports and spread | `e2e/runner/plans.ts:19, 138-149` | E2E T033: `PLANS_011` |
| P93 | `REAL_SIGN_IN` | `e2e/runner/validate.ts:17-34` | check (the seven use the session link) |
| P94 | "Teams doesn't ask again" after the invite ask | `e2e/flows/coach-notices-01.yaml:89-97` | check (T075; holds when the invite ask stores invite.v2) |
| P95 | the Teams ask answered when shown | `e2e/flows/_lib/open-teams.yaml` | check |
| P96 | the shared id list | `e2e/flows/TESTIDS.md` | T022 adds the 011 section |
| P97 | role literals outside migrations | `scripts/checks/no-role-literals.sh` | check (T074) |
| P98 | leftover `TEMPORARY (stage 4` markers | `scripts/verify:154-160` (`no_stage4_markers`) | T077 must leave none |

That is 98 pins: 54 need edits (P1–P7, P9–P21, P25, P27–P32, P34, P35, P46, P47, P54–P63, P67–P69, P71, P72, P79–P83, P85, P92, P96) and 44 are check-only; six of those (P8, P22, P24, P37, P41, P48) also get a new sibling assertion.
