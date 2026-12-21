# Sideline360 design handoff: direction G ("Connected feel")

This folder has the chosen direction for the app's redesign. The screens are static HTML mockups at phone size (390×844), meant to be read as a reference, not shipped. Open any file in `screens/` in a browser to see it. `brief/` holds the functional brief. It says what the app must do, and its rules for privacy, accessibility and money still apply.

## What to build

Restyle and restructure the existing app to match these screens. Keep every behaviour the brief requires. Where a screen and the brief disagree, the brief wins and the difference should be flagged.

| File | Screen | Who |
|---|---|---|
| `screens/G-1-Home.html` | Home: child filter, "Next up" card, this week, needs you | Parent |
| `screens/G-2-Event.html` | Event opened as a sheet over Home, with its team chat messages | Parent |
| `screens/G-3-Chat.html` | Team chat with pinned "Next" strip, event card inside a message, floating message box | Parent |
| `screens/H-1-Signup.html` | Sign-up step 2 of 3: grade and division | Parent |
| `screens/H-2-Review.html` | Sign-up step 3 of 3: what the club will see, fee note | Parent |
| `screens/H-3-Signups.html` | Admin: sign-ups grouped by division, "No team" highlighted | Admin |
| `screens/H-4-Place.html` | Admin: sheet to put a child on a team | Admin |
| `screens/H-5-Team.html` | Admin: team page with status and fix at the top | Admin |
| `screens/H-6-Web.html` | Later: the same admin parts on a laptop, as two panes | Admin (web) |

## The five ideas that make it feel connected

1. **A floating, see-through tab bar.** It's inset 16 pt from the sides and 26 pt from the bottom, and content scrolls underneath it. The current tab is a dark pill inside the bar. Parents get Home, Schedule, Chat and Family. Admin mode swaps in Season, Sign-ups, Teams and People, and shows an "Admin" label at the top.
2. **One color and letter per child, everywhere.** Leo is a blue "L" and Sofia is a coral "S". The color is never the only cue: the letter or name always appears with it.
3. **Details open as sheets over the current screen**, not as new pages: events, placing a child, confirmations. Closing a sheet returns you exactly where you were.
4. **Schedule and chat link to each other.** An event shows the chat messages about it and has a "Reply in the team chat" button. A chat message about an event carries a small card for that event, showing its current status ("Since cancelled").
5. **"Next up" is always one tap away.** It's the big card on Home and a pinned strip at the top of a chat.

Motion (not visible in the static files): sheets slide up from the bottom; the "Next up" card grows into the event sheet; the tab bar can shrink slightly while scrolling. All motion must respect Reduce Motion.

## Design tokens

- **Font:** Manrope 400–800. Titles 28–34 / 800, tracking −0.02em. Body 15–17. Labels 12–14.
- **Colors:**
  - background `#F3F1EC`; surface `#FFFFFF`; ink `#14161B`
  - secondary text `#4A4E57` / `#5B5F69`; lines `#ECEAE4`, `#E3E1DB`, `#D9D6CF`
  - Leo `#2F5BD3`, Sofia `#C2412D` (per-child colors, assigned within a family)
  - cancelled: text `#9B2C1C` on `#FBE6E2`; needs attention: text `#8A4200` on `#FFF4E6`; OK: `#1F6B3F`
- **Glass** (tab bar, floating buttons, chat header): `rgba(255,255,255,0.72–0.78)`, blur 20 with saturate 1.6, 1 px border `rgba(255,255,255,0.9)`, shadow `0 10px 30px rgba(20,22,27,0.16)`. Fall back to a solid surface when the phone's Reduce Transparency setting is on.
- **Corner radius:** tab bar 34; cards 22–28; sheets 28 (top corners); pills and avatars fully round.
- **Touch targets:** at least 44 pt. The main button in flows is 56 pt tall, inside the floating glass bar.
- **Status is never shown by color alone:** every status has an icon and words (cancelled, needs a coach, no team).

## Rules from the brief to keep in mind

- Pushes carry no names or details. Children never sign in. There are no one-to-one messages. A coach sees only a player's name, grade and age.
- An unpaid fee never blocks team placement, schedules or chat.
- Admin work needs the second sign-in step. The "Admin" label shows that mode.
- Must pass WCAG 2.1 AA, work at the largest text size on an iPhone SE, and offer every action without a long press or swipe.

## Open questions and placeholders

- Dark mode for G isn't designed yet.
- `[FEE]` and `[CUTOFF DATE]` in the Spring 2028 sign-up are placeholders.
- Mia Castillo's division (3rd–4th) was assumed for the placement mockups.
- The brief says only admins place children on teams. If coaches should too, that's a new permission.
- The web view (H-6) is a direction for later, not part of the phone build.
