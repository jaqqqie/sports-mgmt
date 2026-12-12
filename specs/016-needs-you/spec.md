# Feature Specification: "Needs you" on Home (UI redo, slice b2)

**Feature Branch**: `016-needs-you`

**Created**: 2026-12-12

**Status**: Gate auto-approved (owner away overnight, 2026-12-12; the owner pre-approved every gate and recommendation for the UI redo slices). Each choice made without the owner is marked "Decided overnight".

**Input**: UI redo slice b2 (owner brief, 2026-12-12; 015 spec "Split"). Design canvas https://claude.ai/artifact/XeheTWc5MaG1kirhHYb5Es, board "Chosen · Home: swipe banner, next up, chat" (Quiet-Swipe), the "Needs you" block, for **layout and content only** ("Ben · spring sign-up closes Jan 15 [Sign up]"). The canvas's data is invented; this spec uses the app's data and wording.

Decided by the owner (binding):
- **Look (2026-12-10):** today's colours and fonts from the theme; every colour a theme role. At most one emphasised focal block per screen (Home's is the banner); one filled button per area, others outline; colour only for status.
- **Scope (brief):** built only from things the app already knows. No new reminder types.

## Why (from the code, 2026-12-12)

- Two things today wait on a guardian and are only found by chance:
  - **A co-guardian accepted an invite** and waits for the managing guardian to confirm it's the right person (`acceptance_awaiting_confirmation`, 001). The only way in is the notice in Activity (target `confirm_acceptance`), which scrolls away under newer notices. The acceptance expires if nobody confirms.
  - **An org opened sign-up for a new season** (009). A family learns of it only if the org texts them the link. The app already knows which orgs a child has played with, and which seasons of those orgs are open.
- Home (015) shows what's on, but nothing that needs the adult to act.

## Decided overnight: what "Needs you" holds

Investigated (2026-12-12): every notice kind (`packages/contracts/src/api/notices.ts`), the notice targets computed at read time (`apps/api/src/db/queries/notices.ts`), registration windows and registrations (migrations 62–63), guardian invites (migration 04).

| Candidate | In? | Why |
|---|---|---|
| A guardian acceptance waiting for my confirmation (`app.guardian_invite`, effective status `awaiting_confirmation`, child managed by me) | **Yes** | The same rule as today's notice target `confirm_acceptance` (`confirmable` in `notices.ts`); read from the invite itself, not the notice, so it doesn't depend on a notice page being loaded or read. Names the child. |
| An open season sign-up of an org my child already plays with | **Yes** | 009's window state (`app.registration_state`, `open`); the child's own registrations name the org. Names the child. |
| An admin or staff acceptance waiting for my confirmation (`admin_acceptance_awaiting_confirmation`) | **No: slice e** | It is org work, not family work, and names no child. Manage's "To do" (slice e: "staff invites waiting") is its place. |
| A guardian invite sent to me that I haven't opened | No | The app doesn't know it until the link is opened (001: the invite is a link to a contact, not to an account). |
| Unread urgent schedule notices (011) | No | They tell, they don't ask; they are pinned in Activity already, and today's events are in the banner. |
| `possible_duplicate_child` and other notices | No | No action page exists for them; the notice is the whole message. |

## User Scenarios & Testing *(mandatory)*

Example data (009's): **Boerne Youth Chargers**; **Priya Ortega** is the managing guardian of **Leo** (registered for Fall 2027 with the Chargers) and **Sofia** (registered for Fall 2027 too). The Chargers open **Spring 2028** sign-up, closing Jan 15, 2028. Priya invited **Sam Ortega** as Leo's guardian; Sam accepted.

### User Story 1: See what needs me, and do it from Home (Priority: P1)

Priya opens the app. Under the banner, before Next up, a **Needs you** section lists:

- "Leo · Sam Ortega accepted the guardian invite" with a **Review** button. It opens today's Confirm new guardian page for that invite.
- "Leo and Sofia · Spring 2028 sign-up closes Jan 15, 2028", "Boerne Youth Chargers" under it, with a **Sign up** button. It opens today's season sign-up page (the page the Chargers' link opens).

When Priya has confirmed Sam and registered both children, the section is gone.

**Why this priority**: it's the slice.

**Independent Test**: component tests with a fake API (both kinds, one kind, none, a failed read, a slow read). A pgTAP file and an API integration test prove the read's rules. A phone journey signs in as a guardian with an open season and goes Home → Sign up → Back → Home, then Home → Sign up → register → the child's page.

