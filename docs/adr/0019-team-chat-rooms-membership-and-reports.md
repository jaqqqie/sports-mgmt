# 0019. Team chat: derived rooms and membership, removed text, and reports

- Status: Accepted (2026-12-07, 012 plan gate)
- Date: 2026-12-07
- Feature: specs/012-team-chat
- Extends: [0002](0002-tenancy-and-authorization-model.md), [0007](0007-audit-logging.md), [0015](0015-roles-and-permissions-as-data.md), [0016](0016-registration-links-and-sharing-child-data.md); related: [0018](0018-live-updates-over-a-websocket-doorbell.md)

## Context

- 012 adds the first conversation between adults: one room per team, with the team's guardians and coaches. Admins read and moderate without being members. A season channel and direct messages are named as later slices, and SMS (012b) as a second channel.
- Membership follows guardianships, registrations and staff assignments, which change all the time (LG1: a guardian whose child leaves loses the room at once). 0002 makes relationship tables the source of truth, read live.
- Principle VI: a way to report a concern ships with messaging. FR-011: removed or replaced text is kept for a concern review and readable only by the org's admins, in a report.
- Principle IV and 0007: one audit entry per domain event. Posts are many and are their own record; FR-010 says a send writes no entry.
- 0015 and 0016: a new reader of existing data goes through a column-limited definer read, never a wider table policy.

## Decision

- **A room is a team; nothing creates or deletes rooms.** `app.chat_room` holds one row per room that has been written to, as the room's write lock (all writes to a room serialise on it), and cascades from the team.
- **Membership is computed on every read and every send**, by one SQL function over live relationships, `app.chat_member_rooms(adult)`:
  - staff are active assignments in a role that holds `own_team_chat.participate` (role-wide, never by position);
  - families are active guardians of a child with an active registration on the team;
  - staff wins when an adult is both.

  The same function returns when the adult joined (the earliest current path's start, each path's start being the later of its guardianship and team-spot starts, or of its assignment and staff-membership starts), and unread counts only posts after that, so a new member's history is readable but not unread. This is derived at read time, with no write (gate Q6).
  Archived teams and seasons stay readable. Admins read any room of their org by the permission `team_chats.read`. An admin who posts is recorded per room (`chat_room_state.admin_posted_at`) and from then gets pushes and unread counts while they hold the permission. No membership rows are stored.
- **Posts are not notices and send writes no audit entry.** A post is a `chat_post` row with a tag snapshot (the role label or family) and a live name. Edits and removals each write one audit entry, which carries ids and names only, **never text**.
- **Removed and replaced text moves to `app.chat_post_history`**, an append-only table with RLS, no policy and no grant. Its one reader is the admin report read (`app.chat_report_detail`, gated by `chat_reports.manage`). The live row keeps only the current text, so no table any member can read holds removed text.
- **Members read through definer reads**, gated by `authz.can_read_chat`, that return exactly the spec's fields. They include other members' names (FR-026's deliberate exception) but never who removed a post, earlier text or reports. Table policies name admin permissions only.
- **Reports are rows plus notices by permission.**
  - A report is a `chat_report` row (once per post per adult).
  - Each holder of `chat_reports.manage` in the org gets one Activity notice, except the reporter and the reported post's sender. A sender who handles reports can neither open nor close a report of their own post.
  - The reporter gets a "looked at" notice when the report is closed, in a kind whose prefix matches their place in the room (guardian, staff or admin purpose).
  - The sender is never told.
- **Keyset order is by sequence numbers**: `seq` for history and `rev` for changes, both bigint, assigned under the room lock. Cursors carry them as decimal strings, never through a timestamp or a JS number.

## Alternatives considered

- **Stored membership rows**: fast reads, but a second source of truth that must follow every guardianship, registration, assignment and role change. A missed path leaves someone in a room they've left (LG1).
- **A `chat_room` row per team made by a trigger on `team`**: no reader needs it, and it changes 005's table and pins.
- **Keep removed text on the post, hidden by the reads**: any future policy branch or read on `chat_post` could expose it. Moving it out makes "no one but a report reader sees it" structural.
- **Text in the audit entry** (0007's before and after): audit is readable by `activity.read` holders, which is broader than FR-011 allows. History is the before and after for chat text.
- **Reports to `role_is_admin`** (as 002's admin notices): names a role shape, not a permission. A safeguarding role later would need code.

## Consequences

- A season channel or direct messages add a room kind and their own membership function beside `chat_member_rooms`. The rest (posts, history, reports, reactions, the doorbell) is shared. A direct message between an adult and a minor stays impossible: minors have no accounts (Principle VI).
- Retention of posts, history and reports isn't set. Deletion must be a scheduled job with receipts (Principle III style); release blocker 28(e).
- Deleting a team deletes its room, including reports and history (FR-022). Audit entries remain, without text.
- Every read and send pays for computing membership. It is cheap (a few index lookups) but **unmeasured**.
