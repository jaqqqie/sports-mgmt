# Implementation Plan: UI building blocks (UI redo, slice a)

**Branch**: `014-ui-building-blocks` | **Date**: 2026-12-10 | **Spec**: [spec.md](spec.md)

## Summary

Add five blocks to `apps/mobile/src/ui` (Row, StatusLabel, Placeholder, EmptyState, ErrorBox) plus an Icon set, add
status colour roles to `packages/theme`, and move every screen onto them: `ListItem` and `PressableRow` go, blank list
areas get placeholders, empty states get a title and next step, `LoadError` draws the error box. Today's colours and
fonts stay. Ids and accessibility labels the phone tests match on stay exactly as they are.

## Technical Context

- Expo SDK 58, RN 0.88.1, jest-expo component tests (`apps/mobile/test`, 168 files; `expectAccessible` in `test/a11y.ts`;
  `renderApp` variants light/dark × phone/iPad, `fontScale` option).
- Lint (`packages/eslint-plugin-local`): no colour or size literals, no raw RN Pressable/Text outside `src/ui`,
  `maxFontSizeMultiplier` ≥ 2.
- No icon library installed; `expo-symbols` is in the lockfile only through Expo.
- `src/ui/**` is `shared` in the area map: the PR check runs every phone test (measured in 003b's T017: 3 h 9 min for
  phones, about 3.5 h in all).

## Decisions

