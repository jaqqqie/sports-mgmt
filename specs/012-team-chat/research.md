# Research: 012, team chat

Facts (F) were read on 2026-12-07 on branch `012-team-chat` (main at d12b300, migrations through 69). The local stack was already running at migration 69 (started outside this stage; left running). Function bodies below were read with `pg_get_functiondef` from that database, not from migration files. Spike facts are marked **measured** with where and how. Decisions (R) follow, each with the alternatives considered.

## Facts

### The API, its deploy shape and the request model

- **F1. One Node process does everything today.** `apps/api/src/index.ts` serves HTTP (`serve` from `@hono/node-server` 2.1.11), and starts the push dispatcher loop, the sweep and the maintenance loop in-process. Hosting is undecided (ADR 0001: "a Node 22 container host", "decided in a later ADR"). The dispatcher is written to be safe with several instances (`for update skip locked`, a 5-minute lease). The rate limiter (`middleware/rate-limit.ts`) is in-memory per process, 120 requests per minute per adult by default, so per-adult limits already assume one instance. Nothing else in the API holds cross-request state.
- **F2. Every read runs as the caller under RLS, inside one transaction.** `db/as-user.ts` `asUser` opens a transaction and sets `role = authenticated`, `request.jwt.claims` and `app.request_id`, all transaction-local. `authz.current_adult_id()` also checks the session is still in `auth.sessions` (ADR 0004), so a signed-out-everywhere token fails on its next statement. A long-lived socket has no per-request transaction. **Anything the API pushes down a socket bypasses that model unless it carries no data the caller couldn't read, and the content is fetched through the normal routes.**
- **F3. JWT claims.** `auth/verify-jwt.ts` returns `{ sub, role, sessionId, aal? }`. It checks `exp` (jose) but doesn't return it. A socket that outlives the token needs `exp`.
- **F4. Pool.** postgres.js 3.4.9, `max: 10`, `prepare: false` (safe behind a transaction pooler). `sql.listen(channel, fn)` opens its own dedicated connection outside the pool and reconnects on loss (postgres.js README, read 2026-12-07).

### Spike S-012-1 (measured 2026-12-07)

Throwaway files in the session scratchpad (`spike-ws/`, `spike-scripts/spike.cjs`), not committed. hono 4.13.23, @hono/node-server 2.1.11, ws 8.23.1, postgres 3.4.9, Node 22, against the local Postgres (port 54322). Load average 2.9 to 3.5 on the 8-core laptop.

- **F5.** `upgradeWebSocket` from `@hono/node-server` 2.1.11 with `new WebSocketServer({ noServer: true })` passed as `serve({ fetch, websocket: { server } })` upgrades a Hono route. **Measured:**
  - (a) a Hono middleware that runs before the upgrade and answers 401 stops it: the `ws` client gets "Unexpected server response: 401" and no socket opens. So the existing `auth`, rate-limit and profile-gate middlewares on `/v1` run on the upgrade request as on any GET;
  - (b) a context variable set by that middleware (`c.set`) is readable in the upgrade handler;
  - (c) a server close with code 4001 and a reason reaches the client with both intact.
- **F6.** postgres.js `sql.listen` and `pg_notify`. **Measured:**
  - (a) a `pg_notify` inside a transaction is **not** delivered while the transaction is open (0 after 300 ms), and is delivered after commit;
  - (b) it is never delivered when the transaction rolls back;
  - (c) `pg_notify` works with the role set to `authenticated` (it is executable by `PUBLIC`);
  - (d) an 8,000-byte payload is refused ("payload string too long");
  - (e) notify to listener callback, local, 10 runs: 6, 2, 2, 2, 2, 2, 2, 4, 2, 4 ms.
- **F7.** The `ws` package in `node_modules` today is 7.5.14, hoisted for another package. It has no `WebSocketServer` named export. The API must depend on `ws` ^8 itself (and `@types/ws` as a dev dependency).

### The phone

