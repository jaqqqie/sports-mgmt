# Feature Specification: Schedule Month view, child filter, add to phone calendar (UI redo, slice b3)

**Feature Branch**: `017-schedule-month`

**Created**: 2026-12-12 (drafted overnight; owner pre-approved every decision, each marked "Decided overnight:")

**Status**: Draft, gate auto-approved by the owner's overnight rule (2026-12-12)

**Input**: Owner brief 2026-12-12, slice b3. Design canvas board "Chosen · Schedule: list or month" (Quiet-Schedule), for **layout only**. Today's look (theme roles, 014 blocks); the Scoreboard look is not applied.

## Why (from the code, 2026-12-12)

- The Schedule tab (015 US2, `apps/mobile/src/features/home/ScheduleList.tsx`) is one list of every upcoming event of every child, grouped by day. A parent can't see a month at a glance, and with three children on four teams can't narrow it to one child.
- Nothing puts games and practices on the phone's own calendar; parents copy them by hand.
- 015's test `schedule-list.test.tsx` `[US2 AS-7]` pins "no List/Month switch, no child filter, no calendar button": this slice replaces that test.
- Today's words reused here: day headings `dayLabel` ("Sat, Sep 11"), rows `FamilyEventRow` (team · `eventLine`, children · place, "Cancelled · <Reason>", "Changed: was …"), "Nothing scheduled" + `SCHEDULE_EMPTY_BODY`, "No children yet" box (`NoChildren`), child display names `coalesce(preferredName, firstName)` (the family read's `children[].name`).

## User Scenarios & Testing *(mandatory)*

### User Story 1: See the month and filter by child (Priority: P1)

Jo has two children, Ava (Hawks 10U) and Ben (Comets K–2). Jo opens **Schedule**. Under the heading are two switch buttons, **List** (selected) and **Month**, and a row of chips: **All**, **Ava**, **Ben**. Jo taps **Ben**: the list shows only events with Ben on them. Jo taps **Month**: a month grid for this month shows, each day with an event marked by a dot. Jo taps Saturday the 19th: under the grid, that day's events show as rows. Jo taps **›**: next month shows. Tapping a row opens the event page; Back returns to the month, with the same month and day chosen.

**Why this priority**: it's the slice's point; the month view is the canvas's main ask.

**Independent Test**: jest-expo component tests with the fake family-events API (two children, three teams, events this month and next, a cancelled and a changed one, siblings on one team, many pages, none). One phone journey: Schedule → Month → a day → event → Back → same month and day.

**Acceptance Scenarios**:

