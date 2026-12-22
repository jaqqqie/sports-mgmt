# 0027. Chat posts about an event

- Status: Accepted (2026-12-21, owner-approved with brief 031)
- Date: 2026-12-21
- Feature: specs/031-event-posts

## Context

- Schedule questions ("is practice still on?") land in the team chat, apart from the event they are about. The event page and
  the room should point at each other.
- A chat room is read by people who need not read the schedule: an org moderator holds `team_chats.read` without `schedules.read`.
  Event details travelling inside a post must not widen who sees the schedule (rules, Principle I).

## Decision

- A post is about at most one event: `app.chat_post.event_id`, nullable, set when the post is sent and never changed by an edit.
- The team match is the database's: a composite foreign key `(event_id, team_id)` to `app.team_event (id, team_id)` (a new unique
  key on the event), `on delete set null (event_id)`. A cross-team or cross-org tag cannot exist, whatever the command does. The
  command answers `validation_failed` `eventId:invalid` for a missing, other-team or other-org event alike, so nothing says
  an event exists.
- Event details on a post (`event`: id, kind, date, start time, cancelled, ended) come from one place, `app.chat_post_rows`, and
  only when the post is not removed and the caller passes `authz.can_read_team_schedule(team)`; others get the post with `event` null.
  `app.chat_event_posts` (latest posts about an event, with the total) checks `authz.can_read_chat`, like every chat read.
- Deleting the event keeps the post and drops the tag. The chat guard allows that one change, on removed posts too, and moves the
  post's `rev` so live readers pick the change up.
- Added 2026-12-21 (specs/036-event-cards): `event` also carries the place, whether the event changed after the post, and why it was
  cancelled and whether that came after the post, behind the same check. An open room reads only posts whose `rev` moved, so a trigger
  on `app.team_event` moves `rev` on an event's unremoved posts when its date, times, place or cancellation changes, and signals the
  room (ids only). Lock order is chat room, organization, team, event, posts: `rev` must be in commit order, so the schedule
  commands lock the room first, as chat writes do. Accepted: a reader without schedule access who calls the API directly sees such a
  post come back unchanged from `changes`; it names no event, and a reaction added and taken back looks the same.
- Pushes are unchanged: `chat_queue_push` and its wording carry no event details.

## Consequences

- One nullable column and no new table; a post cannot be about two events, and the room has no per-event filter.
- A reader of the room without schedule access sees a post that may be "about" something they cannot see; the tag is simply absent.
- Admin-scope event pages are later work: an admin who is neither a parent nor a coach of the team sees the card but can't open it.
