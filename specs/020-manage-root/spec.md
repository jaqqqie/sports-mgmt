# Feature Specification: Manage root (UI redo, slice e)

**Feature Branch**: `020-manage-root`

**Created**: 2026-12-12 (drafted overnight; owner pre-approved every decision, each marked "Decided overnight:")

**Status**: Draft, gate auto-approved by the owner's overnight rule (2026-12-12)

**Input**: Owner brief 2026-12-12, slice e. Design canvas board "Final-Manage", for **layout and content only**. Today's look (theme roles, 014 blocks). 016 left admin and staff acceptances to this slice's To do ("Manage's 'To do' is its place").

## Why (from the code, 2026-12-12)

Today the Manage tab's root (`apps/mobile/src/features/coach/ManageRoot.tsx`, 015) is one of three screens:
- a coach: **My teams** (rows grouped by org and season; a row opens the coach team page);
- an admin with no team: today's **Admin root** behind the two-step check: the org page itself when the adult administers exactly one org or league (`AdminRoot` → `OrgPage`), else a list of leagues and organizations;
- both: My teams plus one row "Organizations and leagues" opening the Admin root behind the check.

Nothing tells an admin what is waiting (sign-ups with no team; 025: invites to confirm no longer exist) without opening each season and the Staff page; a coach reaches a team's schedule or chat in three taps (team page, then a card, or the Chat tab).

Existing reads this slice uses (no new endpoint): `GET /v1/me`, `GET /v1/mfa`, `GET /v1/teams` (My teams), `GET /v1/admin/orgs`, `GET /v1/admin/leagues`, `GET /v1/admin/orgs/{orgId}` (`OrgDetail`: seasons, admins, open admin invites, permissions), `GET /v1/admin/orgs/{orgId}/staff` (`StaffPage`: people, open staff invites), `GET /v1/admin/orgs/{orgId}/seasons/{seasonId}` (`SeasonDetail`: divisions with teams, `noTeamCount`, registration `needsDivisionCount`), `GET /v1/admin/orgs/{orgId}/seasons/{seasonId}/registrations` (child names, guardian names, team), `GET /v1/chat/rooms`.

## User Scenarios & Testing *(mandatory)*

### User Story 1: One Manage root for coaches and admins (Priority: P1)

Dana coaches 3rd–4th Navy and is an admin of the Boerne Youth Chargers. Dana taps **Manage**. The screen says **Manage**. A search field "Search players, teams and families". **To do**: "Fall 2027: 9 sign-ups with no team", "2 staff invites waiting for an answer". **My teams**: a card per team, "3rd–4th Navy", "Head coach · Fall 2027 · In season", with **Roster**, **Schedule** and **Chat**. **Boerne Youth Chargers**: rows **Seasons & teams** ("2 seasons"), **Staff** ("12 people"), **Admins** ("3 admins").

**Why this priority**: it's the slice.

**Independent Test**: jest-expo component tests with the fake API for each kind of adult (coach only; admin only of one org; admin of two orgs and a league; coach and admin with and without a fresh check; an office role without `staff.read`). Two phone journeys: an admin's To do row → Registrations → Back, then Staff → Back; a coach's Schedule and Chat quick actions → Back.

**Acceptance Scenarios**:

