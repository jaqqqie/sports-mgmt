# 0005. Client platform: Expo Router, theme tokens, later web target

- Status: Accepted (2026-11-29)
- Date: 2026-11-28
- Feature: specs/001-family-profiles

## Context

- Mobile-first (constitution XIII; 05 §7): one client codebase on Expo with Expo Router. A browser portal comes later through Expo Router's web target, not a separate Next.js app.
- Expo SDK 58 is the current stable SDK:
  - React Native 0.88 and React 19.3;
  - Xcode 26.4+ and iOS 16.4+;
  - Android compileSdk 37;
  - the default template pins TypeScript ~6.0.3.
- SDK 58 reworked the Router navigation core.
- FR-032: the look is provisional and must be cheap to change. Screens take every colour, font, type size, spacing value and radius from tokens, with light and dark sets, and a check fails on literals.
- FR-030 / constitution XI: WCAG 2.1 AA, including Dynamic Type, VoiceOver and TalkBack labels, contrast in both themes, and 44 pt tap targets.

## Decision

- **Expo SDK 58 + Expo Router** in `apps/mobile/src/app/`.
  - Continuous Native Generation: `ios/` and `android/` are generated and not committed.
  - Development builds and local Release builds. No Expo Go.
  - One shared `+native-intent.tsx` maps every incoming link to internal routes.
  - TanStack Query handles server state. There's no persisted cache, because no offline work is required in this slice.
- **Theme tokens** live in `packages/theme`: pure TypeScript, light and dark sets, colour roles, space, radius, type roles, `minTapTarget = 44`, and declared foreground/background contrast pairs.
  - The app follows the system appearance (`useColorScheme`).
  - A per-org accent later uses `withAccent()`, which re-checks contrast.
- **Tabs** use `Tabs` from `expo-router/js-tabs` (SDK 58 spike S3), with no custom tab-press code. Tab labels are the themed `Text` primitive so they scale with Dynamic Type.
- **Workspace packages are TypeScript source** with `.js` import specifiers; `apps/mobile/metro.config.js` maps them to `.ts` (jest does the same in `jest.config.js`).
- **Primitives** in `apps/mobile/src/ui/` are the only modules allowed to import React Native's `Text`, `TextInput`, `Pressable` and `Touchable*`. Their accessible labels are required props. The typography prop on `Text` is `variant` (a theme type role), never `role`, which stays React Native's accessibility role. Text-rendering primitives are listed in `biome.json` `noReactNativeRawText.skip`.
- **Lint enforcement**: the local ESLint plugin (`packages/eslint-plugin-local`) runs on mobile sources. It catches:
  - colour literals;
  - literal values for colour, font, type size, spacing and radius style keys;
  - raw React Native primitives outside `ui/`;
  - `allowFontScaling={false}`.
- **Accessibility checks**:
  - contrast tests on token pairs;
  - an `expectAccessible()` helper run on every screen test, in light and dark;
  - Maestro runs in dark mode and at the largest content size;
  - recorded manual passes: Accessibility Inspector, VoiceOver on a physical iPhone (the iOS Simulator has no VoiceOver), and TalkBack.
- **iPad**: the same app runs on iPad from the start (`ios.supportsTablet: true`). Screens use flexible widths, never fixed ones; a `layout` token group (`maxContentWidth`, a `tablet` breakpoint) centres a single column on wide screens now. Real two-pane tablet layouts (e.g. the weigh-in station, 05 §7.7) come in the features that need them, changing layout wrappers and token values, not screen internals.
- **Web target**: not built now. When the browser portal starts, it is Expo Router web reusing these screens, with wider layouts. Its fitness for data-heavy admin tables is unverified (05 §7) and gets a spike then. A Next.js app for SEO-heavy public league sites would need its own ADR.

## Alternatives considered

- **Flutter** (added 2026-11-29; not evaluated in the 2026-11 research, which assumed React Native):
  - For: identical rendering on iOS and Android, smooth performance with less tuning, a strong built-in component set, a good Supabase SDK.
  - Against, for this project: Dart in the app and TypeScript on the server, so request contracts and league rules can't be shared as one package; Flutter web renders to a canvas, weaker for text-heavy admin pages and searchable public league pages than Expo Router's DOM output; Stripe's Flutter SDK is community-maintained while its React Native SDK is official; no first-party over-the-air update service like EAS Update; a smaller hiring pool and weaker agent tooling.
  - Rejected: its strengths matter little for a forms-and-lists app, while shared TypeScript, the web path and the official Stripe SDK matter directly.

- **SDK 57**: it's what 04 suggested, but it's now one SDK behind.
- **A separate Next.js admin app**: rejected by the founders' mobile-first direction.
- **A UI kit** (Tamagui, NativeWind, Paper): a dependency and its own token system. NativeWind's class strings defeat the literal check. Tokens plus about ten primitives are enough for this slice.
- **`eslint-plugin-react-native-a11y`**: its peer dependency is ESLint ≤8.
- **Biome GritQL plugins for the literal rules**: unverified for these patterns. They're the fallback if ESLint is too slow for per-edit checks.

## Consequences

- Restyling means editing token values only. A screen edit that adds a literal fails `scripts/verify --fast`.
- Native modules need a rebuild. Biometrics and push can't be tested in Expo Go.
- SDK 58's navigation rework needed workarounds for the focus and scroll contract. Spike S3 ran and chose `expo-router/js-tabs`; its default labels ignore Dynamic Type, hence the themed labels. `expo-router/native-tabs` was not evaluated.
- Two JS test runners exist: Jest (jest-expo) for components, Vitest elsewhere.
- Revisit when SDK 59 ships, and when the web portal starts.
