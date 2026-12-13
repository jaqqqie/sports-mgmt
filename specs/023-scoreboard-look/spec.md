# Feature Specification: Scoreboard look (UI redo, look slice)

**Feature Branch**: `023-scoreboard-look`

**Created**: 2026-12-12

**Status**: Draft

**Input**: Owner brief 2026-12-12: apply the "Scoreboard, toned down" look from the design canvas (https://claude.ai/artifact/XeheTWc5MaG1kirhHYb5Es, sections 7–8, boards Quiet-Swipe, Quiet-Schedule, Final-Child, Final-Chat, Final-Manage) as the app's default theme. This **replaces** the owner's 2026-12-10 call "keep today's colours and fonts". Today's app for comparison: https://claude.ai/artifact/S1hkzoNzN9orzQ7wS2JbVV (ten iPhone 15 screenshots, 2026-12-12).

**Depends on**: slices a–e of the UI redo (014–020, 022), all on `main`.

## Why

Slices a–e gave the app the canvas's layout but kept today's blue and the system font. The owner chose the toned-down Scoreboard look (navy, one lime accent on times, condensed headings) and wants it before payments (013).

What the canvas look is, read from the five boards:

| Part | Canvas |
|---|---|
| Ground | pale grey page, white cards, thin grey dividers |
| Text | near-black navy ink; two muted greys for secondary lines |
| Emphasised block | dark navy block (Home's swipe cards, the child's Next up card), white text, the **start time in lime**, a soft blue-grey for the small lines |
| Buttons, selected tab, links | navy (filled buttons navy with white words) |
| Status | small tinted labels (Moved: amber; Registered: green) |
| Headings and times | Barlow Condensed, heavy |
| Everything else | Inter |

## User Scenarios & Testing *(mandatory)*

### User Story 1: The app wears the Scoreboard look (Priority: P1)

Jo opens the app. Home's swipe cards are dark navy with the start time in lime; the page behind is pale grey with white cards; headings ("Saturday, Dec 12", "Chat") are in a tall condensed face; the rest reads in Inter. The Sign up button in Needs you, the selected tab and the selected child in the child switcher are navy, not blue. On the child page the Next up card is the one navy block, its time in lime. In chat and Manage nothing is coloured except status labels and the navy controls. With the phone in dark mode the same screens are dark, the emphasised block still stands apart from the page, and the time is still lime.

**Why this priority**: it's the slice.

**Independent Test**: theme unit tests (contrast in both modes, every look complete); jest-expo tests of the two emphasised blocks (time drawn in the time role, the rest in the block's text role); the largest-text phone tours on the iPhone SE; fresh iPhone 15 screenshots compared with the canvas.

**Acceptance Scenarios**:

1. **Given** light mode, **When** Home shows today's events, **Then** each card is the emphasised navy block, its start time is lime, its other words are white or the block's soft secondary colour, and nothing else on Home is navy-filled except controls (buttons, the selected tab, the page dots).
2. **Given** a child page with a next event, **Then** the Next up card is the page's only emphasised block, with the event's time in lime and its other words in the block's text colours.
3. **Given** a cancelled event on either block, **Then** it is drawn as today (not emphasised, struck through, "Cancelled" label); no lime.
4. **Given** any screen, **Then** headings and the emphasised blocks' times are in Barlow Condensed and all other text in Inter, in the same words and letter case as today.
5. **Given** dark mode, **Then** every screen uses the look's dark values: a near-black page, raised dark surfaces, light text, an emphasised block visibly distinct from the page, lime times, and controls that read on the dark page.
6. **Given** a status label (Registered, Moved, Changed, Cancelled, …), **Then** it keeps its status colour (tint + ink), in both modes.
7. **Given** the theme package, **Then** the Scoreboard look is the default of a named set of looks, today's look is kept in the set under its own name, and nothing in the app lets anyone pick a look yet.

### User Story 2: Two small fixes seen in the screenshots (Priority: P1)

1. **Event type shown once.** Today Home's card reads "Practice", "Leo", "5:45 PM", "3rd–4th Navy · Practice", and the child's Next up card reads "Next up", "Practice · Tue, Dec 15 · 6:00–7:30 PM", "3rd–4th Navy · Practice". **Given** either card, **Then** the event type appears once: the card's team line names the team, plus "vs <opponent>" for a game ("3rd–4th Navy" for a practice; "Hawks 10U vs Riverside" for a game, "Hawks 10U vs TBD" when no opponent is set). The kind word stays where it is today (Home: the card's top line; child: the start of the when line). What a screen reader hears for each card does not change.
2. **No gap above Reply/React.** **Given** a chat post with no reactions, **Then** Reply / React / the time sit under the post's words with the same spacing as the space between the sender line and the words; there is no empty band where reaction chips would go. A post with reactions is unchanged.

**Acceptance Scenarios**: as stated in 1 and 2; plus the phone calendar copy (017's "Add these to my phone's calendar") keeps today's titles ("3rd–4th Navy · Practice"), since a calendar entry has no separate kind line.

### Edge Cases

- **Largest text (xxxl) on the iPhone SE**: Inter runs a little wider than the system font and Barlow Condensed much narrower. Every screen the a11y tours (`a11y-01`…`a11y-05`) and `chat-012-a11y` visit still fits as those flows check today, in light and dark.
- **Fonts at app start**: text never shows in a fallback face and then jumps; the fonts are part of the app build (ADR 0023), so they are there before the first frame.
- **Per-org accent** (`withAccent` in the theme package, unused by any screen today): keeps working on any look; not wired to anything new.
- **Placeholders, empty and error states** (014 blocks): take the new colours through their roles; no change in shape.
- **iPad**: same look; no layout change.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The theme package MUST define a set of named looks, each with a light and a dark theme; the Scoreboard look MUST be the default; today's look MUST be kept in the set under its own name. Theme selection takes the phone's mode and the look (defaulting to Scoreboard). No picker, setting or stored choice is added.
- **FR-002**: The Scoreboard look's colour values MUST follow the canvas boards in light mode (ground, surfaces, ink, muted inks, dividers, navy controls, navy emphasised block, lime times, status tints) and MUST define dark-mode values in the same spirit (plan picks them).
- **FR-003**: The emphasised block MUST have its own colour roles (block, its text, its secondary text, its time), separate from the control accent, so the block can stay dark navy with lime in both modes while controls take whatever reads on each mode's page. Only Home's banner card and the child's Next up card use these roles.
- **FR-004**: Lime MUST appear only as the emphasised blocks' start time (Home card: the time line; child card: the time part of the when line, with the kind and day in the block's text colour). Nowhere else.
- **FR-005**: Screens MUST NOT gain hard-coded colours or font names; every value comes from theme roles (lint-enforced as today). Screen code changes only where a new role must be named (the two emphasised blocks) and for the two fixes in US2.
- **FR-006**: Every contrast pair the theme declares MUST pass in both modes of every look (text 4.5:1, large text and UI 3:1), and the pairs MUST include the emphasised block's text, secondary text and time on the block.
- **FR-007**: Page titles and card titles (the display and title type styles) and the emphasised blocks' times MUST use Barlow Condensed; section headings (the heading type style), body, label and caption text MUST use Inter, as the canvas draws them (owner, plan gate 2026-12-12). Weights follow the canvas (headings and times heavy; labels semibold; body regular). Text keeps today's words and letter case (no all-caps).
- **FR-008**: Fonts MUST ship inside the app (no network font load at run time) and MUST respect Dynamic Type exactly as today (same caps: 3×, display 2×, cards 2×).
- **FR-009**: Layout (which blocks show, their order and spacing), wording and test ids MUST NOT change (type sizes are part of the look and may change per look), except the team line in US2-1 and the spacing in US2-2.
- **FR-010**: Home card and child Next up card team line: team name, plus " vs <opponent or TBD>" for a game (US2-1). The spoken card labels and the phone-calendar titles keep today's text.
- **FR-011**: A chat post with no reactions MUST NOT leave the reactions' space empty above its action row (US2-2).
- **FR-012**: Before the PR, fresh iPhone 15 screenshots of the same ten screens as the 2026-12-12 gallery MUST be taken from this branch's build and published as a before/after page beside the canvas.

### Key Entities

No data changes. Theme only: a **look** (name, light theme, dark theme); new colour roles for the emphasised block.

## Success Criteria *(mandatory)*

- **SC-001**: Side by side with the canvas boards, each of the ten screens reads as the same look: navy blocks with lime times on Home and the child page, condensed headings, Inter body, colour elsewhere only on status labels and navy controls (owner's judgement on the before/after page).
- **SC-002**: 100% of declared contrast pairs pass in light and dark for every look.
- **SC-003**: The six largest-text flows (`a11y-01`…`a11y-05`, `chat-012-a11y`) pass on the iPhone SE in light and dark.
- **SC-004**: Every phone flow and component test that passes on `main` passes on this branch, with changes only where US2 changes a line's text.
- **SC-005**: Switching the default look back to today's look is a one-line change in the theme package, and the app's tests pass either way.

## Assumptions

- No all-caps: the canvas sets its condensed lines in capitals; the app keeps today's letter case so the words, what screen readers say and what the tests match stay exactly as they are. (Owner can ask for capitals later; it would be a separate change.)
- "Times" in Barlow Condensed means the emphasised blocks' times; times in rows and lists stay in Inter, as body text.
- The canvas has no dark boards; dark values are the plan's, checked by contrast and by screenshots in dark.
- Barlow Condensed and Inter are open-licence fonts (SIL OFL) and may be bundled.

## Changed after approval

- 2026-12-12, plan gate (owner): FR-007 section headings in Inter, following the canvas; FR-009 clarifies that type sizes are part of the look; the font edge case restated for fonts built into the app. Can be undone until the PR merges.
- 2026-12-12, stage 5: FR-002's "status tints" from the canvas are not adopted. The canvas's green ("Registered") and amber ("Moved") tints have the same lightness, which breaks 014's rule that status tones must differ in lightness, not hue alone (`status-roles.test.ts`). Today's tints stay; their inks already match the canvas. Can be undone until the PR merges by picking a lighter amber or darker green tint that passes.
- 2026-12-12, stage 5 (owner): at the largest text on an iPhone SE, Inter (about 12% wider than the iPhone's font) made a chat post taller than the list (`chat-012-a11y`, release blocker 28). Above 1.5x text the chat room now draws in the iPhone's own font; at normal sizes it stays Inter. A lower chat cap (1.8x) was chosen first and dropped: the constitution's WCAG AA needs text to reach 200%. Can be undone until the PR merges.

## Out of Scope / Follow-ups

- A look picker or per-user / per-org colours (roadmap "Later: user-selectable colours").
- Layout changes the canvas shows that slices a–e did not adopt (child initials on Home cards, "arrive by" placement, Roster quick action).
- Icons, spacing scale and radius changes beyond what colours and fonts need.
