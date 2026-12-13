# Implementation Plan: Scoreboard look

**Branch**: `023-scoreboard-look` | **Date**: 2026-12-12 | **Spec**: [spec.md](spec.md)

## Summary

The theme package gets a set of named **looks** (`scoreboard`, the default, and `calm`, today's values). Scoreboard's colours follow the canvas in light mode, with dark values picked to the same plan; four new colour roles carry the emphasised navy block and its lime time, so that block no longer shares `accent` with buttons. Inter and Barlow Condensed ship **inside the app build**: the font files are copied into the repo and embedded by the `expo-font` config plugin that SDK 58 already includes (ADR 0023). Screens change only in the two emphasised cards (new roles, the event-type fix), the chat post (gap fix), and four shared primitives that set fonts.

## Technical Context

**Language/Version**: TypeScript ~6.0, React Native 0.88, Expo SDK 58
**Primary Dependencies**: `expo-font` 58.0.12 (already installed as part of `expo`, pod `ExpoFont` already in the build); no new npm package
**Testing**: Vitest (`packages/theme`), jest-expo (mobile components), Maestro (phone flows)
**Target Platform**: iOS phone tests (iPhone 15, iPhone SE, iPad); Android builds keep working (same font names, see D2)
**Constraints**: contrast pairs ≥ 4.5 / 3; largest text on iPhone SE fits; no layout, wording or test-id changes (spec FR-009)
**Scale/Scope**: 1 package, ~9 mobile files, 5 new font files

## Constitution Check

| Principle | Check |
|---|---|
| I–VIII, X, XII | Not touched (no data, auth, payments, messaging rules). |
| IX No child data to third parties | Fonts ship in the app; no request to Google Fonts or any font server at run time. Pass. |
| XI Accessibility | Every contrast pair passes in both modes of both looks (measured, D4); Dynamic Type caps unchanged; the six largest-text flows on the SE run in stage 5 and the PR check. Screen-reader labels unchanged (spec FR-010). Pass. |
| XIII Mobile-first | Phone app only. Pass. |

## Decisions

### D1. Looks: a named set, Scoreboard the default

`packages/theme/src/index.ts` (split into `looks/scoreboard.ts`, `looks/calm.ts` if it grows past ~250 lines):

```ts
export type LookName = "scoreboard" | "calm";
export interface Look { name: LookName; light: Theme; dark: Theme }
export const looks: Record<LookName, Look>;
export const DEFAULT_LOOK: LookName = "scoreboard";
export function themeFor(scheme: "light" | "dark" | null | undefined, look: LookName = DEFAULT_LOOK): Theme;
export const light: Theme; // = looks[DEFAULT_LOOK].light (kept: tests and stories import it)
export const dark: Theme;  // = looks[DEFAULT_LOOK].dark
```

`Theme` gains `look: LookName`. `ThemeProvider` keeps its props; it calls `themeFor(scheme)`, so the default decides. No setting, store or picker (spec FR-001). SC-005: flipping `DEFAULT_LOOK` to `"calm"` must leave every unit and component test green; a theme test renders both looks through every declared pair and every type role, and the stage-6 run of the mobile suite with `DEFAULT_LOOK = "calm"` is done once by hand (not a permanent CI job).

### D2. Fonts: embedded at build time, files in the repo (ADR 0023)

- Files: `apps/mobile/assets/fonts/` — `Inter-Regular.ttf`, `Inter-SemiBold.ttf`, `Inter-Bold.ttf`, `BarlowCondensed-Bold.ttf`, `BarlowCondensed-ExtraBold.ttf` (≈ 1.2 MB; the faces D5 uses), plus `OFL-Inter.txt` and `OFL-BarlowCondensed.txt`. Copied once from `@expo-google-fonts/inter@0.4.3` and `@expo-google-fonts/barlow-condensed@0.4.1` (npm tarballs; Google Fonts builds, SIL OFL 1.1), renamed to each face's PostScript name; sha256 of each recorded in `assets/fonts/SOURCES.md`.
- Embedding: `["expo-font", { fonts: [...the five paths] }]` in `app.config.ts` `plugins`. iOS lists them in `UIAppFonts`; Android copies them as `assets/fonts/<file>`, where the family name is the file's base name — the PostScript name, so **one name works on both platforms**.
- Names (measured 2026-12-12 from the files' `name` tables, ID 6): `Inter-Regular`, `Inter-SemiBold`, `Inter-Bold`, `BarlowCondensed-Bold`, `BarlowCondensed-ExtraBold`.
- **Weight**: with a named face the weight is in the face. `Text` and `StruckText` take both through `fontFor(theme, role)` (theme package), which sets `fontWeight` only when the look's `font.named` is `false` (Calm: `"System"` + weight). `TextField` and `MessageField` already set only `fontFamily: font.family.regular`, so they need no change. Setting both on iOS can make React Native look up another face in the family; stage 5's first task checks each face renders as itself on the simulator (one screenshot of a test screen).
- **Why not load at run time (`useFonts`)**: it needs no rebuild, but the app must hold its splash screen until the fonts load, every cold start pays for it, and the phone flows start asserting while text may still reflow. Embedded fonts are there before the first frame.
- **Dev build / phone tests**: `app.config.ts` and new native assets change the build's fingerprint, so the first `scripts/verify --flows` and PR check on this branch do a **cold build** (about 6 min more, once, as for `react-native-svg` in ADR 0020). Nobody needs to install anything by hand; a developer's own dev client on a simulator needs `pnpm --filter @sm/mobile ios` once.
- Jest: font names are plain strings; nothing loads.

### D3. Colour roles

New roles (both looks define them; Calm maps them to today's `accent` / `onAccent`, so Calm looks exactly as today):

| Role | Use | Scoreboard light | Scoreboard dark |
|---|---|---|---|
| `emphasis` | the emphasised block's fill | `#0E1A2B` | `#1F3354` |
| `onEmphasis` | its main words | `#FFFFFF` | `#FFFFFF` |
| `onEmphasisMuted` | its small lines (kind, child, place, arrive) | `#9FB0C6` | `#B4C2D6` |
| `emphasisTime` | its start time only | `#C6F432` | `#C6F432` |

Changed values (Scoreboard; Calm keeps today's):

| Role | Light | Dark | Canvas source |
|---|---|---|---|
| `background` | `#F4F5F7` | `#0A0F17` | page grey |
| `surface` / `surfaceRaised` | `#FFFFFF` / `#FFFFFF` | `#131B27` / `#1B2533` | white cards |
| `text` | `#0E1A2B` | `#F2F4F7` | navy ink |
| `textMuted` | `#4A5668` | `#A9B4C2` | muted ink |
| `border` | `#7A8494` | `#7D8899` | kept ≥ 3:1 for outline controls (canvas's `#E6E9EE` divider would fail) |
| `accent` / `onAccent` | `#0E1A2B` / `#FFFFFF` | `#E3E9F2` / `#0E1A2B` | navy controls; in dark a pale control reads on the dark page |
| `focusRing` | `#0E1A2B` | `#E3E9F2` | follows accent |
| status tints and inks | today's | today's | the canvas's "Moved" `#FDEBD3` and "Registered" `#E3F1E8` tints have the same lightness, which fails 014's rule that status tones differ in lightness (not hue alone), so today's tints stay (found in stage 5) |
| `danger`, `success`, `overlay`, `placeholder` | today's | today's | — |

### D4. Contrast (measured 2026-12-12 with `contrast.ts`)

Light: text/background 16.0, textMuted/background 6.8, textMuted/surface 7.4, border/surface 3.8 (ui), onEmphasis/emphasis 17.5, onEmphasisMuted/emphasis 7.9, emphasisTime/emphasis 13.6, accent/surface 17.5.
Dark: text/background 17.4, textMuted/surface 8.2, textMuted/surfaceRaised 7.4, border/surface 4.8, onEmphasis/emphasis 12.7, onEmphasisMuted/emphasis 7.0, emphasisTime/emphasis 9.9 (at `#1F3354`), accent/surface 14.2, onAccent/accent 14.3.
New declared pairs: `onEmphasis`, `onEmphasisMuted`, `emphasisTime` on `emphasis` (text). Status pairs unchanged from today. The dark block is 1.5:1 against the page (no rule needs more: it carries text, not meaning); the dark screenshots are the check that it stands apart.

### D5. Type

`Theme.font` becomes `{ named: boolean; family: { regular; medium; bold; condensed; condensedHeavy } }`. `medium` keeps its key (Inter's SemiBold face, today's weight 600). Calm: all `"System"`, `named: false`.

| Type role | Calm (today) | Scoreboard | Size |
|---|---|---|---|
| display | System 700 | `BarlowCondensed-ExtraBold` | 32/38 → **34/36** |
| title | System 700 | `BarlowCondensed-Bold` | 24/30 → **26/28** |
| heading | System 600 | `Inter-Bold` (canvas section headings are Inter, not condensed) | 20/26 → **18/24** |
| body | System 400 | `Inter-Regular` | 17/24 |
| label | System 600 | `Inter-SemiBold` | 15/20 |
| caption | System 400 | `Inter-Regular` | 13/18 |
| **time** (new) | = title | `BarlowCondensed-ExtraBold` | **40/42** |

Sizes become per-look (`type` moves into each look). `time` is used only by Home's banner card time; the child card's when line stays `title` with the time part in `emphasisTime` (D6). At the cards' 2× cap the time is 80 pt: "12:45 PM" in Barlow Condensed ExtraBold is about 250 pt wide, inside the SE card's ~255 pt text width at largest text — tight; stage 5 measures it on the SE xxxl pass, and the size drops to 36 if it wraps.

Section headings: the canvas draws "Needs you", "Next up", "Chat" in Inter bold, and Barlow only for page titles, the day and time lines, the card title and the chat room name. The plan follows the canvas: `display` and `title` (page titles, card titles, times) are condensed; `heading` (section headings) is Inter Bold. Owner chose this at the plan gate (2026-12-12).

Navigation: `src/ui/navigation.ts` `headerTitleStyle` takes `fontFamily` from the theme (`title`'s family; today the system font). Tab labels already draw with the app's `Text` (`TabLabel`, variant `label`), so they follow the theme with no change.

### D6. The two emphasised cards (spec FR-003, FR-004, FR-010)

- `BannerCard.tsx`: `card` fill `emphasis`; kind and child lines `onEmphasisMuted`; time `variant="time"` `color="emphasisTime"`; title line `onEmphasis`; place, arrive, changed lines `onEmphasisMuted`. Cancelled card unchanged (surface, struck time). Team line: new `cardTeamLine(e)` in `home/wording.ts` — `"3rd–4th Navy"` for a practice, `"Hawks 10U vs Riverside"` / `"… vs TBD"` for a game. `cardTitle` stays for `phoneCalendar.ts` and `cardLabel` stays as is (spoken text unchanged).
- `ChildNextCard.tsx`: fill `emphasis`; "Next up" `onEmphasisMuted`; the when line is one `Text` (`title`, `onEmphasis`) with a nested `Text` for the time part in `emphasisTime` — same string, same line breaking. Needs `whenParts(e)` → `{ lead: "Practice · Tue, Dec 15 · ", time: "6:00–7:30 PM" }` beside `whenLine` (which stays, `whenLine === lead + time`, unit-tested). Team line: new `nextTeamLine(team, e)` (same rule as Home); `teamLine` stays for `nextCardLabel` (spoken unchanged). 
- Text tones: `TextTone` unchanged; the cards pass `color=` roles (the `Text` prop exists for this).
- The page dots (`Banner.tsx`) stay `accent`.

### D7. Chat gap (spec FR-011)

The gap comes from `PostRow`'s action row: each action is a 44 pt tap target with its word centred, so the word sits ~12 pt below the row's top, plus `content` `paddingVertical` and the `body` `gap`. Fix (as revised in review): pull the action row up, only when the post has no reactions and shows Reply or React, by the slack at the current text size, `(minTapTarget − label lineHeight × fontScale) / 2`, capped at the space between the text and the row (`space.xs × 2` = 8 pt), so the 44 pt targets never cover the post's words; at large text the word fills the target and nothing moves (`pullUpFor`). A component test pins the style per case. `chat-012-a11y` (SE, xxxl) re-runs in stage 5 because the post height changes.

### D8. Screenshots and the before/after page (spec FR-012)

- "Before": the ten 2026-12-12 shots, copied to this session's scratchpad (`before/`).
- "After": the same seven flows with temporary `takeScreenshot: redo-NN-…` steps at the same points (as on 2026-12-12; Maestro writes them under `.e2e/logs/<pass>__<flow>__a1/…/takeScreenshot/`), run with `scripts/verify --flows` on iPhone 15 light. The steps are reverted before the commit (not part of the PR).
- A new artifact "Scoreboard look: before and after" with ten before/after pairs and the canvas link; published before the PR, linked in the PR body.

## Files

| File | Change |
|---|---|
| `packages/theme/src/index.ts` (+ `looks/*.ts`) | D1, D3, D5 |
| `packages/theme/test/*.test.ts` | looks, new pairs, both looks × modes, type roles' families |
| `specs/001-family-profiles/contracts/theme-tokens.md` | new roles, looks, `time` |
| `apps/mobile/assets/fonts/*` | five faces, licences, SOURCES.md |
| `apps/mobile/app.config.ts` | `expo-font` plugin |
| `apps/mobile/src/ui/Text.tsx`, `StruckText.tsx` | `fontFor` (weight only when `!font.named`); `Text` gains `underline` and `strong` (review fix: links and mentions) |
| `apps/mobile/src/ui/navigation.ts` | header title fontFamily from theme |
| `apps/mobile/src/features/home/BannerCard.tsx`, `home/wording.ts` | D6 |
| `apps/mobile/src/features/children/ChildNextCard.tsx`, `children/wording.ts` | D6 |
| `apps/mobile/src/features/chat/PostRow.tsx` | D7; links underlined, mentions `strong` |
| `docs/adr/0023-bundled-fonts.md` | D2 |
| `e2e/selection/areas.ts` | map `apps/mobile/assets/fonts/**` (likely `shared`) |

## Tests

- Theme (Vitest): every look × mode passes every declared pair; the three emphasis pairs are declared; both looks define every role and type role; `themeFor(scheme)` returns Scoreboard, `themeFor(scheme, "calm")` today's values (pinned hex for 3 roles); `font.named` matches the families (System ⇔ false).
- Components (jest-expo): BannerCard and ChildNextCard draw the time in `emphasisTime` and the fill in `emphasis`, a cancelled card has neither; team line per kind ("3rd–4th Navy", "Hawks 10U vs Riverside", "… vs TBD"); spoken labels unchanged (existing tests); `whenParts` joins to `whenLine`; PostRow action row offset with and without reactions; `Text` sets no `fontWeight` under Scoreboard and sets it under Calm.
- Existing tests that pin text: grep for `· Practice"` / `teamLine` / `cardTitle` in mobile tests and e2e flows (stage 3).
- Phone: no new flow. Stage 5 runs `scripts/verify --flows` for the six largest-text flows on the SE in light and dark (they need the dark/xxxl pass, memory), the Home and child flows that read the card team line, and the seven screenshot flows. The PR check then runs everything (`packages/theme` is `shared`: every flow, light and dark iPhone 15; about 3½ h — `limit-full-check-reruns`: one full run, then failed flows alone).

## Risks

| Risk | Mitigation |
|---|---|
| Inter is a little wider than the system font: a line at xxxl on the SE wraps where it didn't (chat-012-a11y was just squeezed in 022) | the six SE xxxl flows run early in stage 5; fix by type size per look, not layout |
| Phone flows match card text "· Practice" | stage 3 grep; only lines spec US2-1 changes |
| iOS picks a different face when weight and named family are both set | D2: no weight with named faces; simulator check first |
| Cold build adds ~6 min to the first run | once; stated in the PR |
| Dark block barely stands apart from the page | dark screenshots in stage 6; raise `emphasis` lightness if needed (contrast still passes) |

## Complexity Tracking

None.
