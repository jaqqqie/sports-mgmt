# 033 — Schedule month (7c-2)

**Lane:** quick

## What and why

Second slice of roadmap 7c. The Schedule tab's Month view is rebuilt to I-2 (`docs/design/2026-12-connected-feel/screens/I-2-Month.html`): each day shows which children have something on, games and fully cancelled days stand out, and the chosen day's events use the List's rows. Weeks start on Monday, matching the List (032).

## Done when

- B1. In Month, the screen title is the month ("September", with the year when it isn't this year), with ‹ › beside it. Same limits as today: from this month to 12 months ahead.
- B2. The grid starts on Monday (M T W T F S S).
- B3. A day with events shows the marks of the children who have a not-cancelled event that day, and a game mark when one of them is a game. At most two marks, then "+N", so a cell never overflows at large text.
- B4. A day whose events are all cancelled has the cancelled colour, a struck-through number and the cancelled icon. Today has an outline, the chosen day a dark fill. Past days stay plain text, not buttons.
- B5. Each day speaks its contents: "Tuesday, September 7, practice for Leo and Sofia", "Saturday, September 11, game for Leo, selected", "Thursday, September 9, all cancelled", "…, today".
- B6. Below the grid, the chosen day ("Sat, Sep 11") and its events as one white block of List rows; a row opens the event sheet and focus returns to it. Empty day and empty month work as today.
- B7. Unit tests cover the Monday-first grid (a month starting on Sunday, February), each day's marks (child filter, cancelled events left out, game mark, "+N"), and the spoken label.

## Out of scope

- The List (032). Past events. Changing which months can be shown.

## What changes

- **Data / API:** none.
- **Screens (`apps/mobile/src/features/home`):** `MonthView` and its `DayCell`; `month.ts` (`monthCells` Monday-first, `dayCellLabel`, a pure "what's on this day" helper); `ScheduleScreen`'s Month part (title, chosen day's rows via `WeekRow`). A small `game` icon in `src/ui/icons.ts` (none exists). `AddToCalendar`'s unused `onNeedAll` path removed (deferred from 032).

## Decisions

- Day labels say "game for Leo" rather than the mockup's "Leo's game", so every kind reads the same way ("practice for Leo and Sofia").
- With three or more children on one day: the first two marks, then "+1". (Owner approved both, 2026-12-21.)

---

<!-- Below this line is the builder's working space. The user doesn't need to review it. -->

## Work log

- [x] `month.ts`: Monday-first `monthCells`, a pure day-contents helper (marks, game, all cancelled, "+N"), `dayCellLabel`; unit tests.
- [x] `game` icon; `MonthView`/`DayCell` to I-2.
- [x] `ScheduleScreen` Month: month title with ‹ ›, chosen day's rows via `WeekRow`.
- [x] Remove `AddToCalendar`'s `onNeedAll`; fix tests and flow ids that pinned the old grid.

### Changed after approval

- The month title keeps the id `schedule-month-title` in Month (the display heading's id is `schedule-title` in List), so the flows need no change. The day cells' `schedule-month-dot-<date>` became `schedule-month-marks-<date>` (and `-game-`); no flow used it.
- A chosen day that is also all cancelled keeps the cancelled colour with a thick dark outline instead of the dark fill, so its struck number stays readable.
- Marks wrap onto a second line instead of growing wider than the cell.
- `monthTitle` ("September 2027") replaced by `monthHeading` (year only when not this year).

### Review fixes

- With the Kids list loading or failed (no colour slots), a day's children now count in "+N", so a day with events never shows a blank cell. Unit-tested.

### Deferred

- Phone flows not run (simulators paused). `--e2e-plan`: every flow on iPhone 15 (`ui/icons.ts` changed). No flow yaml edited; no API integration files.
- Unverified on a device: the grid's marks and "+N" at 2× text on an iPhone SE, the cancelled day, the game mark.
