# Tasks: Manage root (UI redo, slice e)

**Input**: `specs/020-manage-root/` (spec.md, plan.md). **Tests**: requested (stage 4).
Paths from the repo root; `M` = `apps/mobile/src`, `A` = `apps/mobile/src/app/(tabs)/admin`, `MG` = `apps/mobile/src/features/manage`, `MT` = `apps/mobile/test`, `F` = `e2e/flows`.
**One implementer**; `[P]` = different files, no open dependency.

## Stage-3 pins found (grep on `main` 707df58, 2026-12-12)

| Pin | Where | Owner |
|---|---|---|
| Tests rendering `@/app/(tabs)/admin/index` | `MT/screens/{manage-root,manage-gate,my-teams,loading-states}.test.tsx` | T005, T006 |
| `my-teams-heading` as the screen's display heading; `manage-admin-row` | tests above; flows `a11y-05-staff-tour`, `coach-notices-01`, `coach-us3-01-teams-tab`, `coach-us3-02-step-down`, `manage-015-01`, `manage-015-02`, `roster-010-us3-coach-roster`, `sched-011-us4-head-coach`, `admin-staff-nav-01-gone`, `admin-staff-us2-03-remove-from-staff`, `_lib/open-teams.yaml` | ids kept; re-run in T024 |
| `org-name-heading` (or the list) right after `tab-manage` | 36 flows + 3 `_lib` steps listed in plan "Flows" | T021 |
| CORE flow `admin-us2-02-accept-confirm` (runs with every PR selection) | `e2e/selection/areas.ts` `CORE` | T021, T023 |
| `RoomContext` union | `M/features/chat/lostAccess.ts` (018 added `"family"`) | T015 |
| Area map: `A/teams/[teamId]/chat.tsx` would fall to the coach rule; `MG/**` unmapped | `e2e/selection/areas.ts`; `e2e/test/selection/areas.test.ts` | T016 |
| `features/coach/MyTeams.tsx` importers | only `features/coach/ManageRoot.tsx` | T013 |
| New names (`manage-title`, `manage-todo`, `manage-search`, `manage-org-`, `manage-team-`, `features/manage`, `open-org-page`) | no hits | — |

## Phase 1: Setup

- [x] T001 Copy this spec dir into the repo as `specs/020-manage-root/`; set `.specify/feature.json`; branch `020-manage-root` off `019-chat-redo`.

## Phase 2: Tests first

