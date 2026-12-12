# Feature Specification: Team chat room redo and the 2× text cap (UI redo, slice d)

**Feature Branch**: `019-chat-redo`

**Created**: 2026-12-12 (drafted overnight; owner pre-approved every decision, each marked "Decided overnight:")

**Status**: Draft, gate auto-approved by the owner's overnight rule (2026-12-12)

**Input**: Owner brief 2026-12-12, slice d. Design canvas board "Final-Chat", for **layout and content only**. Today's look (theme roles, 014 blocks). Release blocker 28's open item: `chat-012-a11y` at the largest text on the iPhone SE.

## Why (from the code and the release blockers, 2026-12-12)

- Today's room (`apps/mobile/src/features/chat/RoomScreen.tsx`, `PostRow.tsx`, `PostList.tsx`) already has most of the canvas: sender name and tag (`chatTagLabel`: "Head coach", "Admin", "Parent"), time, reply quote (`QuoteBlock`), reaction chips (`ReactionChips`), a "New messages" divider, a typing line and the composer. Reply and React exist but are hidden: long press opens the menu (`PostMenuSheet`), a right swipe starts a reply, and VoiceOver users get accessibility actions. The header is only the team's name with "›" (opens Room info).
- The header doesn't say how many people are in the room, and muting is two levels deep (title › Room info › Mute switch).
- **Release blocker 28 (open):** at the largest text on the iPhone SE "one post grows to ~420 pt while the post list has ~290 pt above the composer, so a post can never be wholly on screen" (`specs/012-team-chat/verification/e2e-unrun.md`, run 2026-12-09). Post text today scales to 3× (`MAX_FONT_SCALE`); rows elsewhere stop at 2× (014's row rule, Home's banner card).

## User Scenarios & Testing *(mandatory)*

### User Story 1: A room that shows who's there and what to do with a post (Priority: P1)

Jo opens the Hawks 10U room. The header says "Hawks 10U" and under it "Team chat · 14 people", with a bell button at the right. Posts show the sender's name, their tag ("Head coach", "Parent"), the time, a reply's quote, reactions, and under each post two small buttons, **Reply** and **React**. Where Jo stopped reading, a divider says "3 new". At the bottom, today's composer.

**Why this priority**: it's the slice.

