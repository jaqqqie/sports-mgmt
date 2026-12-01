import type { NativeStackNavigationOptions } from "expo-router";
import { useTheme } from "./theme";

/**
 * Header and background styling for every native stack, from tokens. The back button's title is
 * "Back" everywhere (Maestro taps it by that label; TESTIDS.md).
 */
export function useStackScreenOptions(): NativeStackNavigationOptions {
  const t = useTheme();
  return {
    headerBackTitle: "Back",
    headerStyle: { backgroundColor: t.color.surface },
    headerTintColor: t.color.text,
    headerTitleStyle: { color: t.color.text },
    headerShadowVisible: false,
    contentStyle: { backgroundColor: t.color.background },
  };
}
