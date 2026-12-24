import { light, onboardingTheme, type Theme, withSystemFont } from "@sm/theme";
import { createContext, type ReactNode, useContext } from "react";
import { useWindowDimensions } from "react-native";

const ThemeContext = createContext<Theme | null>(null);

/** Provides the theme to the tree: one look, light only (dark mode is a later feature; the build sets `userInterfaceStyle: "light"`). */
export function ThemeProvider({ children }: { children: ReactNode }) {
  return <ThemeContext.Provider value={light}>{children}</ThemeContext.Provider>;
}

/** Sign-in, create account and verify: the shared controls read this theme instead of direction G. */
export function OnboardingThemeProvider({ children }: { children: ReactNode }) {
  return <ThemeContext.Provider value={onboardingTheme}>{children}</ThemeContext.Provider>;
}

/**
 * Above `scale` (the user's text size), the subtree draws in the platform font instead of the named faces.
 * The chat room uses it: at the largest sizes Manrope sets about 12% wider than the iPhone's font and a post no longer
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
 * The factory runs once per theme  and the result is cached.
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
