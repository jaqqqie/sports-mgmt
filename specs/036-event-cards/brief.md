# 036 — Event cards in chat (7d-3)

**Lane:** full: changes the database function that decides what a chat reader sees about an event (rules I), and team messages (VI).

## What and why

A message about an event shows a small card for it, as in G-3 (layout A, owner's pick 2026-12-21): kind, day, time and place as they are now. When the event was cancelled or changed after the message was written, the card says so, so nobody acts on an old message.

## Done when

- A1. The card has two lines: "Practice · 6:00 PM" beside the day, then one of these, first match wins:
  - cancelled after the message: "Since cancelled · Lightning"
  - cancelled before it: "Cancelled · Lightning"
  - over: "Ended · Field 3"
  - date, time or place changed after the message: "Changed · Field 4"
  - otherwise the place.
- A2. No card, and no hint of one, for a reader who can't see the team's schedule, on a removed message, or once the event is deleted. If it is deleted while the room is open, "This event was removed from the schedule." keeps the space for that visit.
- A3. Cancelling, changing or deleting an event updates its cards in open rooms, with no new push and no unread count.
- A4. The card arrives with the messages (034). A status change never changes its height, and an older message that isn't loaded is never added to the list out of place.
- A5. Tapping the card opens the event as the Next strip does. Closing returns to the same place in the room; "Reply in the team chat" there returns to the same room, tagged, never a second copy.
- A6. Above 1.3x text the card is one line: "Thu 9 · 6:00 PM" or "Thu 9 · Cancelled". Screen readers always hear all of it, and can open it as an action on the message.

## Out of scope

- Opening the event for an admin who is neither a parent nor a coach of the team: they see the card without the arrow, as they have no strip today.
- What changed ("was Field 3"): the event page says it. Cards on report pages or in "In <team> chat". Tagging an event from inside the room.

## What changes

- **Data:** one migration, functions and a trigger only; no table or row is altered by it.
- **API:** three more fields on a post's event.
- **Screens:** the room.

## Questions

- Q1. "Changed · Field 4" in place of "Since changed"? (Default: yes.)

## Plan

**Approach.** Extend the one place that builds a post's event, `app.chat_post_rows`; every chat read already goes through it. An open room only re-reads posts whose `rev` moved, so a trigger on the event moves it. Not built: a separate card request, or storing the event's old values on the post.

**Exact changes** (migration 85)
- `app.chat_post_rows`, same signature: `event` keeps `id, kind, date, startTime, cancelled, ended` and gains `location text`; `changed boolean` (`last_change_at > post.created_at`, false when null); `cancel` = `{reason, reasonText, afterPost}` or null, `afterPost` = `cancelled_at > post.created_at`. Same guard as now: not removed, and `authz.can_read_team_schedule`.
- `app.team_event_touch_posts()`, security definer, `search_path ''`, executable by no role. After update on `app.team_event`, when date, start or end time, arrive time, location or `cancelled_at` differs: `rev = nextval('app.chat_rev_seq')` on the event's unremoved posts, then `app.chat_live(team_id)` if there were any. After delete: `app.chat_live(team_id)` (the foreign key already moves `rev`).
- Contract `ChatPostEvent`: `location: string`, `changed: boolean`, `cancel: { reason, reasonText: string | null, afterPost: boolean } | null`.
- App: new `EventCard.tsx` and `eventCard.ts` (which line, spoken text). `nextTarget` takes any event, so card and strip share one route. A parent's card gets its arrow once their children are read, without moving. A message being sent shows a card of the same size. `useRoomPosts` ignores a changed post older than the loaded window while earlier ones remain unloaded.

**Rules kept.** I: guard unchanged; the new fields are ones the same reader already gets from the schedule; the live signal carries only the team id. II/III: no child data; a coach's free-text reason is already on the schedule. IV: events and their audit are untouched. VI/VII: `chat_queue_push` untouched. XI: words and an icon, never colour alone.

**Tests first** (separate agent)
- pgTAP, two orgs: before/after for cancel and change; `event` null for a moderator without `schedules.read`, for a removed post and after delete; the trigger moves `rev` only on that event's unremoved posts, not on a notes-only edit, and queues no push; no role can call the trigger function.
- API integration: a cancel, a change and a delete each reach `changes`, for a guardian and not for another org.
- App unit: the A1 order; an unloaded older post is ignored; the card opens and "Reply" returns to the one room.

**Unmeasured.** The fit at 2x on an iPhone SE: no simulator on this machine. By font widths, "Since cancelled · Lightning" fits an SE at normal text. ADR 0027 gets a short addition; no new ADR.

---

<!-- Below this line is the builder's working space. The user doesn't need to review it. -->

## Notes

- Mockups: https://claude.ai/artifact/5WPEYU7zhTtknMD9LTCLsN (A chosen).
- A cancelled or ended event can't be edited (`team_event_derive`), so "cancelled" is final.
- `112_chat_event_posts.sql` pins the event's key list: extend it, keeping it as a leak guard.

## Work log

- [x] Tests first (separate agent), shown failing.
- [x] Migration 85, contract, API.
- [x] Card, routes, live update, older-post fix.
- [x] `--quick`, code review and security review, one fix round.
- [x] Full check, 2026-12-21: `VERIFY_E2E=0 scripts/verify`, every step before the phone flows passed (21 min). Not a full pass without them.

### Changed after approval

- 2026-12-21, after the two reviews:
  - Lock order (ADR 0027): `schedule_event_open` and a moderator's `send_chat_post` now lock the chat room first. Without it an open room could miss a cancel for good, or a cancel and a chat write could deadlock (500). Migration 85 re-creates both functions.
  - One more field, `endsAt`: a card in a room that stays open turns to "Ended" by itself.
  - The "removed from the schedule" line is for members of the room. An admin reading it sees "This event is no longer available.", as their own schedule access may be what ended. At large text both say "Event gone".
  - A change that arrives while an older page is loading is applied to that page.
- The component is `EventCardView.tsx`: `EventCard.tsx` beside `eventCard.ts` would clash on a Mac.
- The arrow sits on the title's line, so "Since cancelled · Lightning" fits an iPhone SE.
- "Changed" also counts a new end or Arrive by time, which the card itself doesn't show.
- Tests changed on purpose: the key lists in `112` and `chat-event-posts`, and the trigger list in `089`.
- Accepted: a reader without schedule access who calls the API directly sees such a message re-sent unchanged (ADR 0027).

### Deferred

- Phone flows and any look on a real iPhone SE at 2x: no simulator on this machine (release blocker 42).
