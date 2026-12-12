# Tasks: Home, Schedule list and the five icon tabs (UI redo, slice b1)

**Input**: `specs/015-home-tabs/` (spec.md, plan.md, research.md, data-model.md, contracts/api.md, quickstart.md); ADR 0021.

**Tests**: requested (feature pipeline stage 4, spec FR-013/FR-014). Test tasks are written by the `tester` in stage 4 and must fail for the right reason before implementation.

Format: `[ID] [P?] [Story] Description`. `[P]` = different files, no open dependency. Paths are from the repo root; `M` = `apps/mobile/src`, `T` = `apps/mobile/src/app/(tabs)`, `MT` = `apps/mobile/test`.

## Stage-3 pins found (2026-12-11, `grep` on branch `015-home-tabs`)

Each pin is owned by the task named.

| Pin | Where | Owner |
|---|---|---|
| Function list granted to `authenticated` (two exact lists, lines ~295 and ~316) and the comment counting them | `supabase/tests/database/010_catalog_guards.sql` | T009 |
| Old tab ids in shared flow helpers | `e2e/flows/_lib/{open-staff,open-season,sign-out,open-teams}.yaml`, `e2e/flows/TESTIDS.md`; `e2e/flows/_lib/start-signed-in.yaml` waits for `kids-title|kids-empty` and must wait for `home-title` (the app lands on Home; the six 015 journeys assume it) | T024 |
| Old tab ids in flows: tab-kids 12, tab-teams 8, tab-chat 4 (id kept), tab-activity 21, tab-account 11, tab-admin 42 | `e2e/flows/*.yaml` | T024 |
| Area globs for moved paths: `${T}/teams/**` (coach), `${T}/teams/*/{schedule,add-practice}.tsx` and `${T}/teams/*/events/**` (schedules), `${T}/activity/chat-{room,report}/**` (chat), `${T}/{activity,account}/**` (notices). `${ADMIN}/**/teams/*/…` globs will also match the new `admin/teams/[teamId]/…` files: order the coach globs first | `e2e/selection/areas.ts` | T023 |
| 63 component test files and helpers naming old tab ids or `(tabs)/{teams,activity,account,kids}` paths (list below) | `apps/mobile/test/**` | T022 |
| New names (`family/events`, `my_family_events`, `FamilyEvent`, `tab-home`, `tab-schedule`, `tab-family`, `tab-manage`, `features/home`): no hits today | — | — |
| `my_child_schedules` in `090_schedule_isolation.sql` and `093_schedule_reads.sql`: read only, unchanged | — | — |

Component test files to update in T022: `_helpers.d.ts`, `schedules-support.ts`, `seasons-support.ts`, `auth/admin-invite-links`, `auth/native-intent`, `fake-api/harness`, `lock/lock-destinations`, `lock/per-adult`, `push/chat-push-target`, `push/relogin`, and in `screens/`: `account-admin-notices-real`, `account-admin-notices`, `account-chat-hints`, `account`, `activity-urgent`, `activity`, `add-child`, `add-event`, `admin-accept-invite`, `admin-accept-league`, `admin-activity`, `admin-confirm`, `admin-detail`, `admin-league-page`, `admin-league-stack`, `admin-notices-008`, `admin-notices`, `admin-org-page`, `admin-tabs`, `cancel-sheet`, `chat-lifecycle`, `chat-report-page`, `chat-stack`, `child-activity`, `child-profile`, `child-seasons-team`, `child-seasons`, `coach-roster`, `coach-team`, `confirm-acceptance`, `edit-child`, `edit-profile`, `event-page`, `handoff-sheet`, `invite`, `kids`, `loading-states`, `my-teams`, `next-box`, `notice-detail-schedule`, `notice-detail`, `office-gate-account`, `office-readonly`, `origin-back`, `register-form`, `registration-stack`, `remove-sheet`, `roster-stack`, `schedule-card`, `schedule-stack`, `scroll-and-repress`, `sign-up`, `tabs-teams`, `team-schedule`, `teams-reask`, `ui-blocks-gaps`.

