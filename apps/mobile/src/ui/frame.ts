import { BottomTabBarHeightContext } from "expo-router/js-tabs";
import { createContext, useContext } from "react";
import { useSafeAreaInsets } from "react-native-safe-area-context";

/** The space a screen's frame keeps clear: the clock and home indicator, as the frame (not the OS scroll adjustment) sets it. */
export type FrameInsets = { top: number; bottom: number };

/**
 * Pure rule (unit-tested): the top only for a headerless screen (a screen under a native header starts below it already);
 * the bottom only when no tab bar sits below the screen (the tab bar's height already includes the home indicator, so adding
 * it again leaves a dead band above the bar).
 */
export function frameInsets(
  safe: { top: number; bottom: number },
  headerless: boolean,
  aboveTabBar = false,
): FrameInsets {
  return { top: headerless ? safe.top : 0, bottom: aboveTabBar ? 0 : safe.bottom };
}

/**
 * The insets `Screen` applies, for a list screen that can't sit in `Screen`'s ScrollView (a FlatList or SectionList):
 * apply them as padding around the list, give the list `contentInsetAdjustmentBehavior="never"` and the page colour as its
 * background, so it follows the same rules.
 */
// Outside a tab navigator (and where tests mock `expo-router/js-tabs` without it) there is no tab bar below the screen.
const NoTabBar = createContext<number | undefined>(undefined);

export function useFrameInsets(headerless = false): FrameInsets {
  const safe = useSafeAreaInsets();
  const tabBarHeight = useContext(BottomTabBarHeightContext ?? NoTabBar);
  return frameInsets(safe, headerless, tabBarHeight !== undefined);
}
