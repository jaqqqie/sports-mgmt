# Feature Specification: Home, Schedule list and the five icon tabs (UI redo, slice b1)

**Feature Branch**: `015-home-tabs`

**Created**: 2026-12-10

**Status**: Approved by the owner 2026-12-10 (the six gate choices accepted as written)

**Input**: UI redo slice b, first part (b1), confirmed by the owner on 2026-12-10. Design canvas https://claude.ai/artifact/XeheTWc5MaG1kirhHYb5Es, boards "Chosen · Home: swipe banner, next up, chat" (Quiet-Swipe) and "Chosen · Schedule: list or month" (Quiet-Schedule, List view only), for **layout only**.

Decided by the owner:
- **Split (2026-12-10):** b1 = five icon tabs, Account under the avatar, Activity as a bell, Home (banner, Next up, Chat), the Schedule tab's List view. b2 = "Needs you" on Home. b3 = Month view, child filter, add to phone calendar. Manage's redesign is slice e.
- **Look (2026-12-10):** today's colours and fonts from the theme. The Scoreboard look (navy, lime, condensed type) is **not** applied. Every colour is a theme role, because users will pick their own colours later.
- **Tests:** the phone flows of the screens this slice changes become multi-screen journeys; screen details move into component tests (tester rule from 014).

## Why (from the code, 2026-12-10)

- The app opens on the Kids list. To learn what's on today, a parent opens a child, then a team, then its schedule: one child and one team at a time. No screen shows the whole family's week.
- Six text tabs (Kids, Teams, Chat, Activity, Account, Admin). At the largest text size the labels shrink to 70% to fit. Account and Activity are used rarely, but each holds a tab.
- The server offers a child's teams with each team's next event (`/children/{id}/schedules`) and one team's schedule for one child. Nothing returns events across children and teams.
- Today's words for an event: "Game vs Riverside", "Practice", time "9:00 AM" (games) or "6:00–7:30 PM" (practices), "Cancelled · Weather", "Changed: was Sat, Dec 12 · 6:00–7:30 PM" (`@sm/domain` `eventTitle`, `eventLine`, `changedText`; mobile `features/schedules/wording.ts`). The canvas's "Moved" label is today's "Changed"; this spec keeps "Changed".

## User Scenarios & Testing *(mandatory)*

### User Story 1: Open the app and see what's on (Priority: P1)

Jo has two children, Ava (Hawks 10U) and Ben (Comets K–2). On Saturday Jo opens the app and lands on **Home**. At the top, a banner shows today's events as cards. Jo swipes from Ava's 9:00 AM game to Ben's 11:30 AM game; the next card peeks in from the right and dots show which card is showing. Below the banner, **Next up** lists the next two events after today, with a **Full schedule** link. Below that, **Chat** lists Jo's team rooms with their unread counts. Jo's initials, top right, open Account. The bell beside them opens Activity. At the bottom, five icon tabs: Home, Schedule, Chat, Family, Manage. Manage shows only for coaches and admins.

**Why this priority**: it's the slice's point. The first screen answers "what's next?" for the whole family.

**Independent Test**: component tests with a fake API (events today for two children, next events, chat rooms, none) check each part of Home. A phone journey signs in as a guardian with a seeded event today and checks Home → event page → Back → Home.

**Acceptance Scenarios**:

