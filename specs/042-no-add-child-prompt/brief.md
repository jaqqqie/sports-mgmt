# 042 — No "Add a child" prompt on Home and Schedule

**Lane:** quick

## What and why

Someone with no children and nothing on their schedule sees a "No children yet" box with an "Add a child" button on Home and on the Schedule tab, every time, until a child exists. A coach or admin with no child of their own gets it too. The owner decided on 2026-12-22 that children are added from the Family tab only and that nobody should get a standing prompt.

The button is also broken: after Save the app goes back to Home, and Family keeps showing the Add a child form with no Back button (reproduced on the simulator as a demo admin with no children). Removing the button removes that path.

## Done when

- A1. With no children and no events, Home shows the same "Nothing scheduled" box as a parent whose children have no events. No "No children yet", no "Add a child" button.
- A2. The Schedule tab does the same: its usual List/Month control and its usual empty text, with or without children.
- A3. Adding a child from the Family tab works as today (list, Add a child, Save, back on the list with the child).
- A4. `NoChildren` and the Home-only kids count are gone from the code; no test id `home-no-children` remains.
- A5. `scripts/verify --quick` passes; the phone flow `us1-05-add-child` still passes.

## Out of scope

- Showing a coach's own team events on Home. Home reads children's teams only (`app.my_family_events`); adding coached teams is a database access change for the full lane. Noted in the roadmap.
- The Family tab's own "No children yet" text and button: unchanged.
- Any new wording: both empty states reuse words already in the app.

## What changes

- **Screens:** `HomeScreen` and `ScheduleScreen` drop their no-children branch; `features/home/NoChildren.tsx` and `useKidsCount.ts` are deleted, with the three unused `HOME` wording entries.
- **Tests:** the Home, Schedule list and Schedule month tests that expect the box and its three router calls are replaced by "no children: the plain empty state and no add-child button". These pinned the old design, not behaviour we keep.

---

<!-- Below this line is the builder's working space. The user doesn't need to review it. -->

## Work log

- [x] Home: remove the no-children branch and the kids count
- [x] Schedule: remove the no-children branch (list and month)
- [x] Delete NoChildren, useKidsCount, unused wording; update tests (five tests replaced by four; `leaving-015`'s "Add a child" stack test deleted: the path is gone)
- [x] `scripts/verify --quick` (pgTAP included); rebuilt; `us1-05-add-child`, `nav-03-child-back-to-kids`, `home-015-02-full-schedule` pass on the iPhone 15; Home checked on the simulator as Marcus (no children)
- [x] One review (one point: Month with no children; checked with a new test, no fix needed)

### Changed after approval

- 2026-12-22: Month no longer falls back to List when the last child is removed; it stays on Month, empty. Follows from A2 (the same control with or without children).

### Deferred

- Coach's team events on Home: roadmap note.