1. **Given** Jo opens Schedule, **Then** under the heading there are two buttons "List" and "Month" (List selected, its state spoken "selected"), and, when Jo has two or more children, the chips "All", then each child by display name in the order of the Family list (`GET /v1/children`), with "All" selected.
2. **Given** List with "Ben" chosen, **Then** only events whose `children` include Ben show, under today's day headings; a sibling event (Ava and Ben on one team) shows once and still names "Ava and Ben". Tapping it opens the event page **for Ben** (the chosen child), not the first child by name.
3. **Given** Jo taps **Month**, **Then** the grid shows the month that holds the phone's today: a heading "December 2026", weekday letters S M T W T F S, a cell per day; days with at least one event (after the chip filter) show a dot; today's cell is outlined; days before today are shown muted and are not buttons. The day selected is today; its events list under the grid with a heading "Sat, Dec 12" and the rows (today's `FamilyEventRow`, without the day line).
4. **Given** Month, **When** Jo taps a day with events, **Then** that day becomes selected (filled, spoken "selected") and its rows show under the grid. **When** Jo taps a day without events, **Then** the list under the grid says "Nothing on this day".
5. **Given** Month, **When** Jo taps **›**, **Then** the next month shows, its first day with an event is selected (else no day, and the list says "Nothing scheduled this month"), and the new month's name is announced. **‹** is disabled (spoken "dimmed") on the month that holds today: past events are not on this tab (015 out of scope, kept). **›** stops at 12 months after today's month.
6. **Given** a month whose events are not loaded yet, **When** it shows, **Then** the grid shows with placeholder rows under it while the next pages of the family read load, until the loaded events reach past the month's last day or there are no more pages. No event shows twice and none is skipped.
7. **Given** Month with a chosen day, **When** Jo opens an event and comes Back, **Then** Schedule is still in Month, on the same month, the same day selected, focus on the row that was tapped.
8. **Given** Jo switches back to **List**, **Then** the chip choice stays. *Decided overnight (plan D10): List's own scroll offset is not restored.*
9. **Given** an adult with exactly one child, **Then** no chips show. **Given** no children, **Then** neither the switch nor the chips show, only today's "No children yet" box.
10. **Given** a cancelled event on a day, **Then** the day still shows a dot, and its row shows as today's (Cancelled label, struck text). A day whose every event is cancelled shows a hollow dot (shape, not colour) and its spoken label says "all cancelled".

### User Story 2: Add these to my phone's calendar (Priority: P2, may be skipped: needs a new dev build)

Under the chips, a link **Add these to my phone's calendar**. Jo taps it: a question "Add 14 events to your phone's calendar?" with **Add** and **Cancel**. After Add, the phone asks once for calendar access (write only); the events go into the phone's default calendar, and the app says "14 events added". Tapping it again later adds only events not added before from this phone ("3 events added · 11 were already there").

**Why this priority**: useful but separable; it needs a native module, so every phone test needs a new dev build (owner brief). It ships in its own last phases and can be skipped without touching US1.

**Independent Test**: component tests with the calendar module replaced by a fake (`features/home/phoneCalendar.ts` mocked): counts, cancelled events left out, the question, the "already there" sum, denied access. No phone flow (the system permission sheet and Calendar app are outside the app; a hand check on a device is a release-blocker line).

**Acceptance Scenarios**:

1. **Given** List, **Then** "these" means every upcoming, not cancelled event that matches the chip (the link pages through the family read to its end first, with "Getting events…" on the link while it loads). **Given** Month, **Then** "these" means the shown month's upcoming, not cancelled events that match the chip. The question names the count: "Add 1 event …" / "Add 14 events …".
2. **Given** none to add (all cancelled, or none), **Then** the link is not shown.
3. **Given** Jo taps Add, **When** access is granted, **Then** each event is written with title "<team> · <event title>" (e.g. "Hawks 10U · Game vs Riverside"), the event's place as location, its start and end instants from the server, and notes "<children> · from the Sports app" (e.g. "Ava and Ben · from the Sports app"); the app announces and shows "14 events added".
4. **Given** some were added before from this phone, **Then** they are skipped and the line says "3 events added · 11 were already there". **Given** every one was added before, **Then** "All 14 were already there".
5. **Given** access is denied (now or before), **Then** the app shows "Calendar access is off. Turn it on in Settings to add events." with a **Open Settings** button (`Linking.openSettings()`), and adds nothing.
6. **Given** an event changes or is cancelled after it was added, **Then** the phone's copy is not changed (this slice adds; it doesn't keep copies up to date). The question's body says so: "Changes made later won't update your calendar."

### Edge Cases

- **Time zones.** An event shows on its own date (`date`, the org's date), as in List. The grid's "today" is the phone's today (`isoOfDate(new Date())`, as Home's heading). The calendar copy uses the server's instants (`startsAt`, `endsAt`, US2), never a time zone computed on the phone (ADR 0013).
- **Ended events.** An event that has ended leaves Month as it leaves List (the family read returns only events not ended). Today's ended event: no dot if nothing else that day.
- **Chip of a child with no events.** List: "Nothing scheduled" + `SCHEDULE_EMPTY_BODY`. Month: no dots; the list says "Nothing scheduled this month".
- **A child removed from Jo** while a chip for them is chosen: at the next refresh the chip is gone and "All" is chosen.
- **Two children with the same display name.** Chips show "First Last" for those two (both names spoken).
- **Many pages.** Month asks for more pages only for the month shown; List keeps loading as you scroll (015).
- **Offline or failed load.** As 015: cached data stays, the error box with Try again shows above; a failed next page in Month shows the error box under the grid with Try again.
- **Large text.** The grid's day numbers stop at 2× (as rows, 014); a cell keeps the 44 pt minimum tap target and the grid stays 7 columns on an iPhone SE (cells grow taller). At 2× the weekday letters and numbers fit 45 pt wide cells (17 pt × 2 = 34 pt for two digits).
- **Reduced motion.** Month changes don't animate.

