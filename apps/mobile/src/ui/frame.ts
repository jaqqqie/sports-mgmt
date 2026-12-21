import { BottomTabBarHeightContext } from "expo-router/js-tabs";
import { createContext, useContext } from "react";
import { useSafeAreaInsets } from "react-native-safe-area-context";

/** The space a screen's frame keeps clear: the clock and home indicator, as the frame (not the OS scroll adjustment) sets it. */
export type FrameInsets = {
  top: number;
  /** Frame padding below the scroll view: the home indicator, only when no tab bar floats over the screen. */
  bottom: number;
  /**
   * Content clearance: space at the end of the scrolling content (inside it) so the last item scrolls fully clear of the floating
   * tab bar. The scroll view itself runs to the screen's bottom edge, so content passes under the glass.
   */
  contentBottom: number;
};

/** How far the floating tab bar's bottom edge sits above the screen's: 26 pt, more when the home indicator needs it (HANDOFF). */
export const TAB_BAR_MIN_BOTTOM = 26;
/** The space left between a screen's last item and the bar above it. */
export const TAB_BAR_CONTENT_GAP = 16;

/** Pure rule (unit-tested): the bar's bottom offset. */
export function tabBarBottomOffset(safeBottom: number): number {
  return Math.max(TAB_BAR_MIN_BOTTOM, safeBottom);
}

/**
 * Pure rule (unit-tested): the top only for a headerless screen (a screen under a native header starts below it already).
 * With no tab bar, the bottom is the home indicator (frame padding). With the floating bar over the screen, the frame pads nothing
 * at the bottom (content scrolls under the bar) and `contentBottom` is the bar's height plus its offset plus a gap.
 * `tabBarClearance` is the bar's height plus its bottom offset, as the bar reports it; absent: no bar.
 */
export function frameInsets(
  safe: { top: number; bottom: number },
  headerless: boolean,
  tabBarClearance?: number,
): FrameInsets {
  const top = headerless ? safe.top : 0;
  return tabBarClearance === undefined
    ? { top, bottom: safe.bottom, contentBottom: 0 }
    : { top, bottom: 0, contentBottom: tabBarClearance + TAB_BAR_CONTENT_GAP };
}

/**
 * The insets `Screen` applies, for a list screen that can't sit in `Screen`'s ScrollView (a FlatList or SectionList):
 * apply `top` and `bottom` as padding around the list, and `contentBottom` as extra `paddingBottom` inside the list's
 * `contentContainerStyle` (the list runs to the screen's bottom edge and scrolls under the bar). Give the list
 * `contentInsetAdjustmentBehavior="never"` and the page colour as its background, so it follows the same rules.
 */
// Outside a tab navigator (and where tests mock `expo-router/js-tabs` without it) there is no tab bar below the screen.
const NoTabBar = createContext<number | undefined>(undefined);

export function useFrameInsets(headerless = false): FrameInsets {
  const safe = useSafeAreaInsets();
  const tabBarHeight = useContext(BottomTabBarHeightContext ?? NoTabBar);
  return frameInsets(safe, headerless, tabBarHeight);
}
