# Theme token contract (FR-032, FR-030)

Package `packages/theme` is pure TypeScript with no React Native import, so Vitest can test it. ADR: [0005](../../../docs/adr/0005-client-platform-expo-router-and-theme-tokens.md). Values live in named **looks** (023): `scoreboard` (the default, from the design canvas) and `calm` (direction A "Calm utility", the values before 023). Changing a look's values must need no screen edits.

## Shape

```ts
export type ColorRole =
  | 'background' | 'surface' | 'surfaceRaised' | 'text' | 'textMuted' | 'border'
  | 'accent' | 'onAccent' | 'danger' | 'onDanger' | 'success' | 'focusRing' | 'overlay'
  | 'status…' / 'onStatus…' (014) | 'placeholder'
  | 'emphasis' | 'onEmphasis' | 'onEmphasisMuted' | 'emphasisTime';   // 023: the one emphasised block per screen and its time
export type SpaceStep = 'none' | 'xs' | 'sm' | 'md' | 'lg' | 'xl' | 'xxl';   // none = 0
export type RadiusStep = 'none' | 'sm' | 'md' | 'lg' | 'full';
export type TypeRole = 'display' | 'title' | 'heading' | 'body' | 'label' | 'caption' | 'time';  // time (023): the emphasised block's start time
export type LookName = 'scoreboard' | 'calm';

export interface Theme {
  name: 'light' | 'dark';
  look: LookName;
  color: Record<ColorRole, string>;            // hex only, defined here and nowhere else
  space: Record<SpaceStep, number>;            // points
  radius: Record<RadiusStep, number>;
  font: { named: boolean; family: { regular: string; medium: string; bold: string; condensed: string; condensedHeavy: string } };
  // named: true when the families are exact faces (PostScript names, ADR 0023), so text sets no fontWeight; false for "System"
  type: Record<TypeRole, { fontSize: number; lineHeight: number; fontWeight: '400' | '500' | '600' | '700' | '800'; family: keyof Theme['font']['family'] }>;
  size: { minTapTarget: 44; avatar: number; icon: number; hairline: number };
  layout: { maxContentWidth: number; tabletMinWidth: number };  // wide screens (iPad) centre one column of maxContentWidth; tabletMinWidth is the breakpoint later two-pane layouts use
  contrastPairs: Array<{ fg: ColorRole; bg: ColorRole; use: 'text' | 'largeText' | 'ui' }>;
}
export interface Look { name: LookName; light: Theme; dark: Theme }
export const looks: Record<LookName, Look>;
export const DEFAULT_LOOK: LookName;                                   // 'scoreboard'
export const light: Theme; export const dark: Theme;                  // the default look's
export function themeFor(scheme: 'light' | 'dark' | null | undefined, look?: LookName): Theme;  // null → light; look defaults to DEFAULT_LOOK
export function withSystemFont(theme: Theme): Theme;                          // 023: same theme, platform font (the chat room above 1.5x text); cached per theme
export function withAccent(theme: Theme, accentHex: string): Theme;            // the later per-org accent; recomputes onAccent and fails if a contrast pair breaks
```

## Rules

- Screens MUST NOT use fixed widths. A shared `Screen` primitive applies `layout.maxContentWidth` and centres content when the window is wider (iPad, later web).

- `contrastPairs` must include at least:
  - `text/background`, `text/surface`, `textMuted/surface`, `onAccent/accent`, `onDanger/danger` and `accent/surface` as `ui`;
  - `focusRing/background` as `ui`;
  - `border/surface` as `ui` for input borders;
  - `onEmphasis/emphasis`, `onEmphasisMuted/emphasis`, `emphasisTime/emphasis` as `text` (023).
- Only the emphasised block (Home's banner card, the child's Next up card) uses the `emphasis*` roles; `emphasisTime` only for its start time. Every look defines every role (Calm maps `emphasis`/`onEmphasis*` to its accent).
- `packages/theme/test/contrast.test.ts` computes the WCAG 2.1 relative-luminance contrast for every pair in both modes of every look. Required ratios: `text` ≥ 4.5, `largeText` ≥ 3.0, `ui` ≥ 3.0.
- Type sizes are the base for Dynamic Type. Primitives never set `allowFontScaling={false}`, and they set `maxFontSizeMultiplier` no lower than 2.0 (FR-030).
- `size.minTapTarget` is 44. Every pressable primitive sets `minHeight` and `minWidth` from it, or `hitSlop` that reaches it.

## Mobile usage (`apps/mobile/src/ui/`)

- `ThemeProvider` reads `useColorScheme()` and provides `themeFor(scheme)`. `useTheme()` returns it. `makeStyles((t: Theme) => StyleSheet.create({...}))` memoises per theme.
- These primitives are the only modules allowed to import `Text`, `TextInput`, `Pressable` and `Touchable*` from `react-native`: `Screen`, `Text` (with a `role` prop mapped to TypeRole), `Heading` (sets `accessibilityRole="header"`), `Button` (variants primary, secondary, danger; `label` required), `IconButton` (`label` required), `TextField` (`label` required; error text announced), `Card`, `ListItem`, `Avatar` (initials, `label` required), `Banner` (offline and error), `ConfirmDialog`.

## Lint rules (`packages/eslint-plugin-local`, enforced on `apps/mobile/src/**/*.{ts,tsx}` except `src/ui/**` where noted)

| Rule | Fails on |
|---|---|
| `local/no-color-literal` | any string literal matching `/^#(?:[0-9a-f]{3,4}\|[0-9a-f]{6}\|[0-9a-f]{8})$/i`, `/^(rgb\|hsl)a?\(/i` or a CSS named colour (`'red'`, `'white'`, …), in any file under `apps/mobile/src` (the `ui/` folder included). Colours live only in `packages/theme`. |
| `local/no-style-literal` | a numeric or string literal (other than `0`, `'auto'`, `'100%'` or other percentages, and `StyleSheet.hairlineWidth`) for these style keys, in `StyleSheet.create` arguments, `style={{…}}` props and `makeStyles` callbacks: `color`, `backgroundColor`, `borderColor*`, `fontSize`, `lineHeight`, `fontFamily`, `fontWeight`, `letterSpacing`, `padding*`, `margin*`, `gap`, `rowGap`, `columnGap`, `borderRadius*`, `borderWidth*`, `top/right/bottom/left/inset*` |
| `local/no-raw-rn-primitives` | `import { Text, TextInput, Pressable, TouchableOpacity, TouchableHighlight, TouchableWithoutFeedback, Button } from 'react-native'` outside `src/ui/` |
| `local/no-disable-font-scaling` | JSX attribute `allowFontScaling={false}`, or `maxFontSizeMultiplier` with a literal < 2 |
| `local/pressable-needs-label` (in `src/ui/` only) | a `Pressable` without `accessibilityRole` and `accessibilityLabel` props |

Each rule has RuleTester cases (valid and invalid) in `packages/eslint-plugin-local/test/*.test.ts`, run by Vitest.
