# 029 — Home (7b-1)

**Lane:** quick

## What and why

First slice of roadmap 7b. Home is rebuilt to G-1 (`docs/design/2026-12-connected-feel/screens/G-1-Home.html`): one big "Next up" card, a "This week" list and "Needs you", with each child's colour and letter. Events still open today's event page; the event sheet is 7b-2.

## Done when

- A1. The header is the weekday ("Monday"), the bell and the account initials. The "2 events today" line goes.
- A2. With two or more children, a row of buttons (Everyone, then each child with their `ChildMark`) narrows Home to one child. Home keeps its own choice, separate from Schedule's.
- A3. "Next up · <Today / Tomorrow / Sat, Sep 11>" is one large card for the next event that hasn't ended: time, kind and place, the children's marks (spoken by name), and the latest message in that team's chat ("Tanya Brooks: Do they need cleats…") when the adult can see the room. Cancelled and changed events say so in words with an icon. Tapping it opens the event.
- A4. "This week" lists the other events up to 7 days from the org's today: a date block (THU 9), title, time line (cancelled, "Now 11:00 AM · was 10:00", "arrive by 8:15") and the children's marks. With none it says "Nothing else this week". "Full schedule" stays below it.
- A5. "Needs you" sits below "This week". Today's swipeable cards and Home's Chat part go (the Chat tab has the rooms).
- A6. Loading, error with Try again, and no-children states work as today. Focus returns to what opened a page.
- A7. Unit tests cover which event is Next up (ended, cancelled, child filter), the 7-day cut, and the chat line choice (the team's room, a removed post, no room).

## Out of scope

- Opening events as a sheet, the card growing into it, posts linked to an event (7b-2, 7b-3). The bar shrinking on scroll. The Schedule tab (7c). Wording of Needs you items.

## What changes

- **Data / API:** none. Child colours from `GET /v1/children` (`colorSlot`), the chat line from the chat rooms list Home already reads.
- **Screens (`apps/mobile/src/features/home`):** `HomeScreen`, `HomeHeader`, a new `NextUpCard` and `ThisWeek` (replacing `NextUp`, `Banner`, `BannerCard`, `HomeChat`), a child filter built on `ChildMark`. `useFamilyEvents` fills pages until 7 days ahead are loaded (in place of `keepFillingToday`).

## Decisions

- "This week" is the next 7 days from the org's today, not the calendar week. Today's swipeable cards go: only the first unended event is the Next up card (owner approved the brief with these defaults, 2026-12-21).

---

<!-- Below this line is the builder's working space. The user doesn't need to review it. -->

## Work log

- [x] Event selection rules (pure, tested): Next up, 7-day cut, child filter; `useFamilyEvents` fills through 7 days.
- [x] Chat line rule (pure, tested) from the chat rooms list.
- [x] `HomeHeader` (weekday, no summary) and the child filter with `ChildMark`.
- [x] `NextUpCard` and `ThisWeek`; `HomeScreen` order: header, filter, Next up, This week, Full schedule, Needs you.
- [x] Remove `NextUp`, `Banner`, `BannerCard`, `HomeChat`; fix or delete tests that pinned them.

### Changed after approval

- Two small icons, `cancelled` and `changed`, were added to `apps/mobile/src/ui/icons.ts` (A3/A4 need an icon beside the words; none existed).
- Tests: `home-banner.test.tsx` deleted (pinned the removed swipeable cards); `home.test.tsx` rewritten around the new parts (dropped: banner cards, "2 events today", Next up's two rows, Chat part, many-events-today paging); `home-needs-you.test.tsx` order test now header, Next up, This week, Needs you; `leaving-015.test.tsx` lost its "All chats" case (the button is gone). New `test/unit/home-events.test.ts`.
- Flows edited (ids only): `home-015-01-event-back.yaml` (no swipe; Next up card, then a This week row), `home-015-02-full-schedule.yaml` (`home-week` rows). `e2e/flows/TESTIDS.md` Home line updated.
- The `home-no-children` / error box ids stay; the Next up part is wrapped in `home-next` (error, placeholder, card, empty and no-children live there).

### Review fixes

- With a child picked and no unended event of theirs in the loaded pages, Home keeps reading pages (`fillTarget` in `homeEvents.ts`, unit-tested); a failed page still stops it (the hook's existing rule).

### Deferred

- Phone flows not run (simulators paused). `--e2e-plan`: every flow on iPhone 15 (`ui/icons.ts` changed; cold build ~6 min). Edited: `home-015-01-event-back.yaml`, `home-015-02-full-schedule.yaml`. No API integration files called for.
- Unverified on a device: the Next up card and This week rows at 2× text, the child filter's marks, and the 7-day page filling on a real family.
