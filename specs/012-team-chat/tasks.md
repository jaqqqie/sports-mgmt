# Tasks: 012 Team chat (one group chat per team)

**Input**: `specs/012-team-chat/` (spec approved 2026-12-07 with "Changed after approval"; plan with "Answers (user, 2026-12-07)"; research F1–F27, S-012-1, R1–R25; data-model §1–§8; contracts/api.md; quickstart), constitution v1.0.0.
**Tests**: required (constitution: tests first; spec SC-001–SC-006; Principles I, II, IV, V, VI, VII, IX, XI). Stage 4 (testers, write mode) writes the tasks marked 🧪 before implementation, **grouped by layer** in Phase 2 so separate testers run in parallel. Each implementing lane makes its own tests pass and removes its own `TEMPORARY (stage 4 → 6)` exclusions as its modules land; T085 removes whatever is left, and `scripts/verify` refuses any leftover marker (`no_stage4_markers`).

Format: `- [ ] Txxx [P?] [USn?] description (file paths)`. [P] = different files from every other open task, no dependency on an unfinished task. Setup, Foundational, Polish and Stage-6 tasks carry no story label; a Phase 2 test task carries the story it mainly serves. Every task starts with its **lane**.

Pins found by the stage-3 search are numbered **P1–P125** in "Pin search results" below; each task that must edit one names it.

Only the orchestrator edits this file.

## Hand-off markers (the producing lane creates its marker as its last step; never the orchestrator)

Directory: `.claude/hooks/.state/handoff-012/` (git-ignored). Each marker is a file holding the ISO time and one line of what landed. Waiting lanes poll for the file (a `while [ ! -f … ]; do sleep 30; done` loop on the path, never a `pgrep -f` loop).

| Marker | Created by (last step of) | Waited on by |
|---|---|---|
| `testids.done` | mobile tester, T021 | T022–T032 (mobile tester), T033–T040 (e2e tester) |
| `contracts.done` | Contracts + domain lane, T044 (after the commit) | every API, mobile and e2e implementation task |
| `db.done` | DB lane, T048 (migrations 70–72 applied, pgTAP moved and green) | API-A, API-B, API-C before any integration-test run |
| `api-b-route.done` | API-B, T050 (`apps/api/src/routes/chat-live.ts` exports `chatLiveRoutes(deps)`) | API-A, T055 (mounts it in `app.ts`) |
| `api-a-send.done` | API-A, T055 (send, posts and changes routes mounted) | API-B T057, API-C T058 (their integration tests post through the REST routes) |
| `mobile-a-drafts.done` | Mobile-A, T052 (`apps/mobile/src/features/chat/drafts.ts` exists) | Mobile-B, T067 (`src/auth/session.ts` calls `clearDrafts()`) |
| `api-b.done`, `api-c.done` | API-B (T073), API-C (T058), each after its excluded files pass by explicit path | API-A, T080 |
| `mobile-b.done` | Mobile-B (T072), after its excluded files pass by explicit path | Mobile-A, T079 |

## Lanes (single owner per file; plan "Implementation lanes")

