# 040 — Admin team page and Teams tab: the new look (7f-3)

**Lane:** quick

## What and why

The admin team page gets the H-5 look: what the team still needs is at the top with the button that fixes it, and "Edit team" becomes actions on the page. The Teams tab's list gets the same look.

Mockups: https://claude.ai/artifact/9BmiE4TPVa8f3F3UYH1Afd (owner chose A, and the new list).

## Done when

- A1. The top card says the most pressing thing: "No coach yet" or "No head coach yet" (Add a coach), "Waiting for <name>" when a head coach's invite is unanswered (Open the invite), else "Nothing to sort out". Under it: players and events to come. An ended season shows no warnings.
- A2. Coaches: head first, then assistants, then invites marked "Invite pending". Tapping one opens today's sheets. Add a coach, the six-coach limit and other team roles work as today.
- A3. Players: name, grade and age, "Outside range", Remove (asks first), Add players. The count of children in the division with no team opens Add players.
- A4. Schedule is one row with the next event and the count, and opens the full schedule. Add event stays. Team chat is a row with the last message time.
- A5. Rename and Move open sheets; Archive and Delete ask first. Move lists the divisions and marks a full one.
- A6. When players, coaches or events block an action, it can't be tapped and the reason is under it. If that changed meanwhile, today's refusal shows. If someone else changed the team, the sheet says so and shows what is saved now.
- A7. An archived team shows its date and "Restore team". Archived seasons and staff who may only look get no actions.
- A8. The Teams tab shows each division's range, weight limit and teams, with players, coaches and the same coach warnings. The tab's count stays as today, so "No head coach yet" isn't in it.
- A9. Loading, failed and offline states, and Back to the same place, work on both pages.

## Out of scope

- The coach's own team page, the division page, and the pages these rows open.

## What changes

- **Data, API, permissions:** none.
- **Screens:** the team page, the Teams tab, new Rename and Move sheets. Renaming and moving are now two saves.

## Where this differs from H-5

No Confirm step. Coaches, Remove and Delete are added. "Team chat ready" is replaced by the schedule. The app's own Back bar stays.

## Not checked on a phone

Phone runs are still off. About 28 flows touched; the list goes in `docs/release-blockers.md`.

---

<!-- Below this line is the builder's working space. The user doesn't need to review it. -->

## Work log

- [x] Roadmap: 7f-2 merged, 7f-3 in progress
- [x] Team page: status card, coaches, players, schedule and chat rows
- [x] Settings: Rename and Move sheets, Archive, Delete, reasons, Restore; remove the edit route
- [x] Teams tab list
- [x] Tests: status choice, blocked reasons, sheets (save, conflict, gone, full), read-only cases, list warnings and count
- [x] Flow list confirmed with `--e2e-plan`; release blocker row
- [x] Quick check, review (7 findings, all fixed, with tests except the roster tint in a past season and leaving at once after Delete)

- [x] Old tests: `team-form-events` and `team-form-players` replaced by `team-settings`; Edit-mode cases of `team-form` moved there; pinned words and the admin schedule card's rows loosened or removed

### Changed after approval

- Closing the Rename sheet drops what was typed without asking, as the Place sheet does. The old Edit form asked "Discard changes?".

### Deferred
