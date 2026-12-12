# Feature Specification: Child page (UI redo, slice c)

**Feature Branch**: `018-child-page`

**Created**: 2026-12-12 (drafted overnight; owner pre-approved every decision, each marked "Decided overnight:")

**Status**: Draft, gate auto-approved by the owner's overnight rule (2026-12-12)

**Input**: Owner brief 2026-12-12, slice c. Design canvas board "Final-Child", for **layout and content only**; the canvas's data (Ava, Hawks 10U) is invented. Today's look (theme roles, 014 blocks).

**Depends on**: 016 (`GET /v1/family/needs-you`, `useNeedsYou`, `queryKeys.needsYou`) for "Sign up for open season" (FR-007). 018 branches from 017, which branches from 016.

## Why (from the code, 2026-12-12)

Today's child page (`apps/mobile/src/app/(tabs)/kids/[childId]/index.tsx`, title "Child profile") is, top to bottom:

| # | Today | Test ids |
|---|---|---|
| 1 | "<child> is registered for <season> with <org>." card, after Register only (`registered=<id>`) | `child-registered-card`, `child-registered-banner` |
| 2 | Avatar, full name heading, "Goes by <preferred>" | `child-heading` |
| 3 | Details card: First name, Last name, Preferred name, Date of birth | — |
| 4 | "Edit details" button | `child-edit` |
| 5 | Seasons card: per registration: season · org, division / "Needs a division", "Registered by … on …", "Team: …" / "Team not assigned yet", staff lines, a **Next box** (next event, next open one, See schedule), Withdraw / "To withdraw, ask <org>." | `child-seasons-card`, `child-seasons-heading`, `child-season-row`, `next-box-<registrationId>`, `next-heading`, `next-event`, `next-open`, `next-empty`, `next-see-schedule`, `child-season-withdraw`, `child-season-ask` |
| 6 | Guardians: list (remove, hand off, open invites), "Invite a guardian", limit line | `child-invite`, `child-invite-limit` |
| 7 | Activity: latest 5, "See all activity" | `child-activity-section`, `child-activity-empty`, `child-activity-see-all` |
| 8 | "Leave as guardian" (with "hand off first") | `child-leave`, `leave-*` |

The page's most useful fact for a parent (the next game) sits inside the third card; the page has no way to reach team chat; moving between siblings means Back and another tap.

## User Scenarios & Testing *(mandatory)*

### User Story 1: A child's page that leads with what's next (Priority: P1)

Jo opens **Family › Ava**. At the top, a row of buttons **Ava**, **Ben**, **+ Add** switches between Jo's children. Under it: "Ava Lee", "Born April 2, 2016 · Goes by Avie" and an **Edit** button. Then the page's one emphasised card: **Next up**, "Game · Sat, Dec 19 · 9:00 AM", "Hawks 10U · Game vs Riverside", "Field 3". Under it two buttons, **Team chat** and **Schedule**. Then **Teams & seasons**: "Hawks 10U", "Fall 2027 · Boerne Youth Chargers" and a "Registered" label, with Withdraw or "To withdraw, ask …"; and, when the Chargers' Spring 2028 sign-up is open, "Spring 2028 sign-up closes Jan 15, 2028" with **Sign up**. Then **Guardians** with **Invite a guardian**. Last, a row **More options** that opens a page with **Activity** and **Leave as guardian**.

**Why this priority**: it's the slice.

**Independent Test**: jest-expo component tests with the fake API (one child, two children, child with no team, cancelled next event, open sign-up, at the guardian limit, non-managing guardian). One phone journey: Family → Ava → switch to Ben → More options → Activity → Back → Back → Back to Family.

**Acceptance Scenarios**:

1. **Given** Jo has two or more children, **When** a child's page opens, **Then** a switcher shows one button per child (display name, Family list order), the current one selected (spoken "selected"), and **+ Add** (spoken "Add a child"). **Given** one child, **Then** no switcher.
2. **Given** the switcher, **When** Jo taps **Ben**, **Then** Ben's page replaces Ava's in place (no new page on the stack), scrolled to the top, focus on Ben's name; Back still goes to the Family list. **+ Add** opens Add child over the child page; saving returns to it, where the switcher lists the new child. *Decided overnight (plan D13): Add child's own exit is `back()`.*
3. **Given** a child, **Then** the header shows the full name (heading), then one line "Born <Month d, yyyy>" plus " · Goes by <preferred>" when set, and an **Edit** button (spoken "Edit details") opening today's Edit page.
4. **Given** the child is on at least one team with an event that hasn't ended, **Then** the **Next up** card shows the soonest such event across the child's teams (today's `next`, per team, from `GET /v1/children/{id}/schedules`): kind and day and time ("Game · Sat, Dec 19 · 9:00 AM"; practices show today's time range), "<team> · <event title>", the place, "Arrive 8:30 AM" when set; a cancelled one is struck through with "Cancelled · <Reason>" and, when the team has one, a line "Then: <next open event line>". Tapping the card opens today's event page; Back returns with focus on the card.
5. **Given** no upcoming event on any team, **Then** the card's place shows "Nothing scheduled" and today's `SCHEDULE_EMPTY_BODY`, not emphasised. **Given** no team at all, **Then** neither the card nor the quick actions show.
6. **Given** the Next up card's team, **Then** **Schedule** opens today's team schedule page for the child and that team; **Team chat** opens that team's chat room over the child page, and shows only when Jo is in that room (today's rooms read). Back returns to the child page with focus on the button.
7. **Given** registrations, **Then** **Teams & seasons** lists each as today's Seasons card does (newest season first), each row led by the team's name (or "Team not assigned yet"), then season · org, division or "Needs a division", the staff lines, "Registered by …", a "Registered" status label, a **See schedule** link when the row has a team, and Withdraw (with today's dialog) or "To withdraw, ask <org>.".
8. **Given** 016's open sign-ups name this child, **Then** Teams & seasons ends with one row per such season: "<season> sign-up closes <date>" (or "… sign-up is open") with the org's name and a **Sign up** button (outline) opening today's sign-up page for that season over the child page; Back returns to the child page with focus on the button. **Given** no registrations and no open sign-up, **Then** the section says "Not signed up for a season yet."
9. **Given** the Guardians section, **Then** it is today's (list, remove, hand off, open invites, **Invite a guardian**, the limit line), with the same rules.
10. **Given** **More options**, **When** Jo taps it, **Then** a page "More options" opens with a row **Activity** (opening today's full Activity page for the child) and today's **Leave as guardian** with its rules. Leaving lands on the Family list with today's "You left <child>" announcement. A managing guardian with several others who must hand off first is taken Back to the child page, where the guardian list is, with today's sentence announced.

### Edge Cases

- **Right after Register** (`registered=<id>`): today's confirmation card shows above the switcher and takes focus, as today; switching child drops it.
- **Loading**: the header shows the 014 placeholder until the child loads; the Next up card shows a placeholder card until the schedules read answers; Teams & seasons a placeholder until registrations answer.
- **Failed reads**: each part shows its own error box with Try again (014): a failed schedules read shows it in the card's place, a failed registrations read inside Teams & seasons; a failed rooms read hides only the Team chat button; a 404 on a child read is today's "lost the child" (Family list, notice). *Decided overnight (plan D11).*
- **Lost access to the child** while open: today's handling (Family root, notice).
- **Lost access to the room** from Team chat: today's sentence "You're no longer in this team's chat." and the Family list (`lostRoom`).
- **Two children with the same display name**: switcher shows "First Last" for both.
- **Large text**: the switcher wraps onto more lines; quick actions stack; card text stops at 2× (as Home's banner card).
- **Many children** (6+): the switcher wraps; no horizontal scroll (every child stays visible to VoiceOver in order).

### Navigation and focus contract

| View | Opened by a tap | Returned to by Back | Loaded fresh from a link/notice |
|---|---|---|---|
| **Child page** | As today: focus on the name heading; scroll at top | As today: focus left alone (scroll restored); returning from a page this slice adds focuses its opener (card, Team chat, Schedule, See schedule, Sign up, More options) | As today (notices `openNotice.ts`, after Register, confirm), in the Family tab, focus on the heading |
| Child page after a **switcher** tap | Same page, new child (`router.setParams`); scroll to top; focus on the new name heading | Back → Family list (the switch adds no entry) | — |
| **More options** (`/(tabs)/kids/[childId]/more`, new) | Focus on its heading "More options"; scroll at top | Back → child page, focus on the **More options** row | Not a link target |
| **Activity** from More options | As today's child Activity page | Back → More options, focus on the **Activity** row | As today |
| **Team chat** room (`/(tabs)/kids/chat/[teamId]`, new route in the Family stack) | As today's room (focus on the first unread post, or the newest) | Back → child page, focus on **Team chat** | Not a link target (chat links keep opening in the Chat tab) |
| **Event page**, **team schedule**, **sign-up page**, **Edit** | As today | Back → child page, focus on the opener | As today |

Leaving controls, from every page inside the Family stack: a **tab** goes to that tab as left (015); tapping **Family** while a form is open discards it as today (`markLeavingViaTab`). **Leave** (More options) → `dismissTo` the Family root. A lost room → Family root with the chat sentence. Proven by stack-simulation tests for the switcher, Leave from More options, and lost room.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The child page MUST show, in order: the after-Register card (when due), the switcher (2+ children), header (name, born line, Edit), Next up card, quick actions, Teams & seasons, Guardians, More options row. Every function of today's page MUST stay reachable (plan "Where today's parts go").
- **FR-002**: Switcher: today's `FilterButton` per child (`child-switch-<childId>`) and **+ Add** (`child-switch-add`), from today's Family list read (`queryKeys.children`). Tapping a child MUST replace the page's child in place (`router.setParams({ childId, registered: "" })`).
- **FR-003**: Header: `child-heading` (full name), born line `child-born` ("Born April 2, 2016 · Goes by Avie"), **Edit** (`child-edit`, spoken "Edit details").
- **FR-004**: Next up card (`child-next-card`): the soonest `next` over the child's `GET /v1/children/{id}/schedules` items (by `date`, then `startTime`, then team name), drawn with `accent`/`onAccent` as Home's banner card, the page's only emphasised block; empty state `child-next-empty`. No new server read.
- **FR-005**: Quick actions for the card's team: **Schedule** (`child-quick-schedule`) and **Team chat** (`child-quick-chat`, only when the team is in `GET /v1/chat/rooms` `active`), both outline buttons. *Decided overnight: no **Roster** quick action: no read lets a guardian see a team's players, and adding one would show other families' children's names to parents (Principle II); not something to decide overnight.*
- **FR-006**: Teams & seasons (`child-seasons-card`, heading "Teams & seasons" `child-seasons-heading`): today's Seasons rows restyled per US1 AS-7, with "Registered" `StatusLabel` (tone `positive`) per row; the per-row Next box is replaced by the page's Next up card and a **See schedule** link per row with a team (test id `next-see-schedule` kept, inside `child-season-row`; the team id comes from the schedules read by `registrationId`, since registrations carry no team id: plan "Reconciled with 016/017"). The team line shows the team name alone (plan D15).
- **FR-007**: Open sign-ups: rows from 016's `GET /v1/family/needs-you` `season_sign_up` items whose `children` include this child (`child-signup-<seasonId>`, button `child-signup-action-<seasonId>`), opening `/(tabs)/kids/sign-up?c=<code>` over the child page. Wording from 016's `NEEDS.signUp` minus the children prefix ("Spring 2028 sign-up closes Jan 15, 2028"). *Decided overnight: reuse 016's read; no per-child read.*
- **FR-008**: Guardians: today's GuardianList, invite button and limit line, unchanged rules and ids.
- **FR-009**: **More options** row (`child-more`) opens `/(tabs)/kids/[childId]/more` (heading `child-more-heading`) with an **Activity** row (`child-more-activity`) and today's `LeaveAction` (ids unchanged). *Decided overnight: the five-item Activity preview leaves the child page; Activity is one tap further (More options › Activity), which keeps the page short.*
- **FR-010**: A new Family-stack room route `/(tabs)/kids/chat/[teamId]` renders today's `RoomScreen` with a new context `"family"`; its lost-room exit goes to the Family root with today's sentence.
- **FR-011**: No grade on the header. *Decided overnight: grade is stored per registration and no read returns it to guardians; the born line covers age.*
- **FR-012**: Every colour from theme roles; one filled control per area (the card is the focal block; buttons outline; the switcher's selected child is the only fill in its row).
- **FR-013**: The child page and More options MUST pass `expectAccessible` in light and dark, phone and iPad, and at the largest text; placeholders, empty and error states with the 014 blocks.
- **FR-014**: Tests: screen details in jest-expo; one new journey `nav-018-01-child-switch-more`; flows using moved parts updated (plan "Flows").

### Key Entities

No new data. Reads used: `GET /v1/children/{id}` (child), `GET /v1/children` (switcher), `GET /v1/children/{id}/registrations`, `GET /v1/children/{id}/schedules`, `GET /v1/chat/rooms`, 016's `GET /v1/family/needs-you`.

## Success Criteria *(mandatory)*

- **SC-001**: The child's next event is visible without scrolling on an iPhone 15 at the default text size (no tap beyond opening the child).
- **SC-002**: Every function of today's child page is reachable in at most two taps from the child page (component test walks plan "Where today's parts go").
- **SC-003**: Moving between two siblings' pages takes one tap and leaves Back pointing at the Family list (stack-sim test).
- **SC-004**: Every phone flow that passes on the base branch passes on this branch, rewritten where plan "Flows" says.

## Assumptions

- The Family tab still opens on the Family list (today's Kids list); the switcher is on child pages only. *Decided overnight: keeps every landing and flow that waits for `kids-title`.*
- Team chat follows the soonest event's team; a child on two teams reaches the other team's chat from the Chat tab and its schedule from its own See schedule link.

## Changed after approval

- 2026-12-12 (overnight, before any review): AS-2 "+ Add" opens Add child over the child page (D13); Edge "Failed reads" names each part's error box (D11); FR-006 says where See schedule's team id comes from and that the team line is the name alone (D15). Each can be undone until slice c's PR merges.

## Out of Scope / Follow-ups

- A guardian-visible roster (Principle II decision for the owner).
- Grade on the child page (needs a read).
- Per-child colours (015 assumption: waits for a stored colour per child).
- Editing the page's sections order.