### Navigation and focus contract

Schedule is one screen with two modes (no new route). Back's label is "Back" everywhere.

| View | Opened by a tap | Returned to by Back | Loaded fresh from a link/notice |
|---|---|---|---|
| **Schedule, List mode** | As 015: focus on the heading, scroll at top | As 015: focus on the row that opened the page left; scroll kept | Not a link target |
| **Schedule, Month mode** (tap on "Month") | Focus stays on the "Month" button (state "selected" announced); the grid shows the month of today; scroll at top | Focus on the day-list row that opened the page left; same month and selected day; scroll kept | Not a link target |
| Month: **‹ / ›** | Focus stays on the pressed button; the new month's name is announced ("January 2027") | — | — |
| Month: **a day** | Focus stays on the day cell (now "selected"); its list updates below | — | — |
| **Chip** | Focus stays on the chip (now "selected"); the shown list updates | — | — |
| **Event page** over Schedule (from List or Month) | As today's event page | Back → Schedule in the mode it was left in (table rows above) | As today (Family) |
| **Add question** (US2) | Focus on the question's title (ConfirmDialog, as today) | Cancel / Add → focus back on the link | — |

Leaving controls, from every view inside Schedule: a **tab** goes to that tab's stack as left (015); re-pressing **Schedule** pops to the root and keeps the mode, chip, month and day; a second press scrolls to the top. The event page's "go to root" exits stay in the Schedule stack (015 R7, unchanged); proven by `schedule-stack-015.test.tsx` cases for an event opened from Month.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Schedule MUST show a List / Month switch (two `FilterButton`s, test ids `schedule-mode-list`, `schedule-mode-month`) when the adult has at least one child, with List chosen on first open. The choice MUST stay while the Schedule tab's root stays mounted (event page and back, tab switches); it is not saved across app restarts. *Decided overnight: in-memory only; a saved choice is a setting nobody asked for.*
- **FR-002**: With two or more children, Schedule MUST show chips "All" + one per child (`schedule-chip-all`, `schedule-chip-<childId>`), from today's Family-list read (`GET /v1/children`, `queryKeys.children`), in that read's order; the chip filters both modes to events whose `children` include that child. With one child or none, no chips.
- **FR-003**: Month MUST show a 7-column grid for one month (Sunday first), heading "<Month> <yyyy>" (`schedule-month-title`), ‹ (`schedule-month-prev`, disabled on today's month) and › (`schedule-month-next`, disabled 12 months on), day cells (`schedule-month-day-<yyyy-mm-dd>`) as buttons from today on, with a dot when an event (after the filter) is on that day and a hollow dot when every such event is cancelled. Each cell's spoken label: "Saturday, December 19, 2 events" / "…, no events" / "…, 1 event, all cancelled".
- **FR-004**: Under the grid Month MUST list the selected day's events with a heading `dayLabel(day)` (`schedule-month-day-heading`) and rows `schedule-month-row-<eventId>` (today's `FamilyEventRow`, `showDay={false}`), or "Nothing on this day" / "Nothing scheduled this month" (`schedule-month-empty`).
- **FR-005**: Month MUST read events only from today's family read (`GET /v1/family/events`, `useFamilyEvents`, the same `queryKeys.familyEvents` cache as List and Home), asking for next pages until the last loaded event's `date` is after the shown month's last day or `nextCursor` is null. *Decided overnight: no new date-range read. Numbers in research R1: a three-team family's whole season is 101 events (015 R4 seed), 2–3 pages of 50 at 2.0–3.8 ms each; the month three ahead needs at most 3 requests.*
- **FR-006**: Opening an event from Schedule (either mode) with a child chip chosen MUST open the event page for that child; with "All" it opens the first child by name, as 015.
- **FR-007** (US2): a link "Add these to my phone's calendar" (`schedule-add-calendar`) MUST add the US2 AS-1 set to the phone's default calendar after a confirm (`ConfirmDialog`), skipping events this phone added before (by event id, the per-adult setting `calendarAdded`). It MUST NOT be built from an `.ics` file shared through the share sheet. *Decided overnight: `expo-calendar` (write-only access), a native module, in its own last phases; research R2 for why `.ics` + `Share` is not reliable on iOS.*
- **FR-008** (US2): `FamilyEvent` MUST gain `startsAt` and `endsAt` (ISO instants) computed by the server, so the phone never converts an org's wall time itself (ADR 0013). Only US2 reads them.
- **FR-009**: Every colour from theme roles (lint); dots and selection are marked by shape (filled, hollow, outline), never by colour alone. One filled control per area: the chosen switch button / chip / day are the only fills; the calendar link is a link.
- **FR-010**: Schedule (both modes, chips, grid, day list) MUST pass `expectAccessible` in light and dark, phone and iPad, and at the largest text, and show placeholder, empty and error states with the 014 blocks.
- **FR-011**: Tests: `schedule-list.test.tsx` `[US2 AS-7]` is replaced by this slice's tests; screen details are jest-expo tests; one new phone journey (`home-017-01-month-day-event`); `a11y-01-tour` visits Month.

