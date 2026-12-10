# Feature Specification: UI building blocks (UI redo, slice a)

**Feature Branch**: `014-ui-building-blocks`

**Created**: 2026-12-10

**Status**: Approved by the owner 2026-12-10

**Input**: The first slice of the UI redo (roadmap: 003 testing → UI redo + test rebalance → 013 payments). Design canvas https://claude.ai/artifact/XeheTWc5MaG1kirhHYb5Es, board "New building blocks" (section 5) and the rules of sections 7–8.

Decided by the owner on 2026-12-10:
- **This slice is the building blocks only, in today's look.** The owner has sent the design canvas to the co-lead for an opinion, so the new colours and fonts (Scoreboard toned down: navy, lime on banner times, Barlow Condensed and Inter) wait for that answer. The blocks take every colour and size from the theme, so the later look change edits the theme, not the blocks.
- **The tab bar stays as it is** (Kids, Teams, Chat, Activity, Account, Admin, labels only). The five icon tabs (Home, Schedule, Chat, Family, Manage) come with slice b, when Home and Schedule exist.
- **Test rebalance, slice by slice:** each slice rewrites the phone tests of the screens it changes into journeys and moves screen details into component tests. This slice changes no journey, so it adds component tests for each block and the tester agent's rule.

Later slices: b) Home + Schedule and the five tabs, c) child page, d) chat (text cap 2×), e) Manage. The new look lands in whichever slice follows the co-lead's answer.

## Why (from the code, 2026-12-10)

- **Blank while loading:** about 35 of 41 screens that load data show nothing in the list area until it arrives (Kids, Activity, Chat list, My Teams, Registrations, Staff, season, division and schedule pages, the activity feeds). Staff shows a blank page with no heading. No screen shows placeholder shapes; two show a spinner.
- **Three row components:** `ListItem` (24 files), `PressableRow` (3: chat rooms, team chat, schedule events) and ad-hoc layouts inside them. Only `ListItem` moves its right-hand part below the title at large text; the others squeeze.
- **Status has no shared look:** season status, registration status, "Urgent", "invite pending", "Cancelled" and the chat room's muted marker (a 🔕 emoji) are each drawn differently, and Activity's unread mark is a coloured dot (its accessibility label says "Unread", the screen shows colour alone).
- **Empty states:** 23 screens write their own, 20 as one muted line with no next step.
- **Errors** already share one helper (`LoadError`, 56 files) shown as a banner with Retry; Kids writes its own message.
- **No icons:** glyphs ("›", "✕", "+") and one emoji stand in.

## User Scenarios & Testing *(mandatory)*

### User Story 1: Every screen looks the same way while it loads, when it's empty and when it fails (Priority: P1)

A parent opens the Kids tab on a slow connection. Instead of a heading over a blank area, grey shapes in the layout of the rows that are coming show until the list arrives. If loading fails, a box says what failed and offers **Try again**. If the list is empty, a box says what's missing and what happens next ("No games yet. Games show up here once the coach adds them."). Rows look and behave the same on every screen, and a status is always a word in a tinted label, never colour alone. At the largest text size, a row's status drops below its title instead of squeezing it.

**Why this priority**: it's the whole slice: every later slice builds its screens from these blocks, and users get the loading, empty and error states now.

**Independent Test**: on the iOS simulator with a slowed fake API (component tests: a query held pending), each list screen shows placeholder shapes, then rows; with the query failed, the error box and Try again, which refetches; with no rows, the empty box. At the largest text size, a row with a status shows the status under the title.

**Acceptance Scenarios**:

