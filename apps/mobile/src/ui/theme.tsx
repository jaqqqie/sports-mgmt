import {
  DEFAULT_LOOK,
  type LookName,
  looks,
  type Theme,
  themeFor,
  withSystemFont,
} from "@sm/theme";
import { createContext, type ReactNode, useContext, useMemo } from "react";
import { useColorScheme, useWindowDimensions } from "react-native";

const ThemeContext = createContext<Theme | null>(null);

/**
 * The look this build draws in: `EXPO_PUBLIC_LOOK` when it names a look, else the default. Only the phone-test build sets
 * it (`E2E_LOOK` in e2e/runner/build-ios.sh), to A/B a failing flow against another look without editing code (023 retro).
 */
export function lookFrom(value: string | undefined): LookName {
  return value !== undefined && Object.hasOwn(looks, value) ? (value as LookName) : DEFAULT_LOOK;
}
const BUILD_LOOK = lookFrom(process.env.EXPO_PUBLIC_LOOK);

/**
 * Provides `themeFor(scheme)` to the tree. `scheme` defaults to the OS appearance (`useColorScheme()`);
 * tests pass it explicitly. Every colour, space, radius and type value in the app comes from here.
 */
export function ThemeProvider({
  scheme,
  children,
}: {
  scheme?: "light" | "dark" | null;
  children: ReactNode;
}) {
  const system = useColorScheme();
  const theme = useMemo(() => themeFor(scheme ?? system, BUILD_LOOK), [scheme, system]);
  return <ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>;
}

/**
 * Above `scale` (the user's text size), the subtree draws in the platform font instead of the look's named faces.
 * The chat room uses it: at the largest sizes Inter sets about 12% wider than the iPhone's font and a post no longer
 * fits on an iPhone SE, and the text cap can't go below 2x (WCAG 1.4.4). 023, user 2026-12-12.
 */
export function SystemFontAbove({ scale, children }: { scale: number; children: ReactNode }) {
  const theme = useTheme();
  const { fontScale } = useWindowDimensions();
  const value = fontScale > scale ? withSystemFont(theme) : theme;
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): Theme {
  const theme = useContext(ThemeContext);
  if (!theme) throw new Error("useTheme must be used inside ThemeProvider");
  return theme;
}

/**
 * `const useStyles = makeStyles((t) => StyleSheet.create({...}))`; `const styles = useStyles()`.
 * The factory runs once per theme (light, dark) and the result is cached.
 */
export function makeStyles<T>(factory: (theme: Theme) => T): () => T {
  const cache = new WeakMap<Theme, T>();
  // biome-ignore lint/correctness/noComponentHookFactories: makeStyles is the documented per-theme style hook factory (theme-tokens.md)
  return function useStyles(): T {
    const theme = useTheme();
    let styles = cache.get(theme);
    if (styles === undefined) {
      styles = factory(theme);
      cache.set(theme, styles);
    }
    return styles;
  };
}
