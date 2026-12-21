# 032 — Schedule list (7c-1)

**Lane:** quick

## What and why

First slice of roadmap 7c. The Schedule tab's List is rebuilt to I-1 (`docs/design/2026-12-connected-feel/screens/I-1-Schedule.html`): events grouped by week in Home's row style, with the same child filter as Home. Per the owner's note, the list covers a limited stretch ahead, then hands over to Month. Month itself (I-2) is 7c-2.

## Done when

- A1. The List / Month switch stays. Below it, Home's child filter (Everyone, then each child with their mark) replaces the old chips; Schedule keeps its own choice.
- A2. Events are grouped by week, Monday to Sunday: "This week · Sep 6–12", "Next week · Sep 13–19", then "Week of Sep 20". A week with no events is left out.
- A3. Each week is one white block of rows like Home's "This week": date block, title, time line, cancelled and changed in words with an icon, the children's marks. A row opens the event sheet; closing it returns focus to the row.
- A4. The list reaches 4 weeks (this week and the next three). It ends with "See more in Month", which switches to Month showing the month after the list's last day. No more endless scrolling.
- A5. "Add to my phone's calendar" adds the events the list shows (not every upcoming one), with the same confirmation and results as today.
- A6. Loading, error with Try again, nothing scheduled ("Nothing in the next 4 weeks", with the Month button) and no children work as today.
- A7. Unit tests cover the week grouping and headings (Monday start, crossing a month or year, empty weeks dropped), the 4-week cut, the child filter, and the month the hand-over opens.

## Out of scope

- The Month grid's new look: child letters, game mark, cancelled day, Monday start (7c-2). Until then the hand-over opens today's Month.
- Past events. The bar shrinking on scroll. Home.

## What changes

- **Data / API:** none. The list reads pages of `GET /v1/family/events` until 4 weeks are loaded (`useFamilyEvents` `fillThrough`), instead of on scroll.
- **Screens (`apps/mobile/src/features/home`):** `ScheduleScreen`'s List part; a `WeekRow` shared with Home's `ThisWeek` (moved out of it); a pure `scheduleWeeks.ts` (grouping, headings, cut). `HomeFilter` reused; `ChildChips` stays only for its `chipNames`.

## Decisions

- Weeks start on Monday, as drawn. 7c-2 would make the Month grid Monday-first to match (today it starts on Sunday).
- 4 weeks before the hand-over. (Owner approved both, 2026-12-21.)

---

<!-- Below this line is the builder's working space. The user doesn't need to review it. -->

## Work log

- [x] `scheduleWeeks.ts` (pure, tested): Monday weeks, headings, 4-week cut, child filter, hand-over month.
- [x] `WeekRow` moved out of `ThisWeek` and shared.
- [x] `ScheduleScreen` List: `HomeFilter`, week blocks, fill 4 weeks, "See more in Month", empty wording; calendar adds the shown events.
- [x] Fix or delete tests and flow ids that pinned the old list.

### Changed after approval

- `HomeFilter` got an optional `idPrefix` (Schedule passes `schedule-chip`, so its ids and the Month tests' ids stay).
- `useScheduleView` got `openMonth(month)` for the hand-over; the Month switch still opens today's month.
- Week block ids are `schedule-week-<monday>`; `schedule-day-*` is gone (e2e flow `home-017-01-month-day-event` lost its day-heading assertion; its row assertion stays). Flows not run.
- Tests deleted or loosened: schedule-list: day headings, "day heading reads Sat, Sep 11", "first group is the first later day", the four endless-scroll tests (`onEndReached`, placeholder while next page, stops asking) replaced by "pages read until 4 weeks are in"; row text assertions moved to the spoken label (Home's row style); empty wording follows the new title. schedule-calendar: "Getting events…" / read-every-page tests removed (List no longer gathers pages); counts now 7 (the 4 weeks). schedule-month: chip text uses toContain (the child mark adds its letter).
- `AddToCalendar`'s `onNeedAll` path is now unused by Schedule; left in place (still valid, no caller).

### Review fixes

- "See more in Month" now also shows with "Nothing in the next 4 weeks" (A6); the builder's test had pinned its absence and now checks it opens October.
- Rows inside a week are sorted by the org's date (stable), as the old day grouping did; the server orders by start instant, which differs across time zones. Unit-tested.
- Flow `home-015-02-full-schedule`: the changed game's row says "Now 9:00 AM · was 10:00 AM", so the assertion is `.*was 10:00 AM.*`; header comment updated.

### Deferred

- Phone flows not run (simulators paused). `--e2e-plan`: 16 flows (home-015-*, home-016-01, home-017-01, a11y-01-tour, sched-011-us5-guardian, nav-018-01, nav-03, us1-01/05/06, us2-03/09, admin-us2-02); edited: `home-015-02-full-schedule`, `home-017-01-month-day-event`. No API integration files called for.
- Remove `AddToCalendar`'s now-unused `onNeedAll` path (7c-2, which rebuilds Month's use of it).
- Unverified on a device: week blocks at 2× text, the filter's marks on Schedule, the hand-over.