Source files that build old tab paths (all in T013–T017): `M/api/query-client.ts`, `T/_layout.tsx`, `T/account/index.tsx`, `T/activity/[noticeId].tsx`, `T/admin/[orgId]/admins/[membershipId].tsx`, `T/kids/[childId]/confirm/[inviteId].tsx`, `T/kids/[childId]/index.tsx`, `T/kids/index.tsx`, `T/teams/[teamId]/index.tsx`, `M/app/admin-invite/accept.tsx`, `M/app/invite/accept.tsx`, `M/auth/pendingInvite.ts`, `M/features/admin/handleGone.ts`, `M/features/chat/{lostAccess.ts,ReportPage.tsx}`, `M/features/coach/{CoachTeamPage,MyTeams}.tsx`, `M/features/guardians/LeaveAction.tsx`, `M/features/notices/{openNotice.ts,useOriginBack.tsx}`, `M/features/registration/{RegisterForm,SignUpPage}.tsx`, `M/features/schedules/{lostAccess,routes}.ts`, `M/onboarding/next.ts`, `M/push/handlers.ts`.

---

## Phase 1: Setup

- [x] T001 Add the `home` area to `e2e/selection/areas.ts` (globs `${T}/home/**`, `${T}/schedule/**`, `${M}/features/home/**`, `apps/api/src/routes/family.ts`, `apps/api/src/db/queries/family.ts`) so new files never fail `--quick` as unmapped (ADR 0012). Moved-path globs are T023.

## Phase 2: Tests first (stage 4, `tester` write mode)

Ids come from `contracts/api.md` "Test ids". Component tests are written before the e2e flows, which take their ids from them.

