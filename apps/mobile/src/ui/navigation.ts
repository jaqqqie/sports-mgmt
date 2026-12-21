import { fontFor } from "@sm/theme";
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
    // The title in the look's title face at the system header size (023). A "System" look sets no family, so the header keeps
    // the platform's bold title (setting "System" would draw it regular).
    headerTitleStyle: {
      color: t.color.text,
      ...(t.font.named ? { fontFamily: fontFor(t, "title").fontFamily } : null),
    },
    headerShadowVisible: false,
    contentStyle: { backgroundColor: t.color.background },
  };
}

/**
 * Options for a screen that is a `RouteSheet` (030): a transparent modal with no header and no animation of the stack's own (the
 * sheet slides itself), over the screen it was opened from. Set from the start, never switched on a pushed screen (see the Kids
 * layout's note on `modal`).
 */
export const routeSheetOptions: NativeStackNavigationOptions = {
  presentation: "transparentModal",
  animation: "none",
  headerShown: false,
  contentStyle: { backgroundColor: "transparent" },
};
