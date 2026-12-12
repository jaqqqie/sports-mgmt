# Tasks: Child page (UI redo, slice c)

**Input**: `specs/018-child-page/` (spec.md, plan.md). **Tests**: requested (stage 4).
Paths from the repo root; `M` = `apps/mobile/src`, `K` = `apps/mobile/src/app/(tabs)/kids`, `C` = `apps/mobile/src/features/children`, `MT` = `apps/mobile/test`.
**One implementer**; `[P]` = different files, no open dependency.

## Stage-3 pins found (grep on `main` 707df58 + 016's working tree, 2026-12-12)

| Pin | Where | Owner |
|---|---|---|
| `child-activity-see-all` | flows `nav-04-tab-switch-keeps-stack`, `us2-09-coedit`; tests `child-profile`, `child-activity` | T020, T005 |
| `child-leave`, `leave-*` | flows `us3-04-leave`, `us3-05-managing-leave`; tests `leave`, `leaving-015`, `child-profile` | T020, T006 |
| `next-box-*`, `next-heading`, `next-event`, `next-open`, `next-empty` | flow `sched-011-us5-guardian`; test `next-box.test.tsx` (deleted, replaced) | T020, T004 |
| `next-see-schedule` (kept, now per row) | flow `sched-011-us5-guardian`; tests `next-box`, `schedule-stack` | T004, T007 |
| `SEASONS.title` "Seasons" | `child-seasons.test.tsx`, `child-seasons-team.test.tsx` (grep `"Seasons"`), flows asserting text near `child-seasons-heading` (`reg-009-us1`, `reg-009-us3`) | T007, T020 |
| Details card texts ("First name", "Date of birth") | `child-profile.test.tsx` `[FR-019]` | T005 |
| `RoomContext` union `"chat" \| "admin" \| "activity" \| "home"` | `M/features/chat/lostAccess.ts`; grep `RoomContext` in `MT` (`chat-stack.test.tsx`) | T013 |
| Area map: new `K/chat/[teamId].tsx` would fall to `${T}/kids/**` (kids) | `e2e/selection/areas.ts`; `e2e/test/selection/areas.test.ts` pins sample paths | T016 |
| New names (`child-switch`, `child-next-card`, `child-more`, `child-quick-`, `child-signup-`, `ChildNextCard`, `kids/chat`) | no hits | — |

## Phase 1: Setup

- [x] T001 Copy this spec dir into the repo as `specs/018-child-page/`; set `.specify/feature.json`; branch `018-child-page` off `017-schedule-month`. Confirm 016's `useNeedsYou` and `NeedsYouResponse` exist (`grep -rn "useNeedsYou" apps/mobile/src`); if not, mark T014 skipped and move FR-007 to Out of scope in spec.md. Done: 016 read present (not skipped).

## Phase 2: Tests first (stage 4)

