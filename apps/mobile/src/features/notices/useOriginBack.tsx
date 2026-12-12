import { useNavigation, usePreventRemove, useRouter } from "expo-router";
import type { ReactNode } from "react";
import { useState } from "react";
import { IconButton } from "@/ui";
import { consumeOrigin } from "./origin";

/** Actions that mean "Back": hardware/gesture back, a swipe (POP) and the header button. Others (replace, dismissTo) pass through. */
const BACK_ACTIONS = new Set(["GO_BACK", "POP"]);

/**
 * Header options for a child screen, and the Back behaviour that goes with them (FR-031). When the screen was
 * opened from a notice in Activity, every way of going Back (header button, iOS swipe, Android back) pops this
 * screen and then switches to the Activity tab, whose stack and scroll were kept. Otherwise `{}`: the default Back.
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
  const [origin] = useState(() => (childId ? consumeOrigin(childId) : null));
  const fromActivity = origin === "activity";
  usePreventRemove(fromActivity, ({ data, repeat }) => {
    repeat();
    if (BACK_ACTIONS.has(data.action.type)) router.navigate("/(tabs)/home/activity");
  });
  if (!fromActivity) return {};
  return {
    headerLeft: () => (
      <IconButton
        icon="back"
        label="Back to Activity"
        testID="back-to-activity"
        onPress={() => {
          if (rootRoute && (navigation.getState()?.routes.length ?? 2) <= 1) {
            navigation.dispatch({ type: "REPLACE", payload: { name: rootRoute } });
            router.navigate("/(tabs)/home/activity");
          } else router.back();
        }}
      />
    ),
  };
}
