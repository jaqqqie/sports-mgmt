# Implementation Plan: Team chat (one group chat per team)

**Branch**: `012-team-chat` (from `main` at d12b300) | **Date**: 2026-12-07 | **Spec**: [spec.md](spec.md) (approved 2026-12-07)

**Status**: Approved 2026-12-07 (plan gate; answers under "Questions for the plan gate").

**Artifacts**:
- [research.md](research.md): facts F1–F26 read in the code and in the running database at migration 69, spike S-012-1 (WebSocket upgrade on `@hono/node-server` 2.1.11, LISTEN/NOTIFY through postgres.js, measured), and decisions R1–R25 with alternatives.
- [data-model.md](data-model.md): migrations 70–72, 8 tables, the outbox and notice changes, policies, the membership core, commands, reads (exact columns), the re-created functions, audit, notices, personal data, the step-5b list, pgTAP and the test world.
- [contracts/api.md](contracts/api.md): endpoints, zod schemas (verbatim), the socket protocol and the `ChatLive` interface, errors, the path of each new key to the screen, routes, exact-object pins, wording.
- [quickstart.md](quickstart.md): run and check locally.
- **ADRs** (new or amended, marked Accepted (012 plan gate)):
  - new [0018](../../docs/adr/0018-live-updates-over-a-websocket-doorbell.md): live updates over a WebSocket doorbell;
  - new [0019](../../docs/adr/0019-team-chat-rooms-membership-and-reports.md): team chat rooms, derived membership, removed text and reports;
  - amendments to [0008](../../docs/adr/0008-push-notifications.md), [0009](../../docs/adr/0009-consent-records.md), [0013](../../docs/adr/0013-org-local-dates.md), [0015](../../docs/adr/0015-roles-and-permissions-as-data.md) and [0017](../../docs/adr/0017-permissions-by-team-position.md).

## Gate summary

**Approach.**
- **Rooms are derived.** A room is a team. Members are computed on every read and send from guardianships, registrations and assignments, by one SQL function (`app.chat_member_rooms`). Admins read any room of their org by permission. A `chat_room` row exists only as each room's write lock.
- **Posts are their own record.**
  - `chat_post` holds the current text, the quote, the edit and removal state, and a tag snapshot.
  - Replaced and removed text moves to an append-only `chat_post_history`, readable only through the admin report read.
  - Reactions, mentions, per-adult state (read point, Mute, "admin has posted") and reports have their own tables.
- **Live delivery is a doorbell.** The API holds a WebSocket per open room. Postgres NOTIFY (on commit) tells every API instance "room X changed" or "adult Y is typing in room X". The socket carries ids only; the app fetches the changes through a normal route under RLS. A 5-second refetch covers a dropped socket.
- **Chat pushes reuse the outbox, keyed by post.**
  - `dispatch_claim` decides each chat row at send time: still in the room, not muted (unless mentioned), not viewing it now, and a consent for the purpose that fits their place in the room, with a wording that names chat.
  - The push is `{ v: 1, chatPostId }` with "You have a new update.".
- **Consent is asked again** with new versions of the three existing purposes (guardian v2, staff v3, admin v2). Who to ask is a server read on the Chat tab. Staff v3 also covers 011's schedule pushes.
- **Reports** give one Activity notice to each holder of the new `chat_reports.manage` permission. A report page in Activity shows the earlier and removed text. Closing it tells the reporter.

**Key decisions.**
1. **Live delivery** (R1, ADR 0018; gate Q1): WebSocket doorbell + LISTEN/NOTIFY + client fetch. Alternatives: short polling (simplest; typing only with one API instance), SSE (an app dependency for no gain), Supabase Realtime (a second data path; ADR 0001).
2. **Push for chat** (R4, R5, ADR 0008 amended): outbox rows with `chat_post_id`; every rule checked at claim time; presence table for "room open".
3. **Consent** (R6–R8, ADR 0009 amended): chat-naming versions per purpose; the server says whom to ask; a "no" is a no for the purpose (gate Q3).
4. **Data model** (R9–R15, ADR 0019): derived membership including archived rooms; bigint `seq` and `rev` cursors (no timestamps on the wire); unread capped at 100 per room in SQL, counted only from when the adult joined the room (gate Q6); history readable only in a report.
5. **Permissions** (R10, ADR 0015 and 0017 amended; gate Q2): five labels. Coaches participate role-wide, the head position moderates, and admins get read, moderate and reports.
6. **Audit and notices** (R16, R17): four audit actions with no text; four notice kinds whose prefixes route them through the unchanged `notice_purpose`.

**Risks** (full table below). The biggest:
- re-creating `dispatch_claim` a third time could stop all push (R1);
- the membership core could disagree with the reads that gate on it (R2);
- the socket's 15 s re-check window after someone loses access (R3);
- six tab labels on an iPhone SE at the largest text (R7);
- LISTEN on a hosted pooler (R5).

### Questions for the plan gate

1. **Live delivery (R1, R5).** *Recommended:* (a) the WebSocket doorbell with LISTEN/NOTIFY, a 5 s refetch fallback, and presence-based push suppression. It costs `ws` in the API, about 4 API files and a 150-line hook, plus a session-capable DB connection when hosted. It gives typing across instances without storing it, and posts within moments.
   - (b) **Polling only**: `GET …/changes` every 3 s while a room is open, typing through an in-memory map. No new dependency and nothing new to host. But typing only works with one API instance (or sticky routing), posts appear up to 3 s late, and an open room makes about 20 requests a minute. The room-open suppression would need the same presence table. Moving to (a) later reuses the same `changes` route.
   - Sub-question: room-open suppression **exact** (the presence table, recommended) or **best effort** (none: a reader may get a push for a post they are looking at; SC-001 would be read as "except while open, best effort").
