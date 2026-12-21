import type { ComponentRef, ReactNode, Ref } from "react";
import { ScrollView, View } from "react-native";
import { useFrameInsets } from "./frame";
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
}));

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
}: ScreenProps) {
  const styles = useStyles();
  const insets = useFrameInsets(headerless);
  const t = useTheme();
  const column = (
    <View
      testID={`${testID}-content`}
      style={[styles.content, { paddingBottom: fill ? 0 : t.space.lg + insets.contentBottom }]}
    >
      {children}
    </View>
  );
  return (
    <View
      testID={testID}
      style={[styles.root, { paddingBottom: insets.bottom, paddingTop: insets.top }]}
    >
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
    </View>
  );
}