- **F8. React Native 0.88.1's `WebSocket`** takes a third argument `{ headers }` (`node_modules/react-native/Libraries/WebSocket/WebSocket.js:100-151`, read, not run on a device). So the app can send `Authorization: Bearer <jwt>` on the upgrade. RN has no `EventSource`; SSE would need a library. **Unmeasured:** what iOS and Android do to an open socket when the app goes to the background. The plan does not rely on it: the app closes the socket on `AppState` `background` and reconnects on `active` (R3).
- **F9. Push on the phone.** `apps/mobile/src/push/handlers.ts`: `noticeIdFromResponse` parses `PushData` (strict `{ v: 1, noticeId }`); a tap opens `/(tabs)/activity/[noticeId]?from=push`; a push received in the foreground invalidates `["notices"]`. Foreground notifications are shown (`shouldShowBanner: true`).
- **F10. Tabs.** `src/app/(tabs)/_layout.tsx` lists `kids, teams, activity, account, admin` (labels only, `adjustsFontSizeToFit`, `minimumFontScale 0.7`, `maxFontSizeMultiplier 2`). Teams shows while `me.teams.count > 0`, Admin while `me.admin.orgCount + leagueCount > 0`; a hidden tab gets `href: null`. No tab has a badge yet. A sixth label on an iPhone SE at the largest text size is **unmeasured** (Risk R7).
- **F11. Stacks.** Each tab is a `Stack` with `unstable_settings = { initialRouteName: "index" }` (Activity's `_layout.tsx`), so a route opened by a link gets the tab root under it. `test/stack-sim.ts` models `push`, `replace`, `back`, `dismiss`, `dismissAll` and `dismissTo` (POP_TO by route name; **replaces the current screen** when the name isn't in the stack). Consequence for a push resolver that sits on `[index, open/P]`: `router.replace("/(tabs)/chat")` would leave `[index, index]`; `dismissTo("/(tabs)/chat")` leaves `[index]`.
- **F12. Activity from a push.** `activity/[noticeId].tsx` with `from=push` replaces itself for `confirm_acceptance` and `confirm_admin_acceptance` targets (lines 42–74). `features/notices/openNotice.ts` maps each `NoticeTarget` to a route and calls `markOpenedFromActivity` first (`useOriginBack`, 001).

### Push, consent and notices (live bodies)

- **F13. Outbox.** `app.push_outbox(id, notice_id uuid NOT NULL → notice on delete cascade, push_registration_id → set null, status app.push_status, attempts, next_attempt_at, ticket_id, sent_at, receipt_checked_at, last_error_code, created_at)`. `app.push_status` = `pending, sent, delivered, failed, undeliverable, skipped_no_consent`. Policies: the dispatcher's `select`, `update`, `delete` (`using (true)`, for `api_service`). Rows are inserted only by `app.notify`, `app.notify_admin`, `app.notify_schedule`.
- **F14. `app.dispatch_claim(p_limit)`** (M69) returns `(outbox_id, expo_push_token, notice_id, consent_granted, notice_kind, urgent)`. Consent = the latest `consent_event` for (adult, push, `app.notice_purpose(kind)`, installation) is granted and, when `app.notice_wordings(kind)` is not null, its `wording_version` is in that list. It checks **nothing else at send** (no membership). Granted to `api_service` only. `app.dispatch_mark` refuses `skipped_no_consent` (only the claim sets it). `dispatcher.ts` deletes terminal rows older than 24 h with an explicit status list (`delivered, failed, undeliverable, skipped_no_consent`).
- **F15. Push data and body.** `packages/contracts/src/push.ts`: `PushData = strictObject({ v: 1, noticeId })`; `PushMessage` strict; `pushBodyFor(kind)` gives a kind in `STAFF_PUSH_BODIES` its sentence and every other kind `PUSH_BODY` ("You have a new update."). `build-message.ts` is the only producer.
- **F16. Purposes and wordings.**
  - `app.notice_purpose(kind)`: `staff\_%` → `staff_notices`; `admin\_%` or `org_renamed`, `league_renamed`, `org_league_changed` → `admin_notices`; else `guardian_notices`.
  - `app.notice_wordings(kind)`: `staff\_schedule\_%` → `{push.staff_notices.v2, push.staff_notices.invite.v2}`; else null.
  - `app.record_consent_for(installation, purpose, granted, wording)`: admin accepts only `push.admin_notices.v1`; staff accepts `v1, invite.v1, invite_org.v1, v2, invite.v2`; refuses a guardian **yes** (that goes through `register_push`).
  - `app.record_consent(installation, granted, wording)` (guardian no) and `app.register_push(…, p_consent_wording)` (guardian yes) accept **any** non-blank wording; only the API's zod literal pins `push.guardian_notices.v1`.
  - `app.unregister_push(installation, opt_out)` records an opt-out with the literal `'push.guardian_notices.v1'`.
- **F17. Where wording versions are pinned** (repo grep, 2026-12-07):
  - contracts `api/push-registrations.ts`: `PUSH_CONSENT_WORDING_VERSION = "push.guardian_notices.v1"`, `ADMIN_PUSH_CONSENT_WORDING_VERSION = "push.admin_notices.v1"`, `STAFF_PUSH_CONSENT_WORDING_VERSION = "push.staff_notices.v2"`, `STAFF_INVITE_PUSH_CONSENT_WORDING_VERSION = "push.staff_notices.invite.v2"`, `STAFF_INVITE_ORG_PUSH_CONSENT_WORDING_VERSION = "push.staff_notices.invite_org.v1"`, `SCHEDULE_PUSH_WORDINGS = [v2, invite.v2]`, and `RecordConsentRequest` (literals per purpose);
  - mobile: `push/registration.ts` (`STAFF_CONSENT_VERSIONS`, `enablePush`, `recordPushDeclined`, `disablePush`), `features/coach/TeamsGate.tsx` (`coversSchedule`), `app/admin-invite/accept.tsx` (`asksForAlerts`), `features/coach/wording.ts` (texts), `features/admin/AdminNotificationsPrompt.tsx:65` (admin text), `app/(onboarding)/notifications.tsx:71` (guardian text), `app/(tabs)/account/index.tsx`;
  - **names 012 makes exist, used today as "unknown" examples**: `supabase/tests/database/071_staff_notices.sql:147` (`push.staff_notices.v3` refused, SM009), `packages/contracts/test/schedules.test.ts:437` (`push.staff_notices.v3` refused), `packages/contracts/test/errors.test.ts:122` (`isSmCode("SM051")` false);
  - v1 guardian and admin pins (stay valid as history; the DB keeps accepting them): pgTAP `00001, 040, 053, 055, 060, 061, 071, 092`; API `_util, _schedule-util, consent, push-dispatcher, sc005-events, schedules-push, staff-notices, unit/log-redaction`; mobile `admin-notifications-prompt, notifications-prompt`; contracts `api.test.ts`.
