# 031 — Posts about an event (7b-3)

**Lane:** full — schema change to `app.chat_post`, who can see event details through chat (rules I), and team messages (VI).

## What and why

Third slice of roadmap 7b (G-2, HANDOFF idea 4). A team chat post can be "about" one event. The event sheet shows the latest posts about it, and "Reply in the team chat" starts a post already tagged with that event, so schedule questions and answers stay together.

## Done when

- A1. From the event sheet (parent) or the coach's event page, "Reply in the team chat" / "Post in the team chat" opens the room with an "About Thursday's practice" tag above the message box. The tag can be removed; the post is sent with it.
- A2. The event sheet and the coach's event page show "In <team> chat": the 3 latest posts about the event (sender, role tag, day, text) and "See all N in the chat" when there are more; nothing when there are none or the adult can't read the room.
- A3. Only an event of the room's own team can be tagged; anything else is refused. Editing a post never changes its event. Deleting the event keeps the post and drops the tag.
- A4. A post's event details (kind, day, time, status) reach only readers who can also read that team's schedule; others get the post without them.
- A5. Removed posts don't show in "In <team> chat". Pushes are unchanged: same recipients, same wording (no event details).
- A6. pgTAP and API integration tests cover A3–A5 with two orgs and two teams.

## Out of scope

- The event card inside chat messages and the pinned "Next" strip (7d, G-3; the post data carries the event already). Tagging from inside the room without coming from an event. Admin-scope event pages. History lines ("Ray Dawson cancelled it").

## What changes

- **Data:** `app.chat_post.event_id uuid null`, FK `(event_id, team_id)` → `app.team_event (id, team_id)` `on delete set null (event_id)`; `unique (id, team_id)` added on `app.team_event`; partial index on `(event_id, created_at desc) where event_id is not null`. No existing rows change.
- **Commands / reads:** `app.send_chat_post(…, p_event uuid default null)`: null or an event of `p_team`, else `validation_failed` `eventId:invalid`; a replay with a different event is the existing replay conflict. `app.chat_post_rows` adds `event jsonb`: `{id, kind, date, startTime, cancelled, ended}` when the post has an event, isn't removed, and `authz.can_read_team_schedule(team)`; else null. New `app.chat_event_posts(p_team, p_event, p_limit int default 3, p_at)` returns `{posts, total}` of unremoved posts about the event, newest first, empty unless `authz.can_read_chat(p_team)`.
- **API:** `POST /v1/chat/rooms/:teamId/posts` body gains optional `eventId`. Post items gain `event: ChatPostEvent | null`. New `GET /v1/chat/rooms/:teamId/events/:eventId/posts?limit=3` → `{ items: ChatPost[], total }` (404 when the room can't be read).
- **Screens:** `EventSheet` and coach `EventPage` get "In <team> chat" and the reply button; the room's composer takes an `eventId` route param and shows a removable tag.

## Plan

**Approach.** One nullable column, no new table: a post is about at most one event. The team match is enforced by the composite FK, not only by the command. Reads go through the existing security-definer chat functions, so the room check (`can_read_chat`) is unchanged; event details are a second check (`can_read_team_schedule`) because an org moderator can read chat without `schedules.read`. Not built: a per-event filter in the room, tags on edit, multiple events per post.

**Rules kept.** I: both checks run in the definer functions; FK stops cross-team tags; tests use two orgs. II/III: the event summary carries no child data. IV: posts aren't audited today; editing still can't change the event; the event delete is already audited. VI/VII: `chat_queue_push` untouched, push text has no event details. Migration adds only (column, unique, index).

**Tests first** (separate agent, before code): pgTAP for A3 (same-team ok; other team, other org, unknown id refused; edit keeps event; event delete nulls tag), A4 (guardian and coach see details; moderator without `schedules.read` gets `event` null), A5 (removed excluded; non-member and other-org caller get nothing from `chat_event_posts`); API integration for `eventId` on send and the new GET (404 for a non-reader); unit tests for the composer tag and the "See all N" rule.

## Decisions

- The chat-side event card waits for 7d; coaches tag from their event page too (owner approved the brief with these defaults, 2026-12-21). A short ADR records the post-about-one-event model.

---

<!-- Below this line is the builder's working space. The user doesn't need to review it. -->

## Work log

- [x] Tests first (separate agent): pgTAP for A3–A5, API integration for send + new GET, unit for tag and "See all N"; shown failing; temporary exclusions marked (TEMPORARY (tests-first): pgTAP file renamed .sql.tests-first, mobile test renamed .test.ts.tests-first, TEMP line in the integration file).
- [x] Migration 84: column, FK, unique, index; `send_chat_post` p_event; `chat_post_rows` event; `chat_event_posts`.
- [x] Contracts + API: `eventId` on send, `event` on posts, new GET.
- [x] App: "In <team> chat" on EventSheet and coach EventPage, reply/post button with tag, composer tag.
- [x] ADR 0027, temporary exclusions removed.
- [x] Review (code + security), full verify (without phone flows; see below).

### Changed after approval

- Tests-first settled three loose points (accepted): a replay of the same post id with a different event is the existing replay (`replayed = true`, first event kept), not an error; a moderator without `schedules.read` can list `chat_event_posts` (they can read the room) but gets `event` null; a bad `eventId` is 422 `validation_failed` with `fields.eventId = "invalid"`. `chat_event_posts` returns one row `{posts, total}`.
- Rebased onto 7b-2 (2026-12-21): the parent's "In <team> chat" and tagged reply are in `EventSheet` (its own reply button passes the event; `roomHref` takes the event); Schedule-stack parents open `schedule/chat/[teamId]`; `EventPage` keeps the coach section and "Post in the team chat" only.
- Review: a send refused with `eventId:invalid` (event deleted while the room was open) keeps the text, drops the tag and says so; any other refusal restores the tag. Migration 84 maps a foreign-key failure on the event on insert (concurrent event delete) to the same `eventId:invalid`.
- Security note 2 accepted, not fixed: the tag label comes from route params, so a crafted same-team link can mislabel it; the server still refuses other teams' events.

### Full check (2026-12-21)

- `VERIFY_E2E=0 scripts/verify` (Linux, no Xcode: phone flows can't run here, so not a full pass): static, types/lint/unit/build, release bundle, database lint and advisors, pgTAP all ok; integration 94/95 files, the one failure `chat-rooms.test.ts` pinned the post's key list without `event` (intended change): `event` added to the list (kept as a leak guard), file re-run alone: 28/28.

### Deferred

- Phone flows not run (simulators paused; this machine is Linux). `--e2e-plan`: chat and schedules flows on iPhone 15.
- Unverified on a device: the tag above the message box, "In <team> chat" in the sheet and on the coach page at 2x text, the event-gone notice.
- Security note 2 accepted (tag label from route params; a crafted same-team link can mislabel; server still refuses other teams' events).