| Lane | Owns (file boundary) | Starts |
|---|---|---|
| **Contracts + domain** | `packages/contracts/src/**` (owns `api/index.ts`, new `api/chat.ts`, `PERMISSION_KEYS` in `api/staff.ts`, `NOTICE_KINDS`/`NoticeTarget` in `api/notices.ts`, `push.ts`, `api/push-registrations.ts`, `errors.ts`), `packages/domain/src/{chat.ts,index.ts}`, `packages/{contracts,domain}/test/**` pin edits | first; one commit (T041–T044) |
| **DB** | `supabase/migrations/2026120700007{0,1,2}_*.sql`, `supabase/tests/database/**` (owns `00001_helpers.sql`), `supabase/tests/pending-012/**` once handed over, `## Measurements` at the end of `specs/012-team-chat/plan.md` (T001 row only) | T001 at once; T045+ in parallel with the contracts lane (enum labels must equal the contracts commit's lists, in order) |
| **API-A (chat REST, reports, notices)** | `apps/api/src/routes/{chat.ts,chat-reports.ts,withConflict.ts}`, **`apps/api/src/app.ts`**, `apps/api/src/db/queries/{chat.ts,chat-cursor.ts,notices.ts}`, `apps/api/src/db/errors.ts`, **`apps/api/vitest.config.ts` and `apps/api/tsconfig.json`**; tests `apps/api/test/integration/{_chat-util.ts,chat-rooms,chat-posts,chat-membership,chat-isolation,chat-reports}.test.ts`, `apps/api/test/unit/{chat-cursor,chat-errors,db-errors,log-redaction}.test.ts`; role pins in `staff-invite`, `staff-page`, `office-staff-access` tests | after `contracts.done`; integration runs after `db.done` |
| **API-B (live)** | `apps/api/src/live/{chat-live.ts,listener.ts}` (new), `apps/api/src/routes/chat-live.ts` (new), `apps/api/src/{index.ts,deps.ts,config.ts}`, `apps/api/src/auth/verify-jwt.ts`, `apps/api/src/admin/maintenance.ts`, `apps/api/package.json` and the root `pnpm-lock.yaml`; tests `apps/api/test/integration/chat-live.test.ts`, `apps/api/test/unit/chat-live-protocol.test.ts`, `apps/api/test/integration/setup.ts` (deps default), `apps/api/test/unit/aasa.test.ts` (deps literal). Reads `_chat-util.ts` without editing it. **Never edits `app.ts` or the API config files** | T002 at once; the rest after `contracts.done` |
| **API-C (push + consent)** | `apps/api/src/push/{build-message.ts,dispatcher.ts}`; tests `apps/api/test/integration/{chat-push,chat-consent}.test.ts`, `apps/api/test/unit/{push-message,push-urgent,push-chat}.test.ts`, the consent pins in `apps/api/test/integration/{_util.ts (lines 82–83 only),_schedule-util.ts (consent helpers only),consent,admin-consent,staff-notices,schedules-push,office-staff-remove,push-dispatcher,sc005-events}.test.ts`. Reads `_chat-util.ts` without editing it | after `contracts.done` |
| **Mobile-A (chat UI)** | `apps/mobile/src/features/chat/**` (new; owns `RoomScreen.tsx` and `drafts.ts`), every new route file (`(tabs)/chat/**`, the admin `…/teams/[teamId]/chat.tsx`, `(tabs)/activity/chat-report/[reportId].tsx`, `(tabs)/activity/chat-room/[teamId].tsx`), **`apps/mobile/src/app/(tabs)/_layout.tsx`**, **`apps/mobile/src/api/keys.ts`**, `apps/mobile/src/features/staff/TeamPage.tsx`, **`apps/mobile/jest.config.js` and `apps/mobile/tsconfig.json`**; tests `apps/mobile/test/fake-api/{chat.ts,index.ts}`, `apps/mobile/test/fake-socket.ts`, the chat screen tests, `chat-stack`, `tabs-chat`, `team-page-chat`, and the tab pins in `admin-tabs`, `tabs-teams`, `scroll-and-repress` | after `contracts.done` |
| **Mobile-B (notices, push, consent)** | `apps/mobile/src/features/notices/{noticeText.ts,openNotice.ts}` (routes verbatim from contracts "Routes"), `apps/mobile/src/app/(tabs)/activity/[noticeId].tsx`, `apps/mobile/src/push/{handlers.ts,registration.ts}`, `apps/mobile/src/app/(onboarding)/notifications.tsx`, `apps/mobile/src/features/admin/AdminNotificationsPrompt.tsx`, `apps/mobile/src/features/coach/{wording.ts,StaffNotificationsPrompt.tsx,TeamsGate.tsx}`, `apps/mobile/src/app/(tabs)/account/index.tsx`, `apps/mobile/src/app/admin-invite/accept.tsx`, `apps/mobile/src/auth/session.ts` (calls `clearDrafts` from `features/chat/drafts.ts`, read only); tests `apps/mobile/test/fake-api/notices.ts`, `apps/mobile/test/fixtures.ts`, `apps/mobile/test/screens/{chat-notice-text.test.ts,chat-consent-wording.test.tsx,account-chat-hints.test.tsx}`, `apps/mobile/test/push/chat-push-target.test.ts`, `apps/mobile/test/auth/session-drafts.test.ts`, the consent-prompt, account and invite-accept pins. **Never edits the mobile config files** | after `contracts.done` |
| **E2E** | `e2e/flows/chat-012-*.yaml`, `e2e/payloads/push-chat.apns`, `e2e/runner/{plans-012.ts,plans.ts,run.ts,validate.ts,temporary-012.ts}`, `e2e/runner/harness.ts` helpers, and `e2e/flows/TESTIDS.md` **after** T021 hands it over | after `testids.done`; validated statically, run at stage 6 if load allows |
| **Docs** | `docs/adr/**` status lines, `docs/release-blockers.md`, `specs/012-team-chat/verification/**`, `## Measurements` in plan.md after T001 | wrap-up |

### Shared interfaces (build against these; never re-declare)

- `plan.md` "Shared interfaces (verbatim; the full schemas are in contracts/api.md)": `features/chat/drafts.ts` (`getDraft`, `setDraft`, `clearDrafts`; Mobile-A), `push/handlers.ts` `PushTarget` and `pushTargetFromResponse` (Mobile-B), the `src/api/keys.ts` additions (Mobile-A), `buildPushMessage({ to, title, subject })` (API-C), `encodeChatCursor`/`decodeChatCursor` (API-A).
- `contracts/api.md` "Live socket" → **Interface** (`ChatLive`, `ChatLiveSession`, `ChatLiveOptions`, `createChatLive`; API-B owns; API-A never imports it) and its **Behaviour** list.
- `contracts/api.md` "New file `packages/contracts/src/api/chat.ts`" (every schema and constant), "Changed schemas", "Errors", "Routes" (paths used verbatim by Mobile-B's `openNotice` and `handlers.ts`), "The path of each new key to the screen", "Wording".
- `data-model.md` §3.4 (command signatures and check order), §3.5 (read columns, "Columns P"), §3.7 (grants: the exact function list the API may call).

### Stage-4 exclusions (each marked `TEMPORARY (stage 4 → 6)`)

| Exclusion | Added by | Removed by |
|---|---|---|
| temporary `packages/contracts/vitest.config.ts` and `packages/domain/vitest.config.ts` (`test.exclude`), and the same paths in each package's `tsconfig.json` `exclude`: `packages/contracts/test/chat.test.ts`, `packages/domain/test/chat.test.ts` | T003 | contracts lane, T044 (deletes both temporary files) |
| `apps/api/vitest.config.ts` `exclude` + `apps/api/tsconfig.json` `exclude`: `test/integration/_chat-util.ts`, `test/integration/chat-*.test.ts`, `test/unit/{chat-log-redaction,chat-cursor,chat-errors,chat-live-protocol,push-chat}.test.ts`. New cases live in **new** files only (011 analysis F3), never in an existing test file | T011, T020 | API-A per file: `chat-errors` (T049); `_chat-util`, `chat-cursor`, `chat-rooms` (T054); `chat-posts` (T068); `chat-reports` (T070); `chat-isolation` (T075); `chat-membership` (T077). API-B's `chat-live-protocol`, `chat-live` and API-C's `push-chat`, `chat-push`, `chat-consent`: those lanes prove them green by explicit path (as 011's T049/T061 did), and API-A removes the five entries in T080 |
| `apps/mobile/jest.config.js` `testPathIgnorePatterns` + `apps/mobile/tsconfig.json` `exclude`: `test/fake-api/chat.ts`, `test/fake-socket.ts` and every new test file of T023–T032 | T022 | Mobile-A per file (T052, T059–T065, T069, T071, T074, T076, T078, T079). Mobile-B's files (`chat-notice-text`, `chat-consent-wording`, `account-chat-hints`, `push/chat-push-target`, `auth/session-drafts`): Mobile-B runs each with `pnpm --filter @sm/mobile exec jest --testPathIgnorePatterns=/node_modules/ <file>`, and Mobile-A removes the entries in T079 |
| `e2e/runner/temporary-012.ts`: the test ids the eight flows select that no screen renders yet, read by `e2e/runner/validate.ts`'s unknown-id check | T033 | E2E lane shrinks it as ids render; T082 deletes it and its read |
| pgTAP: no exclusion. The tester writes into `supabase/tests/pending-012/`, which `scripts/verify` doesn't run | T004–T010 | DB lane moves the files in T048 |

---

## Pin search results (stage 3, 2026-12-07)

### Greps run (repo root; `node_modules` excluded; T = `supabase/tests apps/api/test apps/mobile/test packages/contracts/test packages/domain/test e2e/flows e2e/runner`)

```sh
# new names themselves
grep -rnE "[Cc]hat|SM05[123]|skipped_chat_rule|guardian_notices\.v2|staff_notices\.v3|admin_notices\.v2|invite\.v3|staff_notices\.v4|team_chats|own_team_chat|chat_reports" $T
# current last entries of the lists being appended to
grep -rnE "own_team_practices\.manage|own_team_schedules\.read" $T          # last permission key
grep -rnE "staff_schedule_event_removed|schedule_event_removed" $T          # last notice kind
grep -rnE "'18','5','20'|18 \| 20|3952|matrix_tables|38 relations" supabase/tests
# lengths and list pins
grep -rnE "toHaveLength\((18|50|51|55|12)\)|\.length\)\.toBe\(" $T
grep -rnE "PERMISSION_KEYS|NOTICE_KINDS|SM_CODES|API_ERROR_CODES|PUSH_BODIES|SCHEDULE_PUSH_WORDINGS|HTTP_STATUS_BY_ERROR_CODE" $T | grep -E "toHaveLength|toEqual|toBe\(|slice|length|indexOf|each"
grep -rnE "enum_range\(null::app\.(notice_kind|permission_key|push_status|consent_purpose)\)" supabase/tests
grep -n  "tables_are|enum_has_labels|0 of|'0/|relations|authz holds" supabase/tests/database/010_catalog_guards.sql
# wording versions
grep -rnE "push\.(guardian|admin|staff)_notices\.(v1|v2|v3|invite)|_WORDING_VERSION|SCHEDULE_PUSH_WORDINGS|notice_wordings|p_wording" $T
grep -rnE "ADMIN_WORDING|GUARDIAN_WORDING" apps/api/test
# functions whose signature or result changes
grep -rnE "dispatch_claim|dispatch_mark|pg_get_function_result" $T
grep -rnE "unregister_push|optOut|record_consent_for\(|assert_role_definitions|define_role_positions\(|my_team_ids_with\(" $T
grep -rn  "push_outbox" $T
grep -rnE "buildPushMessage\(|Object\.keys\(msg" apps/api/test
grep -rnE "createApp\(|kickDispatcher|AppDeps|VerifiedClaims" apps/api/test
# whole-object / exact-list assertions on outputs that grow
grep -rnE "permissions\)\.toEqual|permissions: \[" $T
grep -rnE "names\(\)|toEqual\(\[$|\"activity\",|tabBarButtonTestID" apps/mobile/test/screens/{admin-tabs,tabs-teams,scroll-and-repress}.test.tsx
grep -rnE "Object\.keys\(|toMatchSnapshot|toMatchInlineSnapshot" $T; find . -name __snapshots__ -not -path "*/node_modules/*"
grep -rnE "Record<ApiErrorCode|Record<NoticeKind|switch \(n\.kind\)" apps/api/src apps/mobile/src packages/domain/src
# e2e registries
grep -n  "PLANS_011|\.\.\.PLANS" e2e/runner/plans.ts; grep -n "MAIN|match:" e2e/runner/run.ts; grep -n REAL_SIGN_IN e2e/runner/validate.ts
# product copy and role data saying "later"
grep -rniE "(chat|messag)[^\n]{0,80}later|later[^\n]{0,80}(chat|messag)" apps/mobile/src packages/*/src supabase/migrations apps/api/src docs/adr
grep -rniE "later|coming soon|not yet" supabase/migrations apps/mobile/src packages/contracts/src packages/domain/src
# role-literal and other static checks the new code meets
sed -n 1,40p scripts/checks/{no-role-literals,no-timestamptz-param,sql-static}.sh; sed -n 1,60p apps/mobile/test/no-role-keys.test.ts
```

Results in short:
- **New names in tests: 3 hits, all "doesn't exist" examples** (confirmed):
  - `supabase/tests/database/071_staff_notices.sql:147`: `push.staff_notices.v3` refused as an unknown version (P47);
  - `packages/contracts/test/schedules.test.ts:437`: `push.staff_notices.v3` in "the API no longer accepts" (P65);
  - `packages/contracts/test/errors.test.ts:122`: `isSmCode("SM051")` false (P62).
  - No other: no test names `chat`, `SM052`, `SM053`, `chatPostId`, `admin_chat_post_reported`, `chat_report_closed`, `skipped_chat_rule`, `push.guardian_notices.v2`, `push.admin_notices.v2`, `team_chats`, `own_team_chat` or `chat_reports`.
- **Indirect "doesn't exist" pins found beyond the plan's three:** the API now **refuses** `push.staff_notices.v2`/`invite.v2` and guardian/admin v1 (contracts "Consent (changed)"), so every test posting them through the API turns 422: `_util.ts:82-83` (used by all admin and guardian phone helpers), `consent.test.ts:15`, `push-dispatcher.test.ts:20`, `sc005-events.test.ts:36`, `_schedule-util.ts:675, 694`, `schedules-push.test.ts:81-83, 91, 94, 238`, `staff-notices.test.ts:406-418`, `office-staff-remove.test.ts:222` (P93–P100).
- **"Later" near chat/messaging: none** in product copy or role data. Other "later" texts are true and outside 012 (P125).
- **`buildPushMessage`'s new `subject` input** breaks every call in `push-message.test.ts` **and 011's `push-urgent.test.ts`** (P91, P92); the plan names only the first.
- **`AppDeps.chatLive`** breaks `apps/api/test/unit/aasa.test.ts`'s literal deps (not `as never`) at compile time (P87).
- **The e2e runner never selects `chat-012-*`**: `e2e/runner/run.ts:75` `MAIN` and the a11y passes' `/^a11y-/` (P118). `scripts/verify --flows chat-012` would run zero flows.
- No golden or snapshot files exist in the repo.

### Pins and owners ("edit" = the owning task changes the test; "check" = re-run unchanged after the change and confirm it passes)

**Database (DB lane: T004 writes `patches.md`, T048 applies)**

| # | Pin | Where | Edit / check |
|---|---|---|---|
| P1 | header counts | `010_catalog_guards.sql:6` | edit: 46 relations, 28 authz functions |
| P2 | `tables_are('app', …)` | `010:23-31` | edit: + the 8 chat tables |
| P3 | `notice_kind` labels | `010:43-53` | edit: + the 4 chat kinds |
| P4 | `push_status` labels | `010:57-58` | edit: + `skipped_chat_rule` |
| P5 | `permission_key` labels | `010:62-63` | edit: + the 5 chat keys |
| P6 | RLS on all `'36'` tables | `010:82-84` | edit: `'44'` |
| P7 | no DML grant `'0 of 456'`, "38 relations" | `010:86-93` | edit: `'0 of 552'`, 46 |
| P8 | no column grant `'0 of 228'` | `010:94-100` | edit: `'0 of 276'` |
| P9 | service_role `'0 of 38'` | `010:111-117` | edit: `'0 of 46'` |
| P10 | every authz function STABLE SECURITY DEFINER `'0/26'` | `010:166-171` | edit: `'0/28'` |
| P11 | the 26 authz names; `authz holds exactly 26` | `010:251-262` | edit: + `can_read_chat`, `can_post_chat`; 28 |
| P12 | authenticated may execute exactly these app functions (two lists) | `010:276-313` | edit: + the 23 functions of data-model §3.7's `grant … to authenticated` (incl. `app.chat_post`, analyze fix) |
| P13 | authenticated / api_service `'0/26'`; anon, service_role, sm_operator `'0/78'` | `010:314-322` | edit: `'0/28'`, `'0/28'`, `'0/84'` |
| P14 | api_service executes `record_system_event`, `dispatch_claim`, `dispatch_mark` | `010:328-331` | check; sibling: `app.chat_viewer_sweep()` executable by api_service only |
| P15 | `dispatch_claim(int)` api_service only | `010:341-344` | check (drop and create re-grants) |
| P16 | internal helpers granted to no role | `010:345-358` | check; sibling for the 15 internal functions of data-model §3.1/§3.7 `revoke` list |
| P17 | sm_operator `'0 of 190'` | `010:380-389` | edit: `'0 of 230'`, "46 relations (46 x 5)" |
| P18 | ops functions executable by sm_operator except the four | `010:386-392` | check (012 adds no ops function) |
| P19 | audit action check lists | `010:523-541` | check; sibling for `chat_post.edited`, `chat_post.removed`, `chat_report.made`, `chat_report.closed` |
| P20 | `'36'` tables; `'0/36'` ×2; `'0/180'`; "36 tables and 2 views" | `010:620-634` | edit: `'44'`, `'0/44'`, `'0/220'`, 44 |
| P21 | 011's siblings (types, two tables, actions, helpers) | `010:653-670` | check |
| P22 | `tests.matrix_tables()` | `00001_helpers.sql:1984-2006` | edit: + `(39, 'app.chat_room')` … `(46, 'app.chat_viewer')` (data-model §8) |
| P23 | persona rows `'18','5','20'`, `role_position_permission` 1, header "3952 cells = 26 x 38 x 4" | `00001_helpers.sql:2091-2125` | edit: `'23','5','24'`, 2, eight new columns per persona (data-model §8), "4784 cells = 26 x 46 x 4" |
| P24 | `tests.new_outbox()` inner-joins `notice` | `00001_helpers.sql:536-547` | check (chat rows are invisible to it); helpers-012 adds a chat outbox helper for 098 |
| P25 | the seed registers guardians with `push.guardian_notices.v1` | `00001_helpers.sql:637, 2264` | check (chat pushes in `seed_chat` need explicit v2 consents, set by `seed_chat` or 098) |
| P26 | matrix size 3952 | `030_isolation_matrix.sql:4, 12, 85-86` | edit: 4784 |
| P27 | role rows incl. the coach description "… Play counts come later." | `024_role_invariants.sql:84-91` | check (description unchanged, data-model §2.4) |
| P28 | org admin holds "all twelve" | `024:92-94` | edit: + `team_chats.read`, `team_chats.moderate`, `chat_reports.manage`; "all fifteen" |
| P29 | coach holds three | `024:95-96` | edit: + `own_team_chat.participate` |
| P30 | `enum_range(null::app.permission_key)` order | `024:97-99` | edit: + five, in data-model §1 order |
| P31 | `'18/18'` permission rows | `024:100-101` | edit: `'23/23'` |
| P32 | needs_mfa false only for four keys | `024:102` | edit: + `own_team_chat.participate`, `own_team_chat.moderate` |
| P33 | four teams-area permissions, "the other fourteen" | `024:103` | edit: six, "the other seventeen" |
| P34 | 011's grant in-lists | `024:240-246` (not `:244`) | check |
| P35 | `role_position_permission` is one row | `024:244` | edit: + `coach:head:own_team_chat.moderate` |
| P36 | the same single row | `094_position_permissions.sql:52-53` | edit: as P35 |
| P37 | coach role permissions exact | `094:54-55` | edit: + `own_team_chat.participate` |
| P38 | latest coach `role.changed` `positionPermissions` = `{"head":["own_team_practices.manage"],"assistant":[]}` | `044_audit_006.sql:199-200` | edit: head holds both labels (migration 71's entry is now the latest) |
| P39 | policy and function hashes; `define_role_positions` in a rolled-back block | `039_role_as_data.sql:10-24, 59-60, 176` | check |
| P40 | no policy or authz body names a role key; data-model's "policy count + 6" | `037_permission_gate.sql:189-196, 247` | check (no total-count pin exists, as 011 found) |
| P41 | policy md5 of adult, adult_private, child, child_sensitive, guardianship, season_registration, team, team_assignment, audit.entry | `085_roster_isolation.sql:174-180` | check (012 changes no existing policy) |
| P42 | `audit_entry_select` text | `078_league_audit.sql:204-207` | check |
| P43 | 51 notice kinds | `061_admin_consent.sql:16` | edit: 55 and its message |
| P44 | every kind's purpose by prefix | `061:17-21` | check (the 4 kinds fall to admin, guardian, staff, admin) |
| P45 | `dispatch_claim` result type | `061:115-117` | edit: + `chat_post_id uuid` |
| P46 | the six 006 staff kinds are staff_notices | `071_staff_notices.sql:139-140` | check |
| P47 | **new-name hit**: `push.staff_notices.v3` refused as unknown | `071:147` | edit: `push.staff_notices.v4`; v3 and invite.v3 now accepted |
| P48 | `dispatch_claim` result type | `071:197-198` | edit: + `chat_post_id uuid` |
| P49 | outbox ⋈ notice counts | `071:201`, `087_roster_audit_notices.sql:120`, `082_registration_audit_notices.sql:150`, `053_commands_push.sql:83` | check (no chat rows in those worlds) |
| P50 | `notice_wordings('staff_schedule_event_added')` = v2, invite.v2 | `092_schedule_audit_notices.sql:303-304` | edit: the four versions (data-model §3.6) |
| P51 | exactly four kinds have a wording list | `092:305` | check (chat kinds are null) |
| P52 | `dispatch_claim` result type | `092:312-314` | edit: + `chat_post_id uuid` |
| P53 | result type matched with `~ 'urgent boolean\)$'` | `053_commands_push.sql:95`, `072_office_access.sql:364` | edit: `chat_post_id uuid\)$` (the column is appended last) |
| P54 | claim columns by name | `072:87`, `092:319` | check |
| P55 | guardian v1 through `register_push`, `record_consent`, `unregister_push` | `053:12-67`, `055_record_consent.sql:8-25`, `060_consent.sql:23, 88`, `040_audit.sql:66-68` | check (the database accepts any guardian wording) |
| P56 | admin v1 accepted by `record_consent_for` | `061:30-48` | check; sibling: admin v2 accepted |
| P57 | `dispatch_claim` counts | `053:90`, `060:34-98` | check |
| P58 | 011 MFA flags | `032_mfa_gate.sql:337-345` | check; siblings for the five chat keys |
| P59 | callers of the re-created functions | `assert_role_definitions`: 010, 024, 077; `record_consent_for`: 010, 061, 071, 072, 092; `unregister_push`: 010, 040, 053, 060; `dispatch_claim`: 010, 053, 060, 061, 071, 072, 092 | check after T047 |

**Contracts and domain (contracts lane, T044)**

| # | Pin | Where | Edit / check |
|---|---|---|---|
| P60 | `SM_CODES` 50, title "SM001..SM050" | `packages/contracts/test/errors.test.ts:12-14` | edit: 53, SM053 |
| P61 | `API_ERROR_CODES` 50 | `errors.test.ts:39` | edit: 53 |
| P62 | **new-name hit**: `isSmCode("SM050")` true, `isSmCode("SM051")` false | `errors.test.ts:121-122` | edit: `SM053` true, `SM054` false |
| P63 | `SM_CODES.at(-1)` SM050, length 50 | `schedules.test.ts:585-588` | edit: SM053, 53 |
| P64 | staff constants v2 / invite.v2; `SCHEDULE_PUSH_WORDINGS` two | `schedules.test.ts:413-420` | edit: v3 / invite.v3; the four |
| P65 | **new-name hit**: accepts v2, invite.v2, invite_org.v1; refuses v1, invite.v1, v3 | `schedules.test.ts:422-443` (`:437`) | edit: accepts v3, invite.v3, invite_org.v1; refuses v1, invite.v1, v2, invite.v2 |
| P66 | `NOTICE_KINDS.slice(-8)` = the schedule kinds | `schedules.test.ts:447-458` | edit: `slice(-12, -4)` |
| P67 | `PERMISSION_KEYS.slice(-4)` = the schedule keys | `schedules.test.ts:459-466` | edit: `slice(-9, -5)` |
| P68 | `PERMISSION_KEYS` exact 18 | `staff.test.ts:58-80` | edit: + five |
| P69 | `PERMISSION_KEYS` length 18 | `registrations.test.ts:398` | edit: 23 (`slice(10, 12)` check) |
| P70 | `PERMISSION_KEYS` length 18 | `leagues.test.ts:63` | edit: 23 (`:48`, `:57` slices check) |
| P71 | `NOTICE_KINDS` length 51 | `api.test.ts:283` | edit: 55 (`:284-300` slices check) |
| P72 | `NOTICE_KINDS` length 51 | `league-optional.test.ts:98` | edit: 55 (`:99-115` slices check) |
| P73 | `ORG_AUDIT_ACTIONS` length 55 | `api.test.ts:724`, `league-optional.test.ts:150` | check (unchanged) |
| P74 | `PutPushRegistrationRequest` accepts guardian v1 | `api.test.ts:368-381` | edit: v2 accepted, v1 refused |
| P75 | guardian "no" with v1; `ADMIN_PUSH_CONSENT_WORDING_VERSION` v1 | `api.test.ts:383-406` | edit: v2 for both (`:403`'s cross-purpose refusal check) |
| P76 | staff constants v2 / invite.v2; v1, invite.v1 refused | `api.test.ts:408-437` | edit: v3 / invite.v3; refused list + v2, invite.v2 |
| P77 | `PushData` exactly `{v:1, noticeId}` | `push.test.ts:28-38` | check (each union branch stays strict); the chat branch is tested in `chat.test.ts` |
| P78 | `PUSH_BODIES` 12, `STAFF_PUSH_BODIES` keys, `pushBodyFor` loop | `push.test.ts:52-81` | check (unchanged: the chat kinds use `PUSH_BODY`) |
| P79 | `SM046`, `team_has_players`; `orgActivitySentence` loops | `rosters.test.ts:254-272`, `packages/domain/test/{orgActivity,orgActivity007,rosterActivity,scheduleActivity}.test.ts` | check |
| P80 | role literals in `packages/*/src` (`"Coach"`, `"Coaches"`, `"Head coach"`, `"Admin"` outside comment lines) | `scripts/checks/no-role-literals.sh` over `packages/contracts/src/api/chat.ts`, `packages/domain/src/chat.ts` | check (T081); room-info headings live in `apps/mobile/src/features/chat/wording.ts`, not in `@sm/domain` |

**API (API-A: T049, T084; API-B: T050; API-C: T051)**

| # | Pin | Where | Owner |
|---|---|---|---|
| P81 | org admin role permissions exact | `apps/api/test/integration/staff-invite.test.ts:71-84` | API-A T049: + the three admin chat keys |
| P82 | coach role permissions; coach description | `staff-invite.test.ts:96`; `:87-88` | API-A T049: + `own_team_chat.participate`; description check |
| P83 | `OrgDetail.permissions` of an admin | `staff-page.test.ts:280-293` | API-A T049: + three |
| P84 | registrar-and-coach `permissions` exact | `office-staff-access.test.ts:389-394` | API-A T049: + `own_team_chat.participate` |
| P85 | test roles' permissions; `Object.keys` parity; target types | `role-as-data.test.ts`, `rosters-coach.test.ts:315, 327`, `rosters-guardian.test.ts:279, 300`, `league-admin.test.ts:288`, `admins.test.ts:227` | check |
| P86 | `it.each(SM_CODES)`; `SM009` exact details of 010/011 | `apps/api/test/unit/db-errors.test.ts:14-23, 158-181` | API-A T049: check (the new `field:reason` regex never matches 010/011's details) |
| P87 | `createApp({ … })` literal deps (not `as never`) | `apps/api/test/unit/aasa.test.ts:76-91` | API-B T050: add a no-op `chatLive` |
| P88 | the integration harness deps | `apps/api/test/integration/setup.ts:187-198` | API-B T050: `chatLive` (a real `createChatLive` for `chat-live.test.ts`, a no-op default) |
| P89 | consent fixtures (admin v1, invite.v1) in a log check; deps `as never` | `apps/api/test/unit/log-redaction.test.ts:240-262, 306-336` | check (the test asserts logs, not statuses); API-A T084 extends its routes |
| P90 | claims fields; config fields | `apps/api/test/unit/{verify-jwt,config}.test.ts` | API-B T050: check (no whole-object pin) |
| P91 | `buildPushMessage({ to, noticeId, title, kind })` calls; data keys `["noticeId","v"]` | `apps/api/test/unit/push-message.test.ts:5, 20-40, 54-151` | API-C T051: `subject: { kind: "notice", … }` |
| P92 | the same calls (011) | `apps/api/test/unit/push-urgent.test.ts:45-165` | API-C T051: as P91 |
| P93 | `ADMIN_WORDING`, `GUARDIAN_WORDING` = v1, posted through the API by every phone helper (`:400-418`) | `apps/api/test/integration/_util.ts:82-83` | API-C T051: v2 (import the contracts constants); `admin-consent.test.ts:41, 83-84, 94-123` then check |
| P94 | `WORDING` guardian v1 through `POST /v1/consent` | `consent.test.ts:15` | API-C T051: v2 |
| P95 | `WORDING` guardian v1 through `PUT /push-registrations` | `push-dispatcher.test.ts:20` | API-C T051: v2; the `notice_id`-keyed outbox queries `:47-56, 279-367` check |
| P96 | guardian v1 through the API | `sc005-events.test.ts:36` | API-C T051: v2 |
| P97 | `staffConsent` default v2; guardian registration v1 | `_schedule-util.ts:672-675, 689-694` | API-C T051: v3; v2. `consentV1` (`:650-660`, SQL) and `:702` check |
| P98 | coaches on v2 / invite.v2 through the API; guardian v1 | `schedules-push.test.ts:5-7, 81-83, 91, 94, 238` | API-C T051: v3 / invite.v3 through the API, plus one coach on v2 inserted through SQL to prove v2 still covers schedules (R6); guardian v2 |
| P99 | consent posts: v2, invite.v2 → 204; v1, invite.v1, admin v1 → 422; stored rows | `staff-notices.test.ts:395-418` | API-C T051: v3, invite.v3 → 204; v2, invite.v2, v1, invite.v1 → 422; `:50, 93, 127, 278` follow the constants (check); `:447, 502` check |
| P100 | posts `push.staff_notices.v2` | `office-staff-remove.test.ts:222` | API-C T051: v3 (`:241` check) |
| P101 | `invite_org.v1` | `office-staff-invite.test.ts:234-253` | check (unchanged, gate Q4) |
| P102 | outbox ⋈ notice | `admin-consent.test.ts:67` | check |

**Mobile (Mobile-A: T059; Mobile-B: T066)**

| # | Pin | Where | Owner |
|---|---|---|---|
| P103 | tab routes `["kids","teams","activity","account","admin"]` | `apps/mobile/test/screens/admin-tabs.test.tsx:23-29` | Mobile-A T059: + `"chat"` after `"teams"` |
| P104 | the same list twice; "five tabs" | `tabs-teams.test.tsx:5, 47, 58-68` | Mobile-A T059: + `"chat"`; Chat hidden for a coach with no room (`showTab` false from the fake's 404) |
| P105 | Teams tab listeners and test id | `scroll-and-repress.test.tsx:210-220` | Mobile-A T059: check |
| P106 | onboarding consent posts `push.guardian_notices.v1` | `notifications-prompt.test.tsx:45, 65` | Mobile-B T066: v2 and the v2 text |
| P107 | admin consent posts `push.admin_notices.v1` | `admin-notifications-prompt.test.tsx:48` | Mobile-B T066: v2 and the v2 text |
| P108 | staff prompt v2 / invite.v2 and texts | `teams-notifications-prompt.test.tsx:5-8, 61, 65, 76, 91, 188, 192, 202, 216` | Mobile-B T066: v3 / invite.v3, contracts "Wording" texts; `:122` (stored v2 → not asked) check |
| P109 | re-ask constants, texts, hint | `teams-reask.test.tsx:3-8, 35-49, 99, 165, 217, 221, 231` | Mobile-B T066: v3, invite.v3, the v3 texts and staff hint; the "v2 is not asked" cases check |
| P110 | invite acceptance records invite.v2 | `admin-accept-invite.test.tsx:259, 272` | Mobile-B T066: invite.v3 (`:288` check) |
| P111 | team-role invite records invite.v2 | `office-invite-accept.test.tsx:201` | Mobile-B T066: invite.v3 (`:8, 176, 189, 208` check) |
| P112 | `NOTICE_KINDS.slice(indexOf…)` admin kinds | `admin-notices.test.tsx:22-24` | check (chat kinds are appended after) |
| P113 | no role keys in the app | `apps/mobile/test/no-role-keys.test.ts` | check (T081; `"Coaches"` headings are not keys) |
| P114 | opt-out calls, purposes, switch fixture text | `account.test.tsx:61-95, 135`, `push/relogin.test.tsx:100-123`, `ui/choice.test.tsx:73-85` | check |
| P115 | guardian schedule keys under `child(id)` | `apps/mobile/test/unit/schedule-keys.test.ts` | check |
| P116 | screens that will GET chat routes (`TabsLayout` → `/v1/chat/badge`; admin `TeamPage` → `/v1/chat/rooms/{teamId}`) | `team-page*.test.tsx`, `admin-tabs`, `tabs-teams`, `scroll-and-repress`, `staff-member.test.tsx:250` (`/\/people\//` doesn't match `/people` at the path's end) | check: the fake answers 404 by default, so nothing renders until a test seeds chat state (T022) |

**E2E, scripts and docs**

| # | Pin | Where | Owner |
|---|---|---|---|
| P117 | plan imports and spread | `e2e/runner/plans.ts:20, 141-151` | E2E T033: `PLANS_012` |
| P118 | `MAIN = /^(us\d|edge|nav|admin-|coach-)/`; dark and xxxl passes `/^a11y-/` | `e2e/runner/run.ts:75, 103, 110` | E2E T033: add `chat-012-` to `MAIN`; let the two a11y passes match `chat-012-a11y` too (`/^a11y-|^chat-012-a11y/`); else `--flows chat-012` runs zero flows (`run.ts:766-800`) |
| P119 | `REAL_SIGN_IN` | `e2e/runner/validate.ts:17-34` | check (the eight flows use the session link) |
| P120 | the shared id list | `e2e/flows/TESTIDS.md` | T021 adds `## 012 Team chat test ids` |
| P121 | "Teams doesn't ask again" after the invite ask; Teams ask answered when shown | `e2e/flows/coach-notices-01.yaml:89-97`, `e2e/flows/_lib/open-teams.yaml` | check (invite.v3 is in `SCHEDULE_PUSH_WORDINGS`) |
| P122 | push payload fixtures live in `e2e/payloads/` (`notice.apns`) | `e2e/payloads/` | E2E T033: the chat payload is `e2e/payloads/push-chat.apns` |
| P123 | `${…}::timestamptz` parameters | `scripts/checks/no-timestamptz-param.sh` over `apps/api/src` | check (T081; chat cursors are `${digits}::text::bigint`) |
| P124 | RLS per table, no DML grant, definer `search_path` | `scripts/checks/sql-static.sh` over migrations 70–72 | check (T081) |
| P125 | "later" in role data and copy: coach "Play counts come later." (`20261206000068_68_schedule_schema.sql:399`), registrar "Registrations and eligibility documents come later" and treasurer "Payments and reports come later" (`20261203000051_51_office_roles.sql:5, 8`; financial reports), ADR 0008:15 "messaging tiers come with the messaging feature" (context) | role data, ADR | check: none promises chat; no change |

That is 125 pins: 79 need edits (P1–P13, P17, P20, P22, P23, P26, P28–P33, P35–P38, P43, P45, P47, P48, P50, P52, P53, P60–P72, P74–P76, P81–P84, P87, P88, P91–P100, P103, P104, P106–P111, P117, P118, P120, P122) and 46 are check-only; seven of those (P14, P16, P19, P24, P25, P56, P58) also get a sibling assertion or helper.

---

## Phase 1: Setup

- [x] T001 Lane DB (plan Risk R1; feature skill stage 3 step 2). On a fresh `pnpm exec supabase db reset` at migration 69 (stack started with the `-x …` set from `CLAUDE.md`):
  - dump `pg_get_functiondef` into the session scratchpad (never into the repo, never copied from migration files) for the re-created functions `app.assert_role_definitions`, `app.dispatch_claim`, `app.dispatch_mark`, `app.notice_wordings`, `app.record_consent_for`, `app.unregister_push`; the templates `app.write_schedule_audit` (for `write_chat_audit`) and `app.notify`/`app.notify_admin` (for `notify_chat`); and `app.notice_purpose`, `authz.my_team_ids_with` (proof they stay unchanged);
  - dump `pg_get_constraintdef` of `audit.entry`'s `entry_action_check` and the policy texts of `notice`, `push_outbox`, `team`, `team_assignment`, `season_registration`, `adult`, `audit.entry` (unchanged after 72: P41, P42);
  - **baseline for the new pgTAP world** (`tests.seed_chat`): time `pnpm exec supabase test db` once on this fresh reset, nothing else running tests, with `uptime` at start and end; record it as the first row of a new `## Measurements` section at the end of `specs/012-team-chat/plan.md`. Under high load, record it as not comparable; don't re-run to chase a time.
- [x] T002 Lane API-B: `pnpm --filter @sm/api add ws@^8.23` and `pnpm --filter @sm/api add -D @types/ws` (research F7: the hoisted `ws` is 7.5.14 with no `WebSocketServer`); confirm `node -e "require('ws').WebSocketServer"` resolves from `apps/api` (`apps/api/package.json`, `pnpm-lock.yaml`).

## Phase 2: Tests first (stage 4, testers in write mode, by layer)

Each layer is one tester; layers run in parallel, except that the mobile component tests and the e2e flows wait for T021 (`testids.done`).

### 2a. Contracts and domain (tester: packages)

- [x] T003 [P] 🧪 Lane tester (packages): new files only:
  - `packages/contracts/test/chat.test.ts`: `ChatPost` refuses an extra key (`removedBy`, `earlierText`, `reporters`); `normalizeChatText` on the eight shared cases (leading and trailing blank lines, whitespace-only lines, inner blank lines kept, 1,000 and 1,001 characters with emoji counted by `chatLength`, all-blank → null; the same table as pgTAP 095); `SendChatPostRequest` `required`/`too_long`; `ChatPostsQuery` one-of; `ChatLiveClientMessage`/`ChatLiveServerMessage` strict per branch; `PushData` union (each branch strict, `{v:1,noticeId,chatPostId}` refused); `CHAT_PUSH_WORDINGS` equal to a literal copy of `app.chat_push_wordings`; `pushBodyFor` of the four chat kinds is `PUSH_BODY`; `SM051`–`SM053` → 409 codes; `NoticeTarget` `chat_report`; the consent constants and `RecordConsentRequest`/`PutPushRegistrationRequest` per contracts "Changed schemas";
  - `packages/domain/test/chat.test.ts`: `chatListTime` (today, yesterday, 2–6 days, 7 days, previous year); `daySeparator`; `groupPosts` at 4:59 and 5:00 and with a separator between; `chatTagLabel` (family → "Parent"); `initials`; `typingLine` for 1, 2, 3; `textSegments` (mention at the start, two mentions, a link, `inRoom: false` as plain text); `postA11yLabel` (edited, removed); `reactionA11yLabel` ("Thumbs up, 3, including you"); `chatNoticeSentence` for the four kinds;
  - the temporary `packages/{contracts,domain}/vitest.config.ts` and `tsconfig.json` `exclude` entries, each marked `TEMPORARY (stage 4 → 6)`.

### 2b. pgTAP (tester: database), into `supabase/tests/pending-012/`

- [x] T004 [P] 🧪 Lane tester (database): `supabase/tests/pending-012/helpers-012.sql` and `supabase/tests/pending-012/patches.md`:
  - helpers (to paste into `00001_helpers.sql`): the eight `matrix_tables()` rows and matrix expectations of data-model §8 (P22, P23); `tests.seed_chat()` exactly as data-model §8 "The 012 world", built only through the public commands on top of `seed_all_011()`, with explicit chat-naming consents where 098 needs them (P25); `seed_chat_or_diag()`, `seed_all_012()`, `tests.chat_post(team, n)`, `tests.chat_send(persona, team, body, quote, mentions)`, `tests.set_viewer(persona, team)`, and a chat outbox helper beside `tests.new_outbox()` (which joins `notice`: P24);
  - `patches.md`: the exact edit for every DB pin P1–P59 marked "edit", by file and line, a one-line note for each "check", and the new assertions data-model §8 lists for `010`, `024`, `032`, `037`, `039`, `044`, `053`, `055`, `060`, `061`, `071`, `092` (siblings P14, P16, P19, P56, P58; `unregister_push` records `push.guardian_notices.v2`; a coach on v3 gets schedule pushes, Risk R8).
- [x] T005 [P] [US2] 🧪 Lane tester (database): `supabase/tests/pending-012/095_chat_invariants.sql` (data-model §8 row 095: CHECKs, `chat_post_guard`, history append-only, the cascade from a deleted team incl. `notice.chat_report_id` set null, `chat_normalize_text` on the eight shared cases; the FR-025 catalog assertion of data-model §8 row 095: `chat_room` keyed only by `team_id` → `app.team`, no chat column references `app.child`, every person column references `app.adult`).
- [x] T006 [P] [US1] 🧪 Lane tester (database): `supabase/tests/pending-012/096_chat_isolation.sql` (SC-003, FR-005): `seed_chat` personas × the 8 tables × 4 ops with non-zero expected counts, × every read of §3.5 and every command of §3.4; data-model §8 "Named checks in `096`"; three orgs (Chargers and Mustangs in leagues, standalone Wimberley).
- [x] T007 [P] [US2] 🧪 Lane tester (database): `supabase/tests/pending-012/097_commands_chat.sql` (each command's checks in §3.4's order; send replay and `postId:taken`; edit at 14:59 and 15:01 with `created_at` set as owner inside the test's transaction with `set local session_replication_role = replica` (skips `chat_post_guard` and the audit trigger for that transaction only; quickstart step 8); conflict; remove own / head coach / admin / assistant `SM001` / guardian `SM001` / already removed no-op; reactions set semantics and `rev`; archived season and team (remove in an archived room → `SM026`/`SM030` for the sender, the head coach and an admin alike, never `SM001`); mentions validation; report once `SM053`, own post, removed post; `own_team_chat.moderate` by head position through `my_team_ids_with`).
- [x] T008 [P] [US1] 🧪 Lane tester (database): `supabase/tests/pending-012/098_chat_audit_notices_push.sql` (data-model §8 row 098 in full: audit per edit/removal/report/close with no text; report notices to `chat_reports.manage` holders except the reporter; closed kind by place; `notice_purpose` of the four kinds; outbox rows per recipient registration; `dispatch_claim` chat paths → `skipped_chat_rule` / `skipped_no_consent` / sent per place and version; parent-and-coach judged as `staff_notices`; 011's staff schedule kinds still send under v2 and now v3; **analyze fixes**: no `app.notice` row from send, edit, remove or react (FR-019); a post sent by an admin who holds `chat_reports.manage` and then reported → that admin gets no notice, `chat_report_detail` zero rows, `close_chat_report` `SM023`; Principle VII per purpose (guardian, staff, admin): a queued chat row, then the opt-out (`unregister_push(…, true)`; `record_consent_for(…, false, <chat wording>)`), then the claim → `skipped_no_consent`; a row for a post removed before the claim → `skipped_chat_rule`).
- [x] T009 [P] [US1] 🧪 Lane tester (database): `supabase/tests/pending-012/099_chat_reads.sql` (data-model §8 row 099: unread from joining (gate Q6) incl. moved away and back, a later guardian, a later coach, an admin from the first post; result types of columns P pinned with no `removed_by` and no history; paging before/after/around/unread with `more_*`; `chat_changes` by `rev`; `my_chat_rooms` order, cap 100, `mention`, muted out of the badge, `show_tab` for an admin with no rooms; `chat_report_detail` zero rows for a coach and a guardian; `my_chat_consent_asks` per place and version; **analyze fixes**: `chat_unread_floor(team, read, null)` = the room's max seq; the badge counts an unread mention in a muted room and never an archived room; `app.chat_post` one row for a member, zero for an outsider; `chat_post_room` returns the team for an admin without a fresh check).
- [x] T010 [P] [US5] 🧪 Lane tester (database): `supabase/tests/pending-012/100_chat_membership.sql` (LG1 per data-model §8 row 100, and Risk R2: per persona, `can_read_chat(team)` ⇔ the team is in `my_chat_rooms` ⇔ the adult is in `chat_people(team)`, on `seed_chat` and after each change; Risk R14's `joined_at` cases).

### 2c. API (tester: API), integration files excluded until their routes land

- [x] T011 🧪 Lane tester (API): scaffolding `apps/api/test/integration/_chat-util.ts`: `chatWorld(w, tag)` on 011's `scheduleWorld` (Navy head luis, assistant kendra, Gold head ray, admins hal and marcus, guardians tanya and rob on Navy, an admin who is head coach elsewhere), `isolationWorld()` copied from 011's (two orgs in one league through `setOrgLeague`, standalone Wimberley); helpers `send`, `posts`, `changes`, `header`, `rooms`, `badge`, `people`, `edit`, `remove`, `react`, `report`, `closeReport`, `consentAsks`; `oldConsent(w, actor, purpose, version)` inserting a consent row **through SQL** (the API refuses old versions); `outboxForPost(postId)`; `setPostCreatedAt` (as the owner in one transaction with `set local session_replication_role = replica`, quickstart step 8); `expectHidden(res, control)` pairing every 404 with a positive control in the same `it`. Adds the stage-4 entries to `apps/api/vitest.config.ts` and `apps/api/tsconfig.json` `exclude` (table above).
- [x] T012 [P] [US1] 🧪 Lane tester (API): `apps/api/test/integration/chat-rooms.test.ts` (quickstart steps 3–4): badge `showTab`/`unread`/`99+` cap; rooms `active`/`archived` order and `lastPost`; header (`access`, `me`, `firstUnread`, `familyCount`); posts `anchor=unread|latest`, `before`/`after`/`around` with cursors, every post parsing with the strict `ChatPost`; send 201 then replay 200 with one post; text normalized; `read` then badge 0; `mute` hides from the badge but not the row, except a post mentioning the muted member, which still counts (US1-10); people groups and order; 422 `fields` for `text:required`, `text:too_long`, `cursor`.
- [x] T013 [P] [US2] 🧪 Lane tester (API): `apps/api/test/integration/chat-posts.test.ts`: quote (current text, removed → `Message removed`, other room → 422 `quotePostId`, removed → 409 `chat_post_removed`); reactions PUT/DELETE set semantics, `mine`, reactors by emoji; edit within 15 min → `version` 2 `edited`; after → 409 `chat_edit_window_closed`; stale version → 409 `edit_conflict` with `conflict.changedBy: null`; another's post → 404; remove own, head coach any, admin any, assistant and guardian 404 (US2-6); removed → `text: null`, `reactions: []`, quotes show removed; one audit entry per edit and removal with no text (SC-005).
- [x] T014 [P] [US5] 🧪 Lane tester (API): `apps/api/test/integration/chat-membership.test.ts` (US5-1–US5-7, quickstart step 10): child put on a team → room on next load with history and 0 unread for older posts; taken off, moved, withdrawn, guardian removed, coach unassigned, staff role removed → 404 on header, posts, changes, people, and push rows `skipped_chat_rule`; earlier posts keep name and tag; archived season and team → 409 on send/edit/remove/react, reads 200, listed under `archived`; rename shows; delete team → room gone.
- [x] T015 [P] [US4] 🧪 Lane tester (API): `apps/api/test/integration/chat-isolation.test.ts` (SC-003, FR-005, US4-5): every persona outside a room (other teams' families and coaches, other orgs' admins, registrar, treasurer, league admin, ended staff) → 0 posts, reactions, people, reports through every endpoint; an admin passing another org's report id under their own org → 410 `gone`, the same as a missing id (contracts: every zero-row report answers 410); admin without a fresh check → 403 `mfa_required`; every 200 body parses with the strict schemas. Every negative uses `expectHidden`.
- [x] T016 [P] [US1] 🧪 Lane tester (API): `apps/api/test/integration/chat-push.test.ts` (SC-001, SC-004, FR-016, FR-021, US3-2): one push per other member and per admin who has posted, none to the sender, none to a muted member unless mentioned, one (not two) to a mentioned member, none to a viewer with a live `chat_viewer` row, none after leaving (`skipped_chat_rule` at claim); message `data` exactly `{ v: 1, chatPostId }`, `body` `PUSH_BODY`, no `interruptionLevel`; an edit pushes only newly mentioned adults; reactions push nothing.
- [x] T017 [P] [US6] 🧪 Lane tester (API): `apps/api/test/integration/chat-reports.test.ts` (US6-1–US6-7, FR-030, quickstart step 9): report 201, replay 200, second report 409 `chat_already_reported`, own post 422 `postId: own`, removed 409; one `admin_chat_post_reported` notice per `chat_reports.manage` holder except the reporter **and the post's sender** (an admin's post reported: that admin gets no notice, `GET` the report → 410, close → 410), target `chat_report` only for holders; detail with `earlierTexts`, `removedText`, reporter and note; coach and guardian 404; remove with `reportId`; close → `version`, `closed`, the reporter's notice kind by place; stale close → 409; deleted team → 410; archived room accepts reports.
- [x] T018 [P] [US1] 🧪 Lane tester (API): `apps/api/test/integration/chat-consent.test.ts` (FR-017, quickstart step 6): `consent-asks` per place (guardian, staff, admin who posted) in order; a guardian on v1 → chat rows `skipped_no_consent`, after v2 → sent; a "no" under the chat wording removes the ask and stops the purpose; coach v2 → no chat push but schedule pushes still sent; v3 and invite.v3 → both; admin who posted on v1 → skipped, v2 → sent; report notices sent under any admin version (gate Q5); opt-out records `push.guardian_notices.v2`.
- [x] T019 [P] [US1] 🧪 Lane tester (API): `apps/api/test/integration/chat-live.test.ts` (SC-002, ADR 0018, quickstart step 7): a real server with `serve` on port 0 and a short `revalidateMs`; bad token → 401, no upgrade; `ready`, `watch` → `watching`/`denied`; another adult's post → `changed` with no text; coalescing; typing relayed to others only, at most 5 per 10 s; removed member → `denied` within the re-check; token expiry → 4001; oversized or unknown message → 4008; presence suppresses the watcher's push and `unwatch` restores it; no ids of people, team ids or payloads in logs.
- [x] T020 [P] 🧪 Lane tester (API): unit tests in **new** files: `apps/api/test/unit/chat-cursor.test.ts` (round trip, digits only, never through a JS number, bad cursor → 422 `invalid_cursor`), `apps/api/test/unit/chat-live-protocol.test.ts` (`createChatLive` with a fake `sql` and fake `WSContext`: message validation, 4008, coalescing timer, typing throttle, `onNotify` parsing incl. `resync`), `apps/api/test/unit/chat-errors.test.ts` (`SM051`–`SM053` messages; the `SM009` `field:reason` regex for the twelve 012 details → 422 `fields`; 010/011 details keep their mapping, P86), `apps/api/test/unit/push-chat.test.ts` (`buildPushMessage` with `subject.kind === "chat"` → `data: { v: 1, chatPostId }`, `PUSH_BODY`, no `interruptionLevel`); add the four to the exclusions.

- [x] T092 [P] 🧪 Lane tester (API): new `apps/api/test/unit/chat-log-redaction.test.ts` (Principle II, FR-028; moved from T084 into tests-first, in a new file because `log-redaction.test.ts` runs unexcluded at stage 4): the chat routes and the live socket with a post text, a note and a mention name as markers; none appears in any log line, and each route logs its pattern. Add it to the stage-4 exclusions.

### 2d. Mobile (tester: mobile). T021 first

- [x] T021 🧪 Lane tester (mobile): **shared test-id list, before any other mobile or e2e test task**: a new `## 012 Team chat test ids` section in `e2e/flows/TESTIDS.md`, in 011's style, naming every id the component tests and the eight flows select (tab `tab-chat` and badge; list heading, `chat-room-row-<teamId>`, muted and `@` marks, `Archived` section, empty; room header title, banner, read-only bar, `New messages` divider, `chat-post-<postId>`, quote, reaction chips `chat-reaction-<postId>-<emoji>`, composer field, Send, counter, reply and edit bars; menu actions; remove and report sheets; room info sections and Mute; @ picker rows; typing line; admin Team chat row; report page buttons; resolver; consent prompts). Suffix patterns for rows (Maestro `id` is a full-match regex). Create `testids.done` as the last step. **Single owner**: the mobile tester writes the section in T021 and owns `e2e/flows/TESTIDS.md` through stage 4; from `testids.done` the E2E lane is its only editor (lanes table), and other lanes send it id changes instead of editing.
- [x] T022 🧪 Lane tester (mobile): `apps/mobile/test/fake-api/chat.ts` (contract-typed routes for every endpoint of contracts "Endpoints"; **by default no chat state, so every new GET answers 404 and existing screens render as today**, P116) and `apps/mobile/test/fake-socket.ts` (a controllable `WebSocket` stand-in installed on `global`: open, server messages, close codes, sent-message log). Add the stage-4 exclusion entries in `apps/mobile/jest.config.js` and `apps/mobile/tsconfig.json` for both and for every new test file of T023–T032.
- [x] T023 [P] [US1] 🧪 Lane tester (mobile): `apps/mobile/test/screens/tabs-chat.test.tsx` (the Chat tab between Teams and Activity, hidden when `showTab` false, badge `undefined`/`"3"`/`"99+"`, a11y "Chat, 3 unread", refetch on focus) and `chat-list.test.tsx` (heading focus, rows with team, season, `<sender>: <preview>` or `Message removed`, time labels, unread count, muted mark and grey count, `@`, `Archived` section, the admin empty sentence, `needsCheck` row).
- [x] T024 [P] [US1] 🧪 Lane tester (mobile): `apps/mobile/test/screens/chat-room.test.tsx` (posts oldest at top, day separators, grouping, tags incl. "Parent", links tappable, `New messages` divider and focus on the first unread, empty sentence, read mark sent, `changed` from the fake socket fetches `changes`, fallback refetch every 5 s when not watching, lost access sentence) and `chat-composer.test.tsx` (counter from 900 "87 left", Send disabled empty/over 1,000, `Sending…`, `Not sent. Tap to retry.` with the same `postId`, draft kept across leaving the room).
- [x] T025 [P] [US1] 🧪 Lane tester (mobile): `apps/mobile/test/screens/chat-info.test.tsx` (heading focus, Coaches by name and tag, Admins, "Families: 9", Mute switch and hint), `chat-consent-gate.test.tsx` (asks in server order guardian → staff → admin, each prompt's version, skipped when push isn't available, refetch after), `chat-push-open.test.tsx` (resolver `replace` to the room at the post; 404 → `dismissTo("/(tabs)/chat")` and the sentence; an admin without a fresh check: `/room` answers `{teamId}`, the resolver replaces to the room, whose header 403 shows `ChatMfaNeeded`).
- [x] T026 [P] [US2] 🧪 Lane tester (mobile): `apps/mobile/test/screens/chat-menu.test.tsx` (six reactions, Reply, Edit only within `editableUntil`, Copy, Remove/Report per `can`; `accessibilityActions`; swipe to reply), `chat-reactions.test.tsx` (chips, highlighted when mine, toggle, long-press → who reacted, a11y labels), `chat-remove.test.tsx` (sheet wording for own vs moderator, focus on `Message removed`, announcement; edit refused and conflict sentences).
- [x] T027 [P] [US6] 🧪 Lane tester (mobile): `apps/mobile/test/screens/chat-report.test.tsx` (sheet question with the org, note ≤ 500, `Reported.`, the already-reported sentence), `chat-report-page.test.tsx` (heading focus, post, Earlier text, Removed text, reporter and note, Remove message with `reportId`, Open in chat, Close report → `Report closed.`, read-only after, not-available sentence), `chat-notice-text.test.ts` (the four kinds through `noticeSentence`).
- [x] T028 [P] [US3] 🧪 Lane tester (mobile): `apps/mobile/test/screens/chat-mentions.test.tsx` (`@` opens the picker: coaches, admins who posted, guardians, filtered as typed; inserts `@Name`; `mentionAdultIds` sent; highlighted mentions; left-room mention as plain text) and `chat-typing.test.tsx` (typing sent at most every 2 s; one, two, three names; expires after 5 s; polite announcement once per sentence change; unknown adult ids ignored).
- [x] T029 [P] [US4] 🧪 Lane tester (mobile): `apps/mobile/test/screens/team-page-chat.test.tsx` (Team chat row with `Last message …`/`No messages yet`, hidden on 404, opens the admin room, focus back on the row) and `chat-mfa.test.tsx` (403 `mfa_required` → `Confirm it's you in the Admin tab to open this chat.` + Go to Admin; refetch on focus; also reached from the push resolver, T025); admin banner and focus.
- [x] T030 [P] [US5] 🧪 Lane tester (mobile): `apps/mobile/test/screens/chat-lifecycle.test.tsx` (read-only bar texts for season and team, no composer, menu without Remove/Edit/react; 409 archived on send turns read-only in place; header 404 or socket `denied` → lost access per stack).
- [x] T031 [P] [US1] 🧪 Lane tester (mobile): Mobile-B's new files: `apps/mobile/test/push/chat-push-target.test.ts` (`pushTargetFromResponse` for `{v:1,noticeId}` and `{v:1,chatPostId}`, anything else null; chat → `router.push` to `/(tabs)/chat/open/[postId]`; foreground chat push invalidates `["chat"]` and `["notices"]`), `apps/mobile/test/auth/session-drafts.test.ts` (sign-out calls `clearDrafts`), `apps/mobile/test/screens/chat-consent-wording.test.tsx` (`GUARDIAN_NOTICES_PROMPT` in `src/push/consentWording.ts` pinned verbatim from contracts "Wording" with version `push.guardian_notices.v2`, and both the onboarding ask and `GuardianChatPrompt` render that constant; onboarding guardian v2 text and version, admin prompt v2, staff Teams prompt v3, invite prompt invite.v3, all verbatim from contracts "Wording"), `apps/mobile/test/screens/account-chat-hints.test.tsx` (guardian, staff and admin Account hints with the chat clause; switches record v2/v3/v2).
- [x] T032 🧪 Lane tester (mobile): `apps/mobile/test/screens/chat-stack.test.tsx` (`stack-sim.ts`): plan "Navigation-stack tests" 1–12, each with its focus target and announcement.

### 2e. E2E (tester: e2e), after `testids.done`; ids from T021 and the component tests verbatim

- [x] T033 🧪 Lane tester (e2e): scaffolding: new `e2e/runner/plans-012.ts` (seeds and harness checks for the eight flows; harness helpers in `e2e/runner/harness.ts` for posting, mentioning, muting, reporting and archiving through the public API); import and spread `PLANS_012` in `e2e/runner/plans.ts` (P117); `e2e/runner/run.ts` `MAIN` gains `chat-012-` and the dark and xxxl passes match `chat-012-a11y` (P118); `e2e/payloads/push-chat.apns` (`{ v: 1, chatPostId }`, P122); new `e2e/runner/temporary-012.ts` and its read in `e2e/runner/validate.ts`, marked `TEMPORARY (stage 4 → 6)`. None of the flows joins `REAL_SIGN_IN` (P119).
- [x] T034 [P] [US1] 🧪 Lane tester (e2e): `e2e/flows/chat-012-us1-post-and-reply.yaml` (plan "Phone flows" 1, SC-002) and `e2e/flows/chat-012-nav-01-push-opens-room.yaml` (flow 7).
- [x] T035 [P] [US2] 🧪 Lane tester (e2e): `e2e/flows/chat-012-us2-react-edit-remove.yaml` (flow 2).
- [x] T036 [P] [US3] 🧪 Lane tester (e2e): `e2e/flows/chat-012-us3-mention-muted.yaml` (flow 3; the push checked through the fake sender's log).
- [x] T037 [P] [US4] 🧪 Lane tester (e2e): `e2e/flows/chat-012-us4-admin-room.yaml` (flow 4).
- [x] T038 [P] [US5] 🧪 Lane tester (e2e): `e2e/flows/chat-012-us5-archived-readonly.yaml` (flow 5).
- [x] T039 [P] [US6] 🧪 Lane tester (e2e): `e2e/flows/chat-012-us6-report.yaml` (flow 6).
- [x] T040 [P] [US1] 🧪 Lane tester (e2e): `e2e/flows/chat-012-a11y.yaml` (flow 8: room, composer near 1,000 characters, menu and room info at the largest text on the iPhone SE, and dark mode).

  Each flow: front matter with `Covers:` tags, `# RUNNER:` markers matching `plans-012.ts` checks one for one; `pnpm --filter @sm/e2e e2e:validate` and `test:unit` pass with the allowlist.

## Phase 3: Foundational (blocks every story)

### Contracts and domain (one commit, lands first; verbatim from contracts/api.md)

- [x] T041 [P] Lane Contracts: new `packages/contracts/src/api/chat.ts`, verbatim from contracts/api.md "New file `packages/contracts/src/api/chat.ts`", exported from `packages/contracts/src/api/index.ts`.
- [x] T042 Lane Contracts: the "Changed schemas" rows, verbatim:
  - `packages/contracts/src/api/staff.ts`: `PERMISSION_KEYS` + the five keys in data-model §1 order;
  - `packages/contracts/src/api/notices.ts`: `NOTICE_KINDS` + the four kinds; `NoticeTarget` + `chat_report`;
  - `packages/contracts/src/push.ts`: `PushData` = union of `NoticePushData` and `ChatPushData`; `PushMessage.data: PushData`; `PUSH_BODIES`/`STAFF_PUSH_BODIES` unchanged;
  - `packages/contracts/src/api/push-registrations.ts`: the five constants, `SCHEDULE_PUSH_WORDINGS` (four), new `CHAT_PUSH_WORDINGS`, `RecordConsentRequest` and `PutPushRegistrationRequest` following them;
  - `packages/contracts/src/errors.ts`: `SM051`–`SM053` in `SM_CODES`/`SM_MAPPING`, the three codes in `API_ERROR_CODES`/`HTTP_STATUS_BY_ERROR_CODE` (409).
- [x] T043 [P] Lane Domain: new `packages/domain/src/chat.ts` (pure, no `Intl`: every function of contracts "Wording" first list), exported from `packages/domain/src/index.ts`. Role words come only from the data passed in (P80).
- [x] T044 Lane Contracts + domain: update pins P60–P76 in `packages/contracts/test/{errors,schedules,staff,registrations,leagues,api,league-optional}.test.ts` (P77–P80 check); make T003 pass; delete the temporary `packages/{contracts,domain}/vitest.config.ts` and their `tsconfig.json` exclusions; run `scripts/verify --quick` (red only in app lanes' files that T049–T053 fix). One commit with T041–T043. Create `contracts.done` as the last step.

### Database (DB lane, sequential 70 → 71 → 72, then the tests)

- [x] T045 Lane DB: `supabase/migrations/20261207000070_70_enums_012.sql` (data-model §1), sorting after `20261206000069`; label order equal to T042's lists.
- [x] T046 Lane DB: `supabase/migrations/20261207000071_71_chat_schema.sql` (data-model §2): types and sequences; five `app.permission` rows; `assert_role_definitions` re-created from T001's dump with the five rules (§2.3); the 8 tables with every CHECK, FK, index and trigger; `push_outbox` and `notice` changes; policies and grants (§2.6); `entry_action_check` re-created as M69's list + four; last, the three role calls of §2.4 in one transaction (the only role keys outside earlier migrations).
- [x] T047 Lane DB: `supabase/migrations/20261207000072_72_chat_commands.sql` (data-model §3): the membership core (§3.1); `authz.can_read_chat`/`can_post_chat` (stable security definer, `set search_path = ''`, granted to `authenticated, api_service`); `chat_room_access`; the commands (§3.4) and reads (§3.5); `dispatch_claim` dropped and created with `chat_post_id` **appended last** (P53) and re-granted to `api_service` only in the same migration (Risk R1); `dispatch_mark`, `notice_wordings`, `record_consent_for`, `unregister_push` re-created from T001 with each changed line marked `-- 012`; grants of §3.7; `scripts/checks/sql-static.sh` on 70–72 (P124).
- [x] T048 Lane DB: move T005–T010's files into `supabase/tests/database/`, paste `helpers-012.sql` into `supabase/tests/database/00001_helpers.sql`, apply `patches.md`, then delete `supabase/tests/pending-012/`. Make every DB pin P1–P59 pass (edits as listed; check-only pins re-run unchanged). Run `scripts/verify --quick` with the stack up (pgTAP right after the reset, no API tests running). Create `db.done` as the last step.

### First task of each app lane: bring existing code and tests in line with the contracts commit

- [x] T049 Lane API-A: in `apps/api/src/db/errors.ts`, the three `ERROR_MESSAGES` (contracts "Errors") and the `SM009` `^(postId|text|quotePostId|mentions|reportId|note|through|around):([a-z_]+)$` → 422 `fields` mapping, placed so 010/011's exact details still win (P86); `apps/api/src/db/queries/notices.ts` compiles with the new `NoticeTarget` union; remove the `chat-errors` exclusion. Once `db.done` exists, update the role pins P81–P84 in `apps/api/test/integration/{staff-invite,staff-page,office-staff-access}.test.ts` (P85 check).
- [x] T050 Lane API-B: `apps/api/src/deps.ts` `AppDeps.chatLive: ChatLive`; `apps/api/src/config.ts` `databaseListenUrl` from `DATABASE_LISTEN_URL` (defaults to `DATABASE_URL`); `apps/api/src/auth/verify-jwt.ts` `VerifiedClaims.exp`; `apps/api/src/live/chat-live.ts` exporting the contracts "Live socket" **Interface** (a first `createChatLive` that opens, answers `ready` and closes cleanly; full behaviour in T056); `apps/api/src/routes/chat-live.ts` exporting `chatLiveRoutes(deps)`; pins P87 (`apps/api/test/unit/aasa.test.ts` deps), P88 (`apps/api/test/integration/setup.ts` deps: a no-op default, a real one on request), P90 check. Create `api-b-route.done` as the last step.
- [x] T051 Lane API-C: `apps/api/src/push/build-message.ts` takes `subject` (plan "Shared interfaces"); `apps/api/src/push/dispatcher.ts` builds the notice subject as before (chat rows in T058); update P91 (`apps/api/test/unit/push-message.test.ts`), P92 (`apps/api/test/unit/push-urgent.test.ts`) to the `subject` input with byte-identical notice messages; update the consent pins P93–P100 in `apps/api/test/integration/{_util.ts (:82-83),consent,push-dispatcher,sc005-events,_schedule-util.ts (:672-694),schedules-push,staff-notices,office-staff-remove}.test.ts` (P101, P102 check). Integration runs after `db.done`.
- [x] T052 Lane Mobile-A: `apps/mobile/src/features/chat/drafts.ts` (plan "Shared interfaces", a module `Map` keyed `adultId:teamId`); the `apps/mobile/src/api/keys.ts` additions verbatim; register `fake-api/chat.ts` in `apps/mobile/test/fake-api/index.ts` and remove its and `fake-socket.ts`'s exclusions. Create `mobile-a-drafts.done` as the last step.
- [x] T053 Lane Mobile-B: make the app compile after the contracts commit: `apps/mobile/src/features/notices/noticeText.ts` (four cases through `@sm/domain` `chatNoticeSentence`; exhaustive switches), `apps/mobile/src/features/notices/openNotice.ts` (`chat_report` → `/(tabs)/activity/chat-report/[reportId]` with `{ reportId, orgId }` after `markOpenedFromActivity(reportId)`, contracts "Routes"), `apps/mobile/src/push/handlers.ts` (`PushTarget` and `pushTargetFromResponse` per plan "Shared interfaces"; notice behaviour unchanged); builders for the `chat_report` target and the four kinds in `apps/mobile/test/fake-api/notices.ts` and `apps/mobile/test/fixtures.ts`. Prove `chat-notice-text.test.ts` green by explicit path.

- [x] T091 Lane Mobile-B: new `apps/mobile/src/push/consentWording.ts` exporting `GUARDIAN_NOTICES_PROMPT = { body: <contracts "Wording" guardian v2, verbatim>, version: PUSH_CONSENT_WORDING_VERSION }` (plan "Shared interfaces"); `app/(onboarding)/notifications.tsx` renders it. Create `mobile-b-wording.done` as the last step. Mobile-A's `GuardianChatPrompt` imports it after that marker and never copies the text (analyze fix 9).

## Phase 4: User Story 1 — a team's families and coaches talk in one room (P1) 🎯 MVP

**Goal**: the Chat tab with its badge, the room list, the room with posts, sending, read points, Mute, room info, live delivery, the chat push and the consent re-ask.
**Independent test**: spec US1 "Independent Test": a coach posts; each other member gets one push and an unread count; a guardian opens the room, reads and replies; the coach sees the reply without leaving the room.
**Tests**: T006, T008, T009, T012, T016, T018, T019, T023–T025, T031, T034, T040.

- [x] T054 [US1] Lane API-A: new `apps/api/src/routes/chat.ts` (`requireChatRoom` gate of contracts "Endpoints"; `GET /v1/chat/badge`, `/rooms`, `/consent-asks`, `/rooms/{teamId}`, `/rooms/{teamId}/posts`, `/rooms/{teamId}/people`, `POST /rooms/{teamId}/posts` (201 / 200 `replayed`, `deps.kickDispatcher()` after commit), `POST /rooms/{teamId}/read`, `PUT /rooms/{teamId}/mute`, `GET /posts/{postId}/room`), new `apps/api/src/db/queries/chat.ts` (`toChatPost` from columns P; only data-model §3.7's granted functions; `p_at` sent as text, P123) and `apps/api/src/db/queries/chat-cursor.ts` (plan "Shared interfaces"); mount in `apps/api/src/app.ts` after `childScheduleRoutes`. Remove the `_chat-util`, `chat-cursor` and `chat-rooms` exclusions.
- [x] T055 [US1] Lane API-A: `GET /v1/chat/rooms/{teamId}/changes` in `apps/api/src/routes/chat.ts` (`app.chat_watch(teamId, viewer)` then `app.chat_changes`; `can_read` false → 404; `next` and `more`); once `api-b-route.done` exists, `v1.route("/", chatLiveRoutes(deps))` in `apps/api/src/app.ts` (plan "Implementation lanes"). Create `api-a-send.done` as the last step.
- [x] T056 [US1] Lane API-B: `apps/api/src/live/chat-live.ts` per contracts "Live socket" **Behaviour**: open (`ready`, close 4001 at `claims.exp`), `watch` through `asUser … app.chat_watch` (`watching`/`denied`/4001), re-check every `revalidateMs`, `unwatch`/close with `app.chat_unwatch`, `onNotify` `changed` with per-session coalescing and `resync`, 1 KB and zod validation → 4008, logs `{event, code}` and per-minute counts only (FR-028). Prove `chat-live-protocol.test.ts` green by explicit path.
- [x] T057 [US1] Lane API-B: `apps/api/src/live/listener.ts` (`sql.listen("sm_chat", …)` on a dedicated `max: 1` postgres.js instance from `config.databaseListenUrl`; `resync` on reconnect; `listen_failed` log), `apps/api/src/routes/chat-live.ts` (`upgradeWebSocket` behind the existing `/v1` middlewares), `apps/api/src/index.ts` (`new WebSocketServer({ noServer: true })` passed to `serve`, listener start/stop beside the dispatcher, `chatLive.stop()` on shutdown), `apps/api/src/admin/maintenance.ts` (calls `app.chat_viewer_sweep()`). After `api-a-send.done` and `db.done`, prove `chat-live.test.ts` green by explicit path (the US3 typing cases go green in T073).
- [x] T058 [US1] Lane API-C: `apps/api/src/push/dispatcher.ts` `Claimed` gains `chat_post_id` (`notice_id` nullable), chat rows build `subject: { kind: "chat", chatPostId }`, the terminal-status sweep list gains `skipped_chat_rule`; `apps/api/src/push/build-message.ts` chat branch. After `api-a-send.done` and `db.done`, prove `push-chat.test.ts`, `chat-push.test.ts` and `chat-consent.test.ts` green by explicit path. Create `api-c.done` as the last step.
- [x] T059 [US1] Lane Mobile-A: the Chat tab in `apps/mobile/src/app/(tabs)/_layout.tsx` (between Teams and Activity; `href: null` unless `showTab`; `tabBarBadge` and its a11y label per contracts "The path of each new key to the screen") with new `apps/mobile/src/features/chat/useChatBadge.ts` and `apps/mobile/src/app/(tabs)/chat/_layout.tsx` (Stack, `initialRouteName: "index"`, `headerBackTitle: "Back"`); pins P103 (`admin-tabs.test.tsx`), P104 (`tabs-teams.test.tsx`), P105 check. Remove the `tabs-chat` exclusion.
- [x] T060 [US1] Lane Mobile-A: `apps/mobile/src/app/(tabs)/chat/index.tsx` with new `features/chat/{ChatConsentGate.tsx,GuardianChatPrompt.tsx,ChatListScreen.tsx,ChatRoomRowView.tsx,useChatRooms.ts,chatApi.ts,wording.ts}` (the gate reuses Mobile-B's `StaffNotificationsPrompt` variant `teams` and `AdminNotificationsPrompt`, and `enablePush`/`recordPushDeclined`, read only; contracts "ChatConsentAsks"). Remove the `chat-list` and `chat-consent-gate` exclusions.
- [x] T061 [US1] Lane Mobile-A (owner of `RoomScreen.tsx`): `apps/mobile/src/app/(tabs)/chat/[teamId].tsx` with new `features/chat/{RoomScreen.tsx,PostList.tsx,PostRow.tsx,useRoomHeader.ts,useRoomPosts.ts,errors.ts,lostAccess.ts}`: one contiguous window, merge `changes` by id, `New messages` divider and focus per plan "Flows", read mark through the newest seen post, lost access per stack. Remove the `chat-room` exclusion once T062 and T063 are in.
- [x] T062 [P] [US1] Lane Mobile-A (component, no `RoomScreen.tsx` edit): new `apps/mobile/src/features/chat/Composer.tsx` (`postId` from `newId()` on first Send, pending `Sending…`/`Not sent. Tap to retry.`, counter from `CHAT_COUNTER_FROM` with `chatLength`, drafts through `drafts.ts`). Remove the `chat-composer` exclusion.
- [x] T063 [P] [US1] Lane Mobile-A (component): new `apps/mobile/src/features/chat/useChatLive.ts` (research R3: connect on focus while `AppState` is active, `Authorization` header, backoff 1/2/5/10/30 s, `changed` → refetch changes, `denied` → refetch the header, catch-up on reconnect, `CHAT_FALLBACK_REFETCH_MS` while not watching, a `viewerId` per opened room).
- [x] T064 [US1] Lane Mobile-A: new `apps/mobile/src/features/chat/{RoomInfoSheet.tsx,usePeople.ts}` (contracts "Room info" wording; Mute through `PUT …/mute`; focus per plan "Flows"), opened from `RoomScreen`'s header. Remove the `chat-info` exclusion.
- [x] T065 [US1] Lane Mobile-A: `apps/mobile/src/app/(tabs)/chat/open/[postId].tsx` with new `features/chat/ChatOpenResolver.tsx` (`GET /posts/{postId}/room` → `router.replace` to `/(tabs)/chat/[teamId]?at=<postId>`; 404 → `dismissTo("/(tabs)/chat")` and the sentence, research F11). Remove the `chat-push-open` exclusion.
- [x] T066 [P] [US1] Lane Mobile-B: consent texts and versions verbatim from contracts "Wording": `apps/mobile/src/app/(onboarding)/notifications.tsx` (guardian v2), `apps/mobile/src/features/admin/AdminNotificationsPrompt.tsx` (admin v2), `apps/mobile/src/features/coach/wording.ts` (`TEAMS_PROMPT.body` v3, `INVITE_ALERTS_PROMPT.body` invite.v3, `ACCOUNT.staffNoticesHint`), `apps/mobile/src/features/coach/StaffNotificationsPrompt.tsx` and `apps/mobile/src/push/registration.ts` (versions follow the constants), `apps/mobile/src/app/(tabs)/account/index.tsx` (guardian and admin hints gain the chat clause), `apps/mobile/src/app/admin-invite/accept.tsx` (invite.v3); `features/coach/TeamsGate.tsx` keeps its rule (v2 and v3 are both in `SCHEDULE_PUSH_WORDINGS`). Pins P106–P111. Prove `chat-consent-wording.test.tsx` and `account-chat-hints.test.tsx` green by explicit path.
- [x] T067 [P] [US1] Lane Mobile-B: `apps/mobile/src/push/handlers.ts` (chat target → `router.push({ pathname: "/(tabs)/chat/open/[postId]", params: { postId } })` behind the lock as 001; a foreground push invalidates `["chat"]` and `["notices"]`); after `mobile-a-drafts.done`, `apps/mobile/src/auth/session.ts` calls `clearDrafts()` on sign-out. Prove `push/chat-push-target.test.ts` and `auth/session-drafts.test.ts` green by explicit path.

**Checkpoint**: US1 works end to end on the API and in component tests; the MVP.

## Phase 5: User Story 2 — reply, react, edit and remove (P1)

**Goal**: the long-press menu, quoted replies, the six reactions and who reacted, edit within 15 minutes, remove, with history kept for reports.
**Independent test**: spec US2 "Independent Test".
**Tests**: T005, T007, T013, T026, T035.

- [x] T068 [US2] Lane API-A: in `apps/api/src/routes/chat.ts` and `apps/api/src/db/queries/chat.ts`: `PATCH /v1/chat/posts/{postId}` (with new `withChatConflict` in `apps/api/src/routes/withConflict.ts`: `conflict: { changedBy: null, changedAt }`), `POST /posts/{postId}/remove`, `PUT`/`DELETE /posts/{postId}/reactions/{emoji}`, `GET /posts/{postId}/reactions`; each answers the post through columns P; kick after edit. Remove the `chat-posts` exclusion.
- [x] T069 [US2] Lane Mobile-A: new `apps/mobile/src/features/chat/{PostMenuSheet.tsx,ReactionChips.tsx,ReactorsSheet.tsx,QuoteBlock.tsx,RemoveConfirm.tsx}`; edit mode and reply bar in `Composer.tsx`; swipe-to-reply, Copy through `expo-clipboard`, `accessibilityActions` and the quote jump (`?around=`) in `PostRow.tsx`/`RoomScreen.tsx`; focus and announcements per plan "Flows". Remove the `chat-menu`, `chat-reactions` and `chat-remove` exclusions.

## Phase 6: User Story 6 — anyone in a room can report a post to the org (P1)

**Goal**: Report from the menu, one Activity notice per report holder, the admin report page with earlier and removed text, remove from the report, close and tell the reporter.
**Independent test**: spec US6 "Independent Test".
**Tests**: T008 (reports part), T017, T027, T039.

- [x] T070 [US6] Lane API-A: `POST /v1/chat/posts/{postId}/report` in `apps/api/src/routes/chat.ts` (kick after commit); new `apps/api/src/routes/chat-reports.ts` (`GET /v1/admin/orgs/{orgId}/chat-reports/{reportId}`, `POST …/close`; gate `requirePermission(tx, orgId, 'chat_reports.manage')`; 410 when no row), mounted in `apps/api/src/app.ts`; `apps/api/src/db/queries/notices.ts` `toItem` gains the chat-report branch **first** and `columns` gain `n.chat_report_id` and `chat_report_holder` (contracts "Notices (changed)"). Remove the `chat-reports` exclusion.
- [x] T071 [US6] Lane Mobile-A: new `apps/mobile/src/features/chat/{ReportSheet.tsx,ReportPage.tsx}`; routes `apps/mobile/src/app/(tabs)/activity/chat-report/[reportId].tsx` (`?orgId=`; `markOpenedFromActivity` + `useOriginBack`) and `apps/mobile/src/app/(tabs)/activity/chat-room/[teamId].tsx` (`RoomScreen` context `activity`, `?at=`). Remove the `chat-report` and `chat-report-page` exclusions.
- [x] T072 [P] [US6] Lane Mobile-B: `apps/mobile/src/app/(tabs)/activity/[noticeId].tsx`: with `from=push` and target `chat_report`, `replace` itself with the report route (research F12; stack test 8). Create `mobile-b.done` as the last step (after T053, T066, T067 and this task's files pass by explicit path).

## Phase 7: User Story 3 — mentions and typing (P2)

**Goal**: the `@` picker, stored mentions that push through Mute, and the typing line.
**Independent test**: spec US3 "Independent Test".
**Tests**: T016 (mention cases), T019 (typing cases), T028, T036.

- [x] T073 [US3] Lane API-B: typing in `apps/api/src/live/chat-live.ts`: `{ t: "typing" }` ignored unless watching and `canPost`, at most 5 per 10 s per session, `asUser … select app.chat_typing(teamId)`; `onNotify` `typing` relayed to sessions watching the team whose adult isn't the typer. Prove `chat-live.test.ts` fully green by explicit path. Create `api-b.done` as the last step.
- [x] T074 [US3] Lane Mobile-A: new `apps/mobile/src/features/chat/{MentionPicker.tsx,TypingLine.tsx}`; `@` detection and `mentionAdultIds` in `Composer.tsx`; highlighted mentions through `@sm/domain` `textSegments` in `PostRow.tsx`; typing sent from `useChatLive.ts` at most every `CHAT_TYPING_SEND_EVERY_MS`, names from `usePeople`, announced politely once per sentence change. Remove the `chat-mentions` and `chat-typing` exclusions.

## Phase 8: User Story 4 — admins open and look after any room in their org (P2)

**Goal**: the admin team page's Team chat row, the room with the banner, admin posts that add the room to their Chat tab, and the MFA rule.
**Independent test**: spec US4 "Independent Test".
**Tests**: T015, T029, T037.

- [x] T075 [US4] Lane API-A: confirm `chat-isolation.test.ts` passes against T054–T070 (`requireChatRoom`: null → 404, `needs_check` → 403 `mfa_required`; `SM016` → 403); fix the route gate in `apps/api/src/routes/chat.ts` if not; remove the `chat-isolation` exclusion.
- [x] T076 [US4] Lane Mobile-A: new `apps/mobile/src/features/chat/{TeamChatRow.tsx,AdminBanner.tsx,ChatMfaNeeded.tsx}`; the row in `apps/mobile/src/features/staff/TeamPage.tsx` (hidden on 404; opener remembered for focus); route `apps/mobile/src/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]/chat.tsx` (`RoomScreen` context `admin`, focus on the banner); the draft survives an Admin re-press. Remove the `team-page-chat` and `chat-mfa` exclusions.

## Phase 9: User Story 5 — rooms follow the team and the season (P2)

**Goal**: membership follows placements, guardianships and assignments on the next load; archived rooms are read-only; deleted teams take their room.
**Independent test**: spec US5 "Independent Test".
**Tests**: T010, T014, T030, T038.

- [x] T077 [US5] Lane API-A: confirm `chat-membership.test.ts` passes against migration 72's derived membership and T049's mapping (`SM026`/`SM030` → 409 `season_archived`/`team_archived`; no route change expected); remove its exclusion.
- [x] T078 [US5] Lane Mobile-A: new `apps/mobile/src/features/chat/ReadOnlyBar.tsx` in place of the composer when `readOnly` (season or team sentence); a 409 archived on send turns the room read-only in place; the `Archived` section in `ChatListScreen.tsx`; lost access per stack in `lostAccess.ts` (Chat: sentence then `dismissTo("/(tabs)/chat")`; Admin: 002's behaviour; Activity: `dismissTo("/(tabs)/activity")`). Remove the `chat-lifecycle` exclusion.

## Phase 10: Polish and cross-cutting

- [x] T079 Lane Mobile-A: after `mobile-b.done` and T059–T078: remove the `chat-stack` exclusion (needs every story's screens) and Mobile-B's five entries from `apps/mobile/jest.config.js` and `apps/mobile/tsconfig.json`; run `scripts/verify --quick`.
- [x] T080 Lane API-A: after `api-b.done` and `api-c.done`: remove the `chat-live-protocol`, `chat-live`, `push-chat`, `chat-push` and `chat-consent` entries from `apps/api/vitest.config.ts` and `apps/api/tsconfig.json`; run `scripts/verify --quick` with the stack up (role-password snippet in the same shell command).
- [x] T081 [P] Lane API-A: run `scripts/checks/no-role-literals.sh` (P80), `scripts/checks/no-timestamptz-param.sh` (P123), `scripts/checks/sql-static.sh` on migrations 70–72 (P124) and `pnpm --filter @sm/mobile exec jest test/no-role-keys.test.ts` (P113): the role keys appear only in migration 71's grant block.
- [x] T082 Lane E2E: shrink `e2e/runner/temporary-012.ts` as Mobile-A and Mobile-B ids render, then delete it and its read in `e2e/runner/validate.ts`; `pnpm --filter @sm/e2e e2e:validate` and `pnpm --filter @sm/e2e test:unit` pass with the eight flows. Check P119, P121.
- [x] T083 [P] Lane Docs: confirm ADR 0018 and 0019 and the 0008, 0009, 0013, 0015, 0017 amendments read "Accepted (012 plan gate)" in `docs/adr/{0008-push-notifications,0009-consent-records,0013-org-local-dates,0015-roles-and-permissions-as-data,0017-permissions-by-team-position,0018-live-updates-over-a-websocket-doorbell,0019-team-chat-rooms-membership-and-reports}.md`.
- [x] T084 Lane API-A: **moved to tests-first as T092** (analyze fix); here, remove T092's exclusion and prove it green by explicit path. Original scope, now T092's: extend (plan Constitution check, Principle II, FR-028): the chat routes with a post text, a note and a mention name as markers in the bodies; none appears in any log line, and each route logs its pattern.

## Phase 11: Stage 6 (verify and wrap-up)

- [x] T085 (2026-12-07: no markers left; full check green through API integration and pgTAP, e2e limited to `chat-012-*` by the user, then `--quick` green after the flow fixes) Orchestrator: remove every leftover `TEMPORARY (stage 4 → 6)` exclusion and header note with exact edits (no regex) from `apps/api/vitest.config.ts`, `apps/api/tsconfig.json`, `apps/mobile/jest.config.js`, `apps/mobile/tsconfig.json`, any surviving `packages/*/vitest.config.ts` and `e2e/runner/temporary-012.ts`. Then run `scripts/verify` once, after the stage-7 review fixes (feature skill stage 6 step 1); report its result, duration and the load averages it prints. Under another project's load, re-run a failing file alone, not the full check; read each failing assertion's diff before calling it flaky.
- [x] T086 Lane E2E: if `uptime` is well under 8 (user memory: one blocker per session; check load first), run `scripts/verify --flows chat-012-us1,chat-012-us2,chat-012-us3,chat-012-us4,chat-012-us5,chat-012-us6,chat-012-nav-01` on iPhone 15 (full prefixes, memory "--flows words are substrings"), and `chat-012-a11y` in the dark and xxxl passes (memory "a11y flows need the dark/xxxl pass"); fix what they find. Otherwise leave them unrun for T089.
- [x] T087 (deferred: demo-basics rule; spec follow-ups and release blocker 28 (a2)) Orchestrator (Docs lane writes): plan "Performance" rows, each once with load averages, into `## Measurements` of `specs/012-team-chat/plan.md` (nothing promised): `GET /v1/chat/badge` and `/rooms` (3 rooms × 300 unread posts), `GET …/posts?anchor=unread` (2,000 posts), `POST …/posts` (≈52 outbox rows), `app.dispatch_claim(100)` with 1,000 chat rows, socket `changed` latency; and the pgTAP suite time with `seed_chat` against T001's baseline, plus the full check's duration against the last comparable one (feature skill stage 3 step 2).
- [x] T088 Lane tester (audit mode): every FR-001–FR-031 and SC-001–SC-006 mapped to a passing test or to the unrun-flow list; UNCOVERED or failing items fixed, or deferred with the user's agreement in `specs/012-team-chat/spec.md` "Out of Scope / Follow-ups".
- [x] T089 Lane Docs: write `specs/012-team-chat/verification/e2e-unrun.md` listing each `chat-012-*` flow not run by T086, what it checks, which SC it covers, and release blocker 28(a).
- [x] T090 Lane Docs: `docs/release-blockers.md`: **new 28** (first release to real users), items (a)–(f) exactly as plan "Release blockers (changes at wrap-up)", with `specs/012-team-chat/verification/e2e-unrun.md` as (a)'s checklist; **blocker 9 widened** with `DATABASE_LISTEN_URL` as a direct or session-mode connection (ADR 0018), checked with `chat-live.test.ts` against the hosted pooler choice.

---

## Phase 12: Review and converge fixes (stage 7, 2026-12-07)

Converge (read-only report) and the T088 audit:
- [x] T093 Lane Domain: `chatNoticeSentence` uses `possessive()` for org and team names ("Boerne Youth Chargers' admins", spec US6-4) in `packages/domain/src/chat.ts`; re-pin `packages/domain/test/chat.test.ts:318`, `apps/mobile/test/screens/chat-notice-text.test.ts`; correct contracts/api.md "Notices" wording.
- [x] T094 Lane Mobile-A: a pending post's a11y label leaves out the time and uses the viewer's name, in `apps/mobile/src/features/chat/RoomScreen.tsx`; case in `chat-composer.test.tsx`.
- [x] T095 Lane API-B + Mobile-A: typing line goes on clear and on leave (US3-3): `{t:"typing_stop"}` client message in `apps/api/src/live/chat-live.ts`, contracts `ChatLiveClientMessage`, `features/chat/{useChatLive.ts,Composer.tsx}`; unwatch also clears typing; tests in `chat-live-protocol.test.ts` and `chat-typing.test.tsx`.
- [x] T096 Lane Docs: confirm with the user the four strings not in the spec (`"<n> over"`, "Get notified about team chat", the report "closed by someone else" sentence and `Closed · <time>`, "This report isn't available any more.") and add them to contracts "Wording".
- [x] T097 Lane Mobile-A: report page shows date and time (not a bare clock time) for the post, its earlier texts and "Closed by", in `apps/mobile/src/features/chat/ReportPage.tsx`.
- [x] T098 Lane Docs: "Changed after approval" row: an admin who reports a post gets no report notice of their own (US6-3).
- [x] T099 Lane tester (mobile): older pages (`chat-older`, `before=`) and the newer window (`after=`, `goLatest`) in `chat-room.test.tsx`.
- [x] T100 Lane tester (mobile): swipe-right reply through the PanResponder in `chat-menu.test.tsx`.
- [x] T101 Lane tester (mobile): chat push cold start with the lock on shows the lock, then the room, in `chat-push-open.test.tsx`.
- [x] T102 Lane tester (API): an admin who is a member gets the member tag and keeps remove-any, in `chat-posts.test.ts`.
- [x] T103 Lane tester (API): a three-post burst gives three pushes per member; the provider sees only the constant body, in `chat-push.test.ts` (FR-027, SC-004).
- [x] T104 Lane tester (mobile): the Chat root restores its scroll on Back, in `chat-list.test.tsx`.
- [x] T105 Lane DB: every `chat_*` column has a `comment on column` stating purpose and sensitivity, asserted in `095_chat_invariants.sql` (FR-029).

Security review:
- [x] T106 Lane DB: `chat_my_rooms_core` returns null preview and sender (and 0 unread, no mention) for rows with `needs_check`; pgTAP case in 099; second guard in `apps/api/src/db/queries/chat.ts` `chatRooms`.
- [x] T107 Lane API-B: WebSocket limits: `maxPayload` ~1 KiB in `apps/api/src/index.ts`; at most 5 open sockets per adult (oldest closed); token bucket for watch/unwatch (10 per 10 s, close with protocol code); tests in `chat-live-protocol.test.ts`.
- [x] T108 Lane DB: index `chat_viewer (expires_at)`; `chat_report_select` policy excludes the reported post's sender (through a definer helper).

Principal-engineer review:
- [x] T109 Lane API: live-socket ping every ~20 s, `terminate()` + finish when no pong by the next ping; server re-checks verify access without renewing `chat_viewer` (presence renewed only by the client's watch and `/changes`), in `apps/api/src/live/chat-live.ts` (+ DB helper if needed); protocol tests.
- [x] T110 Lane Mobile: a chat push opened while the Chat stack is deeper first returns to the Chat root (`dismissTo`) before pushing `open/[postId]`, in `apps/mobile/src/push/handlers.ts`; stack-sim case (room X open → push for X, and for Y → Back reaches the Chat root).
- [x] T111 Lane API: `listener.ts` retries LISTEN with backoff and exposes `isListening()`; `watching` is not sent while not listening (the client keeps its 5 s polling); test.
- [x] T112 Lane API: `chatChanges` returns posts ordered by `seq` in `apps/api/src/db/queries/chat.ts`; client `merge` in `useRoomPosts.ts` keeps posts ordered by seq (Mobile).
- [x] T113 Lane Mobile: report page shows `ChatMfaNeeded` on 403 `mfa_required`, in `ReportPage.tsx`.
- [x] T114 Lane Mobile: report page Remove confirms through the remove dialog (others: true) and shows while the post isn't removed, closed or not (US2-5, US6-4).
- [x] T115 Lane API (contracts): report detail sender has no `adultId` (new sender schema), drop the extra `app.chat_post` read; chat `edit_conflict` carries no invented `changedAt` (null or the post's edit time).
- [x] T116 Lane API: one zod-error path: optional mapper on `parseWith`/`parseJson`; `mentionAdultIds` over 20 → `fields.mentions = "too_many"` (contract), in `apps/api/src/routes/chat.ts` and the shared middleware.
- [x] T117 Lane DB + API: `app.chat_room_max_rev(team)` (definer, gated by `can_read_chat`, granted to `authenticated`) replaces `roomRev`'s loop in `apps/api/src/db/queries/chat.ts`.
- [x] T118 Lane Mobile: delete `queryKeys.chatPosts`; move the two inline chat keys into `queryKeys`; drop the dead `tabBarBadge`/`tabBarBadgeAccessibilityLabel` options; `ConfirmDialog` gains an optional `error` prop and `RemoveConfirm` goes.
- [x] T119 Lane API: import `CHAT_LIVE_MESSAGE_MAX_BYTES` from contracts in `chat-live.ts`. Orchestrator: `MAIN` in `e2e/runner/run.ts` excludes `chat-012-a11y`.
- [x] T120 Lane Docs: record in plan/research: `Tappable`/`MessageField` primitives, `ScrollView` window (follow-up: bound the loaded pages), Account hint texts in contracts "Wording", the "Open report" button.

- [x] T121 Lane Mobile (orchestrator, after the full run): the composer's over-limit counter reads "Too many characters" in `apps/mobile/src/features/chat/Composer.tsx`; re-pin `chat-composer.test.tsx`; add the confirmed strings ("Get notified about team chat", the closed-by-someone-else sentence, "This report isn't available any more.", "Too many characters") to contracts "Wording".

## Dependencies

- T001 comes before T046 and T047 (copy sources) and gives T087 its baseline. T002 before T050.
- Phase 2 (T003–T040) runs before or beside the contracts commit; its exclusions keep the check green. **T021 (`testids.done`) comes before T022–T040.** The e2e flows take ids from T021 and the component tests verbatim.
- T041–T044 (one commit, `contracts.done`) come before every API, mobile and e2e implementation task.
- DB: T045 → T046 → T047 → T048 (`db.done`). API integration runs need `db.done`.
- T049–T053 are the first tasks of API-A, API-B, API-C, Mobile-A and Mobile-B.
- API-A: T049 → T054 → T055 (needs `api-b-route.done`; creates `api-a-send.done`) → T068 → T070 → T075 → T077 → T080 (needs `api-b.done`, `api-c.done`) → T081, T084.
- API-B: T002 → T050 (`api-b-route.done`) → T056 → T057 (needs `api-a-send.done`) → T073 (`api-b.done`).
- API-C: T051 → T058 (needs `api-a-send.done`; `api-c.done`).
- Mobile-A: T052 (`mobile-a-drafts.done`) → T059 (the `GuardianChatPrompt` part of the consent gate needs `mobile-b-wording.done`) → T060 → T061 (with T062 ∥ T063) → T064 → T065 → T069 → T071 → T074 → T076 → T078 → T079 (needs `mobile-b.done`).
- Mobile-B: T053 → T091 (`mobile-b-wording.done`) → T066 ∥ T067 (T067's `session.ts` part needs `mobile-a-drafts.done`) → T072 (`mobile-b.done`).
- E2E: T033–T040 after `testids.done`; T082 after Mobile-A and Mobile-B ids render; T086 after T085.
- Story order: US1 (T054–T067) first; US2 (T068–T069) reuses `chat.ts`, `PostRow` and `Composer`; US6 (T070–T072) needs US2's remove route (Remove message) and US1's room; US3 (T073–T074) needs T056 and US1's composer; US4 (T075–T076) needs US1's room; US5 (T077–T078) needs US1's room and US2's menu. Their database rules all land with migration 72, so only the app layers are story-scoped.
- Stage 6: T085 → T086 → T087 → T088 → T089, T090.

## Parallel examples

- Stage 4, one message with five testers: packages (T003), database (T004–T010), API (T011–T020), mobile (T021 first, then T022–T032), e2e (T033–T040 after `testids.done`).
- After `contracts.done`, in parallel: DB (T045–T048) ∥ API-A (T049) ∥ API-B (T050) ∥ API-C (T051) ∥ Mobile-A (T052) ∥ Mobile-B (T053).
- Inside US1, Mobile-A delivers `Composer.tsx` (T062) and `useChatLive.ts` (T063) as [P] components while the `RoomScreen.tsx` owner does T061; Mobile-B's T066 and T067 run beside them (different files).
- API lanes write code in parallel, but their **integration-test runs take turns** on the one local stack (orchestrate skill): only the DB lane resets; run pgTAP right after a reset with no API tests beside it; each API run includes the `api_service` role-password snippet in the same shell command.

## Implementation strategy

- **MVP = US1**: a team's families and coaches post in one room, see each other's posts live, get one push per post (with the chat-naming consent), and keep read points and Mute across devices.
- **Same PR**: US2 and US6 are P1 (US6 is required by Principle VI before messaging reaches real families); US3, US4 and US5 are P2 but small on the app side because migration 72 already holds their rules.
- Increment order: US1 → US2 → US6 → US3 → US4 → US5, each closing with its exclusions removed and `scripts/verify --quick` green in that lane's files.
- One full `scripts/verify` at T085, after the stage-7 reviewers, converge and the tester audit have run together and their fixes are in.

## Task counts

| Phase | Tasks | 🧪 tests-first |
|---|---|---|
| 1 Setup | 2 (T001–T002) | 0 |
| 2 Tests first, by layer | 39 (T003–T040, T092): packages 1, pgTAP 7, API 11, mobile 12, e2e 8 | 39 |
| 3 Foundational | 14 (T041–T053, T091): contracts + domain 4, DB 4, lane-first 6 | 0 |
| 4 US1 (P1) | 14 (T054–T067) | 0 |
| 5 US2 (P1) | 2 (T068–T069) | 0 |
| 6 US6 (P1) | 3 (T070–T072) | 0 |
| 7 US3 (P2) | 2 (T073–T074) | 0 |
| 8 US4 (P2) | 2 (T075–T076) | 0 |
| 9 US5 (P2) | 2 (T077–T078) | 0 |
| 10 Polish | 6 (T079–T084) | 0 |
| 11 Stage 6 | 6 (T085–T090) | 0 |
| **Total** | **92** | **39** |

Per story (implementation + its Phase 2 tests): US1 14 + 13 = 27; US2 2 + 5 = 7; US6 3 + 3 = 6; US3 2 + 2 = 4; US4 2 + 3 = 5; US5 2 + 4 = 6; unlabeled 35 (setup 2, layer scaffolding tests 8, foundational 13, polish 6, stage 6 6).

By lane (implementation): Contracts + domain 4; DB 5; API-A 12; API-B 5; API-C 2; Mobile-A 17; Mobile-B 4; E2E 2; Docs 3 (T083, T089, T090); orchestrator 2 (T085, T087); tester audit 1 (T088). Testers: 38.

---

## Stage-4 notes (orchestrator, 2026-12-07)

- E2E tester added `e2e/flows/_lib/open-chat.yaml` (opens Chat, answers the first-open push ask with "Not now"); owned by the E2E lane.
- US3's push checks read `app.push_outbox` rows through `Harness.chatOutbox` (the fake sender runs in the API's process, so its log isn't readable from the runner); plan "Phone flows" wording is superseded by this.
- To confirm on the first simulator run: banner tap in `chat-012-nav-01`, swipe-to-reply, `longPressOn`, the tab badge label "Chat, 1 unread", and whether the report page reuses the remove dialog (`us6`).

- API tester (for API-A/B/C): the tests pin `fields.text = "required" | "too_long"` and `fields.note = "too_long"`; `fieldsFromZod` returns zod codes (`custom`, `too_big`), so the routes must map them. `chat-live.test.ts` builds its own app with `chatLive`, its own `ws` server and LISTEN connection (doesn't import `listener.ts`); API-B adds `chatLive` to the world app in `apps/api/test/integration/setup.ts`. `chat-live-protocol` pins trailing-edge coalescing (one `changed` per burst). Integration worlds use `limiterNow: () => (t += 1000)`. A guardian's own withdraw isn't covered (season already started; the org remove path covers leaving). The admin tag is asserted only as a string: confirm the org_admin role label gives "Admin".

- Mobile tester (for Mobile-A/B): run one jest file with `pnpm --filter @sm/mobile exec jest <file> --forceExit --testPathIgnorePatterns=/node_modules/` (the order in this file's exclusion table swallows the file). `test/fake-api/chat.ts` is a `chatOn(base)` wrapper, not registered in `fake-api/index.ts` (Mobile-A may fold it in at T052). Calls made by the tests, beyond the spec: Back from a room to the report page focuses `report-page-open`; a read-only room keeps Copy and Report only; a Remove refused 409 `season_archived` closes the sheet; a save after the edit window shows the sentence in `chat-composer-error` and keeps the edit bar; Mute hidden when `can.mute` is false. Undefined in docs, so tests pin loosely: "001's not-available sentence" for a report (no such sentence exists in code), the Chat root's lost-access sentence (announcement only), guardian/admin Account hints (by the chat clause). Swipe-right reply is left to e2e.

- DB tester (for DB lane and contracts lane): (a) **fix in DB lane**: `chat_changes` must return `max_rev` = the last returned row's rev when `more` is true, not the room's current max (a client following `next` would skip rows); add that pgTAP case. (b) `edit_chat_post`: an admin editing their own post needs the fresh check like every admin action (step 1 wins; data-model step 7's "no fresh check" is superseded). (c) `session_replication_role` only works as `set local` (via `EXECUTE`), in pgTAP and API helpers. (d) 098's opt-out case: `unregister_push` deletes the registration, so a row already queued ends `undeliverable`; the guardian test is opt-out → register again → post → `skipped_no_consent`. (e) Missed pin P126: `037_permission_gate.sql:197` authz function count 26 → 28 (in `patches.md`). (f) Domain shapes pinned by tests: `groupPosts(posts) → [{post, startsGroup}]`; `textSegments → {kind: text|mention|link, text, adultId?, href?}`; `postA11yLabel` appends ", edited"; `chatNoticeSentence(kind, {orgName, teamName})`; `initials` from first and last name. (g) Archived-team cases use an empty team (archive_team refuses teams with players, SM046).

- Mobile-B: `auth/session.tsx` (not `.ts`) clears drafts on every sign-out path. Added beyond the spec: an "Open report" button (`notice-open-report`) on a report notice opened from Activity. Account hints it wrote (spec gave none verbatim): guardian "Updates about your children, and when there's a new message in their team's chat. They never include names or dates of birth."; admin "Alerts about admins joining or leaving and sign-in changes in your organization, and when there's a new message in a team chat you've posted in. They never include names." Test fix: "<org>' admins" → "<org>'s admins" (the contract's possessive).

- DB lane deviations (data-model.md to update at stage 6): `edit_chat_post` needs the fresh check for an admin's own post (step 7 superseded); `app.chat_normalize_text` is created in migration 71 (the CHECK needs it); `chat_post_body_normalized` uses `is not distinct from`; `chat_post_guard` lets a removed post's `removed_by_adult_id` go null (FK set null); two more internal functions `app.chat_check_mentions`, `app.chat_my_rooms_core` (internal count 18). pgTAP: 75 files, 11,213 tests green at migration 72.

- Orchestrator: fixed 5 `db lint` warnings in migration 72 (unused `v_entry`/`v_report`/`v_from`, `my_chat_consent_asks` now `volatile` because `require_actor` is, `chat_report_detail` reads nothing for a null `p_at`), applied to the running DB with `create or replace` (no reset). pgTAP re-checks them in the stage-6 full run.

- Mobile-A design calls (for review): new shared primitives `src/ui/Tappable.tsx` and `src/ui/MessageField.tsx` (lint bans raw Pressable/TextInput outside `src/ui`); `RemoveConfirm` copies `ConfirmDialog`; posts in a `ScrollView` with an "Earlier messages" button (`chat-older`, add to TESTIDS) instead of a `FlatList`; tab badge drawn in the label and as `tabBarBadge` (check on device for a double badge); typing line is a live region and an announcement (Android may read twice); admin room 404 → `router.back()`; `queryKeys.chatPosts` unused. Device checks: scroll-to-unread, swipe-to-reply, keyboard with the tab bar, badge, socket reconnect.

- API-A: the concurrent-send 500 was `28P01` (another lane's test world reset the `api_service` password mid-run), not a code bug; new `chat-concurrency.test.ts` (10 parallel sends × 5) kept as a regression check. `ChatReportDetail.post.sender.adultId` is read via `app.chat_post` and falls back to the nil UUID when the caller can't read the room (review). `edit_conflict.changedAt` is the server's current time (no column holds the last edit time).

## Plan inconsistencies found (not fixed in the plan; resolved here or flagged)

1. **The e2e runner never selects `chat-012-*` flows** (P118). `e2e/runner/run.ts:75` `MAIN` is `/^(us\d|edge|nav|admin-|coach-)/` and the a11y passes match `/^a11y-/`; `--only` filters within those (`run.ts:766-768`), so plan "Phone flows"' `scripts/verify --flows chat-012-…` would run zero flows. The same holds for 009–011's `reg-`, `roster-` and `sched-` flows today. T033 widens both patterns for `chat-012-`; widening them for the older prefixes is the orchestrator's call (outside 012).
2. **`e2e/fixtures/push-chat.apns`**: the repo keeps push payloads in `e2e/payloads/` (`notice.apns`). T033 writes `e2e/payloads/push-chat.apns` (P122).
3. **New unit cases in existing files.** The plan puts chat cases in `push-message.test.ts` and `db-errors.test.ts`, which run unexcluded at stage 4 (011 analysis F3). They go in new files `push-chat.test.ts` and `chat-errors.test.ts` (T020); the existing files get only their pin edits (P86, P91). Likewise Mobile-B's new behaviour goes in new files (`chat-consent-wording`, `account-chat-hints`, `push/chat-push-target`, `auth/session-drafts`, T031), and US5's app behaviour in a new `chat-lifecycle.test.tsx` (T030), which the plan's test list lacks.
4. **Consent pins the plan's API-C list misses** (P93, P96, P97, P98): `_util.ts:82-83` (`ADMIN_WORDING`/`GUARDIAN_WORDING`, posted through the API by every phone helper), `sc005-events.test.ts:36`, `_schedule-util.ts:675, 694`; and `schedules-push.test.ts`'s v2 coaches now need an SQL insert, since the API refuses v2. Assigned to API-C (T051); `_util.ts` and `_schedule-util.ts` are edited only on those lines and by no other lane.
5. **`push-urgent.test.ts` (011)** calls `buildPushMessage` with the flat input too (P92); the plan names only `push-message.test.ts`. API-C, T051.
6. **`aasa.test.ts` builds `AppDeps` literally** (P87): adding the required `chatLive` breaks its compile. API-B adds a no-op there and in `setup.ts` (T050).
7. **pgTAP pins outside data-model §8's list**: `072_office_access.sql:364` and `053:95` match `urgent boolean\)$` (P53), so `chat_post_id` must be the last result column and both regexes change; `094_position_permissions.sql:52-55` pins the single position row and the coach's role permissions (P36, P37).
8. **Contracts pins outside contracts "Exact-object assertions"**: `schedules.test.ts:447-466` (`slice(-8)`, `slice(-4)`) and `:585-588` (`SM050` last) (P63, P66, P67); `api.test.ts:368-406` (guardian and admin v1 accepted) (P74, P75).
9. **File ownership gaps in plan "Implementation lanes"**: `apps/api/vitest.config.ts`/`tsconfig.json` and `apps/mobile/jest.config.js`/`tsconfig.json` would be edited by several lanes → one owner each (API-A, Mobile-A), the other lanes prove their files by explicit path (as 011). `apps/mobile/test/fake-api/index.ts` → Mobile-A. `log-redaction.test.ts` "extended" (Constitution check) → API-A (T084). `features/coach/StaffNotificationsPrompt.tsx` and `TeamsGate.tsx` (versions, read by Mobile-A's `ChatConsentGate`) → Mobile-B.
10. **Two cross-lane imports need hand-offs the plan states only in prose**: API-A mounts API-B's `chatLiveRoutes` (`api-b-route.done`), and Mobile-B's `session.ts` imports Mobile-A's `clearDrafts` (`mobile-a-drafts.done`).
11. **data-model §8 `037` "policy count + 6"**: `037_permission_gate.sql` has no total policy-count pin (011 found the same); check-only (P40).
12. **`tests.new_outbox()` joins `notice`** (P24), so 098's chat outbox assertions need their own helper; and the seed registers guardians on v1 (P25), so `seed_chat` or 098 must record v2 where a chat push is expected to send.
