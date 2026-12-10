# 0020. Icons are drawn from our own paths with react-native-svg

- Status: Accepted
- Date: 2026-12-10
- Feature: specs/014-ui-building-blocks

## Context
Icons were text glyphs ("›", "✕", "⧉"): they look different on every OS and font, and the design canvas needs line icons (tabs, bell, chevron). About fifteen icons are needed now; no icon library is installed.

## Decision
One `Icon` component (`apps/mobile/src/ui/Icon.tsx`) draws 24x24 stroke paths kept in `apps/mobile/src/ui/icons.ts` with `react-native-svg` (the Expo SDK 58 version, installed with `npx expo install`). Size comes from `theme.size.icon`, colour from a theme text tone. An icon is hidden from screen readers unless the caller passes a `label`. `IconButton` draws from `Icon`. New icons are added to `icons.ts`.

## Alternatives considered
- `expo-symbols` (SF Symbols): iOS-first, Android coverage uncertain, and the look differs from the design canvas.
- `lucide-react-native`: about 1,500 icons for the fifteen we use, and it still needs `react-native-svg`.
- Keep text glyphs: inconsistent across devices, no tab or bell icons.

## Consequences
- `react-native-svg` is a native module: the first build after adding it is cold (about 6 minutes more, once). It renders under jest-expo with no extra config.
- Every icon is a few lines in the repo, so the look stays ours; the cost is drawing each new icon by hand.