1. **Given** Ava has a game today at 9:00 AM and Ben one at 11:30 AM, neither ended, **When** Jo opens the app, **Then** Home shows a banner with two cards in start-time order. Each card has the child's name (preferred name, else first name, as today's schedule pages name a child), the kind ("Game"), the start time, the event title with the team ("Hawks 10U · Game vs Riverside"), the location and, when set, "Arrive 8:30 AM". Two page dots show, and the second card peeks in.
2. **Given** that banner, **When** Jo swipes left, **Then** Ben's card shows and the dots follow. VoiceOver reads each card as one element ("Ava, Hawks 10U, Game vs Riverside, 9:00 AM, Field 3, arrive 8:30 AM, card 1 of 2"), and swiping right with VoiceOver moves to the next card.
3. **Given** one event today, **When** Home opens, **Then** the banner shows one full-width card and no dots.
4. **Given** no event today (or every one has ended), **When** Home opens, **Then** the banner says "Nothing on today" and shows the next event that hasn't ended, with its day ("Tue, Dec 15"). **Given** nothing scheduled at all, **Then** the banner is an empty box: "Nothing scheduled" and "Games and practices show up here once they're added."
5. **Given** an event today that is cancelled, **When** it shows in the banner, **Then** its card has a "Cancelled" status label, its time is struck through, and it says "Cancelled · <Reason>". **Given** an event that was changed, **Then** its card has a "Changed" label and today's "Changed: was …" line.
6. **Given** events after today, **When** Home opens, **Then** Next up lists the next two events that are not today's banner cards, each as a row with day, title, child, time and location, plus a Changed or Cancelled label when it applies. A **Full schedule** link opens the Schedule tab. With none, Next up is hidden.
7. **Given** Jo is in chat rooms, **When** Home opens, **Then** the Chat section lists up to three active rooms, most recent post first, each with its team name, the last post's first line ("Coach Dana: Bring water…") and the unread count ("3", "99+"; spoken "3 unread"). Rooms with nothing unread show no count. An **All chats** link opens the Chat tab. **Given** the Chat tab isn't shown for Jo, **Then** the Chat section is hidden.
8. **Given** Home, **When** Jo taps a banner card or a Next up row, **Then** today's event page for that child and team opens over Home; Back returns to Home with focus on what was tapped. **When** Jo taps a chat row, **Then** that room opens over Home and Back returns to Home.
9. **Given** an adult with no children, **When** Home opens, **Then** the banner area shows an empty box ("No children yet", "Add a child to see their games and practices here.", **Add a child**). Its button opens the Family tab's Add child page. Chat shows if the adult is in rooms.

---

### User Story 2: See every child's schedule in one list (Priority: P1)

Jo taps **Schedule**. One list shows every upcoming event of every child on every team, grouped under day headings ("Sat, Dec 12"), earliest first. Each row shows the start time, the title with the team, the child's name and the location, and a "Changed" or "Cancelled" label when it applies. Tapping a row opens the event page.

**Why this priority**: Home's Full schedule link needs somewhere to go, and the Schedule tab must not be empty.

**Independent Test**: component tests with a fake API (two children, three teams, a cancelled and a changed event, siblings on one team, many pages, none) check grouping, order, labels and loading more. A phone journey goes Home → Full schedule → event → Back.

**Acceptance Scenarios**:

1. **Given** Ava's and Ben's upcoming events, **When** Jo opens Schedule, **Then** they show grouped by day in start-time order, each day heading once, and today's group first if anything today hasn't ended.
2. **Given** a cancelled event, **Then** its row has the "Cancelled" label, a struck-through title and "Cancelled · <Reason>", as today's team schedule. **Given** a changed event, **Then** its row has the "Changed" label and the "Changed: was …" line.
3. **Given** Ava and Ben are on the same team, **When** that team has an event, **Then** it shows once, naming both ("Ava and Ben"). Tapping it opens the event page for the first child by name (preferred name, else first name).
4. **Given** more events than fit on one load, **When** Jo scrolls to the end, **Then** the next ones load, with placeholder rows while they come. No event shows twice and none is skipped.
5. **Given** no upcoming events, **Then** Schedule shows the empty box ("Nothing scheduled", "Games and practices show up here once they're added."). **Given** no children, **Then** it shows the same "No children yet" box as Home.
6. **Given** Schedule, **When** Jo taps an event, **Then** the event page opens over Schedule, and Back returns to the list at the same scroll position with focus on that row.
7. **Given** the Schedule tab, **Then** it has no List / Month switch, no child filter and no calendar button (those are slice b3).

---

### User Story 3: Five icon tabs, with Account and Activity moved (Priority: P1)