- [x] T002 [P] pgTAP `supabase/tests/pending-015/101_family_events.sql` per data-model "pgTAP" (two orgs, two families; union equals `my_child_schedules` teams' upcoming events; other family none; removed guardian, withdrawn and team-less registrations none; siblings one row with both children in name order; ended left out; strict cursor with two events at one `starts_at`; grants). Helpers, if any, in `supabase/tests/pending-015/helpers.sql`.
- [x] T003 [P] API integration test `apps/api/test/integration/family-events.test.ts` (line 1 `// areas: schedules, home`): SC-002 union over two children, three teams, two orgs; isolation (family B sees nothing of A); paging with limit 1 over same-`starts_at` events, no repeat and no gap, microsecond cursor; bad cursor 422 `validation_failed`; no children `{items:[],nextCursor:null}`; response parses with `FamilyEventsResponse`. Exports a seed helper that prints the guardian's email (quickstart step 3).
- [x] T004 [P] Fake API: add `GET /v1/family/events` (with paging) to the mobile fake API under `MT/fake-api/` and fixtures (two children, three teams, today's, changed, cancelled and sibling events, many pages, none) in `MT/schedules-support.ts`.
- [x] T005 [P] Component tests in `MT/screens/`: `manage-gate.test.tsx` (FIRST: proves `screenLayout` reaches the Manage Stack: My teams renders with no MFA check; `admin/orgs` and an `admin/[orgId]` page show AdminGate; once passed, a second gated page opens at once; `admin/teams/x` never matches `[orgId]`), `tab-bar-015.test.tsx` (US3 AS-1/2, every adult kind, icons, labels, unread on Chat icon, selected mark not colour only, 2× cap, `expectAccessible`), `manage-root.test.tsx` (US3 AS-5/6/7), `home.test.tsx` (US1 AS-4–9, header, sections, empty, no children, per-part error and placeholder, `expectAccessible` light/dark, phone/iPad, largest text), `home-banner.test.tsx` (US1 AS-1/2/3/5, dots vs "n of m" above 7, card labels with position, reduced motion), `schedule-list.test.tsx` (US2 AS-1–7, sibling row "Ava and Ben" opens first child by first name, load more with placeholders, focus and scroll on Back), stack-sim cases in `MT/screens/schedule-stack.test.tsx` (event removed and lost access from Home and from Schedule stay in that stack; coach lost access lands on Manage root), and an FR-002 landing table test `MT/screens/landing-015.test.tsx` (one case per row).
- [x] T006 [P] E2e journeys in `e2e/flows/` with `tags:` naming their areas: `home-015-01-event-back`, `home-015-02-full-schedule`, `home-015-03-account-signout`, `home-015-04-bell-notice`, `manage-015-01-coach-team`, `manage-015-02-coach-admin-check`. New ids not rendered yet go in a `TEMPORARY (stage 4 → 6)` allowlist read by `e2e:validate` (`e2e/runner/pending-ids-015.txt`, block in `e2e/runner/validate.ts`).
- [x] T007 Add the stage-4 exclusions marked `TEMPORARY (stage 4 → 6)`: the new mobile test files from the jest config's ignore list and the typecheck exclude; `family-events.test.ts` from the API integration run. Confirm each new test fails for a missing module or id, not a harness error.

## Phase 3: Lane 1, DB + API (serves US1, US2; FR-007)

- [x] T008 Migration `supabase/migrations/20261210000074_74_family_events.sql`: `app.my_family_events(p_after_at timestamptz, p_after_id uuid, p_limit int, p_at timestamptz default now())` per data-model (stable, security definer, `search_path = ''`, teams from active registrations of `authz.my_active_child_ids()`, `app.team_event_rows` not ended, keyset on `(starts_at, id)`, `p_limit + 1` rows, `team_name`, `org_today`, `children` jsonb in name order); `revoke all … from public; grant execute … to authenticated`.
- [x] T009 Move `supabase/tests/pending-015/101_family_events.sql` into `supabase/tests/database/` (helpers pasted into `00001_helpers.sql`); add `'my_family_events'` to both function lists in `supabase/tests/database/010_catalog_guards.sql` and update the count in their comment.
- [x] T010 [P] Contracts in `packages/contracts/src/api/schedules.ts`: `FamilyEventsQuery`, `FamilyEvent`, `FamilyEventsResponse` exactly as `contracts/api.md`; export from the package index.
- [x] T011 Query `apps/api/src/db/queries/family.ts` (one call to `app.my_family_events`, rows mapped through the existing `toEvent` plus `team`, `orgToday`, `children`; cursor encoded with `MICROS_FORMAT` + `encodeCursor`, decoded with the existing helper, bad cursor → 422 `validation_failed` (`fields.cursor: invalid_cursor`)) and route `apps/api/src/routes/family.ts` (`GET /v1/family/events`, profile gate only, like `child-schedule.ts`); mount in `apps/api/src/app.ts`.
- [x] T012 Remove T007's exclusion for `family-events.test.ts`; run pgTAP and the integration test until green; `scripts/verify --quick`; then create `specs/015-home-tabs/.lane-api-done` as the last step.

## Phase 4: Lane 2, Navigation (US3; FR-001, FR-002, FR-010, FR-011)

- [x] T013 [US3] Five tabs in `T/_layout.tsx`: order Home, Schedule, Chat, Family (`kids`), Manage (`admin`); `href: null` rules per US3 AS-1 (Manage = `admin.orgCount + leagueCount > 0 || teams.count > 0`); icons `home schedule chat family manage`, `tabBarLabelPosition: "below-icon"`, today's underline and 2× cap, Chat unread on the icon with spoken label unchanged; test ids `tab-home tab-schedule tab-chat tab-family tab-manage`; `markLeavingViaTab` stays on `admin` and `kids`; the coach-loses-last-team redirect goes to `/(tabs)/home`; `unstable_settings.initialRouteName = "home"`. Delete the `teams`, `activity`, `account` tab entries.
- [x] T014 [US3] Move route files with `git mv`: `T/teams/**` → `T/admin/teams/**` (its `index.tsx` content becomes the My teams part of T016; `_layout.tsx` deleted, TeamsGate moves to T015); `T/activity/**` → `T/home/activity/**`; `T/account/**` → `T/home/account/**` (keep their inner `_layout.tsx` only if they hold `initialRouteName`; otherwise fold into `T/home/_layout.tsx`). Create `T/home/_layout.tsx` and `T/schedule/_layout.tsx` (native Stack, `headerBackTitle` from `M/ui/navigation.ts`), then create `specs/015-home-tabs/.lane-nav-layouts-done`.
- [x] T015 [US3] Manage gating in `T/admin/_layout.tsx`: drop the stack-wide `AdminGate`; pass `screenLayout` a picker (root: TeamsGate if the adult has teams else AdminGate; `teams/**`: TeamsGate; everything else incl. `orgs`: AdminGate). Stage 4 proved the prop is forwarded (probe in `manage-gate.test.tsx`; `route.name` is the path inside the layout: `index`, `orgs`, `teams/[teamId]/index`, `[orgId]/index`), so no per-file fallback.
- [x] T016 [US3] Manage root `T/admin/index.tsx` → `ManageRoot` in `M/features/coach/ManageRoot.tsx`: My teams (`MyTeams`, id `manage-my-teams`) plus, for admins, the row "Organizations and leagues" (`manage-admin-row`) opening new `T/admin/orgs.tsx` (today's `AdminList`); admin with no teams gets today's Admin root.
- [x] T017 [US3] Paths and landings: in `M/features/schedules/scheduleApi.ts` the guardian scope becomes `{ kind: "guardian"; childId: string; teamId: string; stack?: "kids" | "home" | "schedule" }` (absent = `"kids"`, so today's callers are unchanged), and `M/features/schedules/routes.ts` builds the base path from it (R7); `M/features/schedules/lostAccess.ts` (guardian → own stack root, coach → `/(tabs)/admin`); thin route files `T/{home,schedule}/kids/[childId]/teams/[teamId]/{schedule.tsx,events/[eventId].tsx}` rendering `TeamSchedulePage` / `EventPage` with `stack`; `T/home/chat/[teamId].tsx` (`RoomScreen context="home"`); `setGoneNotice` read by the Home and Schedule roots; every FR-002 row (`M/onboarding/next.ts`, `M/app/index.tsx`, `M/app/invite/accept.tsx`, `M/app/admin-invite/accept.tsx`, `M/features/admin/handleGone.ts`, `T/admin/[orgId]/admins/[membershipId].tsx`, `M/api/query-client.ts`, `T/kids/[childId]/confirm/[inviteId].tsx`, `M/features/registration/RegisterForm.tsx`, `M/features/guardians/LeaveAction.tsx`); every other moved-path reference in the source list above (`openNotice.ts`, `useOriginBack.tsx`, `push/handlers.ts`, `chat/lostAccess.ts`, `chat/ReportPage.tsx`, `coach/*`, `teams/teamLookup.ts`, `chat/TeamChatRow.tsx`, `auth/pendingInvite.ts`, `SignUpPage.tsx`, `kids/index.tsx`, `kids/[childId]/index.tsx`). Notices opened from push land with `home/activity` under them and Home under that. After: `grep -rnE '\(tabs\)/(teams|activity|account)\b' apps/mobile/src` prints nothing.

## Phase 5: Lane 3, Home and Schedule screens (US1, US2; FR-003–FR-009, FR-012, FR-013)

Starts beside lane 1 against the fake API; waits for `.lane-nav-layouts-done` before wiring route files.

- [x] T018 [P] [US1] Data: `familyEvents` in `M/api/keys.ts`; `familyEvents(cursor, limit)` parsing `FamilyEventsResponse` in new `M/features/home/familyApi.ts` (not `scheduleApi.ts`: lane 2 owns it for `Scope`); `M/features/home/useFamilyEvents.ts` (`useInfiniteQuery`, limit 50, `useRefreshOnFocus`, keeps paging while every loaded event is today and a next page exists, R5); `M/features/home/wording.ts` (contracts "Wording": heading date, "n events today", card title with team, "Arrive …", position, `listAnd` names).
- [x] T019 [US1] Home: `M/features/home/{HomeScreen,HomeHeader,Banner,BannerCard,NextUp,HomeChat}.tsx` and `T/home/index.tsx`. Banner per R3 (built as a horizontal `ScrollView`: `FlatList` dropped a card when pages grew; horizontal `FlatList`, `snapToInterval`, peek `t.space.xl`, `disableIntervalMomentum`, dots ≤7 then "n of m", one accessible element per card, reduced motion) and R6 (`accent`/`onAccent`, dots by shape); empty/next-event/no-children states; Next up (two `Row`s + `StatusLabel`, Full schedule → `router.navigate("/(tabs)/schedule")`); Chat (`useChatRooms` first three active, `useChatBadge().showTab`, All chats); avatar initials (`home-avatar`, "Account") → `home/account`, bell (`home-bell`, "Activity") → `home/activity`; per-part `Placeholder`/`ErrorBox`; focus contract; `useScrollToTop` on the scroll view (second tab press scrolls to top); **Add a child** switches to Family and opens Add child over the Family root (`router.navigate("/(tabs)/kids")` then push the add page). Event taps use `where.event({ kind: "guardian", childId, teamId, stack: "home" }, eventId)` from T017. Remove T007's exclusion for `home.test.tsx` and `home-banner.test.tsx`.
- [x] T020 [US2] Schedule: `M/features/home/ScheduleList.tsx` (`SectionList` by `date`, day headings `dayLabel`, `Row` + `StatusLabel`, sibling names, opens first child by first name in the `schedule` stack, `onEndReached` with placeholder rows, empty and no-children boxes (Add a child as in T019), scroll and focus kept on Back, `useScrollToTop`; event taps use `where.event({ kind: "guardian", childId, teamId, stack: "schedule" }, eventId)`) and `T/schedule/index.tsx`. Remove T007's exclusion for `schedule-list.test.tsx`.

## Phase 6: Lane 2 continued, tests and selection (US3; FR-014, SC-004)

- [x] T021 [US3] Remove T007's exclusions for `manage-gate`, `tab-bar-015`, `manage-root`, `landing-015` and the stack-sim cases once T013–T017 land; green.
- [x] T022 [US3] Update the 63 component test files and helpers listed above to the new tab ids and paths; where a test checked a single screen through a tab that is gone, keep the check and reach the screen by its new path. List any test changed for being wrong (not just renamed), with the reason.
- [x] T023 [US3] `e2e/selection/areas.ts`: re-map moved paths (`${T}/admin/teams/**` → coach, its `{schedule,add-practice}.tsx` and `events/**` → schedules, `${T}/home/activity/chat-{room,report}/**` → chat, `${T}/home/{activity,account}/**` → notices), coach globs ordered before the `${ADMIN}/**/teams/*` ones; drop the old `${T}/{teams,activity,account}` globs. `scripts/verify --quick` shows no unmapped file.
- [x] T024 [US3] E2e renames in one scripted pass: `tab-kids`→`tab-family`, `tab-teams`→`tab-manage` (+ My teams), `tab-admin`→`tab-manage` (+ `manage-admin-row` for coach-admin seeds), `tab-activity`→`tab-home` + `home-bell`, `tab-account`→`tab-home` + `home-avatar`, in `e2e/flows/*.yaml`, `e2e/flows/_lib/{open-staff,open-season,sign-out,open-teams}.yaml`, `e2e/flows/_lib/start-signed-in.yaml` (wait for `home-title`) and `e2e/flows/TESTIDS.md`. Then `grep -rnE 'tab-(kids|teams|activity|account|admin)\b' e2e` prints nothing and `pnpm e2e:validate` passes.

## Phase 7: Lane 4, journeys (FR-014, SC-004)

- [x] T025 Rewrite as multi-screen journeys, moving single-screen checks to the component tests of T005/T022 (each moved check named in the flow's header comment): `e2e/flows/nav-01-activity-child-back.yaml`, `nav-02-notice-back.yaml`, `nav-03-child-back-to-kids.yaml`, `nav-04-tab-switch-keeps-stack.yaml`, `coach-us3-01-teams-tab.yaml`, `sched-011-us5-guardian.yaml`, `edge-signout-everywhere.yaml`, the landing checks in `us1-01-signin-code.yaml` and `us1-02-magic-link.yaml`, and `a11y-01-tour.yaml` (adds Home and Schedule, SE xxxl pass for SC-003).
- [x] T026 Shrink `e2e/runner/pending-ids-015.txt` to empty (each screen lane removes its ids as they render); run `scripts/verify --flows home-015-,manage-015-,nav-0,coach-us3-01,sched-011-us5,edge-signout,us1-01,us1-02` (check machine load first).

## Phase 8: Polish (stage 6)

Note (2026-12-11): `loading-states.test.tsx` "Child profile … premise: loaded" fails only inside a loaded full jest run (a second read still pending when `settle` returns), passes 3/3 alone; the page and its reads are unchanged by 015. Same `settle` gap fixed with `waitFor` in `manage-root` (one org) and `schedule-list` (placeholder while paging).

- [x] T027 Remove every `TEMPORARY (stage 4 → 6)` exclusion left (exact edits) and delete `e2e/runner/pending-ids-015.txt` and its block in `e2e/runner/validate.ts`, and the lane marker files.
- [x] T028 Measure `app.my_family_events` on seed data (two children, three teams, a season of events each): `explain analyze` first page and a deep page; record in research R4. Add an index only if the plan shows a sequential scan that matters.
- [ ] T029 VoiceOver pass on Home, banner and Schedule; record it in the PR (constitution XI). Run quickstart.md by hand.
- [x] T030 Add to `docs/release-blockers.md` anything left open (largest-text tours not run, bell unread count).

---

## Dependencies

- T001 first. Phase 2 (T002–T007) before any implementation; T005's `manage-gate` test is written first because it decides T015.
- Lane 1 (T008–T012) and lane 2 (T013–T017) start together after T007. Lane 3 (T018–T020) starts with them against the fake API; T019/T020's route files wait for `.lane-nav-layouts-done` (T014).
- T017 needs T014. T021–T024 need T013–T017. T019/T020 real-API checks need `.lane-api-done`.
- Lane 4 (T025–T026) after lanes 2 and 3. Phase 8 last.

## Parallel examples

- Stage 4: T002, T003, T004, T005 together (one `tester` for DB+API, one for mobile); T006 after T005's ids.
- Stage 5: lane 1 (T008→T012), lane 2 (T013→T017→T021–T024), lane 3 (T018→T019, T020) in one message, separate file boundaries: lane 1 owns `supabase/**`, `packages/contracts/**`, `apps/api/**`; lane 2 owns `T/_layout.tsx`, `T/admin/**`, moved route files, `T/{home,schedule}/_layout.tsx` and `kids/**`/`chat/[teamId]` thin routes, `M/features/{schedules,notices,coach,chat,admin,guardians,registration}/**`, `M/{onboarding,push,api/query-client.ts,auth,app/*accept*}`, `MT/**` except lane 3's new tests, `e2e/**`; lane 3 owns `M/features/home/**`, `T/home/index.tsx`, `T/schedule/index.tsx`, `M/api/keys.ts`.

## Implementation strategy

All three stories are P1 and ship together (one PR). Order of value: lane 1 + T013–T014 + T019 give a working Home (US1); T020 gives Schedule (US2); T015–T017 and T021–T026 finish the tab move (US3). Stop after each lane at `scripts/verify --quick` green.

## Phase 9: Convergence

- [x] T031 Point the four "already" sentences at the new tabs: Kids → Family (`app/invite/accept.tsx`), Admin → Manage (`app/admin-invite/accept.tsx`, `features/staff/wording.ts` `ACCEPT_LEAGUE.alreadyBody`), Teams → Manage (`features/staff/wording.ts` `alreadyOnTeamBody`), with their tests per FR-001, US3 (contradicts)
- [x] T032 Schedule list: show the error box above the list when a refresh fails with rows cached (the 014 rule; footer keeps only the next-page error), with a component test, in `features/home/ScheduleList.tsx` per Edge "Offline or failed load" (partial)
- [x] T033 Next up shows placeholder rows while the first read loads, with a component test, in `features/home/NextUp.tsx` per Edge "Loading" (partial)
- [x] T034 Home keeps paging until it holds two events after today (three when nothing is on today), in `features/home/useFamilyEvents.ts` per plan D5/R5 (partial)
- [x] T035 Contract row Manage: state that a linked Admin page has the Manage root under it (My teams with its Organizations row for a coach-admin), in `spec.md` navigation table per navigation contract (contradicts)
- [x] T036 Spec US1 AS-1 and US2 AS-3 say "display name (preferred name, else first name)" as data-model.md and the app do per US1/AS1, US2/AS3 (contradicts)
- [x] T037 Drop the stale pending-ids line from `e2e/flows/TESTIDS.md` per T027 (unrequested)