**Independent Test**: jest-expo component tests with the fake chat API (a room with a coach's post, a reply, reactions, unread posts, a muted room, a read-only room, an admin reading as moderator). No new phone journey: the room's journeys exist (`chat-012-*`); two are updated.

**Acceptance Scenarios**:

1. **Given** Jo opens a room, **Then** the header shows the team name (tapping it opens today's Room info, as today) and under it "Team chat · <N> people", N = the room's coaches + admins who posted + family adults (today's people read, `GET /v1/chat/rooms/{teamId}/people`); "1 person" for one; just "Team chat" until the people read answers.
2. **Given** Jo can mute this room (`header.can.mute`), **Then** a bell button shows at the right of the header: spoken "Notifications on" (icon `bell`) or "Notifications muted" (icon `bell-off`), no hint (*Decided overnight: `IconButton` has no hint prop, and adding one is a `ui/` change*). Tapping it mutes or unmutes (today's mute call), announces "Muted" / "Unmuted", and Room info's Mute switch shows the same state. **Given** Jo can't mute (an admin reading as moderator), **Then** no bell.
3. **Given** a post Jo can reply to and react to, **Then** under the post are **Reply** and **React** (link-style buttons in muted text, *Decided overnight: muted, not accent, so a screen of posts has no column of coloured words (restraint; colour for status only)*, spoken "Reply to <name>", "React to <name>'s message"). Reply starts a reply as the menu's Reply does today (composer shows "Replying to <name>"). React opens today's menu sheet with the six reactions at its top. A post being sent, a removed post, or a read-only room shows neither; only what the post's `can` and the room allow shows (today's `allowedActions`).
4. **Given** unread posts when the room opens, **Then** the divider above the first unread post says "<N> new" (spoken "<N> new messages", "1 new message" for one), N = the posts from the divider to the newest loaded post that aren't Jo's own or removed (the server's unread count leaves removed posts out); "99+ new" above 99 (the wording's cap: a first page holds at most 50 posts, so today the fallback comes first). When the first page doesn't reach the newest post (more unread than one page), it says "New messages" as today. (A room opened at a post, `at`, has no divider, as today.)
5. **Given** today's long press, swipe right and accessibility actions, **Then** they still work exactly as today.

### User Story 2: Posts that fit on the screen at the largest text (Priority: P1)

At the largest text size on an iPhone SE, Jo opens the room. Post text, names, tags, times, quotes, reaction chips, the Reply/React buttons, the day separators, the divider, the typing line and the header stop growing at 2× the normal size. The seed's tallest post (a reply with its quote and a reaction) fits in the post list above the composer, and so does a plain post of up to about 80 characters (plan R1: ~340 pt of list, 48 pt per body line at 2×, ~17 characters a line).

**Why this priority**: release blocker 28's open item; the brief names it.

**Independent Test**: component tests read `maxFontSizeMultiplier` on every text in the room (2) and on the composer (3, today's: the field is capped at 3 lines high). The phone check is `chat-012-a11y` on the xxxl SE pass.

**Acceptance Scenarios**:

1. **Given** the room at any text size, **Then** every text in the header, the post list (posts, quotes, chips, Reply/React, day separators, divider, "Earlier messages" text if drawn by the room) and the typing line has `maxFontSizeMultiplier` 2. The composer's field keeps today's 3× and its 3-line height limit.
2. **Given** the largest text on an iPhone SE, **When** `chat-012-a11y` scrolls to each seeded post, **Then** the post's sender line and its last line (chips or Reply/React) are visible together.
3. **Given** a post longer than fits even at 2× (up to 1000 characters), **Then** it is not cut: it scrolls like any long content. *Decided overnight: no "Show more"; hiding text would fail WCAG 1.4.4's intent and the long-press target stays the whole post.*

### Edge Cases

- **Muted room with a mention**: unchanged rules (a mention still notifies); the bell's state is the room's `muted`.
- **Mute fails**: today's room error (`chatErrorMessage`, e.g. "Something went wrong. Try again." for a server error) shows; the bell returns to its last state; nothing is announced.
- **Divider after sending**: Jo's own new posts never count in "N new"; the divider stays for this visit (today's rule).
- **Read-only room** (archived): no Reply/React buttons, no bell change (mute is still allowed if `can.mute`; today's switch is), today's read-only bar.
- **Moderator (admin not a member)**: today's banner; Reply/React per `allowedActions`.
- **People read fails**: the subtitle stays "Team chat"; no error box for it (it is decoration; today's room info shows its own error).
- **Largest text**: the header's subtitle wraps under the name; the bell keeps a 44 pt target.

### Navigation and focus contract

No new view. The room keeps today's contract (focus on the first unread post, or the newest; Back as today per stack: Chat, Home, Activity, Admin, and 018's Family, 020's Manage). Changes:

| Control | Focus after |
|---|---|
| Bell | stays on the bell; its new state is announced |
| Reply (under a post) | moves to the composer, as the menu's Reply does today (`composerFocusNonce`) |
| React (under a post) | today's menu sheet; closing it returns focus to the post (`closeMenu`, as today) |

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Header: team name (`chat-room-title`, text = team name only, as today, opening Room info), subtitle `chat-room-subtitle` ("Team chat · 14 people" / "Team chat · 1 person" / "Team chat"), bell `chat-room-mute` (`IconButton`, shown only when `header.can.mute`).
- **FR-002**: The bell MUST call today's `toggleMute` (the same code path as Room info's switch) and announce the result.
- **FR-003**: Each post with any of reply/react allowed MUST show **Reply** (`chat-reply-<postId>`) and **React** (`chat-react-<postId>`) under its chips, per today's `allowedActions`; their actions are today's `onAction("reply")` and the menu sheet.
- **FR-004**: Divider (`chat-new-divider`) text "<N> new", spoken "<N> new messages", per US1 AS-4; "New messages" when `newerCursor !== null` at open (more unread than the first page).
- **FR-005**: Every text in the room except the composer field MUST have `maxFontSizeMultiplier` 2. No `ui/` change. *Decided overnight (reconciled with 016–018, plan "Reconciled"): the room wraps its header, list, banners, typing line and composer in `MaxFontScaleContext.Provider value={ROW_MAX_FONT_SCALE}`, imported from `@/ui/Text` and `@/ui/Row` as 016's `NeedsYou.tsx` and 018's `ChildSignUps.tsx` do; no file under `ui/` changes, so the phone-test selection stays the chat area. The composer field keeps 3× (`MessageField` sets its own cap); the composer's bars ("Replying to …", Send) stop at 2×; the sheets (menu, room info, reactors, report, remove) are outside the cap, as today.*
- **FR-006**: Names, tags and their words are today's (`chatTagLabel`: "Head coach", "Admin", "Parent", from role data). *Decided overnight: the canvas's "Coach" tag is today's tag; no new tag style.*
- **FR-007**: Every colour from theme roles; no emphasised focal block (Chat has none, owner brief); Send stays the only filled button.
- **FR-008**: The room MUST pass `expectAccessible` in light and dark, phone and iPad, and at the largest text.
- **FR-009**: Tests: jest-expo for every detail above; flows `chat-012-us1-post-and-reply` (divider text) and `chat-012-a11y` (bell, Reply/React, the fit check of US2 AS-2) updated; no new journey.

### Key Entities

None new. Reads: today's room header, posts, people.

## Success Criteria *(mandatory)*

- **SC-001**: Reply and React reachable with one tap on any post that allows them (today: long press or swipe).
- **SC-002**: Muting a room takes one tap from the room (today: three).
- **SC-003**: At the largest text on an iPhone SE, every post of `chat-012-a11y`'s seed fits in the post list (US2 AS-2), closing release blocker 28's open item once the xxxl SE pass runs. **Not met (run 2026-12-12):** Rob's and Carlos's posts fit; Luis's reply (quote + text + chip + Reply/React) is 367 pt against a 291 pt list (plan R1 "Measured"). Open in release blocker 34.
- **SC-004**: Every `chat-012-*` flow that passes on the base branch passes on this branch.

## Assumptions

- "N people" counts adults (the people read lists adults; children have no accounts, Principle VI).
- The canvas's post bubbles are not used: today's list layout with avatars stays (owner: restraint).

## Changed after approval

Spec auto-approved by the owner's overnight rule; these changes were made while building (2026-12-12), each undoable before the PR merges:

- FR-005: the cap is a context provider in the room rather than a prop per text (016/017's pattern); composer bars at 2× too; sheets outside.
- US1 AS-2: the bell has no hint (no `ui/` change).
- US1 AS-3: Reply/React in muted text.
- US1 AS-4: spoken "1 new message" for one.
- Edge case "Mute fails": the error is whatever `chatErrorMessage` says (not always "We couldn't …").
- US1 AS-4 (review): removed posts don't count; the "New messages" fallback is for more unread than one page (the draft said "opened around an older post", which has no divider).
- Bell (review): a second tap while a mute call is in flight is ignored.

## Out of Scope / Follow-ups

- New reactions, threads, read receipts.
- Showing family names in the header (room info shows families as a count only, 012 FR-026).
- A "Show more" for long posts.
