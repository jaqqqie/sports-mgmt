# Research: 015 Home, Schedule list and the five icon tabs

Facts below were read from the code on 2026-12-10 (branch `015-home-tabs` off `main` 8884bf7) unless marked otherwise.

## R1. Route folders: rename the tabs, keep the paths

**Decision:** keep the `kids` folder as the **Family** tab and the `admin` folder as the **Manage** tab: only the title, icon and test id change. Add the `home` and `schedule` tab folders. Move today's `teams/*` into `admin/teams/*`, `activity/*` into `home/activity/*` and `account/*` into `home/account/*`. Delete the `teams`, `activity` and `account` tab folders.

**Rationale:** about 45 source files build `/(tabs)/admin/…` paths and about 20 build `/(tabs)/kids/…` paths (`grep '"/(tabs)/'`, 2026-12-10). Renaming those folders would touch every one of them, plus the notice and push targets, for a word users never see. The moved folders have few references: `teams` ~10 (`features/schedules/routes.ts`, `coach/MyTeams.tsx`, `coach/CoachTeamPage.tsx`, `teams/teamLookup.ts`, `chat/TeamChatRow.tsx`, `schedules/lostAccess.ts`), `activity` ~15 (`notices/openNotice.ts` 6, `activity/[noticeId].tsx` 6, `push/handlers.ts`, `notices/useOriginBack.tsx`, `chat/lostAccess.ts`, `chat/ReportPage.tsx`), `account` a handful. Universal links don't name tab paths (`packages/contracts/src/links.ts` has no `(tabs)`), so no link format changes.

`admin/teams/[teamId]` sits beside `admin/[orgId]`. Expo Router ranks a static segment above a dynamic one, so `teams` never matches `[orgId]`. A stage-4 route test pins this.

**Alternatives:** (a) new `family`/`manage` folders: touches ~65 files for no user-visible gain; rejected. (b) keep Activity and Account as hidden tabs (`href: null`): no tab would be marked as selected while they show, and their roots would have no Back. The spec says they open over Home. Rejected.

## R2. Manage: one stack, a check per page

**Decision:** the `admin` stack loses its stack-wide `AdminGate`. Its `_layout.tsx` passes the navigator's `screenLayout` a wrapper that picks a gate per route:
- `admin/index`: **TeamsGate** (the staff-alerts ask) for an adult with teams, who sees My teams plus, if an admin, one "Organizations and leagues" row. For an admin with no teams, **AdminGate** and today's Admin root.
- `admin/teams/**`: TeamsGate.
- `admin/orgs` (new; today's Admin root list, for coach-admins) and every other `admin/**` route: AdminGate.

**Rationale:** spec FR-010: the two-step check is never asked to see My teams. Today `AdminGate` replaces the whole stack until it's passed. Swapping the stack's root at run time would unmount the stack and lose its history. `screenLayout` wraps each screen in its own gate, so a gated page is a pushed page with Back. Once passed, the check state is shared (the `mfa` query and stored flags), so later pages pass at once. `screenLayout` is in the navigator types expo-router 58.0.33 ships (`build/react-navigation/core/types.d.ts:55`). That the expo-router `Stack` forwards it at run time is **unverified**; the first stage-4 test (`manage-gate.test.tsx`) proves it. If it doesn't, the fallback is a `ManageGate` wrapper rendered by each gated route file (about 30 files, mechanical).

The `tabPress` discard (`markLeavingViaTab`) stays on `admin` and `kids`, which keep their route names.

## R3. The banner: a horizontal list with snapping

**Decision:** a horizontal `FlatList`. Each card is the list width minus a peek (`t.space.xl`) and the gap, `snapToInterval` is that width plus the gap, `decelerationRate="fast"`. `disableIntervalMomentum` keeps each swipe to one card. Dots come from `onMomentumScrollEnd` (`Math.round(x / interval)`). There are 7 dots at most, then "3 of 9" text. Each card is `accessible` with the label of spec AS-2, ending "card n of m". VoiceOver's swipe moves through the cards and scrolls the list (RN's default for accessible children of a horizontal list). The dots are hidden from accessibility. With reduce motion on, `scrollToIndex` runs without animation (`AccessibilityInfo.isReduceMotionEnabled`).

**Alternatives:** `pagingEnabled` pages by the full width, which breaks the peek. `react-native-pager-view` would be a new native dependency and a new build. Rejected.

## R4. The family read: one definer function, keyset paging

**Decision:** `app.my_family_events(p_after_at timestamptz, p_after_id uuid, p_limit int, p_at timestamptz default now())`, `security definer`, `stable`, granted to `authenticated`. It reads:
- teams: `distinct r.team_id from app.season_registration r where r.child_id in (select authz.my_active_child_ids()) and r.status = 'active' and r.team_id is not null`. This is the same rule as `app.my_child_schedules` (migration 69), whose per-child lists SC-002 compares against.
- events: `app.team_event_rows(<those teams>, p_at)` where `not ended`, ordered by `(starts_at, id)`, after the cursor, limited to `p_limit + 1` (to tell if there is a next page).
- per event: the team's name, `app.org_today(t.organization_id, p_at)`, and `children` as `jsonb_agg` of the caller's active children with an active registration on that team, ordered by display name. Display name is `coalesce(preferred_name, first_name)`, as the Kids list shows it.