- **F18. Notices.** `app.notice(…, organization_id, team_id → team on delete set null, urgent, team_event_id)` with a CHECK refusing contact and birth-date keys. `notify_org_admins` notifies every active membership whose role `app.role_is_admin` (holds `staff.manage`), with no MFA condition. API `db/queries/notices.ts` `toItem`: the schedule kinds' branch first, then `STAFF_KINDS`, then confirmations, then `is_org_admin && organization_id → admin_org`, then child. A new kind with `organization_id` set and no earlier branch opens the org page for an admin.

### Authorization (live bodies)

- **F19. `authz.my_team_ids_with(p)`** (M69): active assignment, active membership, role holds `p` role-wide **or by position**, team **and season not archived**, MFA fresh when `p` needs it. So it can't answer "can a coach still read an archived team's room" (US5-5).
- **F20. `authz.my_child_team_ids()`**: teams of my active children's `active` registrations; no archive filter. `authz.my_active_child_ids()`: active guardianships of `current_adult_id()`.
- **F21. Archive and delete.** `archive_season` doesn't end assignments or registrations. `archive_team` refuses a team with players (`SM046`) or events to come (`SM047`). `delete_team` refuses players, any events, active staff and open invites, then deletes the team row (FKs from new tables can cascade).
- **F22. Roles and permissions** (data): `coach` (team scope, `head_label` "Head coach", `assistant_label` "Assistant", no MFA) holds `own_teams.read`, `own_team_rosters.read`, `own_team_schedules.read`; its `head` position holds `own_team_practices.manage`. `org_admin` (label "Admin") holds 13 admin-area permissions plus `own_teams.read`. Registrar and treasurer hold `season_setup.read`; league admin the three league permissions. 18 permission labels. Readers of `role_permission` in live bodies: 14 authz/app/ops functions (011 F1) plus `app.default_invite_role`, `app.team_event_audience`, `app.notify_schedule`.
- **F23. Audit.** `audit.entry` columns as 011 plus `team_event_ids`. `entry_action_check` lists 83 actions (last `team_event.deleted`). `audit_entry_select` = active child's entries, or `activity.read` holders of an org in `organization_ids` (registration actions also need `registrations.read`). The org activity API shows only `ORG_AUDIT_ACTIONS`.
- **F24. Error codes.** `SM001`–`SM050` are taken; `SM051` is the next free code. `SM026 season_archived`, `SM030 team_archived`, `SM022 edit_conflict`, `SM023 gone`, `SM009 validation_failed` keep their meanings.
- **F25. Catalog pins that move** (`010_catalog_guards.sql`): `authz` function count `26` (`:261`), every authz function STABLE SECURITY DEFINER (`:171`, `'0/26'`) and executable by both `authenticated` and `api_service` (`:315-318`). Isolation matrix (`00001_helpers.sql:2005`): 38 relations; `030` plans `count(matrix) + 42`.

### Keyset cursors

- **F27. Membership start times** (read in live bodies and columns, 2026-12-07):
  - `app.team_spot.started_at` (not null, `now()`) is inserted by `app.sync_team_spot` on every change of `season_registration.team_id`; the previous spot gets `ended_at`. A registration is inserted without a team, and a withdrawn or removed one can't be reactivated (`enforce_registration_transition`). So the current spot (`ended_at is null`) of an active registration says when the child joined that team this time, including after a move away and back.
  - `app.team_assignment.created_at` is set at insert. `assign_staff` and `confirm_admin_acceptance` insert; no function reactivates an ended row; a position change updates in place (still a member).
  - `app.guardianship.started_at` is set at insert by `create_child` and `confirm_acceptance`; no function reactivates a row.
  - `app.membership.started_at`: a re-added staff member gets a new row.
  - All four are reliable as "this path started then". No fallback is needed.