1. **Given** any adult who sees Manage, **When** they tap it, **Then** the root shows the heading "Manage" and, in order, the parts that apply: search (AS-6), To do (AS-3), My teams (AS-2), then one card per org and one row per league they administer (AS-4). An admin with no team meets today's two-step check first (as today); a coach never does to see the root.
2. **Given** a coach, **Then** My teams shows one card per team (today's teams read, the same grouping: org name when several, season line "Fall 2027 · In season"), each card with the team's name (tapping it opens today's coach team page), today's caption (`myTeamCaption`), and three outline buttons: **Roster** (the coach team page, scrolled to its Roster card), **Schedule** (today's coach team schedule), **Chat** (the team's room, in the Manage stack; shown only when the coach is in the room, today's rooms read). Today's empty text ("You're not on a team right now. …") when there's none.
3. **Given** an admin whose check is fresh, **Then** **To do** lists, per org they administer, from existing reads: (a) per current or upcoming season with `registrations.read`: "<Season>: <N> sign-ups with no team" when N > 0, N = registrations needing a division + placed registrations with no team (`SeasonDetail`), opening today's Registrations page for that season; (b) *(Changed by 025 (2026-12-20): removed: the "Confirm <name>" rows, since no invite waits for confirmation.)* (c) open staff invites not yet answered, when any: "<N> staff invites waiting for an answer" ("1 staff invite …"), opening today's Staff page. The heading reads "To do · <total rows>". No rows: the section is absent.
4. **Given** an admin whose check is fresh, **Then** each org they administer has a card headed by its name with rows: **Seasons & teams** ("<N> seasons", non-archived) opening today's org page; **Staff** ("<N> people") opening today's Staff page, only with `staff.read`; **Admins** ("<N> admins") opening today's org page scrolled to its Admins card. Each league they administer is a row with its name and today's second line (`LEAGUE.rowSecondLine`) opening today's league page.
5. **Given** a coach who is also an admin and whose check is not fresh, **Then** search, To do and the org cards are not shown; in their place is today's row "Organizations and leagues" (it opens today's Admin root behind the check). Back from there after passing the check shows the full root.
6. **Given** an admin whose check is fresh, **When** they type at least 2 letters in search, **Then** the root's other parts are replaced by results in three groups, each of at most 20, names matching anywhere, case ignored (`toLowerCase` only: no `normalize`, which needs Hermes' Intl data, ADR 0013): **Players** (children registered in the orgs' current and upcoming seasons: "Leo Ortega", "3rd–4th Navy · Fall 2027" or "No team · Fall 2027"), **Families** (guardians named on those registrations: "Priya Ortega", "Guardian of Leo Ortega"), **Teams** (teams of those seasons and the adult's own teams: "3rd–4th Navy", "3rd–4th · Fall 2027"). A player or family opens today's registration page; a team opens today's admin team page (or the coach team page for a team that is only in My teams). "No matches" when none; **Clear** empties the field. *Decided overnight: search covers only what the existing season and registration reads return (current and upcoming seasons of the admin's orgs); no server search read.*
7. **Given** a coach with no admin role, **Then** no search field. *Decided overnight: a coach's own teams are already on screen; players of their rosters are one tap away.*

### Edge Cases

- **Permissions**: an admin role without `season_setup.read` gets no Seasons & teams row and no sign-up To do; without `staff.read`, no Staff row and no staff-invite rows; without `registrations.read`, no sign-up rows and no Players/Families results. (Office roles of 007.)
- **Many orgs**: one card each, in name order; To do rows grouped by org (org name as the row's second line when there are several).
- **Loading**: each part shows the 014 placeholder in its place; counts in rows show only once their read answers (the row is there, without the count, meanwhile).
- **Failed reads**: each part shows its error box with Try again in its place; a failed staff read hides the Staff count, not the row.
- **Lost access to an org** (removed as admin) while on the root: today's handling (`handleGone`, notice on Home) applies to the org's reads; the card disappears at the next refresh.
- **Large text**: quick action buttons stack; rows move counts under their titles (014 Row rule).
- **A notice or link to an admin page**: unchanged (015): it opens in Manage behind the check, with the Manage root under it.

### Navigation and focus contract

| View | Opened by a tap | Returned to by Back | Loaded fresh from a link/notice |
|---|---|---|---|
| **Manage root** | Focus on "Manage"; scroll at top | Focus on the control that opened the page left (team card title, quick action, To do row, org/league row, search result); scroll kept; the search text is kept | Under any admin or coach page opened from a link (015, unchanged) |
| **Search results** (same screen) | Focus stays in the field while typing; results announced ("3 players, 1 family, 2 teams") | Back from a result's page → root with the same text and results, focus on that result | — |
| **Org page** from **Seasons & teams** | As today: focus on the org name | Back → root, focus on the row | As today |
| **Org page** from **Admins** (`?section=admins`) | Scrolled to the Admins card, focus on its heading | Back → root, focus on the row | — |
| **Coach team page** from **Roster** (`?section=roster`) | Scrolled to the Roster card, focus on its heading | Back → root, focus on Roster | — |
| **Team chat room** from **Chat** (`/(tabs)/admin/teams/[teamId]/chat`, new route) | As today's room | Back → root, focus on Chat | Not a link target |
| Registrations, confirm, Staff, league, admin team, coach schedule pages | As today | Back → root, focus on the opener | As today |

Leaving controls: a **tab** goes to that tab as left; re-pressing **Manage** pops to the root and keeps the search text; a second press scrolls to the top. A room lost from Manage → the Manage root with today's chat sentence as the My teams notice. Proven by stack-simulation tests for the new chat route and the `section` pages.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: One Manage root for every adult who sees the tab (US1 AS-1), replacing today's three variants. The two-step check still stands before the root for an admin with no team, and never for a coach (015 FR-010, ADR 0021's per-page gates, unchanged).
- **FR-002**: My teams cards with Roster, Schedule, Chat quick actions (AS-2); today's grouping, caption and empty texts; `my-teams-heading` and `my-teams-row` ids kept.
- **FR-003**: To do (AS-3) built only from `OrgDetail`, `StaffPage` and `SeasonDetail`, read only when the check is fresh (`GET /v1/mfa` `check.fresh`), with today's query keys and hooks so the pages they open are already cached.
- **FR-004**: Org cards and league rows with counts (AS-4), the Admins row opening `?section=admins`.
- **FR-005**: Search (AS-6) over `SeasonDetail` teams, `SeasonRegistrationsResponse` rows of current and upcoming seasons, and My teams; registrations read lazily the first time the field gets focus.
- **FR-006**: A new Manage-stack room route `/(tabs)/admin/teams/[teamId]/chat` rendering today's `RoomScreen` with a new context `"manage"`; lost room → Manage root with the chat sentence (`postTeamsNotice(CHAT.lost)`).
- **FR-007**: `OrgPage` takes `section?: "admins"` and the coach team page `section?: "roster"`: scroll to that card and focus its heading.
- **FR-008**: Every colour from theme roles; no emphasised focal block (Manage has none, owner brief); one filled control per area at most (none here: rows and outline buttons).
- **FR-009**: The root (each variant), search results and the two `section` pages MUST pass `expectAccessible` in light and dark, phone and iPad, and at the largest text; 014 placeholder, empty and error states.
- **FR-010**: Tests: jest-expo for screen details; two new journeys; every flow that waits for today's admin root (the org page or the list) after tapping Manage reaches it through the new root (plan "Flows").

### Key Entities

None new. No new personal data: search shows names the admin already reads on the Registrations page (children's and guardians' names) and the Staff page.

## Success Criteria *(mandatory)*

- **SC-001**: An admin sees every sign-up with no team *(Changed by 025 (2026-12-20): removed: "and every invite to confirm")*, across their orgs, on one screen with no taps beyond Manage.
- **SC-002**: A coach reaches a team's schedule or chat in one tap from Manage (today: two to three).
- **SC-003**: Search finds a registered child of a current season by part of their name within the root (component test).
- **SC-004**: Every phone flow that passes on the base branch passes on this branch, rewritten where plan "Flows" says.

## Changed after approval (overnight, 2026-12-12; each can be undone before the PR merges)

- AS-5 / D3: the root does not read `GET /v1/mfa` itself; a coach who is also an admin sees search, To do and the org cards only after passing the check somewhere this session (else the row). Undo: let the root read the status.
- AS-3: "Confirm <name>" rows need `staff.manage` (the permission that confirms). *(Changed by 025 (2026-12-20): no longer applies: the rows are removed.)*
- Navigation: an org page opened from the root always has Back to the root; a deleted season and lost registrations access return to the org page (`dismissTo [orgId]`) in every case.
- Phone flows: absorbed in the shared step (plan D10 revised) rather than an extra step in ~36 flows.

## Assumptions

- The admin of one org now lands on the Manage root, not on the org page (one extra tap to the org page). *Decided overnight: one root for everyone, as the canvas shows; the org page stays one tap away under "Seasons & teams".*
- Past seasons are not searched (archived and ended seasons' registrations are on their own pages).

## Out of Scope / Follow-ups

- A server-side search over every season, staff and family (a new read: decide if admins ask).
- League-level To do (member orgs' work).
- Coach search over roster players.
