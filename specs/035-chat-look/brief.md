# 035 — Chat in the new look (7d-2)

**Lane:** quick

## What and why

The Chat tab moves to direction G: the room list as one white block (mockup A, owner's pick 2026-12-21) and the room as drawn in G-3, with the team's next event pinned at the top. It changes how chat looks and what it links to, not who can see or do what. The event cards on posts follow as 036.

## Done when

- A1. The list is one white block, newest first, "Archived" below. A row shows team, season, latest message, time, unread count, "Muted" and "@" as today. A parent's row carries their children's marks and names; other rows a group icon.
- A2. The room has G-3's header (Back, mark, team, "Leo's team · 6 people", info), white message bubbles, and a floating message box with a round Send button. Mute moves from the header into info, where it already is too.
- A3. Each message shows Reply and "⋯". "⋯" opens today's menu, reactions first, and replaces the React button.
- A4. A pinned strip shows the team's next event that hasn't ended ("NEXT Tomorrow 6:00 PM · Practice · Field 3"), or says it is cancelled. Parents and the team's coaches see it. There is no strip for other admins, archived rooms, or when nothing is coming up.
- A5. Tapping the strip opens the event: a parent's sheet over the room, a coach's event page. Closing the sheet returns to the same place in the room. "Reply in the team chat" on that sheet returns to the same room with the event tagged, never a second copy.
- A6. 034 holds: name and placeholder at once, header and messages read together, no lost messages. The strip and marks load separately, never delay messages, and don't move what is being read when they appear.
- A7. At 2× text on an iPhone SE nothing is cut off, and a message with its quote and reactions fits above the message box.

## Out of scope

- 036, full lane: event cards on posts with "Since cancelled · Lightning". It needs a change to the database function that decides who sees event details.
- The notifications question, report pages and pop-up sheets keep their look. Dark mode.

## What changes

- **Data / API:** none. The strip uses the schedule reads parents and coaches already have.
- **Screens:** `ChatListScreen`, `ChatRoomRowView`, `RoomScreen` and its parts; `EventSheet` gains the Chat tab as a place it can open.

## Open questions

- Q1. G-3 doesn't draw your own messages. Keep them on the left like everyone's, as today? (Default: yes.)
- Q2. A coach's event page lives in Manage, so from the Chat tab the strip switches tabs. OK for now? (Default: yes; 7f reworks Manage.)

---

<!-- Below this line is the builder's working space. The user doesn't need to review it. -->

## Notes

- Mockups: https://claude.ai/artifact/JQ5BvfL4iSUUAvobFzQULn (A chosen).
- A7 can't be measured on a device here (Linux, no iPhone simulator); say so in the wrap-up. History: release blocker 34.
- Strip: parent from each child's teams (`GET /v1/children/:id/schedules`); coach `GET /v1/teams/:teamId/schedule`. First event not ended, cancelled or not.

## Work log

- [x] Room list.
- [x] Room header, bubbles, "⋯", message box.
- [x] Next strip; event sheet in the Chat stack; reply back to the same room (stack-sim tests for each way in).
- [x] `--quick`, slower tests from `--e2e-plan`, one review.

### Changed after approval

- 2026-12-21. The header is solid page colour, not see-through glass, and the message box floats on the page with no messages passing under it: overlaying both would have changed how the list works out where to open and scroll (034's behaviour). The strip does lie over the messages.
- The strip is one line. Above 1.3x text it says only the day and time (or "Cancelled · Tomorrow"), so messages keep their space on an iPhone SE; the spoken name says everything.
- "⋯" also shows in an archived room (Copy, Report), which until now needed a long press.
- The "N new" marker and unread counts are ink, not G-3's blue: blue is a child's colour.
- A parent who opens a room from Manage (an admin who is also a parent) gets the event sheet in Home, as Manage has no parent event page.
- Tests: the header bell's and the React button's tests in `chat-room-019` were replaced (mute in Room info, "⋯"); the bell steps left `chat-012-a11y`.
- After the review: children's marks and a parent's strip come from each child's own teams, so they hold with nothing coming up; a failed mute is explained beside the switch; an event deleted meanwhile leads back to the room; the strip reads again on a notice and every five minutes; the list always keeps the strip's space for parents and coaches.

### Deferred

- 036 (full lane): event cards on posts, "Since cancelled · Lightning".
- Not run: phone flows (no iPhone simulator on Linux; `--e2e-plan` asks for every flow on iPhone 15, as shared UI changed) and any look at A7 on a real iPhone SE.