The tab bar shows icons with labels: Home, Schedule, Chat, Family, Manage. **Family** is today's Kids tab, with the same pages. **Manage** holds a coach's teams (today's Teams tab) and, for admins, today's Admin area. Account opens from the avatar on Home. Activity opens from the bell on Home.

**Why this priority**: Home and Schedule need their tabs, and the six-tab bar doesn't fit at large text.

**Independent Test**: component tests of the tab bar for each kind of adult (guardian only, coach, admin, coach and admin, in chat rooms or not). Phone journeys for avatar → Account → sign out, bell → notice → Back, and a coach's Manage → team → schedule.

**Acceptance Scenarios**:

1. **Given** any signed-in adult, **Then** Home, Schedule and Family always show. Chat shows when it does today (in a room, or an admin who can read rooms), with the unread count on its icon. Manage shows for an admin of an org or league, or an adult with at least one team.
2. **Given** the tab bar, **Then** each tab is an icon from the app's icon set with its label under it. The selected tab is marked by more than colour, as today. Each tab's spoken label is its name ("Chat, 3 unread"). At the largest text size on an iPhone SE, all five labels show in full or shrink to fit; none is cut off.
3. **Given** the app is opened signed in (fresh start, after sign-in or after onboarding), **Then** it lands on Home, not Kids.
4. **Given** Home, **When** Jo taps the avatar (spoken "Account"), **Then** today's Account page opens over Home, and Back returns to Home. **When** Jo taps the bell (spoken "Activity"), **Then** today's Activity list opens over Home, and Back returns to Home.
5. **Given** a coach with no admin role, **When** they tap Manage, **Then** they see "My teams", today's Teams list. A team opens today's team page.
6. **Given** an admin with no teams, **When** they tap Manage, **Then** they get today's Admin root, behind today's two-step check.
7. **Given** an adult who is both, **When** they tap Manage, **Then** they see My teams first, then a row for each admin area ("Organizations and leagues", opening today's Admin root behind the two-step check). The check is asked only when that row is opened, never for My teams.
8. **Given** a notice, push or link that opens a page today (a notice, a child, an admin page, a chat room, an event), **When** it is opened after this slice, **Then** it opens the same page, with the tab and page under it given in the navigation contract below.
9. **Given** a coach loses their last team while on Manage and is no admin, **Then** Manage disappears and the app lands on Home (today: Teams → Kids). Every other landing place is listed in FR-002.

### Edge Cases

- **Time zones.** An event's date and time are in its org's time zone, as today. "Today" means the event's org's today: the date the server gives for that org. A family with teams in two time zones sees each event under its own org's date.
- **Ended events.** An event that has ended leaves the banner, Next up and Schedule, as it leaves today's upcoming list. Once all of today's events have ended, the banner shows the next one (AS 1-4).
- **Lost access.** A child removed from Jo, or a registration withdrawn, takes its events off Home and Schedule at the next refresh. An event page opened from them follows today's lost-access handling.
- **Many events today.** The banner has one card per event, with no limit. With more than 7 cards the dots are replaced by "3 of 9", so they don't overflow.
- **Same child on two teams with overlapping events.** Both show, in start-time order. Neither is hidden.
- **Offline or failed load.** Home's parts load separately: a failed part shows the error box with **Try again** in its own place, and the others still show. Cached data stays on screen under the error box, as on every screen (014).
- **Loading.** Each part shows placeholders in its own place until its first data comes (014); the banner's placeholder is one card.
- **Large text.** The banner card grows taller rather than cutting text; a row's label moves under its title (014). Text stops growing at 2×.
- **Reduced motion.** Swiping still works; the snap to the next card doesn't animate.
- **Org accent colour.** The banner and tabs use theme roles. An org's accent colour (if one is used today) doesn't change status labels (014).

### Navigation and focus contract

Tabs: Home, Schedule, Chat, Family, Manage. Each keeps its own stack when you switch tabs (as today). Re-pressing a tab pops its stack to its root, and a second press scrolls to the top (as today). Back's label is "Back" everywhere.

| View | Opened by a tap | Returned to by Back | Loaded fresh from a link/notice |
|---|---|---|---|
| **Home** (Home root) | Focus on the screen heading; scroll at top | Focus on the element that opened the page left (card, row, avatar, bell); scroll kept | Launch lands here; focus on the heading |
| **Schedule** (Schedule root) | Focus on the heading; scroll at top | Focus on the row that opened the page left; scroll kept | Not a link target in this slice |
| **Event page** over Home or Schedule | As today's event page | As today | Links to an event keep opening it in Family, as today |
| **Account** over Home | Focus on its heading, as today | Back → Home, focus on the avatar | Not a link target |
| **Activity** over Home | Focus on its heading, as today | Back → Home, focus on the bell | A notice link opens the notice with Activity under it and Home under that: Back → Activity → Home |
| **Chat room** over Home | As today's room | Back → Home, focus on the chat row | Chat links keep opening in the Chat tab, as today |
| **Manage** root | Focus on its heading (My teams, or the Admin root for admin-only) | As today's Teams / Admin roots | Admin links open in Manage behind the two-step check, with the Manage root under them (the Admin root for an admin only; My teams, with its Organizations and leagues row, for a coach who is also an admin) |
| **Family** (today's Kids, all pages) | As today | As today | As today, in the Family tab |

Leaving controls, from every page inside a view:
- **A tab**, from any page in any stack (Home's pushed Account, Activity, notice, event or chat room; Schedule's event page; Manage's team, admin or event pages): goes to that tab's stack as it was left. The stack left behind is kept, except that tapping Manage or Family while a form is open discards the form as today (the `tabPress` discard now applies to Manage and Family).
- **Full schedule** (Home): switches to the Schedule tab at its root; Home's stack is kept.
- **All chats** (Home): switches to the Chat tab at its root.
- **Add a child** (empty Home or Schedule): switches to Family and opens Add child over the Family root.
- **Back** from a page opened over Home or Schedule: returns to that root (table above). A page that closes or replaces itself (an event removed while open, lost access) lands where it lands today, inside the stack it was opened in: proven by a stack-simulation test for the event page opened from Home and from Schedule.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The tab bar MUST show Home, Schedule, Chat, Family and Manage, in that order, each with an icon from the app's icon set (014) and its label. Chat and Manage show only as stated in US3 AS-1. The old Kids, Teams, Activity, Account and Admin tabs MUST be gone. Tab test ids: `tab-home`, `tab-schedule`, `tab-chat`, `tab-family`, `tab-manage`.
- **FR-002**: Every place that sends the user to the Kids or Teams root today MUST send them as follows (from a code search, 2026-12-10). Any notice it shows today ("You no longer have access to …") shows on the page it lands on.

  | Today goes to | When | Now goes to |
  |---|---|---|
  | Kids | launch, after sign-in, after onboarding (`onboarding/next.ts`) | **Home** |
  | Kids | a guardian invite accepted or closed (`invite/accept.tsx`) | **Family** (the new child is there) |
  | Kids | an admin invite accepted or closed (`admin-invite/accept.tsx`) | **Manage** if it shows, else Home |
  | Kids | lost access to an org or league, or left as admin (`handleGone.ts`, `admins/[membershipId].tsx`) | **Home** |
  | Kids | lost access to a child (`api/query-client.ts`), a stale confirm link (`confirm/[inviteId].tsx`), a registration finished (`RegisterForm.tsx`), Leave (`LeaveAction.tsx`) | **Family** root, as today |
  | Kids | lost access to a child's team from an event page (`lostAccess.ts`, guardian) | the root of the stack the page was opened in: **Home**, **Schedule** or **Family** |
  | Teams | a coach loses a team (`lostAccess.ts`, coach) | **Manage** root (My teams) |
  | Kids | a coach loses their last team while on Teams (`(tabs)/_layout.tsx`) | **Home** (Manage gone) |
- **FR-003**: Home MUST show, in order: a header (screen heading, avatar button, bell button), the banner of today's events (US1 AS-1–5), Next up (AS-6), Chat (AS-7). "Needs you" is not in this slice.
- **FR-004**: The banner MUST be a horizontal swipe between cards, one per event today that hasn't ended, in start-time order, with page dots (or "n of m" above 7). The next card peeks in. Each card is one accessible element with its position spoken. The banner is the screen's single focal block (canvas rule) and draws only theme roles.
- **FR-005**: Home's header MUST have an avatar button showing the adult's initials (spoken "Account") that opens Account, and a bell icon button (spoken "Activity") that opens Activity. Account and Activity keep their pages, words and test ids. The bell shows no unread count, as today's Activity tab shows none.
- **FR-006**: The Schedule tab MUST list every upcoming event of the adult's children (US2), grouped by day, loading more as you scroll, with no switch, filter or calendar button.
- **FR-007**: The server MUST offer one read of the signed-in adult's family events: every event that hasn't ended on a team where one of the adult's active children has an active registration (the same children, registrations and events today's per-child schedule shows), each with its team, its org's today, the children of the adult on that team, and the fields today's event rows show. It MUST return only those events and only the adult's own children's first names (no other child's or adult's data), and MUST page without losing or repeating an event.
- **FR-008**: Event rows on Home and Schedule MUST use today's words (`eventTitle`, `eventLine`, `changedText`, `cancelledLine`, `CANCELLED_WORD`), prefixed with the team name, and the shared Row and StatusLabel blocks (014). A changed event gets a "Changed" label (warning tone), a cancelled one "Cancelled" (danger tone), as today.
- **FR-009**: Home's Chat section MUST use today's chat room data (rooms, unread counts, last post, the Chat tab's show rule), with no new server read.
- **FR-010**: Manage MUST show My teams (today's Teams list, its pages and words) for an adult with teams, and the Admin area behind today's two-step check for an admin (US3 AS-5–7). The check MUST NOT be asked to see My teams. Admin pages, words and test ids are unchanged (redesign: slice e).
- **FR-011**: Every link, notice target and push that opens a page today MUST open the same page (contract table), including notices whose target is the Kids, Teams, Admin or Activity stacks today.
- **FR-012**: Every colour, size and font MUST come from the theme (lint-enforced); no Scoreboard colours or fonts. Any new colour role (e.g. the banner's background and text) MUST be defined for light and dark from today's palette and pass the theme's contrast check.
- **FR-013**: Home, Schedule, the tab bar and the banner MUST pass `expectAccessible` in light and dark, phone and iPad, and at the largest text size, and MUST show placeholder, empty and error states with the 014 blocks.
- **FR-014**: Tests: the phone flows that tap the old tabs (on `main`: tab-kids 12, tab-teams 8, tab-chat 4, tab-activity 21, tab-account 11, tab-admin 42 flows) MUST be updated to the new tabs. Flows of the screens this slice changes (tab bar, landing, Account/Activity entry, Teams tab, guardian schedule) MUST be rewritten as multi-screen journeys, and their single-screen checks moved into jest-expo component tests. New journeys: Home → event → Back; Home → Full schedule → event → Back; avatar → Account → sign out; bell → notice → Back → Home; coach Manage → team → schedule; coach-admin Manage → admin row → two-step check.

### Key Entities

- **Family event** (read only, no new stored data): an event of a team that one or more of the adult's children are registered on, with the team's name, the org's today, the names of the adult's children on that team, and the event's fields as today (kind, date, start, end, arrive, location, opponent, home/away, cancelled and reason, changed-was, ended). No new personal data; children's first names are already shown to their guardians.

## Success Criteria *(mandatory)*

- **SC-001**: A parent sees today's events for every child on the first screen, with no taps (today: at least three taps per child per team).
- **SC-002**: Every upcoming event of every child is on the Schedule tab, and on Home's banner or Next up when it is among the next. Checked by an integration test over a family with two children on three teams in two orgs: the family read returns exactly the union of today's per-child, per-team upcoming lists.
- **SC-003**: At the largest text size on an iPhone SE, all five tab labels and every banner card's text show without being cut off (the dark/xxxl pass).
- **SC-004**: Every phone flow that passes on `main` passes on this branch, rewritten where FR-014 says. Every single-screen check removed from a flow has a component test.
- **SC-005**: No colour or font outside the theme (lint), and no new colour role without light and dark values that pass contrast.

## Assumptions

- The Scoreboard look may come later as a theme swap; the banner and tabs take every colour from roles so that it's a theme change only.
- The canvas's child initial circles are shown with the child's first initial on a neutral theme tint. Per-child colours wait for a stored colour per child (slice c or later).
- "Game day" as the Home heading (canvas) is not used: the heading is today's date ("Saturday, Dec 12") with "2 events today" under it, which works on days without games too.
- The coach's own team events (as coach, not as a parent) are **not** on Home or Schedule in this slice. A coach sees them under Manage › My teams, as today. *(Decision to confirm at the gate.)*
- Activity and Account keep their content. Only where they open from changes.

## Out of Scope / Follow-ups

- "Needs you" on Home: slice b2.
- Schedule's Month view, child filter and "Add to my phone's calendar": slice b3.
- Past events on the Schedule tab (the team schedule's Past stays where it is).
- An unread count on the bell: needs a notice count read; later.
- Manage redesign (To do, quick actions, search): slice e. Child page: slice c. Chat redo: slice d.
- The Scoreboard look and user-picked colours.