1. **Given** a list screen whose data hasn't arrived, **When** it renders, **Then** it shows placeholder rows in the list's place (its heading and buttons as today), announced once to VoiceOver as "Loading", and no blank area.
2. **Given** the data fails to load, **When** the screen renders, **Then** it shows the error box with the same message as today (offline, generic, rate-limited) and a **Try again** button that refetches; a 404 still shows nothing, as today.
3. **Given** a list with no rows, **When** it renders, **Then** it shows the empty box with a title and a line saying what happens next, using the screen's existing words where it has them.
4. **Given** any row in the app, **When** it renders, **Then** it is the one shared row (title, optional subtitle and eyebrow, optional leading part, optional status label or other trailing part, a chevron when it opens something), and its accessibility label and test id are the same as today.
5. **Given** a status today shown as plain text, a coloured dot or an emoji (season status, registration status, Urgent, invite pending, Cancelled, Activity's unread mark, a muted chat room), **When** it renders, **Then** it is a status label: a word on a tint, in a colour that also differs in lightness, readable in light and dark mode.
6. **Given** the largest text size, **When** a row with a trailing status renders, **Then** the status sits below the title, and the row's text stops growing at 2× (canvas rule); no text is cut off on an iPhone SE.
7. **Given** a row that opens something, **When** it renders, **Then** its chevron is a drawn icon from the app's icon set, not a text glyph; the muted chat room shows a bell-off icon with the word "Muted" in its label, not an emoji.

### Edge Cases

- A screen that shows cached data while refetching shows the data, not placeholders (placeholders only before the first data).
- A screen whose data part is a section of a larger page (a card on the org page) shows placeholders in that card only.
- A query that fails after data was shown keeps the data and shows the error box above it, as the banner does today.
- An org with a custom accent colour: status tints don't use the accent, so they don't change with it.
- Reduced motion: placeholders don't shimmer (they never animate; a still shape is enough).
- Rows inside chat (posts, chips, quotes) keep `Tappable`: they aren't list rows. Chat's own redo is slice d.

### Navigation and focus contract

No views are added or removed and no navigation changes. Focus on screen open stays as today. When placeholders are replaced by rows, VoiceOver focus doesn't move; the "Loading" announcement is made once per screen load, not per placeholder.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The app MUST have one list row block that replaces `ListItem` and `PressableRow` on every screen that uses them (27 files), with the parts of AS-4. A screen's row keeps its test id and accessibility label exactly (the phone tests match on both).
- **FR-002**: A row's text MUST stop growing at 2× the base size, and a row's trailing part MUST move under the title at large text (today's threshold, 1.3×, kept unless the plan measures a better one).
- **FR-003**: The app MUST have one status label block: a word on a tint, in five tones (positive, warning, danger, info, neutral). Its colours come from new theme roles, defined for light and dark, each pair passing the theme's contrast check, and told apart by lightness as well as hue. AS-5's statuses MUST use it. Words stay as today; Activity's unread mark becomes the word "New".
- **FR-004**: The app MUST have a loading block that draws placeholder rows (and a placeholder card) and announces "Loading" once. Every screen that shows a blank list area while its first data loads (the list in "Why") MUST use it; `AdminGate`'s and the chat resolver's spinners stay (they gate a whole screen, not a list).
- **FR-005**: The app MUST have an empty-state block (title, what happens next, optional action) used by the 23 screens with an empty state; each keeps its `*-empty` test id. Where today's text is one line, the plan writes the title and next-step line for each, and they are reviewed at the gate of stage 2.
- **FR-006**: The app MUST have an error block (message, Try again) that `LoadError` renders instead of today's banner, with the same messages, the same 404 behaviour, and the `banner` / `banner-retry` test ids kept (8 phone tests use them). Kids' own error text moves to it.
- **FR-007**: The app MUST have an icon set of drawn line icons with a fixed list of names (at least: chevron, close, back, add, check, share, copy, more, bell-off, and the five tab icons of the canvas for slice b). Each icon takes its size and colour from the theme, is hidden from accessibility unless it is the only content of a control (then it has a label), and `IconButton` draws from it instead of glyphs.
- **FR-008**: Every block MUST take colours, sizes, spacing and type from the theme (lint-enforced as today), and MUST pass `expectAccessible` in light and dark, phone and iPad, and at the largest text size.
- **FR-009**: Each block MUST have component tests (jest-expo) for its states; the tester agent's rules MUST say that a phone test is only for multi-screen journeys or real-device needs, and screen details go in component tests.
- **FR-010**: The phone tests MUST stay green without changes to their matchers, except where a matcher depends on a glyph or emoji this slice replaces (each such change listed in the tasks).

### Key Entities

None (UI only; no data, API or database change).

## Success Criteria *(mandatory)*

- **SC-001**: No list screen shows a blank list area while its first data loads (checked by a component test per screen in FR-004's list).
- **SC-002**: One row and one status label block in the app: no imports of `ListItem` or `PressableRow` remain, and no status is shown by colour or emoji alone.
- **SC-003**: Every phone test that passes on `main` passes on this branch (the PR check runs them all, since `src/ui` is shared code).
- **SC-004**: At the largest text size on an iPhone SE, no row text is cut off on the screens of the a11y tours (the dark/xxxl pass).

## Assumptions

- The co-lead's opinion can change colours and fonts, not which blocks exist; the canvas's building blocks board isn't under review.
- An icon library or SVG renderer can be added (the plan picks it; none is installed).
- Child colour tags (canvas: each child has a colour that follows them) need a stored colour per child: slice b or c.

## Out of Scope / Follow-ups

- The new look (navy, lime, Barlow Condensed, Inter): after the co-lead's answer.
- The five icon tabs, Home and Schedule: slice b. Account under the avatar and Activity as a bell: slice b.
- One filled button per screen (canvas "Buttons" rule): applied screen by screen in slices b–e.
- Offline state as its own box: the error block covers it with the offline message, as today.
- Chat posts and the chat 2× cap: slice d.

## Changed after approval

| What | Approved | Now | Why |
|---|---|---|---|
| Warning status tint (plan D3, light) | #FDEBD3 (canvas) | #FFF3DC | the canvas's green and amber labels differed by hue only (luminance gap under 0.02), against FR-003's "told apart by lightness"; text colours unchanged. Dark palette chosen in L1 (not drawn on the canvas). Undo: until the look change after the co-lead's answer |
| `Row.title` | required | optional, plus `stacked` | the three `PressableRow` users draw their own lines; `AddPlayersPage` and `RosterCard` use `ListItem`'s stacked layout |
| Kids load error words (AS-2) | today's words | the shared messages ("Something went wrong. Try again." / offline) | Kids used its own sentence; it now goes through `LoadError` like every screen (FR-006). No test or flow matched the old words |
| Urgent and unread notice (AS-5) | — | shows "Urgent" only, not "New" too | a row has one status; pinned urgent notices are always unread, and the spoken label still says "Unread." |
| Chat room empty state | in the wording table | stays plain text | chat's redo is slice d |
| Banner's retry word | Banner unchanged | "Try again", as the error box | review: one word for one action |
| Placeholder screens (FR-004) | the tasks' list | plus the org and league pages, league members, child page and its activity, coach team page, event page, roster card, team view | review found them blank while loading, against SC-001 |
| Status lightness gap (FR-003) | ≥ 0.02 | ≥ 0.05, colours adjusted | review: at 0.02 dark green and red differed mainly by hue |