### Key Entities

- **Family event** (015, read only). Gains two derived fields for US2: `startsAt`, `endsAt` (instants of the event's start and end; no new personal data).
- **Added-to-calendar record** (phone only, US2): per adult on this phone, the ids of the last 500 events added to the phone calendar. Purpose: don't add an event twice. Sensitivity: event ids only, no names or dates. Kept as a new per-adult setting `ADULT_KEYS.calendarAdded` in `apps/mobile/src/auth/secure-storage.ts` (Keychain, this device only, chunked), like the unlock and prompt answers; a fresh install clears it (the adult index).

## Success Criteria *(mandatory)*

- **SC-001**: A parent sees which days of this month have games or practices with one tap from the Schedule tab (Month).
- **SC-002**: With a child chosen, every shown event names that child, and every upcoming event naming that child is shown (component test over two children, three teams, siblings).
- **SC-003**: Month for the month three ahead loads with at most 3 family-read requests on the 015 seed family (component test counts requests against the fake with 101 events).
- **SC-004** (US2): Adding twice never duplicates an event in the phone calendar (component test with the fake calendar).
- **SC-005**: At the largest text on an iPhone SE the grid keeps 7 columns and every day number shows in full (dark/xxxl pass of `a11y-01-tour`).

## Assumptions

- Past events stay off the Schedule tab (015 out of scope, kept): Month can't go before today's month. *Decided overnight: a past-events read is a separate slice if parents ask.*
- Week starts on Sunday (US convention; the app is US-only, Texas law section of the constitution).
- The chosen mode, chip, month and day are kept only while the app runs.

## Out of Scope / Follow-ups

- Keeping calendar copies up to date (a subscription feed): it would put a long-lived capability URL with children's names outside the app; needs its own ADR and security review.
- Android calendar check (Android not run, owner brief).
- Past events in Month.
- A week view.

## Changed after approval (overnight, 2026-12-12; each can be undone before the PR merges)

- US1 AS-8: switching back to List keeps the chip but not List's own scroll offset (plan D10: one list for both modes so focus stays on the pressed control).
- Month's "Nothing scheduled this month" also shows for today's month when the (filtered) month has no events, instead of "Nothing on this day" for today.
- A month whose pages failed to load shows only the error box with Try again, never an empty text (review finding).
- Days before the phone's today never get a dot (an event still dated on one, from another zone's evening, would otherwise show a dot that can't be tapped).
- With no children left, Schedule falls back from Month to the List's "No children yet" box (AS-9).
- US2: the "Add these to my phone's calendar" control is an outline button, not a link (plan D13); a failed write shows "Couldn't add the events. Try again." (plan D14); with one event already there the line says "It was already there".
- US2: Month's "these" are the shown month's events from today on (days before today have no dots either).