Paging: the API encodes the last row's `starts_at` with `MICROS_FORMAT` and its `id` through `encodeCursor` (`apps/api/src/db/queries/cursor.ts`). 011's lesson: a cursor that loses microseconds drops rows, and an integration test pins it. The index `team_event_by_team (team_id, starts_at, id)` exists (migration 68). Query time on a realistic family, **measured 2026-12-11 (stage 6, T028)** on local Postgres, idle machine (load 5): pgTAP world `seed_all_011` plus a season of practices (3 a week, to each season's end) on alice's three teams (Navy, Gold, Wim), 127 events in all, 101 visible to alice. `explain analyze` as alice: first page (50 rows) **3.8 ms**; a deep page (keyset after row 100) **2.0 ms**. No index added. The script is not kept in the repo; it ran in one transaction and rolled back.

**Alternatives:** loop over today's per-child endpoints on the phone: N×M requests, and no paging across teams. Rejected (spec FR-007).

## R5. Home's data

- **Events:** `useInfiniteQuery` on the family read (limit 50). The banner holds the events whose `date === orgToday`. Next up holds the first two events after the banner events, or after the one "next event" card when nothing is on today. Home fetches more pages while every loaded event is today and there is another page, so the banner has no cap (spec edge case "Many events today").
- **Chat:** `useChatRooms` (`features/chat/useChatRooms.ts`, the `queryKeys.chatRooms` cache the Chat tab already fills): the first three of `active`. The section shows when `useChatBadge().showTab`, the same rule as the tab.
- **Heading:** the phone's date (`"Saturday, Dec 12"`) and "2 events today" / "1 event today" / "Nothing on today". The count is the number of banner cards.
- **Avatar:** initials from `me.profile` (first letters of first and last name). Spoken "Account".
- **Refresh:** `useRefreshOnFocus` on each query, as every list screen does.

## R6. Colours: the banner uses the accent

**Decision:** the banner's background is `accent`, its text `onAccent`. Secondary lines are `onAccent` too, set apart by size and weight. Page dots are filled for the current card and outlined for the others (shape, not colour). No new colour roles.

**Rationale:** the accent is today's one strong colour, already checked against `onAccent` in light and dark, and `withAccent` keeps the pair readable for any org colour. When users pick colours later, the banner follows their accent. A Scoreboard-style navy would need new roles the owner deferred.

## R7. Leaving an event page opened over Home or Schedule

The guardian `Scope` gains `stack: "kids" | "home" | "schedule"`. `features/schedules/routes.ts` builds the guardian base path from it:
- `/(tabs)/kids/[childId]/teams/[teamId]`
- `/(tabs)/home/kids/[childId]/teams/[teamId]`
- `/(tabs)/schedule/kids/[childId]/teams/[teamId]`

The `home` and `schedule` folders get thin route files for the guardian's `events/[eventId]` and `schedule` pages, reusing `EventPage` and `TeamSchedulePage`. Then:
- `eventRemoved` (`dismissTo(where.schedule(scope))`) replaces the event page with the team's schedule in the same stack, as it does in Kids today.
- `lostAccess` for a guardian does `dismissTo` the stack's own root (`/(tabs)/kids`, `/(tabs)/home` or `/(tabs)/schedule`) instead of always Kids. `setGoneNotice` is read by the Home and Schedule roots as well as Kids.
- For a coach, `lostAccess` goes to `/(tabs)/admin` (My teams) instead of `/(tabs)/teams`.

Stack-simulation tests (`test/stack-sim.ts`) cover both exits from both new stacks.

## R8. Tab bar

Icons with labels under them (`tabBarLabelPosition: "below-icon"`), using the 014 `Icon` names `home`, `schedule`, `chat`, `family`, `manage`, and `bell` for Home's bell (all present in `src/ui/icons.ts`). The label keeps today's `adjustsFontSizeToFit` and the 2× cap. The selected tab keeps today's marks: its colour and the underline under its label (not colour alone). The chat unread count moves onto the icon's corner, with the spoken label unchanged ("Chat, 3 unread"). The bar's height is computed as today, plus the icon size.

## R9. Tests: what moves where

From `grep -rl` on 2026-12-10: flows tapping `tab-kids` 12, `tab-teams` 8, `tab-chat` 4, `tab-activity` 21, `tab-account` 11, `tab-admin` 42 (shared `_lib` helpers included), and 35 component test files naming old tabs or paths.
- **Rename only** (the flow is a journey already; it gets new tab ids, and for Activity or Account the avatar or bell tap): admin, staff, seasons, teams, rosters, registration, chat and guardian-invite flows.
- **Rewrite as journeys** (FR-014): `nav-01…04`, `coach-us3-01-teams-tab`, `sched-011-us5-guardian`, `edge-signout-everywhere`, the landing checks in `us1-01`/`us1-02`, and `a11y-01-tour` (it visits Home and Schedule now).
- **New journeys:** `home-015-01-event-back`, `home-015-02-full-schedule`, `home-015-03-account-signout`, `home-015-04-bell-notice`, `manage-015-01-coach-team`, `manage-015-02-coach-admin-check`.
- **New component tests:** `home.test.tsx`, `home-banner.test.tsx`, `schedule-list.test.tsx`, `tab-bar-015.test.tsx`, `manage-root.test.tsx`, `manage-gate.test.tsx`, plus `stack-sim` cases.
- **Area map:** a new `home` area for `src/app/(tabs)/home/**`, `src/app/(tabs)/schedule/**` and `src/features/home/**`. The moved `teams` and `activity` route paths are re-mapped to the `coach` and `notices` areas (ADR 0012: an unmapped file fails `--quick`).

## R10. What a removed tab test id breaks

`e2e/flows/TESTIDS.md` and `e2e/flows/_lib/*` name the tab ids. Stage 3 greps for the six old ids and gives each hit to the lane that owns the file. There is no temporary allowlist: every flow changes in the same lane as the tab bar.
