import type { ComponentRef, ReactNode, Ref } from "react";
import { ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { makeStyles } from "./theme";

const useStyles = makeStyles((t) => ({
  root: { flex: 1, backgroundColor: t.color.background },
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
   * A headerless tab root: keep the top safe area (status bar) clear, outside the scroll view, so content scrolls
   * up to the status bar and never under the clock.
   */
  clearStatusBar?: boolean;
};

/**
 * Page background plus one centred column no wider than `layout.maxContentWidth` (phone: full width;
 * iPad: centred). Screens never set fixed widths.
 */
export function Screen({
  children,
  scroll,
  scrollRef,
  testID = "screen",
  keyboardPersistTaps,
  clearStatusBar,
}: ScreenProps) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const column = (
    <View testID={`${testID}-content`} style={styles.content}>
      {children}
    </View>
  );
  return (
    <View
      testID={testID}
      style={[
        styles.root,
        { paddingBottom: insets.bottom, paddingTop: clearStatusBar ? insets.top : 0 },
      ]}
    >
      {scroll ? (
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={styles.grow}
          keyboardShouldPersistTaps={keyboardPersistTaps ? "handled" : "never"}
          contentInsetAdjustmentBehavior="automatic"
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
