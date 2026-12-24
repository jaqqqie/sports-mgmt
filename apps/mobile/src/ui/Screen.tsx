import { useFocusEffect } from "expo-router";
import { type ComponentRef, type ReactNode, type Ref, useCallback, useState } from "react";
import { ScrollView, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { TAB_BAR_CONTENT_GAP, tabBarBottomOffset, useFrameInsets } from "./frame";
import { Glass } from "./Glass";
import { noteRouteSheet } from "./routeSheetOpen";
import { makeStyles, useTheme } from "./theme";

const useStyles = makeStyles((t) => ({
  root: { flex: 1, backgroundColor: t.color.background },
  // The page colour on the scroll view itself: pulling past the top or bottom shows it, never a blank band.
  scroll: { flex: 1, backgroundColor: t.color.background },
  grow: { flexGrow: 1 },
  content: {
    flexGrow: 1,
    width: "100%" as const,
    maxWidth: t.layout.maxContentWidth,
    alignSelf: "center" as const,
    paddingHorizontal: t.space.lg,
    paddingVertical: t.space.lg,
    gap: t.space.lg,
  },
  bar: { position: "absolute" as const, left: t.space.lg, right: t.space.lg },
  barColumn: {
    width: "100%" as const,
    maxWidth: t.layout.maxContentWidth,
    alignSelf: "center" as const,
  },
  barInner: { padding: t.space.xs + t.space.xs / 2 },
  end: { marginTop: "auto" as const },
}));

/** Above this text size a footer stops floating: over large text it would cover too much of a small phone. */
export const FOOTER_FLOATS_UP_TO = 1.3;

/** The floating tab bar gives way to the screen's own footer while the screen has focus. */
function TabBarAway() {
  useFocusEffect(useCallback(() => noteRouteSheet(), []));
  return null;
}

export type ScreenProps = {
  children: ReactNode;
  /** Wrap the column in a ScrollView. `scrollRef` feeds `useScrollToTop`. */
  scroll?: boolean;
  scrollRef?: Ref<ComponentRef<typeof ScrollView>>;
  testID?: string;
  /** Keep taps working while the keyboard is up (forms). */
  keyboardPersistTaps?: boolean;
  /**
   * No native header above this screen (a tab root, sign-in, onboarding): the frame keeps the top safe area (the clock)
   * clear, outside the scroll view, so content scrolls up to the clock and never under it. A screen under a header
   * leaves this off: it already starts below the header.
   */
  headerless?: boolean;
  /**
   * The child is a list that runs to the screen's bottom edge and keeps its own clearance above the tab bar (`useFrameInsets().contentBottom`
   * in its `contentContainerStyle`). Without it the frame keeps the clearance itself, at the end of the column.
   */
  fill?: boolean;
  /**
   * The flow's main button (037, H-1), in place of the tab bar: in a floating glass bar, or at the end of the content with
   * `footerFloats` off (something must be passed before it can be pressed) and always at large text. Needs `scroll`.
   */
  footer?: ReactNode;
  footerFloats?: boolean;
  /** Drawn above the scroll view, inside the top safe area. Used by the sign-in flow's own app bar. */
  header?: ReactNode;
};

/**
 * The shared screen frame: page background plus one centred column no wider than `layout.maxContentWidth` (phone: full width;
 * iPad: centred). Screens never set fixed widths. The frame sets the safe-area spacing itself (iOS's automatic scroll
 * adjustment is off, which is what let a screen open scrolled up under the clock), so every screen opens with its top in
 * view, and the page colour fills everything past the content.
 */
export function Screen({
  children,
  scroll,
  scrollRef,
  testID = "screen",
  keyboardPersistTaps,
  headerless,
  fill = false,
  footer,
  footerFloats = true,
  header,
}: ScreenProps) {
  const styles = useStyles();
  const insets = useFrameInsets(headerless);
  const t = useTheme();
  const safe = useSafeAreaInsets();
  const { fontScale } = useWindowDimensions();
  const [barHeight, setBarHeight] = useState(0);
  const hasFooter = footer !== undefined;
  const floats = hasFooter && footerFloats && fontScale <= FOOTER_FLOATS_UP_TO;
  const barOffset = tabBarBottomOffset(safe.bottom);
  const clearance = floats
    ? barHeight + barOffset + TAB_BAR_CONTENT_GAP
    : hasFooter
      ? safe.bottom
      : insets.contentBottom;
  const column = (
    <View
      testID={`${testID}-content`}
      style={[styles.content, { paddingBottom: fill ? 0 : t.space.lg + clearance }]}
    >
      {children}
      {hasFooter && !floats ? <View style={styles.end}>{footer}</View> : null}
    </View>
  );
  return (
    <View
      testID={testID}
      style={[
        styles.root,
        { paddingBottom: hasFooter ? 0 : insets.bottom, paddingTop: insets.top },
      ]}
    >
      {header}
      {scroll ? (
        <ScrollView
          ref={scrollRef}
          style={styles.scroll}
          contentContainerStyle={styles.grow}
          keyboardShouldPersistTaps={keyboardPersistTaps ? "handled" : "never"}
          contentInsetAdjustmentBehavior="never"
          // iOS: lift the content above the keyboard and scroll the focused field into view. Without it the code and
          // phone fields sat behind the number pad at the largest text size on the small phone (e2e a11y pass, T069).
          automaticallyAdjustKeyboardInsets
        >
          {column}
        </ScrollView>
      ) : (
        column
      )}
      {hasFooter ? <TabBarAway /> : null}
      {floats ? (
        <View style={[styles.bar, { bottom: barOffset }]} pointerEvents="box-none">
          <View style={styles.barColumn}>
            <Glass onLayout={(e) => setBarHeight(e.nativeEvent.layout.height)}>
              <View style={styles.barInner}>{footer}</View>
            </Glass>
          </View>
        </View>
      ) : null}
    </View>
  );
}