**D1. Icons: `react-native-svg` with our own paths.** About 15 line icons drawn in-repo from the canvas's stroke paths
(24×24, stroke 1.8, round caps), one `Icon` component: `<Icon name="chevron" />`, size and colour from the theme
(`size.icon`, a text tone). Hidden from accessibility unless `label` is passed. Names: chevron, back, close, add, check,
share, copy, more, bell-off, plus home, schedule, chat, family, manage, bell (slice b's tabs and Activity bell).
`IconButton` draws from it.
Considered: `expo-symbols` (SF Symbols, iOS-first; Android coverage uncertain and the look differs from the canvas);
`lucide-react-native` (1,500 icons we don't need, still needs `react-native-svg`). `react-native-svg` is a native
module: the first build after it is cold (about 6 min more, once). Installed with `npx expo install` so the version
matches SDK 58. Small ADR 0020 (icon source).

**D2. One `Row`** (`src/ui/Row.tsx`) replaces `ListItem` (24 files) and `PressableRow` (3). Props are `ListItem`'s
(title, subtitle, eyebrow, leading, trailing, `status`, chevron, onPress, testID, accessibilityLabel, ref) plus
`children` for the three `PressableRow` users that draw their own lines (event, chat room, team chat).
- Text inside a row caps at 2× (`maxFontSizeMultiplier={2}`, allowed by the lint rule); the trailing part and status
  move under the title at `fontScale >= 1.3` (today's `ListItem` threshold).
- Chevron: `Icon name="chevron"`, hidden from accessibility, as the glyph is today.
- Accessibility label: computed exactly as `ListItem` and `PressableRow` do today (default "title, subtitle", or the
  caller's label). The status label is inside the row's label already where screens put it there today; the visual
  label is hidden from accessibility so nothing is read twice.
- `ListItem.tsx` and `PressableRow.tsx` are deleted when the last caller moves; a test pins that no file imports them.

**D3. `StatusLabel`** (`src/ui/StatusLabel.tsx`): `<StatusLabel tone="positive" text="Current" />`, a `label`-type word
on a tint, `radius.sm`, padding `xs`/`sm`. Ten new theme roles (`statusPositive`, `onStatusPositive`, … warning,
danger, info, neutral), light from the canvas board ("New building blocks"), dark chosen to pass the same contrast
check (final values after review: `packages/theme/src/index.ts`; spec "Changed after approval"):

| Tone | Light tint / text | Use in this slice |
|---|---|---|
| positive | #E6F2EA / #145C35 | season Current, registration Open |
| warning | #FDEBD3 / #7A4100 | Urgent, invite pending |
| danger | #FBE4E2 / #9A1C13 | Cancelled |
| info | #DCE6F5 / #143F86 | season Upcoming, New (Activity unread) |
| neutral | #E3E7ED / #121821 | season Ended, registration Not open / Closed, Muted |

Each `onStatusX` on `statusX` joins `contrastPairs` as `text` (4.5:1); the theme test then checks both palettes. Not
derived from the org accent, so `withAccent` doesn't touch them.
- "invite pending" moves from the end of the staff title into a status label; the row's accessibility label keeps the
  string the flows match (`"Ashley Moore · Head coach · invite pending"` and the others), passed explicitly.
- "Urgent" moves from the eyebrow into a warning label; its test id (`notice-urgent-<id>`) and words stay.
- Activity's unread dot becomes the word "New"; the row's label keeps "Unread."
- The muted chat room's 🔕 becomes a neutral "Muted" label (its test id `chat-row-muted-<id>` moves onto it).

**D4. `Placeholder`** (`src/ui/Placeholder.tsx`): `<Placeholder rows={3} />` or `kind="card"`. Still shapes in `border`
tone at 40% (a token), the size of a row at the current font scale, no animation. The wrapper is `accessible` with
label "Loading" and `accessibilityLiveRegion="polite"`; the shapes are hidden. A screen shows it when its query
`isPending` (no data yet), never while refetching cached data. Applied to the screens in the spec's "Why" list
(the tasks list each one with its file).

**D5. `EmptyState`** (`src/ui/EmptyState.tsx`): title, optional body, optional action button, on a `surface` box.
**The screen's existing sentence stays as the title, on the element that carries its `*-empty` test id**, so phone
tests that read the id or words still match. A body line is added only where today's text doesn't say what happens
next (wording table below; reviewed at this gate).

**D6. `ErrorBox`** (`src/ui/ErrorBox.tsx`): message and **Try again**, on a `surface` box with a `danger` border,
`accessibilityRole="alert"`, polite live region (as `Banner` today). `LoadError` renders it instead of `Banner`;
messages and the 404 rule unchanged; test ids `banner` and `banner-retry` kept. The button's words change from
"Retry" to "Try again" (canvas): the plan greps flows and tests for "Retry" and updates each (task list). `Banner`
stays for non-load notices (auth, onboarding, account, offline).

**D7. Tests.** One test file per block in `test/ui/` (states, a11y in all variants, largest text, the 2× cap). One
loading test per screen of D4 (`test/screens/loading-states.test.tsx`, a table of screens: hold the fake API's
first response, expect "Loading" and no `*-empty`, release, expect rows). A test that no file imports `ListItem` or
`PressableRow` (SC-002). Existing screen tests that pin glyphs ("›"), the emoji, "Retry" or the dot are updated in the
lane that changes them. Tester agent rule (FR-009) added to `.claude/agents/tester.md`.

**D8. Phone tests.** No journey changes. Matchers on "Retry" (1 flow) move to "Try again"; everything else matches ids
and labels, which stay. Checked once with the PR check (all flows, since `src/ui` is shared).

## Empty-state wording (FR-005, for approval)

Kept as the title, unchanged. "+ body" = the line added.

| Screen (test id) | Title (today's text) | + body |
|---|---|---|
| Kids (`kids-empty`) | No children yet | (today's body kept) + Add a child button stays |
| Activity (`activity-empty`) | Nothing yet. Updates about your children… | — |
| Org / league / child activity | Nothing has changed yet. | Changes made here show up in this list. |
| Admin (`admin-orgs-empty`) | You're not an admin of any organization. | — |
| Registrations (`registrations-group-empty`) | No registrations yet. | Families who sign up show up here. |
| Roster (`roster-empty`) | No players yet | Add players from this division's sign-ups. |
| Coach roster, My Teams, Add players | (today's text, already says who acts) | — |
| Chat list / room | (today's text, already says what to do) | — |
| Schedules (5 places) | Nothing on the schedule yet | Games and practices show up here once they're added. |
| Seasons card (`org-seasons-empty`) | No seasons yet | Add a season to start registration and teams. |
| Season divisions | No divisions yet | Add a division to group teams by age. |
| Division teams, team staff | (today's text) | checked in tasks; same rule |

`season-new-start-empty` is a choice ("Start empty"), not an empty state: untouched.

## Constitution Check

- Accessibility (Dynamic Type, not colour alone, labels): strengthened (status words, 2× cap per the canvas, live
  "Loading"). The 2× cap is lower than today's 3× for row text: the canvas decision; `no-disable-font-scaling` still
  holds (≥ 2).
- Tokens only (theme package): kept; ten new roles with contrast checks.
- Verify is the only green: the PR check runs every flow (shared code).
- No data, API, auth or tenancy change.

## Project Structure

```text
packages/theme/src/index.ts            (status roles, contrast pairs)   packages/theme/test (contrast)
apps/mobile/src/ui/  Icon.tsx icons.ts Row.tsx StatusLabel.tsx Placeholder.tsx EmptyState.tsx ErrorBox.tsx (new)
                     IconButton.tsx index.ts (changed)  ListItem.tsx PressableRow.tsx (deleted)
apps/mobile/src/features/common/errors.tsx (LoadError → ErrorBox)
apps/mobile/src/app/**, src/features/**  (27 row callers, ~15 loading screens, 23 empty states)
apps/mobile/test/ui/*.test.tsx  test/screens/loading-states.test.tsx
docs/adr/0020-icon-source.md  .claude/agents/tester.md
```

## Lanes

1. **L1 blocks** (theme roles, `src/ui` new files, `IconButton`, `errors.tsx`, their tests, `react-native-svg`).
2. **L2 screens, admin side** (`src/app/(tabs)/admin/**`, `features/{admin,seasons,teams,staff,registration,rosters}`)
   after L1.
3. **L3 screens, family side** (`src/app/(tabs)/{kids,activity,account}/**`, `features/{children,guardians,coach,chat,schedules}`)
   after L1. L2 and L3 split by folder, so they never share a file; L3 deletes `ListItem`/`PressableRow` last.

## Risks

- **Accessibility labels drift** when a row's look changes (flows match labels by regex). Mitigation: D2 computes the
  label exactly as today; each lane runs the screen tests that pin labels; the PR check runs every flow.
- **`react-native-svg` under jest-expo** may need a mock or `transformIgnorePatterns` entry: L1's first task proves it
  with one icon test before the rest.
- **The 2× cap** may push a row's trailing part under the title earlier or later than tests expect: the a11y tours
  (dark/xxxl pass) cover it in the PR check.
- **Run time:** shared code means the 3.5 h PR check; one run after review fixes, as usual.
