import { type Theme, themeFor } from "@sm/theme";
import { createContext, type ReactNode, useContext, useMemo } from "react";
import { useColorScheme } from "react-native";

const ThemeContext = createContext<Theme | null>(null);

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
  const theme = useMemo(() => themeFor(scheme ?? system), [scheme, system]);
  return <ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>;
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
