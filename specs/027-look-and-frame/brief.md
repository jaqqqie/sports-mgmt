# 027 — Look and frame (7a-1)

**Lane:** quick

## What and why

First half of roadmap 7a (direction G, "Connected feel"). The app switches to G's type, colours and radii; each child gets a fixed colour and letter; and one shared screen frame fixes two owner notes: blank space when over-scrolling, and screens opening scrolled up under the clock. The tab bar, glass and sheet are 7a-2.

## Done when

- A1. All text is Manrope; colours and radii are G's (`HANDOFF.md` "Design tokens"). The theme's contrast and 2× text checks pass.
- A2. Scoreboard and Calm are gone: one look, light only. The phone stays light when set to dark (dark mode is a later feature).
- A3. Each child has a fixed colour from a six-colour list, by the order they joined the family, shown as a circle with the child's letter and always next to their name. The Family tab's child list uses it. Leo-blue `#2F5BD3` and Sofia-coral `#C2412D` are the first two.
- A4. Every scrolling screen opens with its top in view, below the clock (the chat room still opens at its newest post).
- A5. Pulling past the top or bottom of a screen shows the page colour, not a blank band.
- A6. Unit tests cover the child colour rule (order, wrap after six, the API's slot) and the frame's insets.

## Out of scope

- Floating tab bar, glass, `expo-blur`, the shared sheet (7a-2). Screen layouts and wording (7b onwards). Dark mode.

## What changes

- **Data:** none.
- **API:** `GET /v1/children` items gain `colorSlot` (0-based rank of the child among the caller's children by when the child was added: `created_at`, then id). Read-only; the list order is unchanged.
- **Theme (`packages/theme`):** one G look; the looks table, `DEFAULT_LOOK` and the dark themes go. New tokens: G colours, `childColors` (six: `#2F5BD3`, `#C2412D`, `#1F7A4D`, `#7A3FB8`, `#0E7180`, `#9A5B00`, white letter ≥ 5:1 on each), radii 22/28/34. Font families become Manrope Regular/SemiBold/Bold/ExtraBold.
- **Fonts:** Manrope files replace Inter and Barlow in `apps/mobile/assets/fonts` (sources and licence as ADR 0023 sets out; ADR 0023 amended). `EXPO_PUBLIC_LOOK`/`E2E_LOOK` removed.
- **Screens:** `Screen` sets its own top and bottom spacing instead of iOS's automatic adjustment, and paints the over-scroll area. Screens that scroll outside `Screen` (about 20: Home, Schedule, Family, Manage, chat list, admin pages) move onto it. New `ChildMark` in `src/ui`.

---

<!-- Below this line is the builder's working space. The user doesn't need to review it. -->

## Work log

- [x] Theme: one light G look (`packages/theme`): Manrope families, G colours on the existing roles, radii `card` 22 / `sheet` 28 / `bar` 34, `childColors`/`childColor`, type tracking. Looks table, `DEFAULT_LOOK`, dark themes, `themeFor` removed (tests use `light`).
- [x] Fonts: Manrope Regular/SemiBold/Bold/ExtraBold from `@expo-google-fonts/manrope@0.4.3` (npm pack, not a dependency), PostScript-named, licence and sha256 in `SOURCES.md`; Inter/Barlow deleted; plugin list and ADR 0023 amended.
- [x] Light only: `userInterfaceStyle: "light"`, `ThemeProvider` always light; `EXPO_PUBLIC_LOOK`/`E2E_LOOK` removed from `build-ios.sh` and `e2e/CLAUDE.md`.
- [x] API: `GET /v1/children` items carry `colorSlot` (window `row_number()-1` over the caller's children by `created_at, id`; list order unchanged). Integration test added in `children-create.test.ts` (not run, stack down).
- [x] `ChildMark` (+ `childLetter`) in `src/ui`, used in the Family tab list.
- [x] Frame: `Screen` uses `contentInsetAdjustmentBehavior="never"`, applies top (headerless) and bottom itself, page colour on the scroll view; `useFrameInsets()` for lists. `clearStatusBar` became `headerless`; `StatusBarSpacer` removed (the frame does it on both platforms). Headerless set: Home, Schedule, Chat list, Family, Manage root and its gates, sign-in, under-18, onboarding x3, auth confirm, app index, and the Admin/Org/League root variants. SeasonSchedulePage's FlatList and ScheduleScreen's SectionList follow the same rules. Chat room PostList, pickers and sheets untouched.
- New colour roles: none (G tokens mapped onto the existing roles). Values chosen to keep the checks green: `danger` #B3281A (not HANDOFF's cancelled #9B2C1C, which is `onStatusDanger`, because the a11y check treats text in the danger colour as error text), `border` #8A8D96 (3:1 for outlines; HANDOFF's hairlines are too light), status tints adjusted so tones differ in lightness.
- Tests deleted or loosened: `build-look.test.ts` (E2E_LOOK) deleted; `packages/theme/test/looks.test.ts` replaced by `look.test.ts`; `text-look-fonts.test.tsx` cut to the one look; light/dark loops in ui and screen tests cut to light (dark mode removed); `contrast`/`status-roles` tests cut to the one theme; the `withAccent` dark-accent cases removed; `packages/contracts/test/api.test.ts` fixture gained `colorSlot` (outside the file list, forced by the contract change).

### Changed after approval

- Brief said Screen paints the over-scroll area: done by giving the ScrollView (and the two lists) the page colour, with the root View keeping the page colour behind the safe-area padding.

- 2026-12-21 review fixes: the frame adds no bottom inset above the tab bar (it already clears the home indicator; the old `Screen` left a dead band there too). The staff alerts ask clears the clock only as the Manage or Chat root, not on pushed team pages or the invite modal (`root` prop, as the admin ask has).
- Colours off HANDOFF to keep the checks green: `danger` #B3281A (HANDOFF's #9B2C1C stays as `onStatusDanger`), `border` #8A8D96 (3:1 for outlines).
- `E2E_LOOK` also removed from `scripts/verify`.

### Deferred

- Phone flows not run (simulators paused). `scripts/verify --e2e-plan` calls for every phone test on iPhone 15 (shared code changed: `app.config.ts`; cold build adds about 6 min): `E2E_MODE=shared E2E_PASSES=light-iphone15,dark-iphone15 turbo e2e:ios`. The dark pass no longer means anything (the app stays light); `scripts/verify` and the e2e pass list still name it. Flows most likely to break: any that taps a Family-tab child row (the row's leading is now `ChildMark`, not the initials Avatar), any that waits on a screen's top (every screen's inset changed), and the accessibility flows' dark pass. Not run: simulators paused.
- API integration files `--e2e-plan` lists (27 files, `access-after-removal` ... `standalone-org`, including the changed `children-create.test.ts`): not run, the local Supabase stack is down.
- Unverified on a device: that a screen under a native header starts below it with `contentInsetAdjustmentBehavior="never"` (iOS) and that modal sheets without a header (invite accept pages) keep their spacing; the first phone run should check both.
- `colorSlot` is counted over the caller's current children (owner chose "fixed, by order added, for now"): removing an earlier child shifts later siblings' colours, and a co-guardian who shares only some children can see a different colour. A stored slot is the fix if it matters.
- The e2e pass list still names `dark-iphone15`; drop it when simulators return (roadmap 9).
