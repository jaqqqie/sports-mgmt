# 030 — Event sheet (7b-2)

**Lane:** quick

## What and why

Second slice of roadmap 7b. A parent's event opens as a sheet over the screen they were on (G-2, `docs/design/2026-12-connected-feel/screens/G-2-Event.html`), not as a new page, and links to the team chat. Closing it returns exactly where they were. Coach and admin event pages stay pages.

## Done when

- A1. A parent's event opens as a sheet (028's look: radius 28, grabber, Close, drag down, Reduce Motion fades) from Home, Schedule and a child's page. Close, drag down, Android back and the dim all return to the same scroll position with focus on what opened it.
- A2. Links and notices that open an event still work: the sheet opens over that tab's root (or over Activity, from a notice).
- A3. The sheet shows: status ("Cancelled · Lightning" / "Changed" with icon and words), title, day, time and place, arrive-by, home/away, notes, and the adult's children on the team with their `ChildMark` and team name.
- A4. "Reply in the team chat" opens that team's chat room in the same tab, shown only when the adult can see the room. Back from the room returns to the sheet.
- A5. When the event is cancelled, "Next <practice/game>" shows the team's next event of the same kind that isn't cancelled, if one is loaded; tapping it swaps the sheet to that event.
- A6. Unit tests cover the next-event rule, the reply button's rule, and the children shown.

## Out of scope

- Chat posts about the event ("About this practice", 7b-3). The Next up card growing into the sheet (later polish). Coach and admin event pages, Edit, Cancel, Delete (unchanged pages). Wording.

## What changes

- **Data / API:** none. The children and the next event come from the family events Home and Schedule already read; the room from the chat rooms list.
- **Screens (`apps/mobile`):** the three guardian event routes (`home/`, `schedule/`, `kids/…/events/[eventId]`) present as transparent modals; a new `EventSheet` (guardian) uses a route version of `Sheet` that closes with `router.back()`. New route `schedule/chat/[teamId]` (the room, as Home and Family have). `EventPage` keeps coach and admin.

## Decisions

- The card-grow motion is left for later polish; the sheet slides up like every other (owner approved the brief with this default, 2026-12-21). Branch stacked on `029-home`.

---

<!-- Below this line is the builder's working space. The user doesn't need to review it. -->

## Work log

- [x] Route version of `Sheet` (closes with `router.back()`, same look, Reduce Motion).
- [x] Pure rules (tested): next event when cancelled, reply button, children shown.
- [x] `EventSheet` (guardian) and the three guardian event routes as transparent modals; `EventPage` keeps coach/admin.
- [x] `schedule/chat/[teamId]` route; Reply opens the room in the same tab.
- [x] Focus and scroll return; links and notices still land; fix tests and flows that assumed a page.

### Changed after approval

- No test was deleted or loosened. `event-page.test.tsx`, `schedule-stack*.test.tsx` and the other guardian-event tests pass unchanged against the sheet (the test ids `event-title`, `event-when`, `event-location`, `event-cancelled`, `event-changed`, `event-team-line` are kept).
- New tests: `test/unit/event-sheet-rules.test.ts` (next event, reply button, children shown), `test/screens/event-sheet.test.tsx` (what shows, reply, next, close paths).
- Phone flows edited (header Back / "Back to Activity" became the sheet's Close, `event-sheet-header-close`): `home-015-01`, `home-015-02`, `home-015-04`, `home-017-01`, `sched-011-nav-01`, `sched-011-us5-guardian`.
- Differences: the floating tab bar hides while a route sheet is open (it belongs to the tab navigator and would float over the sheet's lower edge). `Sheet.tsx` now exports `SheetFrame`, `useSheetDrag` and `Dim`, shared by `Sheet` and the new `RouteSheet`. `schedule/chat/[teamId]` uses the room context `home`, so a lost room there lands on Home (the chat feature has no Schedule context; outside this brief's files). `EventPage` is untouched; its guardian branch is no longer reached by a route. New words: "Reply in the team chat", "Next practice/game".

### Review fixes

- The tab bar hides only while a route sheet is focused (not under a pushed room, nor in another tab's stack).
- `RouteSheet` always goes back once after its exit (a drag no longer sticks it); drags are ignored while closing (`shouldTrackDrag`, `once`).
- A swap to the next event carries the origin (Activity) to the new sheet (`peekOrigin` added to `notices/origin.ts`).
- New room context `schedule` (`chat/lostAccess.ts`): a lost room lands on the Schedule root; `schedule/chat/[teamId]` uses it.
- New ids added to `e2e/flows/TESTIDS.md`.

### Deferred

- Phone flows not run (simulators paused). `--e2e-plan`: every flow on iPhone 15 (shared `ui/Sheet.tsx` changed; cold build ~6 min). Edited: `home-015-01`, `home-015-02`, `home-015-04`, `home-017-01`, `sched-011-nav-01`, `sched-011-us5-guardian`. No API integration files called for.
- Unverified on iOS (review finding, not fixed blind): Reply pushes a card screen over a `transparentModal` route; react-native-screens may show the room inside the modal (no header, see-through). If it does on the first iOS run, close the sheet before pushing the room (Back then returns to the screen under the sheet, a change to A4) or give the room routes modal options.
- Also unverified on a device: slide/fade and drag, Android back playing the exit, VoiceOver not reaching the screen behind the sheet, the Next swap re-sliding, focus and scroll return, the notice → Activity close.
- `EventPage`'s guardian branch is now unreached; remove it when the coach/admin pages are rebuilt (7f).