- [x] T002 [P] Unit `MT/unit/child-soonest.test.ts` for `C/soonest.ts` (two teams, tie on date and time by team name, cancelled soonest kept, no items, all `next: null`).
- [x] T003 [P] Fixtures: in `MT/schedules-support.ts` (append) a child with two teams' `childSchedules` items (one cancelled next with `nextOpen`), and in the fake API a 016 needs-you answer naming this child (`MT/fake-api/needs-you.ts` from 016: add a fixture, don't change its handler). Done inline in each test file (no new shared fixture: `schedules-support.ts` and `fake-api/needs-you.ts` unchanged; worlds built from `registrationApi`, `schedulesOn`, `chatOn`, `signUpItem`).
- [x] T004 [P] [US1] `MT/screens/child-next-card.test.tsx` (spec AS-4/5/6, FR-004/005; quick-action targets; Team chat hidden when the team isn't in `active` rooms). Delete `MT/screens/next-box.test.tsx`; its header comment's cases each map to a case here (list them in the new file's header).
- [x] T005 [US1] Rewrite `MT/screens/child-profile.test.tsx`: order of parts (FR-001), switcher (AS-1/2; one child → none; equal names), header and born line (AS-3), Teams & seasons rows (AS-7), sign-up rows (AS-8, FR-007; none → "Not signed up for a season yet."), Guardians unchanged (keep `[US2-10]`, `[FR-023]`, `[US2-1]` cases as they are), More options row (AS-10), FR-013 `expectAccessible` light/dark/iPad/largest. Move `[FR-027]` "latest 5 … See all" to `MT/screens/child-activity.test.tsx` as the full page's newest-first case.
- [x] T006 [P] [US1] `MT/screens/child-more.test.tsx` (heading focus, Activity row → `/(tabs)/kids/[childId]/activity`, Leave rules from `can.*`) and update `MT/screens/leave.test.tsx` for D6 (`dismissTo("/(tabs)/kids")`; several guardians → `back()` + announce).
- [x] T007 [P] [US1] Update `MT/screens/child-seasons.test.tsx` and `child-seasons-team.test.tsx` (heading "Teams & seasons", Registered label, team first, `next-see-schedule` per row, no Next box).
- [x] T008 [US1] Stack-sim `MT/screens/child-page-stack.test.tsx`: the four cases of plan "Navigation contract".
- [x] T009 Add `TEMPORARY (stage 4 → 6)` exclusions only for files that can't compile yet (`apps/mobile/jest.config.js`, `apps/mobile/tsconfig.json`); confirm each new test fails for the right reason. Not needed: tests and code landed together in one lane (no `TEMPORARY` exclusions).

## Phase 3: Implementation

- [x] T010 [P] [US1] `C/soonest.ts` and `C/wording.ts` (`CHILD_PAGE` strings of plan "Wording"). Green T002.
- [x] T011 [P] [US1] `C/ChildSwitcher.tsx` (FilterButton per child from `queryKeys.children`, `+ Add` → `router.push("/(tabs)/kids/add")`, tap → `router.setParams({ childId, registered: "" })`) and `C/ChildHeader.tsx` (`child-heading`, `child-born`, Edit `Button variant="secondary" label="Edit" accessibilityLabel="Edit details"` → today's edit route). `+ Add` is an outline `Button` (plan "Reconciled").
- [x] T012 [US1] `C/ChildNextCard.tsx` (`useChildSchedules` + `soonest`; `Tappable` with one label; `accent`/`onAccent`, text `maxFontSizeMultiplier={2}`; opens `where.event({ kind: "guardian", childId, teamId }, eventId)`; placeholder card; `child-next-empty`) and `C/ChildQuickActions.tsx` (Schedule → `where.schedule(...)`; Team chat → `/(tabs)/kids/chat/[teamId]` when `useChatRooms().data?.active` has the team). Green T004. `ChildQuickActions` lives in `ChildNextCard.tsx` (D14).
- [x] T013 [US1] `K/chat/[teamId].tsx` (`RoomScreen context="family"`, `?at=` as `home/chat/[teamId].tsx`); `M/features/chat/lostAccess.ts`: `RoomContext` gains `"family"`; `lostRoom("family")` → `setGoneNotice(CHAT.lost)` then `router.dismissTo("/(tabs)/kids")`.
- [x] T014 [US1] `C/ChildSignUps.tsx`: 016's `useNeedsYou()` items of kind `season_sign_up` whose `children` include the child; row text + org + `Button variant="secondary" label="Sign up"` → `router.push({ pathname: "/(tabs)/kids/sign-up", params: { c: code } })` (no origin mark: Back returns to the child page). Skip if T001 found no 016 read.
- [x] T015 [US1] `M/features/registration/SeasonsCard.tsx` + `wording.ts` (`SEASONS.title` "Teams & seasons", `registered`, `none`): team-first rows, `StatusLabel tone="positive" text="Registered"`, See schedule per row with a team (`testID="next-see-schedule"`, `where.schedule`), Withdraw/ask unchanged, `ChildSignUps` at the end, none line. `M/features/schedules/NextBox.tsx`: delete the `NextBox` component and `NextBoxFor`; keep `useChildSchedules` and `nextLine`. Green T007.
- [x] T016 [US1] `e2e/selection/areas.ts`: rule `area("chat")` for `${T}/kids/chat/**` placed with the 015 chat rule (before the kids rules); add a sample to `e2e/test/selection/areas.test.ts` if it lists samples per area. Samples added for `kids/chat/[teamId].tsx` and `kids/[childId]/more.tsx`.
- [x] T017 [US1] `K/[childId]/more.tsx` (Screen, heading `child-more-heading` focused on open, Activity `Row` → today's activity route, `LeaveAction`) and `M/features/guardians/LeaveAction.tsx` D6 exits. Green T006.
- [x] T018 [US1] Rewrite `K/[childId]/index.tsx` to compose: registered card, `ChildSwitcher`, `ChildHeader`, `ChildNextCard`, `ChildQuickActions`, `SeasonsCard`, Guardians block (today's code moved as is), More options `Row` (`child-more`, return focus via `useReturnFocus`); scroll to top and focus the heading when `childId` changes. Remove `Detail`, the Details card and `ChildActivitySection`. Green T005, T008.
- [x] T019 Remove T009's exclusions (exact edits); `scripts/verify --quick` green. `scripts/verify --quick` green (pgTAP skipped: leftover local data; no DB change in this slice).

## Phase 4: Flows

- [x] T020 [US1] Edit flows per plan "Flows to edit": `e2e/flows/nav-04-tab-switch-keeps-stack.yaml`, `us2-09-coedit.yaml`, `us3-04-leave.yaml`, `us3-05-managing-leave.yaml`, `sched-011-us5-guardian.yaml`, `reg-009-us1-open-register.yaml` / `reg-009-us3-withdraw-close.yaml` (only if they assert the heading text), `a11y-01-tour.yaml`; then `grep -rnE "next-box-|next-heading|next-event|next-open|child-activity-see-all|child-activity-section" e2e/flows` prints nothing. `a11y-01-tour.yaml` and `reg-009-*` unchanged (D16; they assert ids that stayed, not the heading text).
- [x] T021 [P] [US1] `e2e/runner/plans-018.ts` + import line in `e2e/runner/plans.ts`; `e2e/flows/nav-018-01-child-switch-more.yaml` (`tags: [kids, navigation]`); new ids in `e2e/flows/TESTIDS.md`; `pnpm --filter @sm/e2e e2e:validate` passes.
- [x] T022 Check `uptime`; under load ~30 run `scripts/verify --flows nav-018-01,nav-04-tab-switch-keeps-stack,us2-09-coedit,us3-04-leave,us3-05-managing-leave,sched-011-us5-guardian,reg-009-us3-withdraw-close`. Done 2026-12-12 (load ~4): 7/7 passed on light-iphone15, 887 s total (warm build 23 s). The build predates one review fix (SeasonsCard invalidates needs-you after Withdraw), covered by jest only.

## Phase 5: Wrap-up

- [x] T023 Row in `docs/release-blockers.md` for 018: SE runs of the changed flows, the dark/xxxl `a11y-01-tour` pass for the child page and More options, VoiceOver pass (card label, switcher state), the Roster decision (spec Out of scope).
- [x] T024 Self-review: every FR-001…FR-014 has code and a test; SC-002 walk of plan "Where today's parts go" is in `child-profile.test.tsx`. Done, plus principal-engineer and security-reviewer: security none; principal 6 findings, fixed 1 (flow asserted an id inside the card's accessible element), 2 (Withdraw refreshes sign-ups), 3 (scroll-to-top assertion), 4 (D18), 5 (third scroll in nav-04); 6 (SeasonsCard props) left as is.
