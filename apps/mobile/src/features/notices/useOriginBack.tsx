import { useIsFocused, useNavigation, usePreventRemove, useRouter } from "expo-router";
import type { ReactNode } from "react";
import { useState } from "react";
import { IconButton } from "@/ui";
import { consumeOrigin, type Origin } from "./origin";

/** Actions that mean "Back": hardware/gesture back, a swipe (POP) and the header button. Others (replace, dismissTo) pass through. */
export const BACK_ACTIONS = new Set(["GO_BACK", "POP"]);

/** Where Back goes, and its header button, per origin. Home's says "Back", as everywhere (016). */
const BACK_TO: Record<
  Origin,
  { href: "/(tabs)/home/activity" | "/(tabs)/home"; label: string; testID: string }
> = {
  activity: {
    href: "/(tabs)/home/activity",
    label: "Back to Activity",
    testID: "back-to-activity",
  },
  home: { href: "/(tabs)/home", label: "Back", testID: "back-to-home-origin" },
};

/**
 * Where the screen was opened from (read once, when it opens) and the switch back to it. `goBack` runs after the screen itself has been
 * popped. For a screen with its own header and leaving rules (the sign-up flow, 037); the others use `useOriginBack`.
 */
export function useOriginReturn(key: string) {
  const router = useRouter();
  const [origin] = useState(() => (key ? consumeOrigin(key) : null));
  const to = origin ? BACK_TO[origin] : null;
  // Home: switch to the Home tab, then pop its stack to Home (as Full schedule does; a bare NAVIGATE would put a second Home on a
  // stack that has a page over its root, and focus would not return to the Needs you button).
  const goBack = () => {
    if (!to) return;
    router.navigate(to.href);
    if (origin === "home") router.dismissAll();
  };
  return { to, goBack };
}

/**
 * Header options for a child screen, and the Back behaviour that goes with them (FR-031). When the screen was
 * opened from a notice in Activity (or from Needs you on Home, 016), every way of going Back (header button, iOS swipe, Android back) pops this
 * screen and then switches to the Activity list (Home), whose stack and scroll were kept. Otherwise `{}`: the default Back.
 * Leaving by other means (confirming an acceptance dismisses to the child profile) is left alone.
 *
 * `rootRoute` is the name of the stack's root screen, for a screen that can be alone in its stack (the Admin stack is created by the
 * notice itself, so there is nothing to pop and the header Back would only switch tabs, leaving this screen to
 * greet the next visit to the tab): the header Back then replaces the screen with the root first.
 */
export function useOriginBack(
  childId: string,
  rootRoute?: string,
): { headerLeft?: () => ReactNode } {
  const router = useRouter();
  const navigation = useNavigation();
  const { to, goBack } = useOriginReturn(childId);
  // Only while this page is on top: a page pushed over it (the register form over the sign-up page) leaves with `dismissTo` then a push,
  // and holding that `dismissTo` until `repeat()` let it pop the pushed page too (016 phone run: registering from Needs you landed on
  // the Family root instead of the child's page). A Back action can only start on the page on top.
  const focused = useIsFocused();
  usePreventRemove(to !== null && focused, ({ data, repeat }) => {
    repeat();
    if (BACK_ACTIONS.has(data.action.type)) goBack();
  });
  if (!to) return {};
  return {
    headerLeft: () => (
      <IconButton
        icon="back"
        label={to.label}
        testID={to.testID}
        onPress={() => {
          if (rootRoute && (navigation.getState()?.routes.length ?? 2) <= 1) {
            navigation.dispatch({ type: "REPLACE", payload: { name: rootRoute } });
            goBack();
          } else router.back();
        }}
      />
    ),
  };
}
