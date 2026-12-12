# Implementation Plan: Manage root (UI redo, slice e)

**Branch**: `020-manage-root` (stacked on `019-chat-redo`) | **Date**: 2026-12-12 | **Spec**: [spec.md](spec.md) | **Plan auto-approved (owner's overnight rule)**

## Summary

One Manage root for coaches and admins: heading, search (admins), To do (admins), My teams cards with Roster/Schedule/Chat, and an org section (per org: Seasons & teams, Staff, Admins with counts; per league a row). **No server change**: every count and search result comes from today's reads, read only when the admin's check is fresh. New code in `apps/mobile/src/features/manage/`. Riskiest part: an admin of one org no longer lands on the org page, so 36 phone flows and 3 shared `_lib` steps that wait for the org page or the Admin list after tapping Manage need one extra step (a shared `_lib` step, below).

## Technical Context

TypeScript ~6.0; Expo SDK 58, Expo Router 58.0.33, TanStack Query. No new dependencies. Testing: jest-expo + stack simulation; Maestro journeys and flow edits.

## Constitution Check

| Principle | How this plan meets it |
|---|---|
| I Tenant isolation | No new read. Every admin read is today's, authorized server-side per org (`requireAdminArea` / `requirePermission`, aal2 via the `authz` functions); the root only reads orgs the adult administers (`GET /v1/admin/orgs`). |
| II Data minimization | Search shows names already on the Registrations and Staff pages, to the same people, behind the same permissions; nothing is stored. |
| Admin authentication (Additional Constraints) | Admin data is read only after a fresh check (`GET /v1/mfa` `check.fresh`); an admin-only root stays behind `AdminGate`; a coach's root never asks. |
| VI | The Chat quick action opens today's team room. |
| XI | Every row and quick action is a button with a spoken name ("Roster, 3rd–4th Navy"); `expectAccessible` light/dark/iPad/largest; VoiceOver pass in release blockers. |
| XIII | Phone only (canvas's phone board). |
| III, IV, V, VII, VIII, IX, X, XII | Not touched. |

No violations.

## Decisions

| # | Decision | Why (one line) |
|---|---|---|
| D1 | *Decided overnight:* one root for all; admin-of-one-org lands on it, the org page one tap down | the canvas's single Manage root; three root variants would triple tests and flows |
| D2 | *Decided overnight:* To do counts from `SeasonDetail` (`registration.needsDivisionCount + Σ divisions[].noTeamCount`), `OrgDetail.openInvites` and `StaffPage.invites` | existing reads, already cached for the pages the rows open; the registrations list is heavier and only search needs it |
| D3 | *Decided overnight:* admin parts read only when `mfa.check.fresh`; else today's "Organizations and leagues" row | admin reads answer 403 `mfa_required` without a fresh check; the coach's root must never trigger the check |
| D4 | *Decided overnight:* search is client-side over current/upcoming seasons' `SeasonDetail` + registrations + My teams, registrations read lazily on first focus | orchestrator rule: existing reads unless a new read is clearly worth it; a server search is a follow-up |
| D5 | *Decided overnight:* no search for coach-only adults | their teams are on screen; roster search needs per-team reads |
| D6 | *Decided overnight:* new code in `apps/mobile/src/features/manage/`, mapped in `areas.ts` to areas `coach, admin` | one owner folder for the root; `features/coach/**` and `features/admin/**` keep their pages |
| D7 | *Decided overnight:* "Seasons & teams" opens the org page at its top; only "Admins" uses `?section=admins` | flows and users land on the org page as they did; the Seasons card is the first card there |
| D8 | *Decided overnight:* coach Chat via a thin route `admin/teams/[teamId]/chat.tsx` (`RoomScreen context="manage"`) | ADR 0021: a screen reachable from more than one tab gets a route in each stack |
| D9 | *Decided overnight:* the "Organizations and leagues" row and `admin/orgs` stay for the not-fresh case | keeps `manage-015-02-coach-admin-check` and the check-on-demand path of 015 |
| D10 | *Decided overnight:* flows reach the org page through a new `e2e/flows/_lib/open-org-page.yaml` | one place to change if the root changes again |

## Contracts (reads only; no new endpoint)

| Part | Read (route) | Hook / query key | Permission (server) | Tables read under RLS by the route |
|---|---|---|---|---|
| visibility, teams | `GET /v1/me` | `queryKeys.me` | profile | unchanged (015) |
| fresh check | `GET /v1/mfa` | `queryKeys.mfa` (`mfaApi.status`) | profile | unchanged (002) |
| My teams | `GET /v1/teams` | `useMyTeams` / `queryKeys.myTeams` | own teams | unchanged (006) |
| Chat shown? | `GET /v1/chat/rooms` | `useChatRooms` / `queryKeys.chatRooms` | profile | unchanged (012) |
| org list | `GET /v1/admin/orgs`, `GET /v1/admin/leagues` | `useAdminOrgs`, `useAdminLeagues` | admin area (fresh) | unchanged (002, 008b) |
| org card, admin invites | `GET /v1/admin/orgs/{orgId}` | `useOrg(orgId)` / `queryKeys.org` | `requireAdminArea` | unchanged |
| staff count, staff invites | `GET /v1/admin/orgs/{orgId}/staff` | `useStaffPage(orgId)` / `queryKeys.staff(orgId)` | `staff.read` | unchanged (006) |
| sign-ups count, teams for search | `GET /v1/admin/orgs/{orgId}/seasons/{seasonId}` (current + upcoming items of `OrgDetail.seasons`) | `useSeason(orgId, seasonId)` / `queryKeys.season` | `season_setup.read` | unchanged (004) |
| players and families for search | `GET /v1/admin/orgs/{orgId}/seasons/{seasonId}/registrations` | `useSeasonRegistrations` / `queryKeys.seasonRegistrations` | `registrations.read` | unchanged (009) |

Requests when an admin of one org (one current and one upcoming season) opens Manage with a fresh check: `me`, `mfa`, `teams` (if a coach), `chat/rooms` (if a coach), `admin/orgs`, `admin/leagues`, `admin/orgs/{id}`, `staff`, 2 × `seasons/{id}` = **9–11**, each already the read of a page one tap away; refetch on focus as every screen (`useRefreshOnFocus`). Search adds 2 registrations reads once. *Decided overnight: acceptable for v1; if a large org shows lag, a single `app.my_manage_summary()` read is the follow-up.*

Names printed: org, league, season, team names; admins' and staff invitees' names; children's and guardians' names in search. The caller reads each today on the page the row opens (feature skill 5).

## Files

```text
apps/mobile/src/features/manage/
├── ManageScreen.tsx       # NEW root: heading, notice, Search, ToDo, MyTeamsSection, OrgSection / admin row
├── useManageData.ts       # NEW: fresh flag; orgs, leagues; per-org OrgDetail, StaffPage, SeasonDetail (useQueries); permissions
├── ToDo.tsx               # NEW (D2 rows; "To do · n")
├── todoRows.ts            # NEW pure: rows from OrgDetail/StaffPage/SeasonDetail[] (D13)
├── MyTeamsSection.tsx     # NEW: cards + quick actions (from today's MyTeams grouping)
├── OrgSection.tsx         # NEW: org cards, league rows
├── Search.tsx             # NEW: TextField, results, Clear
├── searchResults.ts       # NEW pure: match + group + cap 20 (D13)
├── nav.ts                 # NEW: where each control leads
├── section.ts             # NEW: useOpenAtSection (FR-007)
└── wording.ts             # NEW: MANAGE strings
apps/mobile/src/features/coach/ManageRoot.tsx   # ManageRoot → renders ManageScreen; keep ManageWaiting (used by _layout)
apps/mobile/src/features/coach/MyTeams.tsx      # DELETE: its only importer is ManageRoot.tsx (grep 2026-12-12); grouping moves to MyTeamsSection, tests to my-teams.test.tsx
apps/mobile/src/features/coach/CoachTeamPage.tsx  # section=roster: scroll + focus Roster heading
apps/mobile/src/features/admin/OrgPage.tsx      # section=admins: scroll + focus Admins heading
apps/mobile/src/app/(tabs)/admin/[orgId]/index.tsx, teams/[teamId]/index.tsx  # pass `section` param
apps/mobile/src/app/(tabs)/admin/teams/[teamId]/chat.tsx   # NEW: RoomScreen context="manage"
apps/mobile/src/app/(tabs)/admin/_layout.tsx    # Stack.Screen "teams/[teamId]/chat" title ""; ManageGate: `teams/**` already TeamsGate
apps/mobile/src/features/chat/lostAccess.ts     # RoomContext + "manage"; lostRoom("manage") -> postTeamsNotice(CHAT.lost); dismissTo("/(tabs)/admin")
e2e/selection/areas.ts   # `${T}/admin/teams/*/chat.tsx` -> chat (before the coach rule); `${M}/features/manage/**` -> coach, admin
e2e/flows/_lib/open-org-page.yaml   # NEW (D10, revised: called from _lib/mfa-after-setup.yaml)
```

## Wording (new strings)

| Where | Text |
|---|---|
| Heading | `"Manage"` |
| Search | label `"Search players, teams and families"`; `"Clear"`; groups `"Players"`, `"Families"`, `"Teams"`; none `"No matches"`; announced `"3 players, 1 family, 2 teams"` |
| Result lines | player `"Leo Ortega"`, `"3rd–4th Navy · Fall 2027"` / `"No team · Fall 2027"`; family `"Priya Ortega"`, `"Guardian of Leo Ortega"`; team `"3rd–4th Navy"`, `"<division> · <season>"` |
| To do | heading `"To do · 3"`; `"Fall 2027: 9 sign-ups with no team"` / `"…: 1 sign-up with no team"`; `"Confirm Sam Ortega"`; `"2 staff invites waiting for an answer"` / `"1 staff invite waiting for an answer"`; org name as the second line when several orgs |
| My teams | heading `"My teams"` (`MY_TEAMS.title`); buttons `"Roster"`, `"Schedule"`, `"Chat"`; spoken `"Roster, <team>"` etc. |
| Org card | rows `"Seasons & teams"` / `"2 seasons"` (`"1 season"`); `"Staff"` / `"12 people"` (`"1 person"`); `"Admins"` / `"3 admins"` (`"1 admin"`) |
| Not fresh | today's `"Organizations and leagues"` |

## Test ids

New: `manage-title`, `manage-search`, `manage-search-clear`, `manage-results`, `manage-result-player-<registrationId>`, `manage-result-family-<registrationId>-<n>`, `manage-result-team-<teamId>`, `manage-no-matches`, `manage-todo`, `manage-todo-signups-<seasonId>`, `manage-todo-confirm-<inviteId>`, `manage-todo-staff-invites-<orgId>`, `manage-team-card-<teamId>`, `manage-team-roster-<teamId>`, `manage-team-schedule-<teamId>`, `manage-team-chat-<teamId>`, `manage-org-<orgId>`, `manage-org-seasons-<orgId>`, `manage-org-staff-<orgId>`, `manage-org-admins-<orgId>`, `manage-league-<leagueId>`. Kept: `manage-my-teams`, `my-teams-heading` (now a section heading), `my-teams-row` (each card's title button), `my-teams-empty`, `my-teams-notice`, `manage-admin-row`, `manage-loading`, `manage-load-error`.

## Navigation contract

As spec. Stack-sim cases (`apps/mobile/test/screens/manage-stack-020.test.tsx`, new): Chat quick action → room → lost room → `[admin]` with the notice; Roster (`teams/T?section=roster`) → Back → `[admin]`; Admins row → `[orgId]?section=admins` → Back; a To do confirm → confirm page → confirm (today's exit) stays in the Manage stack.

## Test plan

- **Unit, new**: `apps/mobile/test/unit/manage-todo.test.ts` (`todo.ts`: counts, singulars, permissions, several orgs) and `manage-search.test.ts` (`search.ts`: case-insensitive substring, groups, cap 20, dedupe of a team in both My teams and admin data → admin page).
- **Component, rewrite** `apps/mobile/test/screens/manage-root.test.tsx` (US1 AS-1…7 for each adult kind; fresh vs not; FR-009) and `my-teams.test.tsx` (cards, quick actions, empty, notice, grouping); **update** `manage-gate.test.tsx` (root still TeamsGate/AdminGate by teams; the root's admin parts don't render before the check), `loading-states.test.tsx` (Manage root placeholders), `scroll-and-repress.test.tsx` (root scroll ref).
- **Component, new**: `apps/mobile/test/screens/manage-search.test.tsx` (AS-6, lazy registrations read count), `manage-todo.test.tsx` (AS-3 with the fake admin API: `apps/mobile/test/fake-api/admin.ts`, `seasons.ts`, `staff.ts`, `registrations.ts` fixtures), a `section=admins` case in `admin-org-page.test.tsx` and a `section=roster` case in `coach-team.test.tsx` (FR-007).
- **Unchanged, re-run**: `admin-root.test.tsx`, `admin-league-root.test.tsx`, `standalone-org.test.tsx` (they render `admin/orgs` and the org page directly), `tab-bar-015.test.tsx`, `landing-015.test.tsx` (admin invite accepted → Manage: still the Manage tab).
- **Phone journeys, new**: `e2e/flows/manage-020-01-admin-todo.yaml` (`tags: [admin, registration, staff]`: admin of one org; To do sign-ups row → Registrations → Back (focus row) → Staff row → Back) seeded in `e2e/runner/plans-020.ts` from 010's no-team registrations seed (`roster-010-us2-no-team-assign`); `e2e/flows/manage-020-02-coach-quick-actions.yaml` (`tags: [coach, schedules, chat]`: Schedule → Back, Chat → Back) from 011's head-coach seed (as `manage-015-01-coach-team`).
- **Flows (riskiest part; grep on `main` 2026-12-12)**: every flow that taps `tab-manage` and then waits for `org-name-heading`, `admin-org-list`, `admin-orgs-title`, `org-league` or `org-activity-card` (directly or after `_lib/mfa-check.yaml` / `mfa-*-setup`) inserts `- runFlow: _lib/open-org-page.yaml` (waits `manage-title`, taps `manage-org-seasons-.*` or the named org's `manage-org-seasons-${ORG_ID}`, waits `org-name-heading`). Files: `_lib/open-season.yaml`, `_lib/open-staff.yaml`, `_lib/open-teams.yaml`, `a11y-02-admin-tour`, `a11y-03-seasons-tour`, `admin-008b-us2-dual-role`, `admin-edge-limit`, `admin-nav-01-notice-to-confirm`, `admin-nav-02-removed-while-open`, `admin-seasons-edge-limit`, `admin-seasons-nav-01-wizard`, `admin-seasons-nav-02-removed-while-open`, `admin-seasons-us1-01-create-empty`, `admin-seasons-us1-02-validation`, `admin-seasons-us1-03-status-order`, `admin-seasons-us2-01-copy`, `admin-seasons-us3-01-edit-remove`, `admin-seasons-us3-02-archive-restore-delete`, `admin-seasons-us3-03-conflict`, `admin-staff-nav-01-gone`, `admin-staff-us1-02-head-taken`, `admin-staff-us2-01-assign`, `admin-staff-us2-02-swap-remove`, `admin-staff-us4-01-staff-page`, `admin-us1-01-first-admin-passkey`, `admin-us1-02-totp-fallback`, `admin-us1-03-mfa-check`, `admin-us2-01-invite-coadmin`, `admin-us2-02-accept-confirm` (CORE), `admin-us2-03-revoke-reshare`, `admin-us2-05-remove`, `admin-us2-06-leave`, `admin-us2-07-last-admin`, `admin-us3-02-coadmin-reset`, `admin-us3-03-lockout`, `coach-notices-01`, `coach-us3-01-teams-tab`, `manage-015-02-coach-admin-check`, `sched-011-us4-head-coach`. Flows waiting for `my-teams-heading` / `my-teams-row` / `manage-admin-row` keep working (ids kept): `a11y-05-staff-tour`, `coach-us3-02-step-down`, `manage-015-01-coach-team`, `roster-010-us3-coach-roster`, `admin-staff-us2-03-remove-from-staff`; re-run them. Also every `office-*` and `admin-008*` / league flow: `grep -lE "tab-manage" e2e/flows/*.yaml` and read each hit's next wait. After: a script check that no flow waits for `org-name-heading` within 3 steps of `tab-manage` without the `_lib` step.
- `--flows` before commit (check `uptime`): `manage-020-01,manage-020-02,manage-015-01,manage-015-02,admin-us2-02-accept-confirm,admin-seasons-us1-01-create-empty,admin-staff-us4-01-staff-page,coach-us3-01-teams-tab` (8). The rest of the edited flows run only in the release check (`scripts/verify --all`): listed in the release-blockers row.

## Reconciled with 016–019 (2026-12-12, on base `019-chat-redo` e823fdc)

- **016 (Needs you)** left admin and staff acceptances to this slice's To do: they are the "Confirm <name>" rows, from `OrgDetail.openInvites` and `StaffPage.invites` with status `awaiting_confirmation` (one row per invite even when both reads list it), shown with `staff.manage`. The confirm page is today's `[orgId]/confirm/[inviteId]` for both kinds; its exit (`dismissTo [orgId]`) replaces the confirm page with the org page when the org page is not under it (expo-router `POP_TO`), so the Manage stack becomes `[root, org page]`.
- **018 (child page)** added `"family"` to `RoomContext` (`features/chat/lostAccess.ts`); 020 adds `"manage"` beside it. 018's quick actions (outline `Button`s with a spoken "<action>, <team>") are the pattern for the team cards' Roster / Schedule / Chat; `useChatRooms` gained an `enabled` option (the root reads rooms for a coach only).
- **019 (chat room)** redid the room but kept `RoomScreen({ teamId, context })`: the new Manage route renders it unchanged.
- **017** touches nothing here. `e2e/selection/areas.ts`: 018's `kids/chat` rule stays; 020 adds its chat rule before the coach rule and maps `features/manage/**` to coach + admin.

## Decided overnight while building (2026-12-12)

| # | Decision | Why |
|---|---|---|
| D10 (revised) | The shared step `_lib/mfa-after-setup.yaml` ends with the new `_lib/open-org-page.yaml`, which reproduces the old landing: on the Manage root of an admin of exactly ONE org or league it taps that org's Seasons & teams (or the league row); anywhere else it does nothing. The root's Screen id says which case it is: `manage-root-loading` (admin lists loading), `manage-root-one`, else `manage-root`. | Absorbs the ~35 flows that tap Manage then set up the second step (and `_lib/open-season`, `_lib/open-staff`, `_lib/open-team`) with no edit. Only 8 flows changed by hand: 6 that reach the org page after `_lib/mfa-check.yaml` or a re-tap of Manage (`admin-nav-01`, `admin-seasons-nav-01`, `admin-us1-02`, `admin-us1-03`, `admin-us3-02`, `a11y-02`), and the 2 multi-org flows rewritten for the root (`admin-008b-us2-dual-role`, `admin-seasons-us3-02`). The simpler "rows lead straight to the old landing" was not enough: the root must still show first (brief), so something has to tap. |
| D3 (revised) | The root never requests `GET /v1/mfa`. It reads the check from the phone's cache (`enabled: false`): an admin-only root is behind `AdminGate`, which has read it; a coach who is also an admin sees the admin parts once any gate this session has seen a fresh check (and the expiry has not passed), else the row "Organizations and leagues". A `403 mfa_required` on a root read re-reads the status so the root falls back to the row. | 015's rule that a coach's Manage asks nothing and reads nothing admin (manage-gate tests, `mfaCalls == []`) stays true. |
| D11 | `isOnlyOrg` is gone: a deleted season (`handleSeasonGone`) and lost registrations access always `dismissTo` `[orgId]`. | The org page is never the Manage root now. |
| D12 | A team card's title is a `Tappable` (team name + caption + chevron) inside the `Card`, keeping 015's id `my-teams-row` and spoken text "<team>, <caption>"; not a `Row` (a bordered box inside a bordered card). | Flows tap `my-teams-row` by that text; restraint. |
| D13 | Pure modules are `todoRows.ts` and `searchResults.ts` (the draft's `todo.ts` / `search.ts` clash with `ToDo.tsx` / `Search.tsx` on the case-insensitive macOS file system). | Typecheck refused the pair. |
| D14 | The coach team page registers `useScrollToTop` (its scroll view ref is needed for `section=roster`); the org page already did. | One ref for both uses. |
| D15 | To do shows the 014 placeholder while its reads load and the error box (Try again re-reads the failed ones) when one failed; a 404 on an org's read is today's "no longer an admin" (`handleOrgGone`), a season deleted elsewhere just drops out (never `handleSeasonGone`'s navigation from the root). | Edge cases "Loading", "Failed reads", "Lost access". |
| D16 | Search reads a season's registrations only when `SeasonDetail.registration.can.seeRegistrations` (the server's own "there is a list to see"). | No read that would answer nothing or 404. |
| D18 | (review) `admin/orgs` (today's Admin list, opened by the not-fresh row) always shows the list, even for one org or league: drawing the org page there put it under route `orgs`, so a later `dismissTo [orgId]` (deleted season, lost registrations access) stacked a second copy. | Principal review finding 1. |
| D19 | (review) The root's "fresh" is the gate's rule (`check.fresh` from the server, no phone-clock comparison); To do treats a 410 (season deleted elsewhere) like a 404: no error box. | Principal review findings 3, 4. |
| D17 | In the org section, league rows come first, then org cards (each in name order), as today's Admin list. | Same order admins know. |

## Cross-slice file overlaps

- `apps/mobile/src/features/chat/lostAccess.ts`: 018 added `"family"`; 020 adds `"manage"`.
- `e2e/selection/areas.ts`: 018's `kids/chat` rule; 020's two rules. Keep both in the 015 block, chat rules before coach.
- `apps/mobile/src/app/(tabs)/admin/_layout.tsx`: only 020 edits it among these slices.
- `e2e/runner/plans.ts`, `e2e/flows/TESTIDS.md`, `docs/release-blockers.md`: one line each.

## Risks

- **~40 flow edits** with only 8 run before commit (owner: no full PR check). Mitigation: one `_lib` step, `e2e:validate`, the grep check above, and a release-blockers line naming the unrun edited flows.
- **Admin reads on a coach's root** before a fresh check would answer 403 and could trip `useAdminFailure` (which invalidates `mfa`): `useManageData` must not enable any admin query until `fresh` (D3); a component test asserts zero admin requests when not fresh.
- **Request count** (9–11 on open): measured in the component test (fake request log); a summary read is the follow-up if it lags on a device.

## Complexity Tracking

None.