2. **Permission labels (R10).** *Recommended:* five (`team_chats.read`, `team_chats.moderate`, `chat_reports.manage`, `own_team_chat.participate`, `own_team_chat.moderate`). All are permanent enum labels.
   - Alternative: three (`team_chats.manage`, `own_team_chat.participate`, `own_team_chat.moderate`). A later read-only office role, or a reports-only safeguarding role, would need new labels and code.
3. **"Not now" on the Chat-tab consent ask (R8).** The spec says both "saying no records a no (as 001)" and "everything the earlier version covered keeps pushing". *Recommended:* as 011's re-ask, a "Not now" records `granted = false` with the chat wording, which stops every push of that purpose on that phone until Account turns it back on.
   - Alternative: "Not now" records nothing and the phone remembers that it asked. The earlier yes keeps working, but the decline isn't recorded as data (Principle VII), and it needs a phone mirror per purpose again.
4. **The org-wide invite wording (007's `push.staff_notices.invite_org.v1`).** The spec says "an invite-time wording (006, 007) gets a chat-naming version too". Registrars and treasurers are never in a room (FR-005), so a chat clause would promise them nothing. *Recommended:* only 006's team invite gets one (`push.staff_notices.invite.v3`); `invite_org.v1` stays. A registrar who is later assigned as a coach is asked on their next Chat-tab open (R7).
   - Alternative: `push.staff_notices.invite_org.v2` with the chat clause, as the spec reads.
5. **Report pushes and the admin wording (R17).** Admin v1 ("when admins are invited, join, leave…") doesn't mention reports, and the spec's admin v2 adds only "a team chat you've posted in". *Recommended:* the report notice is sent under any admin wording version, as 008a's org and league notices were. The admin v2 text and the report push go to product sign-off (release blocker 28(d)).
   - Alternative: admin v2 also names reports ("…, and when someone reports a message in one of your teams' chats"), and report pushes require v2. Then every admin who reads chats must be asked on the Chat tab, not only those who have posted, which goes beyond the spec's FR-017 list.
6. **Unread for a new member (R12).** FR-015 read literally: someone who joins a room (a child put on the team mid-season) has every earlier post unread, shown as "99+" past 99. *Recommended:* literal.
   - Alternative: the first Chat-list load sets a missing read point to the room's newest post. That is a write during a list read.

**Answers (user, 2026-12-07):**
- Q1 (a): the WebSocket doorbell, with exact presence-based suppression;
- Q2: five labels;
- Q3: "Not now" records a no for the purpose;
- Q4: only 006's team invite gets `invite.v3`; `invite_org.v1` stays;
- Q5: report pushes are sent under any admin wording, and the admin v2 text goes to product sign-off (blocker 28(d));
- **Q6 changed from the recommendation**: a new member's unread count covers only posts sent after they became a member. The rule is derived at read time, with no write: unread = posts by others, not removed, with `seq > read_seq` **and** `created_at > joined_at`.
  - `joined_at` is computed per adult and room from timestamps that research F27 found reliable (every placement, assignment and guardianship is a new row, never reactivated). For each still-current way the adult is in the room, take the later of its two starts; then take the earliest of those:
    - family: `greatest(guardianship.started_at, team_spot.started_at)` of the child's current spot;
    - staff: `greatest(team_assignment.created_at, membership.started_at)`;
    - an admin who posted: `admin_posted_at`.
  - History stays readable.
  - Spec FR-015, FR-017 (Q3, Q4) and the FR-023 reading are recorded in the spec's "Changed after approval".

No requirement in the spec was found unbuildable. Readings recorded in research and not asked:
- the assistant's tag is the role's label ("Coach"), not `assistant_label` ("Assistant"), because FR-023 names "Coach" (R9);
- reports are accepted in archived rooms (R19);
- drafts live in memory on the phone, kept across tabs but not across an app kill (R21);
- report notices go to holders of `chat_reports.manage`, not to `role_is_admin` (R17);
- the coach role description is unchanged;
- `delete_team` deletes the room's reports with its posts (FR-022; audit entries remain, without text: Risk R10);
- the Chat tab shows an admin with no rooms an empty state (US1-1);
- the badge never counts archived rooms (they take no posts); a mention in a muted room does count (US1-10);
- a report never reaches its post's sender, even when they handle reports (FR-030): no notice, the report page answers 410, and closing it is refused;
- an admin-only room without a fresh check sends the admin to the Admin tab (R18).

## Summary

- **Schema** (data-model §2):
  - 8 tables: `chat_room`, `chat_post`, `chat_post_history`, `chat_mention`, `chat_reaction`, `chat_room_state`, `chat_report`, `chat_viewer`;
  - 3 types and 2 sequences;
  - `push_outbox.notice_id` nullable plus `chat_post_id`; `notice.chat_report_id`;
  - 4 audit actions.
- **Permissions**: five labels, granted by `ops.define_role` (org admin, coach) and `ops.define_role_positions` (the coach head position). No role key outside migration 71.
- **Commands**:
  - send, edit, remove, react, mark read, mute, report and close report;
  - `chat_typing`, `chat_watch` and `chat_unwatch` for the socket;
  - a sweep for `api_service`.
- **Reads**:
  - `my_chat_rooms`, `my_chat_badge`, `chat_room_header`, `chat_posts`, `chat_changes`, `chat_room_people`, `chat_post_reactors`, `chat_post_room`, `my_chat_consent_asks`, `chat_report_detail`, `chat_room_access`;
  - gated by `authz.can_read_chat` and `authz.can_post_chat`.
- **Push**: `dispatch_claim` re-created with chat rows and every rule at send; `dispatch_mark` refuses the new status.
- **Consent**: `record_consent_for`, `unregister_push` and `notice_wordings` re-created for the new versions.
- **API**:
  - `routes/chat.ts` (REST), `routes/chat-reports.ts`, `routes/chat-live.ts` + `live/chat-live.ts` + `live/listener.ts`, `db/queries/chat.ts` and `chat-cursor.ts`;
  - changes to `notices.ts`, the push builder and dispatcher, `errors.ts`, `index.ts`, `deps.ts`, `config.ts`, `verify-jwt.ts` and `maintenance.ts`.
- **App**:
  - the Chat tab (list, consent gate, room, composer, menus and sheets, room info, typing, the push resolver);
  - the admin team page's Team chat row and room;
  - the report page in Activity;
  - notice texts and targets, the push handler union, the new consent texts and versions, drafts in memory.

## Technical Context

**Language/Version**: unchanged (TypeScript ~6.0, Node 22.23.5, SQL/PL/pgSQL on Postgres 17, Expo SDK 58 / RN 0.88.1).

**Primary Dependencies**:
- new: `ws` ^8.23 (and `@types/ws`) in `@sm/api`, required by `@hono/node-server` 2.1.11's `upgradeWebSocket` (F5, F7);
- the app uses React Native's built-in `WebSocket` (F8), and the existing `expo-notifications` and `expo-clipboard` ~58.0.4 (already in `apps/mobile/package.json`; for Copy).
- No new native module, so no client rebuild is needed.

**Storage**: Supabase Postgres, migrations 70–72:
- 8 new tables, 3 new enum types, 2 sequences;
- 10 enum labels (5 `permission_key`, 4 `notice_kind`, 1 `push_status`);
- 5 permission rows, 3 `role.changed` entries;
- 2 changed tables (`push_outbox`, `notice`), 4 audit actions;
- 11 commands and 12 reads granted to `authenticated` (23; pin P12), 2 `authz` helpers, 1 sweep for `api_service`, 16 internal functions;
- 6 re-created functions plus the action CHECK;
- 6 policies added, none changed.

**Testing**:
- pgTAP: 6 new files (`095`–`100`). Changed: `00001`, `010`, `024`, `030`, `032`, `037`, `039`, `044`, `053`, `055`, `060`, `061`, `071`, `092`. The add-on world is `tests.seed_chat()`, on top of 011's.
- Vitest:
  - contracts: schemas, `normalizeChatText` (the shared eight cases), `CHAT_PUSH_WORDINGS` against the SQL literal, the `PushData` union, `ChatPost` strictness;
  - domain: `chat.ts` (time labels, separators, grouping, typing line, segments, a11y labels, notice sentences);
  - API integration: `chat-rooms`, `chat-posts`, `chat-membership`, `chat-isolation`, `chat-push`, `chat-reports`, `chat-consent`, `chat-live` (a real server on port 0);
  - API unit: `push-message`, `db-errors`, `chat-cursor`, `chat-live-protocol`.
- jest-expo with the fake API and a fake socket, including stack-sim tests (below).
- 8 Maestro flows: run at stage 6 with `--flows` if the machine's load allows (user memory: one blocker per session, check `uptime`). Otherwise they are listed in blocker 28.

**Target Platform / Project Type**: unchanged (iOS 16.4+ and Android 7+ app, API, database; monorepo).

**Performance Goals**: none (spec: "No timing or load targets in this slice"). Nothing is promised. Stage 6 records a few indicative numbers ("Performance" below).

**Constraints**:
- no role key outside migrations (`no-role-literals.sh`, `no-role-keys.test.ts`, pgTAP `037`);
- no content on the socket;
- no text in audit or logs;
- no child data anywhere in chat;
- no SMS (012b);
- release blockers 16–27 stay open.

**Scale/Scope**:
- 3 migrations;
- contracts: 1 new file plus 6 changed; domain: 1 new file plus 1 changed;
- API: 7 new files and about 10 changed;
- mobile: 7 new routes, 1 new feature folder (about 30 files), about 14 files changed.

## Constitution Check

| Principle | How this plan meets it | Evidence |
|---|---|---|
| I. Tenant isolation | All 8 tables have RLS. The 6 with readers have policies naming a permission (or own rows); history and presence have none. No DML grants. Every write is a command that starts with `require_actor` and the room's access check (`can_read_chat`, `can_post_chat`, `require_permission`). Members read through definer reads gated by `authz.can_read_chat`, with no new branch on any existing policy. Same-org integrity by composite FKs. The matrix grows to 46 relations (4784 cells); `096` runs every persona × table × op on `seed_chat` with non-zero expectations, across 3 orgs (two in leagues, standalone Wimberley). The socket carries ids only, and every content read is an RLS route (ADR 0018) | pgTAP `030`, `096`, `100`; API `chat-isolation.test.ts`, `chat-live.test.ts` |
| II. Data minimisation | No child data: tags are role labels or "Parent", the room info shows families as a count, notices carry org and team names. Removed and replaced text is in a table no app role can read; only the report read returns it, to `chat_reports.manage`. Who reported is never shown to the sender. Every field has a purpose and sensitivity (data-model §2.5, §6). No text in audit entries or logs. `ChatPost` is strict | `099`, `098`; contracts strictness test; `log-redaction.test.ts` extended |
| IV. Append-only audit | One entry per edit, removal, report and close; none per send or reaction (FR-010). `chat_post_history` is append-only (no grants; UPDATE refused). Chat posts aren't sideline events | `098`, `095` |
| V. Guardians, equal access | Every active guardian of a child on the team is a member with the same rights. A removed guardian loses the room on the next statement (`chat_member_rooms` reads guardianship live) | `100` (gus), `chat-membership.test.ts` |
| VI. Safe adult-to-minor communication | No minor accounts; no one-to-one room (rooms are per team only; FR-025). Reporting ships in this slice (US6, FR-030). Admins can read and moderate every room | `097`, `chat-reports.test.ts` |
| VII. Consent is data | Chat pushes need a consent row for the purpose of the recipient's place, with a chat-naming wording, checked at send (`dispatch_claim`). New versions are asked on the Chat tab; a no is recorded; an opt-out applies before the next send | `098`, `chat-push.test.ts`, `chat-consent.test.ts` |
| IX. No child data to third parties | A push carries `{ v: 1, chatPostId }` and the constant body. Post text, mentions and reactions go to no outside service (ADR 0008 amended) | `push-message.test.ts` |
| XI. Accessibility | Labels for posts, reactions and the badge; the typing line is announced politely; long-press actions are also `accessibilityActions`; focus per the navigation contract (below); targets ≥ 44 pt; tokens only. **Violation, justified only if simulator runs can't happen in this session:** the screen-reader pass moves to blocker 28(b) | jest a11y checks; stack-sim tests; `chat-012-a11y` flow |
| XIII. Mobile-first | Every task is on the phone, admins included (the room from the admin team page, the report page). The 8 flows are run at stage 6 if load allows; else blocker 28(a) | flows |
| Additional constraints: admin MFA | The three admin chat permissions need MFA (CHECK). Commands use `require_permission`; reads use `has_permission`; the API answers 403 `mfa_required` through `chat_room_access` | `032` |
| Additional constraints: outbound requests | The only new outbound data is the chat push (above). LISTEN/NOTIFY stays inside our database | – |
| Law follows the user | No SMS in this slice (TCPA is 012b's). No minors' data | – |
| III, VIII, X, XII | Not touched. Retention of posts, history and reports is a follow-up (spec Assumptions; blocker 28(e)) | – |
| Roles stay abstract | Access is by permission everywhere. The head coach's remove right is position data (ADR 0017). Tags come from `role.label` and `role.head_label`. The `chat_place` labels equal no role key. The only role keys are in migration 71 | `039`, `024`, `no-role-literals.sh` |

No constitution amendment is needed. Complexity Tracking: none.

## Project Structure

### Documentation (this feature)

```text
specs/012-team-chat/
├── spec.md  plan.md  research.md  data-model.md  quickstart.md
├── contracts/api.md
├── checklists/
└── tasks.md            (stage 3)
```

### Source code touched

```text
supabase/migrations/20261207000070_70_enums_012.sql
supabase/migrations/20261207000071_71_chat_schema.sql
supabase/migrations/20261207000072_72_chat_commands.sql
supabase/tests/database/{00001_helpers,010,024,030,032,037,039,044,053,055,060,061,071,092}_*.sql
supabase/tests/database/{095_chat_invariants,096_chat_isolation,097_commands_chat,098_chat_audit_notices_push,099_chat_reads,100_chat_membership}.sql
packages/contracts/src/api/{chat.ts (new),index.ts,staff.ts,notices.ts,push-registrations.ts}, src/{errors.ts,push.ts} (+ tests)
packages/domain/src/{chat.ts (new),index.ts} (+ tests)
apps/api/package.json (ws, @types/ws)
apps/api/src/routes/{chat.ts,chat-reports.ts,chat-live.ts (new),withConflict.ts}, src/app.ts
apps/api/src/live/{chat-live.ts,listener.ts} (new)
apps/api/src/db/queries/{chat.ts,chat-cursor.ts (new),notices.ts}, src/db/errors.ts
apps/api/src/push/{build-message.ts,dispatcher.ts}
apps/api/src/{index.ts,deps.ts,config.ts}, src/auth/verify-jwt.ts, src/admin/maintenance.ts
apps/api/test/integration/chat-{rooms,posts,membership,isolation,push,reports,consent,live}.test.ts (new), _chat-util.ts (new); test/unit/{push-message,db-errors,chat-cursor,chat-live-protocol}.test.ts; the consent and notice pins per contracts/api.md
apps/mobile/src/app/(tabs)/_layout.tsx (Chat tab, badge)
apps/mobile/src/app/(tabs)/chat/{_layout,index,[teamId]}.tsx, chat/open/[postId].tsx (new)
apps/mobile/src/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]/chat.tsx (new)
apps/mobile/src/app/(tabs)/activity/{chat-report/[reportId].tsx,chat-room/[teamId].tsx} (new), activity/[noticeId].tsx
apps/mobile/src/features/chat/{chatApi,useChatBadge,useChatRooms,useRoomHeader,useRoomPosts,useChatLive,usePeople,drafts,errors,wording,ChatListScreen,ChatRoomRowView,ChatConsentGate,GuardianChatPrompt,RoomScreen,PostList,PostRow,QuoteBlock,ReactionChips,PostMenuSheet,ReactorsSheet,RemoveConfirm,ReportSheet,RoomInfoSheet,Composer,MentionPicker,TypingLine,AdminBanner,ReadOnlyBar,ChatMfaNeeded,ChatOpenResolver,TeamChatRow,ReportPage,lostAccess}.ts(x) (new)
apps/mobile/src/features/staff/TeamPage.tsx, features/notices/{noticeText,openNotice}.ts, push/{handlers,registration}.ts, src/api/keys.ts
apps/mobile/src/app/(onboarding)/notifications.tsx, features/admin/AdminNotificationsPrompt.tsx, features/coach/wording.ts, app/(tabs)/account/index.tsx, src/auth/session.ts (clear drafts on sign-out)
apps/mobile/test/fake-api/{chat.ts (new),index.ts,notices.ts}, test/fake-socket.ts (new), test/fixtures.ts
apps/mobile/test/screens/chat-{list,room,composer,menu,reactions,remove,report,info,mentions,typing,consent-gate,report-page,stack,push-open,mfa}.test.tsx, tabs-chat.test.tsx, team-page-chat.test.tsx, chat-notice-text.test.ts (new); changed per contracts/api.md "Exact-object assertions"
e2e/flows/chat-012-*.yaml (8), e2e/fixtures/push-chat.apns (new), e2e/runner/{plans-012.ts (new),plans.ts}
docs/adr/0018-…, 0019-… (new); 0008, 0009, 0013, 0015, 0017 (amendments); docs/release-blockers.md (wrap-up)
```

**Structure Decision**: the existing monorepo layout. No new package. The API gains a `live/` folder for the socket sessions and the LISTEN connection.

## Flows (app): navigation and focus per view

Every Back bar reads "Back" (`headerBackTitle`). Focus calls use `useFocusWhenReady` (open) and `useReturnFocus`/`rememberOpener` (return). Announcements use `@/a11y/announce`.

| View (route) | Opened by tap | Returned to by Back | From a link or push |
|---|---|---|---|
| Chat root (`chat/index`) | focus the `Chat` heading; the list at the top | restores scroll (native stack); focus on the room row that was opened (`rememberOpener`) | n/a (tab root) |
| Room (`chat/[teamId]`, also in the Admin and Activity stacks) | focus the first unread post (the `New messages` divider's next row), else the newest post; the composer is not focused. Admin context: focus the banner | Back returns to the opener | Push: the resolver `replace`s itself with `chat/[teamId]?at=<postId>`; the stack is `[chat, room]` (`initialRouteName`); focus on that post; Back → Chat root. Resolver 404: `dismissTo("/(tabs)/chat")` and announce `You're no longer in this team's chat.` |
| Room info (`RoomInfoSheet`, in-screen) | focus the team-name heading | Close → focus on the room header's title | n/a |
| Long-press menu (`PostMenuSheet`) and Reactions (`ReactorsSheet`) | focus the first reaction (menu) or the heading | Close → focus the post | n/a |
| Remove confirm (`RemoveConfirm`) | focus the question | Cancel → focus the post. Remove → focus the `Message removed` row; announce `Message removed.` | n/a |
| Report sheet (`ReportSheet`) | focus the question | Cancel → focus the post. Report → focus the post; announce `Reported.` | n/a |
| Admin team page (`…/teams/[teamId]`), changed | as 006 | from the room: focus the Team chat row (remembered opener) | n/a |
| Report page (`activity/chat-report/[reportId]`) | n/a (from its notice only) | Back → Activity at its scroll (`markOpenedFromActivity` + `useOriginBack`) | From a push (`activity/[noticeId]?from=push`, target `chat_report`): that screen `replace`s itself with the report; the stack is `[activity, chat-report]`. **Open in chat** pushes `activity/chat-room/[teamId]?at=<postId>`; Back → the report. **Close report** announces `Report closed.` and stays read-only. 404/410: 001's not-available sentence |

Leaving controls:
- **Chat tab** from a room or its sheets: re-press pops to the Chat root (default). The draft is kept (`drafts.ts`, in memory).
- **Activity tab** from the report page or a room opened from it: Activity root.
- **Admin tab** from the admin room: Admin root (002). The draft is kept.
- **Lost access** (a 404 from the header or a `denied` from the socket followed by a 404):
  - Chat stack: announce `You're no longer in this team's chat.`, then `dismissTo("/(tabs)/chat")`;
  - Admin stack: 002's lost-access behaviour;
  - Activity stack: the sentence, then `dismissTo("/(tabs)/activity")`.
  - An archived season or team (a 409 on send, or the header's `readOnly` turning true on refetch) turns read-only in place (US5-5).

**Navigation-stack tests** (`test/screens/chat-stack.test.tsx`, `stack-sim.ts`):
1. `[/chat]` → room T → Back → `[/chat]`; the focus target is T's row.
2. Push: `[/chat, /chat/open/P]` → the resolver's `replace` → `[/chat, /chat/T]`; Back → `[/chat]`.
3. Push for a room I left: `[/chat, /chat/open/P]` → `dismissTo("/(tabs)/chat")` → `[/chat]`, **not** `[/chat, /chat]` (F11). The sentence is announced.
4. Room, header 404 → `[/chat]`, the sentence announced.
5. Admin: `[…/teams/T]` → Team chat → `[…/teams/T, …/teams/T/chat]`; Back → `[…/teams/T]`; the focus target is the Team chat row.
6. Admin room → Admin tab re-press → `['/admin']`; the draft for T is still there on reopening.
7. Activity → report notice → `[/activity, /activity/chat-report/R]`; Open in chat → `[…, /activity/chat-room/T]`; Back → `[/activity, /activity/chat-report/R]`.
8. Push for a report notice: `[/activity, /activity/N?from=push]` → replace → `[/activity, /activity/chat-report/R]`.
9. Report page, Close report → the stack is unchanged.
10. Sheets (info, menu, reactions, remove, report) don't change the stack.
11. Chat re-press from a room with a typed draft → `[/chat]`; reopening T shows the draft.
12. Activity-stack room 404 → `[/activity]`.

## Implementation lanes (stage 5)

| Lane | Files (single owner) | Depends on |
|---|---|---|
| **Contracts + domain** | `packages/contracts/src/**` (**owns** `api/index.ts`, `api/chat.ts`, `NOTICE_KINDS`, `NoticeTarget`, `PERMISSION_KEYS`, `SM_CODES`/`API_ERROR_CODES`, `push.ts`, `push-registrations.ts`); `packages/domain/src/{chat.ts,index.ts}` and their tests | none; lands first, verbatim from contracts/api.md |
| **DB** | migrations 70–72; every pgTAP file in data-model §8 (moved from `supabase/tests/pending-012/`), **owns** `00001_helpers.sql` | none (enum lists must match the contracts commit) |
| **API-A (chat REST + reports + notices)** | `apps/api/src/routes/{chat.ts,chat-reports.ts,withConflict.ts}`, **owns** `src/app.ts`, `src/db/queries/{chat.ts,chat-cursor.ts,notices.ts}`, `src/db/errors.ts`; `test/integration/chat-{rooms,posts,membership,isolation,reports}.test.ts`, `_chat-util.ts`, `test/unit/{db-errors,chat-cursor}.test.ts`, notice exact-object files | contracts commit; integration needs DB |
| **API-B (live)** | `apps/api/src/live/**`, `src/routes/chat-live.ts`, **owns** `src/index.ts`, `src/deps.ts`, `src/config.ts`, `src/auth/verify-jwt.ts`, `src/admin/maintenance.ts`, `apps/api/package.json`; `test/integration/chat-live.test.ts`, `test/unit/chat-live-protocol.test.ts`, the harness's `deps` default (`chatLive` no-op) | contracts commit; DB; `_chat-util.ts` from API-A (read only). `app.ts` registration of `chatLiveRoutes`: **API-B hands the one-line `v1.route` to API-A** (or API-A adds it from this plan: `v1.route("/", chatLiveRoutes(deps))` after `childScheduleRoutes`) |
| **API-C (push + consent)** | `apps/api/src/push/{build-message,dispatcher}.ts`; `test/integration/chat-{push,consent}.test.ts`, `test/unit/push-message.test.ts`, the consent-version pins in `consent`, `admin-consent`, `staff-notices`, `schedules-push`, `office-staff-remove`, `push-dispatcher` tests | contracts commit; DB; `_chat-util.ts` (read only) |
| **Mobile-A (chat UI)** | `features/chat/**`, every new route file, **owns** `(tabs)/_layout.tsx` and `src/api/keys.ts`, `features/staff/TeamPage.tsx`; `test/fake-api/chat.ts`, `test/fake-socket.ts`, the chat screen tests, `chat-stack`, `tabs-chat`, `team-page-chat`, `admin-tabs`, `tabs-teams`, `scroll-and-repress` | contracts commit |
| **Mobile-B (notices, push, consent)** | `push/consentWording.ts` (new), `features/notices/{noticeText,openNotice}.ts` (routes verbatim from contracts "Routes"), `app/(tabs)/activity/[noticeId].tsx`, `push/{handlers,registration}.ts`, `app/(onboarding)/notifications.tsx`, `features/admin/AdminNotificationsPrompt.tsx`, `features/coach/wording.ts`, `app/(tabs)/account/index.tsx`, `app/admin-invite/accept.tsx`, `src/auth/session.ts` (calls `clearDrafts()` from `features/chat/drafts.ts`, read only); `test/fake-api/notices.ts`, `test/fixtures.ts`, `chat-notice-text`, the consent-prompt, account and invite-accept tests, `test/push/*` | contracts commit only |
| **E2E** | `e2e/flows/chat-012-*.yaml`, `e2e/fixtures/push-chat.apns`, `e2e/runner/{plans-012,plans}.ts`, the stage-4 temporary test-id allowlist | mobile test ids (from the component tests, feature skill stage 4) |
| **Docs** | ADR statuses after the gate; `docs/release-blockers.md` at wrap-up | plan approval |

Order:
1. The contracts and domain commit lands first.
2. Then **DB ∥ API-A ∥ API-B ∥ API-C ∥ Mobile-A ∥ Mobile-B ∥ E2E**.

A contract shape change after the contracts commit lands in the lane of the server code that produces it, with a `TEMPORARY` exclusion for the consumer (feature skill stage 5).

Sequential inside the DB lane: 70 → 71 → 72; `00001_helpers.sql` with 71.

Within the parallel lanes:
- **API-A**: the REST reads, the commands, the reports routes and the notices target are separate parts; only `app.ts` is shared, and API-A owns it.
- **Mobile-A**: independent parts are the list (with the gate), the room (list, rows, quotes and reactions), the composer (mentions, drafts, edit), the sheets, the admin row and route, the report page and the resolver. Shared: `RoomScreen.tsx`, which one implementer owns while the others deliver components.

### Shared interfaces (verbatim; the full schemas are in contracts/api.md)

```ts
// apps/mobile/src/features/chat/drafts.ts (Mobile-A owns; Mobile-B calls clearDrafts on sign-out)
export function getDraft(adultId: string, teamId: string): string;
export function setDraft(adultId: string, teamId: string, text: string): void;
export function clearDrafts(): void;

// apps/mobile/src/push/consentWording.ts (Mobile-B owns; new; the onboarding ask and Mobile-A's GuardianChatPrompt import it, T031 pins it)
export const GUARDIAN_NOTICES_PROMPT: { readonly body: string; readonly version: typeof PUSH_CONSENT_WORDING_VERSION };

// apps/mobile/src/push/handlers.ts (Mobile-B owns)
export type PushTarget = { kind: "notice"; noticeId: string } | { kind: "chat"; chatPostId: string };
export function pushTargetFromResponse(r: Notifications.NotificationResponse | null | undefined): PushTarget | null;
// chat → router.push({ pathname: "/(tabs)/chat/open/[postId]", params: { postId } }); foreground receipt invalidates ["chat"] and ["notices"]

// apps/mobile/src/api/keys.ts additions (Mobile-A owns)
chatBadge: ["chat", "badge"] as const,
chatRooms: ["chat", "rooms"] as const,
chatConsentAsks: (installationId: string) => ["chat", "consent-asks", installationId] as const,
chatRoom: (teamId: string) => ["chat", "room", teamId] as const,
chatPosts: (teamId: string, anchor: string) => ["chat", "room", teamId, "posts", anchor] as const,
chatPeople: (teamId: string) => ["chat", "room", teamId, "people"] as const,
chatReactors: (postId: string) => ["chat", "post", postId, "reactors"] as const,
chatReport: (orgId: string, reportId: string) => ["admin", "orgs", orgId, "chat-reports", reportId] as const,

// apps/api/src/push/build-message.ts (API-C owns)
export function buildPushMessage(input: {
  to: string;
  title: string;
  subject:
    | { kind: "notice"; noticeId: string; noticeKind: NoticeKind; urgent?: boolean }
    | { kind: "chat"; chatPostId: string };
}): PushMessage;

// apps/api/src/db/queries/chat-cursor.ts (API-A owns; API-B doesn't use cursors)
export function encodeChatCursor(c: { s: string } | { r: string }): string; // base64url of {"v":1,"s"|"r":"<digits>"}
export function decodeChatCursor(raw: string, kind: "s" | "r"): string;      // the digits; 422 fields.cursor = "invalid_cursor"
// SQL side: ${digits}::text::bigint, never through a JS number (research R11)

// apps/api/src/live/chat-live.ts (API-B owns): ChatLive, ChatLiveSession, createChatLive, as in contracts/api.md "Live socket"
```

### Tests-first (stage 4, tester in write mode)

- **pgTAP** → `supabase/tests/pending-012/`: `095`–`100`, and a `helpers-012.sql` holding the 8 `matrix_tables` rows, the matrix expectations, `tests.seed_chat()` and its helpers, to paste into `00001_helpers.sql`. The edits to the 14 changed files go there too, as patch notes.
- **Vitest**:
  - contracts: `ChatPost` refusing an extra key, `normalizeChatText` on the eight shared cases (leading and trailing blank lines, whitespace-only lines, inner blank lines kept, 1,000 and 1,001 characters with emoji, all-blank → null), `ChatPostsQuery` one-of, the `PushData` union (each shape strict), `CHAT_PUSH_WORDINGS` equal to the SQL literal, `pushBodyFor` of the four kinds;
  - domain: `chatListTime` on today, yesterday, 6 days, 7 days and the previous year; `daySeparator`; `groupPosts` at 4:59 and 5:00 and with a separator between; `typingLine` for 1, 2 and 3; `textSegments` with a mention at the start, two mentions, a link and a mention whose `inRoom` is false; `postA11yLabel` for removed and edited posts;
  - API integration files tagged with FR/SC ids, excluded with `TEMPORARY (stage 4 → 6)` until their modules land. `chat-live.test.ts` starts the app with `serve` on port 0 and a short `revalidateMs`.
- **jest-expo**: the screen tests, the stack-sim file, `fake-api/chat.ts`, `fake-socket.ts` (a controllable `WebSocket` stand-in installed on `global`).
- **E2E**: the eight flows plus a temporary test-id allowlist for `e2e:validate`. The ids come from the component tests (010's lesson).

## Phone flows

Run at stage 6 with `scripts/verify --flows chat-012-…` on iPhone 15, if `uptime` is well under 8. Otherwise they are written, validated statically and listed in blocker 28.
1. `chat-012-us1-post-and-reply`: Luis (head coach) → Chat → Navy → posts. Then as a guardian: the badge shows 1 → room → New messages divider → swipe to reply → Send. Back on the coach's room the reply appears without leaving it (SC-002).
2. `chat-012-us2-react-edit-remove`: long-press → 👍 → the chip `👍 1` highlighted; Edit own post → Save → `Edited`; Remove own → the sheet → `Message removed`; an assistant's menu has no Remove on another's post.
3. `chat-012-us3-mention-muted`: room info → Mute on → the row's grey count; `@` picker → a coach → Send; the mentioned coach's row shows `@`. The push is checked through the fake sender's log in the runner.
4. `chat-012-us4-admin-room`: Admin → team → Team chat → banner → post → the room now in the admin's Chat tab.
5. `chat-012-us5-archived-readonly`: an archived season's room shows the read-only line and no composer, under `Archived` in the list.
6. `chat-012-us6-report`: a guardian reports a post with a note → `Reported.`; as an admin: Activity → the notice → the report page → Remove message → Close report.
7. `chat-012-nav-01-push-opens-room`: `xcrun simctl push` with `push-chat.apns` (`{ v: 1, chatPostId }`) → tap → the room at that post; Back → the Chat root.
8. `chat-012-a11y`: the room, the composer near 1,000 characters, the menu and room info at the largest text on iPhone SE, and in dark mode.

## Performance (stage 6; nothing measured now, no targets)

Every number is **unmeasured** and indicative only (spec: no timing or load targets). Stage 6 runs each once, as 011's T078 did, and records the load average:

| What | Measure |
|---|---|
| `GET /v1/chat/badge` and `/rooms` | adult in 3 rooms with 300 posts each, all unread (the cap of 100) |
| `GET …/posts?anchor=unread` | a room of 2,000 posts |
| `POST …/posts` | a team of 25 players (50 guardians, all with a phone) and 3 coaches: about 52 outbox rows |
| `app.dispatch_claim(100)` | 1,000 due chat rows (membership, Mute, presence and consent per row) |
| socket `changed` | from the sender's 201 to the watcher's message, local |

## Release blockers (changes at wrap-up)

- **New 28** (first release to real users):
  - (a) the eight `chat-012-*` flows on both phones, if not run at stage 6;
  - (b) the screen-reader pass of the Chat tab, the room (posts, reactions, menu actions, the typing line, the composer counter), room info, the report sheet and the report page, at the largest text;
  - (c) on devices: the socket across background and foreground and a network change, and a chat push tap from a cold start;
  - (d) product sign-off of `push.guardian_notices.v2`, `push.staff_notices.v3`, `push.staff_notices.invite.v3`, `push.admin_notices.v2` and the report notices' push (gate Q5);
  - (e) a retention rule for posts, post history and reports (spec Assumptions; Principle III style deletion with receipts);
  - (f) who at an org reads reports, and how fast: an admin process, not code.
- **Blocker 9 widened** (first hosted environment): the API's LISTEN connection (`DATABASE_LISTEN_URL`) must be a direct or session-mode connection (ADR 0018), and the hosted pooler choice is checked with `chat-live.test.ts` against it.

## Built differently from this plan (stage 7, 2026-12-07)

Details are in research R26, data-model §3.8 (migration 73), contracts "Live socket" and ADR 0018's amendment:
- shared primitives `Tappable` and `MessageField` in `apps/mobile/src/ui` (lint bans raw `Pressable` and `TextInput` elsewhere);
- the room's posts are in a `ScrollView` with an "Earlier messages" button, not a `FlatList` (follow-up: bound the loaded pages);
- guardian and admin Account hint texts are in contracts "Wording";
- an "Open report" button on a report notice opened from Activity;
- migration 73 added review fixes (null preview for `needs_check` rows, `chat_viewer (expires_at)` index, the report policy excluding the reported post's sender, `app.chat_room_max_rev`, column comments);
- the live socket gained `typing_stop`, ping and pong, per-adult and message limits, and LISTEN retry.

## Risks

| # | Risk | Likelihood / impact | Mitigation |
|---|---|---|---|
| R1 | `dispatch_claim` is dropped and created a third time; a mistake (grant, a lost `-- 011` line, an inner join on `notice`) stops all push | Medium / high | copy from `pg_get_functiondef` at 69; grant in the same migration; `010` asserts it; `053` sends a notice push end to end and `098` a chat push |
| R2 | The membership core (`chat_member_rooms`) disagrees with `chat_people` (they are keyed differently) | Medium / high | `100` asserts, per persona, that `can_read_chat(team)` ⇔ the team is in `my_chat_rooms` ⇔ the adult is in `chat_people(team)` (members) on `seed_chat` and after each LG1 change |
| R3 | A removed member keeps receiving "changed" hints and typing ids for up to 15 s | Certain / low | ids only; every fetch answers 404 at once; documented in ADR 0018; `chat-live.test.ts` with a short interval |
| R4 | Unread counts or the list get slow on big rooms | Low / medium | capped `limit 100` per room; the join cut-off becomes a `seq` through `chat_post_by_room_time (team_id, created_at)`, so the count stays on `(team_id, seq)`; page ids chosen first (011 T102); measured once in stage 6 |
| R14 | `joined_at` disagrees with membership (a path counted for one and not the other) | Medium / medium | `joined_at` comes from the same `app.chat_member_rooms` rows that decide membership; `100` covers a child moved away and back, a second child, a guardian added later and a coach re-assigned |
| R5 | LISTEN doesn't work through the hosted pooler; live delivery silently degrades to the 5 s refetch | Medium / low | `DATABASE_LISTEN_URL`; blocker 9 widened; the listener logs `listen_failed` and the fallback keeps chat working |
| R6 | Re-asking consent: a guardian who taps "Not now" loses every guardian push on that phone (gate Q3) | Medium / medium | the prompt's text says what is turned off; Account turns it back on; gate Q3 |
| R7 | Six tab labels don't fit an iPhone SE at the largest text | Medium / medium | `adjustsFontSizeToFit` and `minimumFontScale 0.7` already apply; flow 8 checks it; fallback: drop to 0.6, or icon + label (a later decision) |
| R8 | A staff v3 consent stops 011's schedule pushes because `notice_wordings` wasn't updated | Medium / high | step 5b lists it; `092` and `098` assert a coach on v3 gets schedule pushes |
| R9 | Old app builds can't parse `{ v: 1, chatPostId }` or the new notice kinds | Certain before release / low | no real users yet; noted for the first post-release slice (tolerant parse) |
| R10 | Deleting a team deletes its reports and removed text (FR-022), losing a concern record | Low / medium | `delete_team` already refuses teams with players, staff or events, so a room with real use rarely qualifies; audit entries stay; retention (blocker 28(e)) revisits it |
| R11 | Whole-object pins (permissions, notice kinds, consent versions, tabs) go red in lanes that don't own them | High / low | the list in contracts/api.md; stage 3 assigns each pin to a lane |
| R12 | The edit window is judged on the phone's clock (Edit shown) but refused by the server | Low / low | `editableUntil` from the server; a refusal shows the spec's sentence |
| R13 | Typing NOTIFYs at 0.5/s per typer add load to the database | Low / low | one `asUser` call per 2 s per typer; not measured (no targets) |

## ADRs

- **New 0018** (Accepted, 012 plan gate): live updates over a WebSocket doorbell. LISTEN/NOTIFY with ids only, content fetched through RLS routes, a 15 s re-check, closing at token expiry, presence for push suppression, and the polling fallback. Hosting needs a session connection.
- **New 0019** (Accepted, 012 plan gate): team chat rooms and membership derived per read; posts as their own record (no notices, no audit for sends); removed and replaced text in an append-only history readable only in an admin report; reports by permission. It is the base for the season channel and direct messages later.
- **Amendment to 0008** (Accepted, 012 plan gate): chat pushes from the outbox keyed by post, `{ v: 1, chatPostId }`, every rule at send, the `skipped_chat_rule` status.
- **Amendment to 0009** (Accepted, 012 plan gate): purposes chosen by the recipient's place; chat-naming versions; v3 covers schedules; the server's consent-asks read; opt-out records the current version.
- **Amendment to 0013** (Accepted, 012 plan gate): instants shown to people are converted to org-local date and time in SQL.
- **Amendment to 0015** (Accepted, 012 plan gate): the five permissions, their grants, the new refusals, the audit residual.
- **Amendment to 0017** (Accepted, 012 plan gate): `own_team_chat.moderate` by position; `own_team_chat.participate` never by position, and the sessionless membership core.

## Complexity Tracking

| Violation | Why needed | Simpler alternative rejected because |
|---|---|---|
| Principle XI and XIII, **conditional**: if stage 6 can't run simulators (load, or one blocker per session), the screen-reader pass and the eight phone flows move to release blocker 28(a) and (b) | The laptop is shared; the user's rule is to check load and run one blocker per session | Running them under load gives load-driven failures, not product bugs; jest a11y checks and the stack-sim tests still run in every `scripts/verify` |

## Measurements

| Date | What | Result | Load (start → end) |
|---|---|---|---|
| 2026-12-07 | `pnpm exec supabase test db` on a fresh reset at migration 69 (baseline before the 012 world), nothing else running tests | PASS, 50 s | 5.34 → 3.90 |