- [x] T002 [P] Unit `MT/unit/manage-todo.test.ts` (`MG/todo.ts`) and `MT/unit/manage-search.test.ts` (`MG/search.ts`) per plan "Test plan".
- [x] T003 [P] Fake-API fixtures (append only): an admin of one org with a current and an upcoming season (one with `needsDivisionCount` 2 and a division `noTeamCount` 7), an admin invite and a staff invite `awaiting_confirmation`, two pending staff invites; an admin of two orgs and a league; an office role without `staff.read` — in `MT/fake-api/{admin,seasons,staff,registrations,leagues}.ts` fixture builders or `MT/admin-fixtures.ts`.
- [x] T004 [P] `MT/screens/manage-todo.test.tsx` (AS-3 rows, counts, singulars, targets, absent when none, permissions) and `MT/screens/manage-search.test.tsx` (AS-6/7: groups, cap, Clear, "No matches", targets, lazy registrations read only on first focus, none for coach-only).
- [x] T005 [US1] Rewrite `MT/screens/manage-root.test.tsx`: AS-1 order per adult kind; AS-4 org cards and league rows with counts; AS-5 not fresh → `manage-admin-row` only and **zero** `/v1/admin/*` requests; FR-009 `expectAccessible` light/dark/iPad/largest. Rewrite `MT/screens/my-teams.test.tsx` for the cards and quick actions (AS-2) keeping its grouping, empty and notice cases.
- [x] T006 [US1] Update `MT/screens/manage-gate.test.tsx` (gates unchanged; root's admin parts absent until the check), `MT/screens/loading-states.test.tsx` (Manage root placeholders per part), `MT/screens/scroll-and-repress.test.tsx` (root scroll ref).
- [x] T007 [P] [US1] `section` cases: `MT/screens/admin-org-page.test.tsx` (`section=admins` scrolls and focuses the Admins heading) and `MT/screens/coach-team.test.tsx` (`section=roster`).
- [x] T008 [US1] Stack-sim `MT/screens/manage-stack-020.test.tsx` (plan "Navigation contract" cases).
- [x] T009 (none needed: tests and code landed together) `TEMPORARY (stage 4 → 6)` exclusions only where needed (`apps/mobile/jest.config.js`, `apps/mobile/tsconfig.json`); each new test fails for the right reason.

## Phase 3: Implementation

- [x] T010 [P] [US1] `MG/todo.ts`, `MG/search.ts`, `MG/wording.ts` (plan "Wording"). Green T002.
- [x] T011 [US1] `MG/useManageData.ts`: `fresh` from `queryKeys.mfa` (`mfaApi.status`, `check.fresh`); `useAdminOrgs`, `useAdminLeagues`, `useOrg` per org, `useStaffPage` per org with `staff.read`, `useSeason` per current/upcoming season with `season_setup.read` (TanStack `useQueries` with today's keys), all `enabled: fresh && isAdmin`; registrations (`queryKeys.seasonRegistrations`) only after `searchActivated`. Must not call `useAdminFailure` paths that invalidate `mfa` before fresh.
- [x] T012 [P] [US1] `MG/ToDo.tsx` (rows as `Row`s with `remember` return focus; targets: Registrations `A/[orgId]/seasons/[seasonId]/registrations`, confirm `A/[orgId]/confirm/[inviteId]`, Staff `A/[orgId]/staff`). Green T004 (To do).
- [x] T013 [US1] (D12: the title is a Tappable) `MG/MyTeamsSection.tsx` (today's grouping from `features/coach/MyTeams.tsx`, a `Card` per team: title `Row` `my-teams-row` → `A/teams/[teamId]`, caption, outline Buttons Roster → `A/teams/[teamId]?section=roster`, Schedule → `A/teams/[teamId]/schedule`, Chat → `A/teams/[teamId]/chat` when in `useChatRooms().data?.active`); delete `M/features/coach/MyTeams.tsx`.
- [x] T014 [P] [US1] `MG/OrgSection.tsx` (org cards with Seasons & teams → `A/[orgId]`, Staff → `A/[orgId]/staff`, Admins → `A/[orgId]?section=admins`; league rows → `A/league/[leagueId]` with `LEAGUE.rowSecondLine`) and `MG/Search.tsx` (`TextField`, `Clear` button, results groups, announce counts). Green T004 (search).
- [x] T015 [US1] `A/teams/[teamId]/chat.tsx` (`RoomScreen context="manage"`); `M/features/chat/lostAccess.ts`: `RoomContext` + `"manage"`, `lostRoom("manage")` → `postTeamsNotice(CHAT.lost)` + `router.dismissTo("/(tabs)/admin")`; `A/_layout.tsx`: `<Stack.Screen name="teams/[teamId]/chat" options={{ title: "" }} />`.
- [x] T016 [US1] `e2e/selection/areas.ts`: `area("chat")` for `${T}/admin/teams/*/chat.tsx` before the coach rule; `area("coach", "admin")` for `${M}/features/manage/**`; samples in `e2e/test/selection/areas.test.ts` if it pins per-area samples.
- [x] T017 [US1] `M/features/admin/OrgPage.tsx` + `A/[orgId]/index.tsx` (`section` param: scroll to the Admins card via `onLayout` y, focus its heading); `M/features/coach/CoachTeamPage.tsx` + `A/teams/[teamId]/index.tsx` (`section=roster`). Green T007.
- [x] T018 [US1] `MG/ManageScreen.tsx` composing heading `manage-title`, teams notice, Search, ToDo, MyTeamsSection, OrgSection or `manage-admin-row` (not fresh); `useScrollToTop`; `useReturnFocus` for every opener; `M/features/coach/ManageRoot.tsx` renders it (keep `ManageWaiting`). Green T005, T006, T008.
- [x] T019 Remove T009's exclusions (exact edits); `scripts/verify --quick` green.

## Phase 4: Flows

- [x] T020 [P] [US1] `F/_lib/open-org-page.yaml` (plan D10, revised: called from `_lib/mfa-after-setup.yaml`).
- [x] T021 [US1] (revised by D10: the step sits in `_lib/mfa-after-setup.yaml`; 8 flows edited by hand) Insert the `_lib/open-org-page.yaml` step in every flow of plan "Flows" (scripted pass; for multi-org flows pass `ORG_ID`); then run the grep check of plan "Flows" (no `org-name-heading` wait within 3 steps of `tab-manage` without it); `pnpm --filter @sm/e2e e2e:validate`.
- [x] T022 [P] [US1] `e2e/runner/plans-020.ts` + import in `e2e/runner/plans.ts`; `F/manage-020-01-admin-todo.yaml`, `F/manage-020-02-coach-quick-actions.yaml`; new ids in `F/TESTIDS.md`.
- [x] T023 (ran 2026-12-12, load 5–105 during the run: `manage-020-01`, `manage-020-02`, `admin-us2-02-accept-confirm`, `admin-008b-us1-league-admin`, `admin-008b-us2-dual-role`, `admin-us1-03-mfa-check`, `manage-015-02`, `admin-seasons-us3-02` (2 variants): 9/9 passed; `manage-015-02` re-run after review fix D18) Check `uptime`; under ~30 run `scripts/verify --flows manage-020-01,manage-020-02,manage-015-01,manage-015-02,admin-us2-02-accept-confirm,admin-seasons-us1-01-create-empty,admin-staff-us4-01-staff-page,coach-us3-01-teams-tab`.

## Phase 5: Wrap-up

- [x] T024 (row 35) Row in `docs/release-blockers.md` for 020: the edited admin flows not run before commit (name them), SE runs, the `a11y-02`/`a11y-05` tours on dark/xxxl, VoiceOver pass of the root and search, a device check of the request count on a large org.
- [x] T025 (FR-001 manage-root/manage-gate; FR-002 my-teams/manage-root; FR-003 manage-todo + unit; FR-004 manage-root; FR-005 manage-search + unit; FR-006 manage-stack-020; FR-007 manage-stack-020; FR-008 theme lint, no filled control; FR-009 expectAccessible on three root variants (search results and the section pages are not separately checked: release blocker 35 (c)/(d)); FR-010 flows. The zero-admin-request test: manage-root "check not fresh … no admin read") Self-review: FR-001…FR-010 each have code and a test; the "zero admin requests before a fresh check" test exists.
