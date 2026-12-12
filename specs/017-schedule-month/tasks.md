# Tasks: Schedule Month view, child filter, add to phone calendar (UI redo, slice b3)

**Input**: `specs/017-schedule-month/` (spec.md, plan.md, research.md; the ADR draft became docs/adr/0022-phone-calendar-write-only.md).
**Tests**: requested (pipeline stage 4). Paths from the repo root; `M` = `apps/mobile/src`, `MT` = `apps/mobile/test`, `H` = `apps/mobile/src/features/home`.
**One implementer** for the whole slice; `[P]` marks tasks that touch different files and may run side by side.

## Stage-3 pins found (grep on `main` 707df58, 2026-12-12)

| Pin | Where | Owner |
|---|---|---|
| `[US2 AS-7]` "no switch, filter or calendar button" (no `List|Month|Filter|Calendar|Add to` text, no `tab`/`switch` roles) | `MT/screens/schedule-list.test.tsx` lines 307–314 | T004 |
| Schedule screen ids `schedule-title`, `schedule-row-*`, `schedule-day-*`, `schedule-empty` (kept) | flows `home-015-02-full-schedule`, `sched-011-us5-guardian`, `a11y-01-tour`; tests `schedule-list`, `schedule-stack-015`, `loading-states`, `landing-015` | re-run in T020 |
| `FamilyEvent` shape (Phase 6 adds keys) | `packages/contracts/src/api/schedules.ts`; `MT/schedules-support.ts` `famEvent`; `MT/fake-api/family-events.ts`; `apps/api/test/integration/family-events.test.ts` (grep `toEqual({` on items) | T024–T026 |
| `e2e/test/select.test.ts` "PENDING is empty" | new flow uses MAIN prefix `home-` | T018 |
| New names (`schedule-mode-`, `schedule-chip-`, `schedule-month-`, `schedule-add-calendar`, `calendarAdded`, `phoneCalendar`, `expo-calendar`) | no hits | — |

## Phase 1: Setup

- [x] T001 Copy this spec dir into the repo as `specs/017-schedule-month/` and set `.specify/feature.json` to it (branch `017-schedule-month` off `016-needs-you`).

## Phase 2: Tests first (stage 4)