**Acceptance Scenarios**:

1. **Given** an acceptance waiting for Priya's confirmation for Leo, **When** Home opens, **Then** Needs you shows one row: "Leo · Sam Ortega accepted the guardian invite" and a **Review** button (spoken "Review Sam Ortega for Leo").
2. **Given** that row, **When** Priya taps **Review**, **Then** today's Confirm new guardian page for that invite opens. Back returns to Home with focus on the **Review** button. Confirming or rejecting does what it does today (lands on Leo's page in Family).
3. **Given** the Chargers' Spring 2028 sign-up is open (closing Jan 15, 2028) and Leo and Sofia each have a registration with the Chargers but none for Spring 2028, **When** Home opens, **Then** Needs you shows one row for the season: "Leo and Sofia · Spring 2028 sign-up closes Jan 15, 2028", the org's name under it, and a **Sign up** button (spoken "Sign up Leo and Sofia for Spring 2028").
4. **Given** that row, **When** Priya taps **Sign up**, **Then** today's sign-up page for that season opens (the one the link opens). Back returns to Home with focus on the **Sign up** button. Registering a child does what it does today (lands on the child's page in Family).
5. **Given** a season with no close date, **Then** its row says "… · Spring 2028 sign-up is open".
6. **Given** nothing needs Priya, **Then** Home shows no Needs you section, no heading and no empty box.
7. **Given** both kinds, **Then** acceptances come first (oldest acceptance first: it expires first), then sign-ups (earliest close date first, those with no close date last, then season name).
8. **Given** Priya registered Leo but not Sofia, **Then** the row names Sofia only. **Given** both are registered, **Then** the row is gone at the next refresh (on returning to Home, as Home's other parts).

### Edge Cases

- **Who sees an acceptance.** Only the managing guardian of the child (today's confirm rule: `authz.my_managed_child_ids()`); other guardians of the child see nothing. An expired, confirmed, rejected or closed acceptance is not shown.
- **Who sees a sign-up.** A season shows for a child when all hold: the season's sign-up is open by 009's rule (open window, close date not passed in the org's today, season not ended or archived); the child is an active child of mine (any guardian, as registering is today); the child has an **active** registration in another season of the same org; the child has **no** registration of any status for this season (a withdrawn or removed child is not nudged back; **Decided overnight**).
- **Siblings.** One row per season, naming every qualifying child ("Leo and Sofia", in name order, 015's `listAnd`). The sign-up page lists all of the adult's children anyway.
- **A child with no history.** A child who never registered with an org sees none of its seasons (no directory of orgs, 009 out of scope "Search or a directory of orgs").
- **Child names.** Preferred name, else first name (as Home's banner and 015's family read).
- **Loading.** **Decided overnight:** while the first read is out, the section is not drawn (no placeholder). Most families have nothing here; a placeholder would flash a heading that then disappears, and the banner and Next up already show placeholders (014 FR-004's aim, "no blank area", holds: nothing is blank).
- **Failed read.** The section shows its heading and the error box with **Try again** in its own place (014); Home's other parts still show. Cached rows stay under the error box on a failed refetch (014).
- **Large text.** The row's text grows to 2× (the row cap); the button moves under the text from the font scale where rows move their trailing part (014's `Row` rule, 1.3).
- **Lost access meanwhile.** The pages opened do what they do today (a lost child → Family root; a stale acceptance → "This acceptance has expired or was already answered"; a closed sign-up → "Registration for <season> is closed").

### Navigation and focus contract

| View | Opened by a tap | Returned to by Back | Loaded fresh from a link/notice |
|---|---|---|---|
| **Home** (Needs you section) | As 015 (focus on the heading) | Focus on the **Review** / **Sign up** button that opened the page; scroll kept | As 015 |
| **Confirm new guardian**, opened from Needs you | Opens in the Family tab over the Family root (as from an Activity notice today), focus as today (the sentence) | Back (header button, swipe, Android back) → the Home tab, Home root, focus on the **Review** button | As today (a notice opens it with Back → Activity) |
| **Season sign-up page**, opened from Needs you | Opens in the Family tab over the Family root (as a registration link today), focus as today (the season heading) | Back → the Home tab, Home root, focus on the **Sign up** button. From the register form over it, Back returns to the sign-up page as today | As today (a link) |

Leaving controls: **Confirm** / **That's not who I invited** and **Register <child>** leave as today (Leo's page in Family). A tab leaves to that tab as it was left. The header Back reads "Back" (`headerBackTitle`, the app's label everywhere).

**Decided overnight (navigation):** the two pages open in the Family tab, as they do from Activity and from a link today, rather than as new copies in Home's stack: both pages' exits (`dismissTo` the child page, `dismissTo` Family then push the child) are written for the Family stack, and a Home copy would leave stale pages in Home's stack. Back returns to Home through today's origin mark (`features/notices/origin.ts`, which already sends Back to Activity), extended with a "home" origin.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Home MUST show, in order: header, banner, **Needs you**, Next up, Chat (015 FR-003 with Needs you added).
- **FR-002**: The server MUST offer one read, `GET /v1/family/needs-you`, returning the signed-in adult's acceptances to confirm and open sign-ups, by the rules in Edge Cases "Who sees …", in the order of US1 AS-7. It reads through definer functions granted to `authenticated` (feature skill 5d), bounded by the caller's own children.
- **FR-003**: Each item MUST be one row: a short sentence naming the child or children, and exactly one action button that opens the existing page that resolves it (AS-1 to AS-5). The row itself is not a button; the button is outline (`secondary`): the banner stays the screen's one focal block and no filled button is added (owner look rules).
- **FR-004**: The section MUST be absent when the read returns no items, and while the first read is out; on a failed read it shows its heading and the error box with Try again (Edge Cases).
- **FR-005**: Back from a page opened by Needs you MUST return to Home with focus on the button that opened it (navigation contract), by every way of going back (header, swipe, Android back).
- **FR-006**: The section MUST be read again whenever Home comes back into view (as Home's other parts, `useRefreshOnFocus`).
- **FR-007**: Wording, exactly (contracts "Wording"): heading "Needs you"; acceptance "<child> · <accepter's full name> accepted the guardian invite", button "Review", spoken "Review <accepter> for <child>"; sign-up "<children> · <season> sign-up closes <date>" or "<children> · <season> sign-up is open", org name under it, button "Sign up", spoken "Sign up <children> for <season>". Dates use `formatShortDate` ("Jan 15, 2028", as 009's "closes Jul 15, 2027").
- **FR-008**: The section MUST meet 014's accessibility rules: each row's text is read as one element and its button as another; `expectAccessible` passes in light and dark, phone and iPad, and at the largest text size.

### Key Entities

- **Needs-you item**: either an acceptance to confirm (invite id, child id and display name, accepter's full name, accepted at) or an open sign-up (season id, season name, org name, close date or none, link code, qualifying children's ids and display names).

## Success Criteria *(mandatory)*

- **SC-001**: For a seeded world with two families in two orgs, the read returns exactly the items the rules name for each adult and none of another family's (pgTAP and integration test).
- **SC-002**: From Home, an item's page opens in one tap, and Back returns to Home with focus on that button (component tests; one phone journey).

## Assumptions

- **The link code reaches the guardian.** **Decided overnight:** the sign-up item carries the season's link code, so the button opens the same page the link opens. A guardian of a child who plays with the org can already be sent that link; the code lets them do only what the link does (see the season's public details and register their own children). Seasons an org shares with only some families (try-outs) would now show to every family with a child in that org. Listed in `docs/release-blockers.md` for the owner to confirm.
- **The accepter's name** is shown to the managing guardian today (the notice and the confirm page). The read returns the name only (the email stays on the confirm page, FR-020 of 001).

## Out of Scope

- Admin and staff acceptances (slice e, Manage "To do").
- New notice or reminder kinds; push reminders before a close date.
- Dismissing or snoozing a Needs you item.
- A directory of orgs or seasons a child never played with.
- The Scoreboard look.

## Changed after approval

| Date | Change | Why | Undo by |
|---|---|---|---|
| 2026-12-12 | No profile answers `409 profile_required` (the contract said 403) | The app's existing status for that code; the integration test showed it | any time (wording only) |
| 2026-12-12 | Back to Home also pops Home's stack to Home (`navigate` then `dismissAll`) | Review: a bare navigate put a second Home on a stack with a page over its root | before merge |
| 2026-12-12 | Row text gets its own test id `home-needs-text-<key>` | Review/phone run: the row's id sat on a non-accessible view, so a phone test couldn't read its text | before merge |
