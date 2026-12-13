# Tasks: Scoreboard look (023)

Spec: [spec.md](spec.md) · Plan: [plan.md](plan.md) · ADR 0023

## Stage-3 findings (pins and lists)

- Text pins the US2-1 fix changes: `apps/mobile/test/screens/child-next-card.test.tsx:87,97` ("3rd–4th Navy · Practice", "3rd–4th Navy · Game vs Helotes Hawks"); `apps/mobile/test/screens/home-banner.test.tsx:93,105` ("Hawks 10U · Game vs Riverside", "Comets K–2 · Game vs Helotes"). Spoken-label pins (`home-banner.test.tsx:149,152`) and `phone-calendar.test.ts:68` must NOT change.
- No phone flow reads a card's team line (grep of `e2e/flows` for "· Practice", "· Game vs", "Navy · " finds only Manage/staff/schedule headers, untouched).
- Theme pins: `packages/theme/test/contrast.test.ts` (REQUIRED_PAIRS, `themeFor` identity), `status-roles.test.ts` (`withAccent` with light/dark), `apps/mobile/test/ui/text-heading.test.tsx` (sizes from theme, not literals), `button.test.tsx` (accent from theme). `apps/mobile/test/a11y.ts` reads `danger` from `themeFor` (unchanged values).
- `e2e/selection/areas.ts:151` already maps `apps/mobile/assets/**` (no change).

## Phase 1: Tests first (tester, write mode)

- [x] T001 Theme tests: looks set, default Scoreboard, Calm = today's values, new emphasis pairs, both looks × modes, `font.named` ⇔ families, `time` type role — `packages/theme/test/looks.test.ts` (+ extend `contrast.test.ts` loops to every look)
- [x] T002 Component tests: BannerCard / ChildNextCard emphasis fill, lime time role, muted lines, cancelled unchanged; team line per kind; spoken labels unchanged; `whenParts` joins to `whenLine` — `apps/mobile/test/screens/{home-banner,child-next-card}.test.tsx`, `apps/mobile/test/unit/scoreboard-wording.test.ts`; update the four team-line pins above
- [x] T003 Text primitives: no `fontWeight` under Scoreboard, weight under Calm; font family per variant from the theme — `apps/mobile/test/ui/text-heading.test.tsx`
- [x] T004 PostRow: action row pulled up only when no reactions — `apps/mobile/test/screens/` (the existing PostRow test file)

## Phase 2: Theme and fonts

- [x] T005 Looks, roles, type per look, `themeFor(scheme, look)` — `packages/theme/src/`
- [x] T006 Theme-tokens contract doc — `specs/001-family-profiles/contracts/theme-tokens.md`
- [x] T007 Font files, OFL licences, `SOURCES.md` with sha256 — `apps/mobile/assets/fonts/`
- [x] T008 `expo-font` plugin with the five files — `apps/mobile/app.config.ts`

## Phase 3: App

- [x] T009 `Text`, `StruckText`: `fontFor` (weight only when `!font.named`); header title font only for named looks (`TextField`/`MessageField` needed no change) — `apps/mobile/src/ui/`
- [x] T010 BannerCard + `cardTeamLine` — `apps/mobile/src/features/home/`
- [x] T011 ChildNextCard + `whenParts`, `nextTeamLine` — `apps/mobile/src/features/children/`
- [x] T012 PostRow gap — `apps/mobile/src/features/chat/PostRow.tsx`

## Phase 4: Phone checks (stage 5)

- [x] T013 Simulator check that each face renders as itself (one screenshot; plan D2)
- [x] T014 `scripts/verify --flows` for the six largest-text flows on the SE, light and dark; fix sizes per look if a line no longer fits
- [x] T015 `scripts/verify --flows` Home and child flows (`home-015`, `nav-018`), chat flows touching PostRow (`chat-012`)
- [x] T016 Temporary screenshot steps in the seven flows, run on iPhone 15 (light, plus dark for Home and the child page), revert the steps; publish the before/after page (plan D8)
- [x] T017 One manual run of the mobile unit suite with `DEFAULT_LOOK = "calm"` (SC-005), reverted
- [x] T018 Accessibility record (Principle XI): `expectAccessible` suites green in light and dark (the mobile unit suite); spoken labels unchanged (T002), so no new VoiceOver pass; the six SE largest-text flows (T014). Record in the wrap-up.

## Review fixes (stage 7, 2026-12-12)

- [x] T019 Chat links underlined and mentions in the label face (colour was their only cue; in Scoreboard the accent is the ink's navy) — `ui/Text.tsx` (`underline`, `strong`), `PostRow.tsx`, `chat-room.test.tsx`
- [x] T020 Header title family only for named looks (Calm keeps the platform's bold title) — `ui/navigation.ts`
- [x] T021 PostRow pull-up follows the text size and is capped at the text-to-row space (`pullUpFor`) — `PostRow.tsx`, `chat-post-gap.test.tsx`
- [x] T022 Cancelled Home card's struck time back to `title` size — `BannerCard.tsx`
- [x] T023 Tests: `withAccent` on every look; the `expo-font` list matches the font files — `packages/theme/test/contrast.test.ts`, `apps/mobile/test/unit/bundled-fonts.test.ts`
- [x] T024 Chat room in the platform font above 1.5x text (owner 2026-12-12; `chat-012-a11y` on the SE failed only under Scoreboard, A/B against Calm) — `packages/theme` `withSystemFont`, `ui/theme.tsx` `SystemFontAbove`, `RoomScreen.tsx`, `test/screens/chat-system-font.test.tsx`

## Phone check record (stage 5, 2026-12-12)

- T013: Barlow Condensed and Inter render as themselves (iPhone 15 screenshots on the before/after page, https://claude.ai/artifact/DGy84JFJKJfpWLttLFafCH).
- T014: largest-text flows on the SE, A/B against Calm (same build, `DEFAULT_LOOK` switched): `a11y-01` passes; `a11y-02`, `a11y-03`, `a11y-04`, `a11y-05` fail at the same steps under both looks (already open, release blockers; not this slice); `chat-012-a11y` failed only under Scoreboard and passes after T024. Dark iPhone 15: `a11y-01`…`05` pass; `chat-012-a11y` fails under both looks at the long-press menu (already open).
- T015: `home-015-01`, `home-016-01`, `home-017-01`, `nav-018-01`, `chat-012-us2`, `manage-020-01`, `manage-020-02` pass on the iPhone 15 (light); `home-015-01` and `nav-018-01` also pass in dark.
- T016: the temporary screenshot steps are removed (no diff in `e2e/`).
- T018: `expectAccessible` suites green in light and dark in the full PR check (2026-12-12); spoken labels unchanged (T002); largest-text flows as T014; release blocker 36.
- Full PR check 2026-12-12 (3 h 48 min, load 12–45 at times): static, unit, pgTAP (77 files, 11,360 tests, 090/091 included), no integration (no server change); phones 130 of 131 pass; the one failure is `chat-012-a11y` on the dark pass, the same under Calm (release blocker 36(a)).