- **F26.** `db/queries/cursor.ts`: timestamp cursors carry microseconds as text and go back as `${t}::text::timestamptz`, because postgres.js serialises a bare timestamptz parameter through a JS `Date` (milliseconds) and could skip or repeat a row (011's lesson, `cursor-micros.test.ts`). postgres.js returns `bigint` (int8) as a **string** by default.

## Plan gate answers (user, 2026-12-07)

Q1 (a) the WebSocket doorbell with exact presence suppression (R1, R5); Q2 five labels (R10); Q3 "Not now" records a no (R8); Q4 `invite_org.v1` stays (R6); Q5 report pushes under any admin wording (R17); **Q6 changed**: unread only from when the adult joined the room, derived from F27's timestamps (R12). The spec's "Changed after approval" records FR-015, FR-017 and the FR-023 reading.

## Decisions

- **R1. Live delivery: a WebSocket "doorbell" from the API, fed by Postgres LISTEN/NOTIFY, carrying ids only. Every post, edit, removal and reaction is then fetched through a normal route under RLS. A 5-second refetch covers the times the socket is down. ADR 0018.** (Plan gate Q1.)
  - **How it works:**
    - The app opens `GET /v1/chat/live` (upgrade, `Authorization` header) while a room is on screen and the app is active.
    - It sends `{ t: "watch", teamId, viewerId }`. The API checks access by calling `app.chat_watch(team, viewer)` in `asUser`, which also records presence (R5), and answers `watching` or `denied`.
    - Every chat command ends with `pg_notify('sm_chat', '{"k":"changed","teamId":…}')`, delivered on commit (F6).
    - Each API instance runs one `sql.listen('sm_chat')`. For each local socket watching that team it sends `{ t: "changed", teamId }`, coalesced to at most one every 250 ms per socket. The app then calls `GET …/changes?since=…`, which runs under RLS like any read.
    - Typing goes `{ t: "typing" }` from the app (at most one every 2 s) to `asUser select app.chat_typing(team)`. That function checks the caller may post and calls `pg_notify('sm_chat', '{"k":"typing","teamId":…,"adultId":…}')`. The app shows the name from the room's people list (`GET …/people`, RLS), so no name crosses the socket. Typing is never written to a table (FR-014).
    - The API re-runs `chat_watch` every 15 s per socket. That re-checks membership (FR-021) and the live session (`current_adult_id`, ADR 0004), and refreshes presence. A false answer sends `denied` and stops relaying. The socket closes with 4001 at the token's `exp`, or when the session is gone; the app reconnects with a fresh token.
  - **What it costs:**
    - one new API dependency (`ws` ^8) and about four files (a live module, a route, the listener, config);
    - integration tests need a real server on port 0 (the in-process `app.request()` can't upgrade);
    - a hosted deploy needs a session-capable connection for LISTEN: direct, or Supavisor session mode on port 5432, not the transaction pooler on 6543 (Supabase changelog; **unmeasured on a hosted project**). Config `DATABASE_LISTEN_URL`, defaulting to `DATABASE_URL`;
    - the app needs a reconnect loop and AppState handling (about 150 lines).
  - **What it keeps:**
    - RLS on every read: the socket carries ids and an event name only, never post text, names or counts;
    - typing works across any number of API instances without storing it;
    - latency is the database's (2–6 ms local, F6) plus one fetch.
  - **What it gives up:**
    - a removed member can keep receiving "changed" hints and typing adult ids for up to 15 s (the re-check interval). They are ids only; fetching anything with them answers 404 at once;
    - typing isn't shown while the socket is down (the 5 s refetch still brings posts).
  - **Alternatives:**
    - **(b) Short polling only** (`GET …/changes` every 3 s while a room is open; typing through `POST …/typing` into an in-memory map in the API). No new dependency, no long-lived connection, nothing new to host, simplest tests. But typing works only while there is **one** API instance or sticky routing; a table would break FR-014 ("never stored"). It costs about 20 requests a minute per open room viewer, each a full RLS transaction, and a post shows up to 3 s late. **Cheapest; the right choice if the gate prefers the smallest demo.** Moving from (b) to (a) later reuses `GET …/changes` unchanged.
    - **(c) Server-sent events** over `streamSSE`: the same server side as (a) plus a POST for typing, and the app needs an EventSource library (RN has none, F8). One-directional for no gain over (a).
    - **(d) Supabase Realtime** (broadcast or Postgres changes): not run locally, a second data path from the app to Supabase, against ADR 0001. Rejected.
    - **(e) Content over the socket** (send the post JSON with the hint): saves one fetch, but the API would have to authorise every relayed row per recipient outside a request transaction, which is the model F2 forbids. Rejected.
- **R2. The socket protocol is a strict zod union in contracts** (`ChatLiveClientMessage`, `ChatLiveServerMessage`; contracts/api.md). One watched room per socket. Unknown or oversized messages (> 1 KB) close with 4008. More than 5 typing messages in 10 s are dropped silently. Close codes: 4001 (token expired or session ended: reconnect with a fresh token), 4008 (protocol), 1001 (server going away).
- **R3. The app: `useChatLive(teamId)`.**
  - It connects on room focus when `AppState` is `active`, and closes on blur and on `background`.
  - Backoff 1, 2, 5, 10, 30 s.
  - While not `watching`, the room query refetches `changes` every 5 s (`CHAT_FALLBACK_REFETCH_MS`, configured, not measured).
  - On every (re)connect it fetches `changes` once (catch-up).
- **R4. Push for chat reuses the outbox, keyed by post (ADR 0008 amended).** (Decision 2 of the brief.)
  - `push_outbox.notice_id` becomes nullable, with a new `chat_post_id uuid references app.chat_post on delete cascade` and a CHECK that exactly one is set.
  - The post command inserts one row per (recipient, registration). Recipients are each member and each admin who has posted, except the sender and anyone who muted the room without being mentioned.
  - `dispatch_claim` is dropped and created: it also returns `chat_post_id`, and decides a chat row in SQL at claim time through `app.chat_push_purpose(post, adult)`. That function returns the consent purpose for the adult's place in the room now, or null:
    - null when they aren't a member or an admin who has posted (FR-021), when they muted without a mention, or when they have the room open (R5). The row is then marked with a new status `skipped_chat_rule`;
    - otherwise the latest consent for that purpose on that installation must be granted with a wording in `app.chat_push_wordings(purpose)`; if not, `skipped_no_consent`.
  - The data is a new strict shape `{ v: 1, chatPostId }`, and the body is the constant `PUSH_BODY` (FR-016, L1). `PushData` becomes a union of the two strict shapes.
  - **Alternatives:**
    - a separate `chat_push_outbox` with its own claim: duplicates retry, receipt, lease and sweep code for no gain;
    - a notice per post: against FR-019 (posts aren't Activity) and N notice rows per post;
    - putting the team id in the push data to skip the resolver: the brief and FR-016 keep the team off the push; the post id is a random uuid like `noticeId`.
- **R5. "Room open" suppression is exact within the heartbeat, through a presence table.**
  - `app.chat_viewer(id = viewerId, adult_id, team_id, expires_at)` is written only by `app.chat_watch` (on watch, every 15 s, and on every `GET …/changes` in fallback mode), with `expires_at = now() + 35 s`. `app.chat_unwatch` deletes the row on a clean close, and maintenance sweeps expired rows.
  - `chat_push_purpose` skips an adult with any unexpired row for the team. That covers all their phones: "anyone with the room open".
  - Stored: which adult has which room open, for up to 35 s, for the push decision only. It is not typing (FR-014).
  - **Residual**: a phone killed without a clean close suppresses that adult's pushes for that room for up to 35 s.
  - **Alternatives:**
    - in-memory presence checked by the dispatcher: wrong whenever the dispatcher and the socket are on different instances;
    - suppressing on the phone (the notification handler hides a push for the open room): needs the team in the push (R4), and the adult's other phones still ring;
    - best effort (no suppression): the spec names it (FR-016, SC-001).
  - (Plan gate Q1, sub-question.)
- **R6. FR-017 consent: new wording versions of the existing purposes, chosen by the recipient's place in the room at send time.** (Decision 3 of the brief; ADR 0009 amended.)
  - Place `family` uses `guardian_notices` and needs `push.guardian_notices.v2`. Place `team_staff` uses `staff_notices` and needs `push.staff_notices.v3` or `push.staff_notices.invite.v3`. Place `org_moderator` (an admin who has posted and isn't a member) uses `admin_notices` and needs `push.admin_notices.v2`.
  - An adult who is both a parent and a coach of the team is `team_staff` (spec Edge Cases).
  - **v3 also covers schedules**: `app.notice_wordings('staff_schedule_%')` and `SCHEDULE_PUSH_WORDINGS` gain `push.staff_notices.v3` and `invite.v3`. Otherwise a coach who agrees to v3 would lose 011's schedule pushes (step 5b).
  - New sign-ups and first asks use the new versions everywhere: onboarding (guardian v2), the Teams-tab ask and the Account switches (staff v3), invite acceptance (`invite.v3`), and the Admin gate's ask (admin v2). Today's constants move.
  - `record_consent_for` accepts admin v2, staff v3 and invite.v3. `unregister_push` records an opt-out with the current guardian version (v2), so an opt-out made in Account counts as an answer to the chat wording.
- **R7. Who is asked on the Chat tab comes from the server, not a phone mirror.**
  - New `GET /v1/chat/consent-asks?installationId=…`, read by `app.my_chat_consent_asks(installation)`. For each purpose that applies to the adult's rooms, it lists the purpose when the latest consent row on that installation is missing or has a wording outside that purpose's chat list. Purposes apply as: `guardian_notices` when they are `family` in a room, `staff_notices` when `team_staff`, `admin_notices` when they are an admin who has posted.
  - A recorded "no" to a chat wording has a chat wording, so the adult isn't asked again; Account remains the way back (FR-017).
  - `ChatConsentGate` shows the prompts in that order, one after another, before the Chat list (only when `isPushAvailable()`). It reuses `recordPushDeclined`/`enablePush` (guardian), `StaffNotificationsPrompt` variant `teams` (staff v3) and `AdminNotificationsPrompt` (admin v2), so the existing mirrors stay in step.
  - This is ADR 0009's own follow-up ("have … return the current consent for the installation"), scoped to chat.
  - **Alternative**: phone mirrors per purpose, as 011's `staffPushPromptVersion`. They can't know which purposes apply (that is room data), and 011's F22 showed how two screens drift.
- **R8. A "Not now" on the Chat-tab ask records a no for the purpose, as 001 and 011 do.** (Plan gate Q3: the spec says both "Saying no records a no (as 001)" and "everything the earlier version covered keeps pushing".)
  - Recommended: follow 011's re-ask (gate Q4 there). A no is a consent row with `granted = false` and the chat wording, and stops every push of that purpose on that phone until Account turns it on.
  - Alternative: "Not now" records nothing on the server and only remembers on the phone that it asked. The v1 yes keeps working, but the decline isn't data (Principle VII), and the phone memory is the mirror R7 removes.
- **R9. Rooms are derived. A `chat_room` row exists only as a per-team lock and anchor. Membership is computed on every read and send.** (Decision 4 of the brief; ADR 0019.)
  - A room is identified by its team id. Every team has one (FR-001) without any row. `app.chat_room(team_id pk)` is created by the first write (`insert … on conflict do nothing`, then `for update`), so every write to one room serialises on it. The sequence numbers are then in commit order within a room (R11). It cascades from `team` (FR-022).
  - **Membership** = `app.chat_member_rooms(p_adult)`, the single SQL source:
    - `team_staff`: active assignment, active membership, role holding `own_team_chat.participate` **role-wide**, tag = `role.head_label` when the position is `head`, else `role.label` ("Head coach" / "Coach" from data; spec N1, FR-023);
    - else `family`: an active guardianship of a child with an active registration on the team.
    - Archived teams and seasons are included (read-only rooms stay readable, US5-5). Sessionless, so the dispatcher can use it (R4).
  - `authz.my_chat_team_ids()` and `authz.can_read_chat(team)` wrap it for the session, adding admins with `team_chats.read` (MFA fresh, `has_permission`).
  - **Alternatives:**
    - a `chat_room` row per team created by a trigger on `team`: changes 005's table and its pins for no reader;
    - stored membership rows: would have to follow every guardianship, registration, assignment and role change (LG1), a second source of truth (ADR 0002);
    - building on `authz.my_team_ids_with`: it drops archived teams (F19).
- **R10. Permissions: five labels** (plan gate Q2; ADR 0015 and 0017 amended):
  - `team_chats.read` (admin area, MFA): open and read any room of the org, its people and reactions;
  - `team_chats.moderate` (admin area, MFA): post in any room, remove any post;
  - `chat_reports.manage` (admin area, MFA): receive report notices, read reports (with earlier and removed text), close them;
  - `own_team_chat.participate` (teams area): be in my teams' rooms (read, post, react, report). Never granted by position, so the sessionless membership (R9) can read `role_permission` alone;
  - `own_team_chat.moderate` (teams area): remove any post in my team's room. Granted to the coach role's **head position** (ADR 0017), checked with `my_team_ids_with` (session).
  - Grants: org admin the three admin ones; coach `own_team_chat.participate`; coach head position `own_team_chat.moderate`. Registrar, treasurer and league admin gain nothing (FR-005; foundations-before-roles).
  - `assert_role_definitions` refuses:
    - `team_chats.read` without `season_setup.read`;
    - `team_chats.moderate` or `chat_reports.manage` without `team_chats.read`;
    - `own_team_chat.participate` without `own_teams.read`;
    - `own_team_chat.moderate` (role-wide or by position) without `own_team_chat.participate` role-wide;
    - a position row for `own_team_chat.participate`.
  - **Alternative**: three labels (`team_chats.manage`, `own_team_chat.participate`, `own_team_chat.moderate`). Saves two labels, but a later role that reads chats without moderating (an office role), or handles reports without posting, needs new labels and code. Labels can't be dropped.
- **R11. Ordering and paging use bigint sequence numbers, not timestamps** (011's cursor lesson, F26).
  - `chat_post.seq` comes from a sequence, assigned under the room lock, so it is in commit order per room. `chat_post.rev` comes from a second sequence and is re-assigned on every change to the post (edit, removal, a reaction added or taken back).
  - History pages key on `seq`; `GET …/changes?since` keys on `rev`.
  - Cursors on the wire are base64url of `{"v":1,"s":"<seq>"}` (or `"r"` for rev), decimal strings. They go back to SQL as `${s}::text::bigint`; postgres.js reads int8 as a string (F26), so nothing passes through a JS number.
  - **Alternative**: `(created_at, id)`. It works with the microsecond text trick, but `changes` needs a key that moves on edits and reactions, which `created_at` doesn't.
- **R12. Unread counts in SQL, capped, per room.**
  - `chat_room_state(team_id, adult_id)` holds `read_seq`, `muted` and `admin_posted_at`.
  - Unread in a room = posts with `seq > read_seq`, `sender <> me`, not removed, counted with `limit 100` (100 is shown "99+"). The badge is the sum over unmuted rooms, plus the unread posts that mention me in muted rooms (US1-10), capped at 100. **Reading**: archived rooms never count in the badge (they take no posts); their rows in the list still show their own count. A reader who isn't a member and hasn't posted (`joined_at` null) has nothing unread: the floor is the room's max seq. "@" = an unread post that mentions me exists.
  - Cost per adult: rooms × at most 100 index rows on `(team_id, seq)`. Not quadratic, and it doesn't grow with history. **Unmeasured.**
  - **A member's unread starts when they joined** (gate Q6, decided 2026-12-07): unread posts also need `created_at > joined_at`.
    - `app.chat_member_rooms` returns `joined_at` per room: for each still-current path, the later of its starts (family `greatest(guardianship.started_at, team_spot.started_at)`; staff `greatest(team_assignment.created_at, membership.started_at)`), then the earliest over paths, because the adult has been a member continuously since then.
    - For an admin who posted, it is `admin_posted_at`.
    - It is derived at read time from F27's timestamps, with no write. The reads turn it into a seq cut-off (`min(seq)` of the room's posts with `created_at > joined_at`, through an index on `(team_id, created_at)`), so the count stays a range on `(team_id, seq)`.
    - The comparison is done in SQL only, so no timestamp crosses the wire.
- **R13. Post text and history.**
  - `chat_post.body` holds the current text and is set to null on removal.
  - The replaced or removed text goes to `app.chat_post_history` (append-only: no UPDATE or DELETE grant; triggers refuse both except the cascade from a deleted post). It has RLS with **no policy** and no table grant, so the only reader is the definer read `app.chat_report_detail`, gated by `chat_reports.manage` (FR-011, ADR 0015 and 0016: narrower than the row means a definer read).
  - Audit entries never carry text (R16).
- **R14. Mentions are stored as `(post, adult, snapshot)`.**
  - `snapshot` is the display name as inserted ("Luis Ortega").
  - The app shows each `@<snapshot>` in the text as `@<current name>`, highlighted, while the adult can still read the room; otherwise as the plain text (spec Edge Cases).
  - The send command requires each mentioned adult to be in the room's people (members and admins who have posted, plus the sender when they are posting as an admin) and requires `@<display_name>` to appear in the text, else `SM009 mentions:invalid`. At most 20.
  - **Alternative**: character offsets. They differ between Postgres (code points) and JS (UTF-16 units) as soon as an emoji is typed.
- **R15. Tags are snapshots; names are live** (spec Edge Cases).
  - `chat_post.sender_place` (`team_staff | org_moderator | family`) and `sender_tag` (the role label text, null for family) are written at send.
  - The name is `app.display_name(sender)` at read time.
  - The app maps `family` with a null tag to "Parent" (`@sm/domain` `chatTagLabel`).
  - The `chat_place` labels equal no role key (011's `p_as` lesson).
- **R16. Audit (ADR 0007).** Four actions: `chat_post.edited`, `chat_post.removed`, `chat_report.made`, `chat_report.closed`.
  - Each entry has `organization_ids [org]`, `team_id`, `season_id`, and an `after` of ids, names and flags only: `postId`, `teamName`, `seasonName`, `senderName`, `byModerator`, `reportId`, `note: false|true`. There is **no post text and no note text**.
  - A send writes none (FR-010). A removal made from a report is one `chat_post.removed` entry carrying `reportId` (FR-030).
  - `audit_entry_select` is unchanged: org `activity.read` holders can read these entries, which carry names and ids only. The org activity API doesn't list them (`ORG_AUDIT_ACTIONS` unchanged). This is a residual, recorded in ADR 0015's amendment.
- **R17. Report notices** (FR-030; ADR 0008 unchanged for them):
  - `admin_chat_post_reported` goes to each active member of the org whose role holds `chat_reports.manage` (by permission, not `role_is_admin`), except the reporter **and the reported post's sender**. A sender who handles reports also gets zero rows from `chat_report_detail` (410) and `SM023` from closing it, so FR-030's "the sender is never told" holds for admins too (analyze fix, 2026-12-07). Its purpose is `admin_notices` (prefix).
  - The reporter's "closed" notice kind follows their place in the room when they reported (`chat_report.reporter_place`): `chat_report_closed` (guardian purpose, else branch), `staff_chat_report_closed` (staff prefix) or `admin_chat_report_closed` (admin prefix). So `notice_purpose` doesn't change (pinned by test).
  - All four have `notice_wordings` null (any version), push `PUSH_BODY`, and params `orgName` and `teamName` only.
  - The notices list computes the target `chat_report { organizationId, reportId }` for the first kind when I hold `chat_reports.manage` in the org (`my_org_ids_holding`, MFA not needed to compute it, as 006's admin targets), else `none`. This branch comes **before** every other (F18). The three closed kinds always get `none`.
  - **Alternative**: one closed kind, with `notice_purpose` reading the notice row. It changes an immutable kind-to-purpose function that the dispatcher and tests pin.
- **R18. Admins and MFA.** Admin access to a room is `has_permission(org, 'team_chats.read')`, which needs a fresh check (ADR 0011).
  - The Chat list shows an admin's posted-in rooms while they *hold* the permission (`holds_permission`), with `needsCheck: true` when it isn't fresh.
  - Opening such a room answers 403 `mfa_required`. The room shows "Confirm it's you in the Admin tab to open this chat." with **Go to Admin**, and refetches when it regains focus.
  - The same applies to the report page in Activity.
  - Pushes to admins who have posted use the sessionless hold (as `notify_org_admins` does today).
- **R19. Commands and their check order** (data-model §3.4):
  - send: replay → access → room lock → archived → text → quote → mentions;
  - edit: exists and readable → room lock → own (else `SM001`) → removed (`SM051`) → version (`SM022`) → archived → window (`SM052`) → text;
  - remove: exists and readable → room lock → already removed (no-op) → archived (409, before the rights check: `my_team_ids_with` drops archived teams, so a head coach would otherwise get 404) → may remove (own, head-coach moderate, or admin moderate);
  - react: exists and readable → may post → room lock → removed → archived;
  - report: exists and readable → own post (`SM009`) → removed (`SM051`) → already reported (`SM053`). Archived rooms accept reports: safety outranks read-only, and the spec's FR-020 list doesn't name reports.
- **R20. Idempotency (ADR 0014).**
  - A send uses the app's `postId`, made when Send is first tapped and kept for retries. A replay by the same sender into the same room returns the post with `replayed: true` and writes nothing; anything else with that id is `SM009 postId:taken`.
  - A report uses the app's `reportId`, the same way.
  - Reactions are set-semantics (`PUT`/`DELETE`). A repeated removal returns the removed post and writes nothing.
- **R21. Drafts stay in memory on the phone** (`features/chat/drafts.ts`: a module `Map` keyed by `adultId:teamId`, cleared on sign-out).
  - They survive tab switches and leaving the room, as the spec's navigation contract asks. They don't survive the app being killed.
  - **Alternative**: SecureStore. Its values have a size limit, a 1,000-character post with emoji can exceed 2 KB, and post text isn't a secret. AsyncStorage would put unsent message text on disk unencrypted. Neither is needed for the spec.
- **R22. Text rules** (FR-006):
  - leading and trailing lines that are empty or whitespace-only are removed;
  - inner text is kept as typed;
  - 1 to 1,000 characters (code points, `char_length`) after that;
  - the counter shows from 900.
  - The rule lives once in `@sm/contracts` `normalizeChatText` (the app's counter and Send button). The database applies it again in `app.chat_normalize_text`; a contracts test and pgTAP `095` run the same eight cases on both. That is the 011 `trimmed()` pattern, with the server as the authority.
- **R23. Times** (ADR 0013 amended): posts are instants. SQL returns each post's org-local `localDate` and `localTime` (`app.org_time_zone`), and each room's `today` (`app.org_today`). The phone formats "4:12 PM", "Yesterday", "Sat", "Aug 28" and the day separators from those strings in `@sm/domain` `chat.ts`, without `Intl`. Five-minute grouping and the edit window use the ISO instants.
- **R24. Out of the API**: posts, mentions and reactions go to no outside service (FR-027). Push carries `{ v: 1, chatPostId }` and the constant body (ADR 0008). Logs carry route patterns, socket close codes and counts only: no text, names or ids of people (FR-028). The live module's log lines are `{ event, code }` and counts.
- **R25. Times and limits.** **Configured, not measured:**
  - 1,000 characters, edit window 15 minutes and note 500: spec values;
  - a page of 50 posts, an `around` window of 25 + 25, a `changes` page of 200;
  - the unread cap of 100 (spec "99+");
  - a 15 s re-check, a 35 s presence expiry, a 250 ms hint coalescing, a 2 s typing throttle, about 5 s typing expiry (spec), a 5 s fallback refetch, and a 1 KB message cap.

  **Measured in this feature:** F5 and F6 (local spike). No timing or load targets (spec).

- **R26. Built differently from the plan (stage 7, 2026-12-07)**:
  - **Shared UI primitives.** Lint bans raw `Pressable` and `TextInput` outside `apps/mobile/src/ui`, so the chat screens use two new shared primitives: `Tappable` (`src/ui/Tappable.tsx`) and `MessageField` (`src/ui/MessageField.tsx`). Other features may reuse them.
  - **Posts in a `ScrollView`, not a `FlatList`.** The room renders its loaded window in a `ScrollView` with an "Earlier messages" button (`chat-older`) for older pages. Follow-up: bound the number of loaded pages so a long session doesn't hold every post in memory.
  - **Account hint texts** (guardian and admin) are in contracts "Wording"; the plan gave only the staff text.
  - **"Open report" button.** A report notice opened from Activity shows an "Open report" button (`notice-open-report`) that opens the report page; not in the plan.
  - **Review changes to the live socket and database** are in ADR 0018's amendment and data-model "Migration 73".