- [x] T002 [P] Unit tests `MT/unit/schedule-month.test.ts` for `H/month.ts` per plan "Interfaces" (`monthOf`, `addMonths` across a year, `monthTitle`, `monthCells` leading blanks to Sunday for Dec 2026 and Feb 2028, `lastDay`, `dayCellLabel` for 0/1/2 events, all cancelled, today).
- [x] T003 [P] Fixtures in `MT/schedules-support.ts`: extend the `FAM` family with events next month and two months on (keep every existing `FAM_EV` id and order; append new ids), a child chip case (`FAM.ava`, `FAM.ben` via `GET /v1/children` in `famApi()`), and a three-child variant with two equal display names. Append only.
- [x] T004 [US1] Replace `[US2 AS-7]` in `MT/screens/schedule-list.test.tsx` with: switch (`schedule-mode-list` selected) and chips (`schedule-chip-all` selected, one per child) present; one child → no chips; no children → neither. Add List filter cases (spec US1 AS-2: Ben only; sibling row names "Ava and Ben" and opens Ben's event page `eventHref(...)` for `FAM.ben`).
- [x] T005 [US1] Component tests `MT/screens/schedule-month.test.tsx`: spec US1 AS-3…AS-10, Edge cases (chip of a child with no events, removed child resets to All, equal names, failed next page under the grid), FR-003/004/005/006/009 (dots by shape: `schedule-month-dot-*` hollow vs filled prop), SC-002, SC-003 (`familyReads(api).length <= 3` for month+3 over `famMany` 101 events), FR-010 `expectAccessible` light/dark/iPad and `itIsAccessibleLargest`.
- [x] T006 [US1] *Changed overnight (plan D12): no new stack-sim case; `schedule-month.test.tsx` [US1 AS-7] pins the Schedule-stack event href (exits proven by `schedule-stack-015` S1/S2) and that the root keeps Month, month and day on return.* Was: Stack-sim cases in `MT/screens/schedule-stack-015.test.tsx`: event opened from a Month day; `eventRemoved` and lost access stay in the Schedule stack; the root keeps Month, month and day (render the root, open, come back).
- [x] T007 *Not needed: tests and code landed in one sitting, nothing was excluded.* Mark the new test files `TEMPORARY (stage 4 → 6)` excluded only if they fail to compile for missing modules (jest `testPathIgnorePatterns` in `apps/mobile/jest.config.js`, `exclude` in `apps/mobile/tsconfig.json`); confirm each fails for a missing module or id.

## Phase 3: US1 implementation (Month + chips)

- [x] T008 [P] [US1] `H/month.ts` per plan "Interfaces" (month names in a local `MONTHS_LONG` table, weekday from `@sm/domain` `weekdayName`; no `Intl`, no `Date` zone math beyond `isoOfDate` for today). Green T002.
- [x] T009 [US1] `H/useFamilyEvents.ts`: add `fillThrough?: string | null` (research R1 stop rule: fetch the next page while the last loaded `date` ≤ `fillThrough` and a page is due; a failed page stops it). Keep `keepFillingToday` unchanged.
- [x] T010 [US1] `H/openEvent.ts`: `eventTarget(e, stack, childId?)` (plan D5). `H/wording.ts`: add the `SCHEDULE_VIEW` strings of plan "Wording".
- [x] T011 [US1] `H/useScheduleView.ts` (plan D4 state; default `{ mode: "list", childId: null, month: monthOf(today), day: today }`; a `childId` no longer in `queryKeys.children` resets to null).
- [x] T012 [US1] `H/ChildChips.tsx` (FilterButton per child, `selected` spoken, equal-name rule) and the mode switch (two FilterButtons) inside `H/ScheduleScreen.tsx`.
- [x] T013 [US1] *Built as part of `H/MonthView.tsx` (no separate MonthGrid file).* `H/MonthGrid.tsx` (7 columns, `t.size.minTapTarget` min height, numbers `variant="body"` with `maxFontSizeMultiplier={2}` as `BannerCard.tsx` does, dot under the number: filled / hollow (border only), today outlined, chosen filled with `accent`/`onAccent`, past days muted text not buttons, cells' labels from `dayCellLabel`).
- [x] T014 [US1] *Built: MonthView holds the ‹ title › bar and the grid; the day heading, rows, empty texts, placeholders, LoadError and return focus live in `ScheduleScreen.tsx`'s one list (plan D10).* Was: `H/MonthView.tsx`: header (‹ `IconButton icon="back"` / title / › `IconButton icon="chevron"`, disabled rules, title announced via `@/a11y/announce`), `MonthGrid`, day heading + `FamilyEventRow` rows (`schedule-month-row-*`, `showDay={false}`), empty texts, placeholder rows while `fillThrough` paging runs, `LoadError` for a failed page; `useOpeners` for return focus.
- [x] T015 [US1] `H/ScheduleScreen.tsx` (`git mv` of `ScheduleList.tsx`; one SectionList for both modes, plan D10): today's `Screen`/heading/gone-notice/`NoChildren` shell from `ScheduleList.tsx`, then switch, chips, and the List body (`ScheduleList` refactored to take `events` filtered by chip and the `childId` for `eventTarget`) or `MonthView`; `useScrollToTop` on whichever scroller shows. `M/app/(tabs)/schedule/index.tsx` renders `ScheduleScreen`. Keep every 015 test id.
- [x] T016 [US1] Green T004–T006; remove any T007 exclusion for them (exact edits).

## Phase 4: Phone journey and flows (US1)

- [x] T017 [P] [US1] `e2e/runner/plans-017.ts` (`home-017-01-month-day-event`: reuse `PLANS_011["sched-011-us5-guardian"]` seed; set `E2_ID`, `E2_DATE`, `MONTH_STEP`) and its import line in `e2e/runner/plans.ts`.
- [x] T018 [US1] `e2e/flows/home-017-01-month-day-event.yaml` (`tags: [home, schedules, navigation]`; plan "Test plan"); add the new ids to `e2e/flows/TESTIDS.md`; `pnpm --filter @sm/e2e e2e:validate` passes.
- [x] T019 [US1] `e2e/flows/a11y-01-tour.yaml`: on the Schedule stop, tap `schedule-mode-month`, assert `schedule-month-title`, tap `schedule-mode-list`.
- [x] T020 *Done 2026-12-12: quick green; the four flows passed on the iPhone 15 (load ~5).* `scripts/verify --quick` green; then (check `uptime`; skip above load ~30) `scripts/verify --flows home-017-01-month-day-event,home-015-02-full-schedule,sched-011-us5-guardian,home-015-01-event-back`.

## Phase 5: Wrap-up for US1

- [x] T021 Add a row to `docs/release-blockers.md` for 017: SE run of `home-017-01`, the dark/xxxl `a11y-01-tour` pass (SC-005), VoiceOver pass of the grid and chips, and (if Phases 6–7 are skipped) US2 deferred.
- [x] T022 *Done: principal-engineer and security-reviewer ran instead; findings 1, 2, 3, 5, 6, 7 fixed, 4 recorded (research R1, release-blockers 32).* Self-review against spec FR-001…FR-011 (every FR has code and a test); fix once.

## Phase 6: US2 server instants (skip together with Phase 7)

- [x] T023 [US2] *Built: one case compares every row of gia's feed with the stored `starts_at`/`ends_at` (the org-zone instants; the seeded events are near today, so one zone offset is exercised).* Tests first: `apps/api/test/integration/family-events.test.ts` asserts `startsAt`/`endsAt` (an 18:00–19:30 practice in CDT and one in CST); fails for the missing fields.
- [x] T024 [US2] `packages/contracts/src/api/schedules.ts`: `FamilyEvent` + `startsAt: IsoDateTime, endsAt: IsoDateTime`.
- [x] T025 [US2] `apps/api/src/db/queries/family.ts`: select `to_char(f.starts_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')` and the same for `f.starts_at + (f.end_time - f.start_time)` (research R2, plan D8); map to `startsAt`/`endsAt`. Green T023.
- [x] T026 [US2] *Built in the fake handler only (`withInstants`, America/Chicago with the US daylight rule), so fixture overrides stay consistent.* `MT/schedules-support.ts` `famEvent` and `MT/fake-api/family-events.ts` emit `startsAt`/`endsAt` (derive from date + time as CST/CDT fixed offsets in the fixture only); jest green.

## Phase 7: US2 phone calendar — needs a new dev build (skip together with Phase 6)

- [x] T027 [US2] *Done: `docs/adr/0022-phone-calendar-write-only.md`; plugin also turns `calendarPermission` and `remindersPermission` off, so Info.plist carries only the write-only key (checked with `expo config --type introspect`).* Copy `adr-draft-phone-calendar.md` to `docs/adr/00NN-phone-calendar.md` (next free number); add `expo-calendar` with `pnpm --filter @sm/mobile exec expo install expo-calendar`; add the plugin to `apps/mobile/app.config.ts` `plugins`: `["expo-calendar", { writeOnlyAccess: true, writeOnlyCalendarPermission: "Allow Sports app to add games and practices to your calendar." }]`.
- [x] T028 [US2] *Written right after the code (plan D15), plus `unit/phone-calendar.test.ts` for the module's own rules (SC-004).* Tests first `MT/screens/schedule-calendar.test.tsx`: spec US2 AS-1…AS-6, SC-004, with `@/features/home/phoneCalendar` mocked by `jest.mock`.
- [x] T029 [US2] `M/auth/secure-storage.ts`: `ADULT_KEYS.calendarAdded` (JSON list of event ids, last 500).
- [x] T030 [US2] *Not needed: jest-expo already mocks the `ExpoCalendar` native module; the unit test fakes `expo-calendar` with `jest.mock`.* Jest double for `expo-calendar` in `MT/fake-api/mocks/` registered in `MT/fake-api/setup.ts` (only if a test imports the real module path; the screen tests mock `phoneCalendar` itself).
- [x] T031 [US2] *The control is an outline button, not a link (plan D13).* `H/phoneCalendar.ts` (`addToPhoneCalendar`: request write-only permission, default calendar, create each event per ADR fields, record ids; `{ denied: true }` on refusal) and `H/AddToCalendar.tsx` (link, "Getting events…" while `fillThrough: "9999-12-31"` pages in List, ConfirmDialog, result line `schedule-add-calendar-result`, denied box with Open Settings `Linking.openSettings()`), placed under the chips in `H/ScheduleScreen.tsx`. Green T028.
- [x] T032 [US2] *Done 2026-12-12: the runner's prebuild + Release build with the new module took about 14 min (08:02 to 08:16 UTC, load 50-170 from another project); `home-015-01`, `home-015-02`, `home-017-01` passed; `sched-011-us5-guardian` failed waiting for `schedule-title` after Back (the taller header scrolls it off; the list keeps its scroll), fixed in that flow and in `home-015-02` to wait for the row.* Rebuild the e2e and dev clients (`e2e/runner/build-ios.sh`); re-run T020's `--flows` list; add the device hand check (permission prompt, events in Calendar, no duplicates on a second tap) to the 017 release-blockers row.
