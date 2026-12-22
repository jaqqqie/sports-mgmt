import { BottomTabBarHeightCallbackContext, type BottomTabBarProps } from "expo-router/js-tabs";
import { createContext, type ReactNode, useCallback, useContext } from "react";
import { type LayoutChangeEvent, Platform, Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { tabBarBottomOffset } from "./frame";
import { Glass } from "./Glass";
import { useKeyboardShown } from "./keyboard";
import { useRouteSheetOpen } from "./routeSheetOpen";
import { makeStyles } from "./theme";

const useStyles = makeStyles((t) => ({
  // Floats over the screens: they run under it (028).
  bar: { position: "absolute" as const, left: t.space.lg, right: t.space.lg },
  row: { flexDirection: "row" as const, padding: t.space.xs + t.space.xs / 2, gap: t.space.xs },
  item: {
    flex: 1,
    minWidth: t.size.minTapTarget,
    minHeight: t.size.minTapTarget + t.space.md,
    paddingHorizontal: t.space.xs,
    paddingVertical: t.space.xs,
    borderRadius: t.radius.bar - t.space.xs - t.space.xs / 2,
    alignItems: "center" as const,
    justifyContent: "center" as const,
    gap: t.space.xs / 2,
  },
  focused: { backgroundColor: t.color.emphasis },
  pressed: { opacity: 0.7 },
}));

// Outside a real tab navigator (and where tests mock `expo-router/js-tabs` without it) nobody listens for the height.
const NoListener = createContext<((height: number) => void) | undefined>(undefined);

/** A tab is hidden when its route is `href: null`, or its button draws nothing (admin mode, and Teams while `me` loads). */
function isHidden(options: {
  href?: unknown;
  tabBarButton?: ((props: never) => ReactNode) | undefined;
}): boolean {
  if (options.href === null) return true;
  return typeof options.tabBarButton === "function" && options.tabBarButton({} as never) === null;
}

/**
 * The floating glass bar itself: its place, its height (told to the screens, so they keep their last item clear) and when it gives
 * way. The family's `TabBar` and admin mode's bar (038) both draw their tabs in it.
 */
export function TabBarFrame({ children }: { children: ReactNode }) {
  const styles = useStyles();
  const safe = useSafeAreaInsets();
  const onHeight = useContext(BottomTabBarHeightCallbackContext ?? NoListener);
  const offset = tabBarBottomOffset(safe.bottom);
  const onLayout = useCallback(
    (e: LayoutChangeEvent) => onHeight?.(e.nativeEvent.layout.height + offset),
    [onHeight, offset],
  );
  // Android lifts nothing above the keyboard, so the bar would sit over a focused field: it goes while the keyboard is up.
  const keyboardShown = useKeyboardShown();
  const sheetOpen = useRouteSheetOpen();
  if ((keyboardShown && Platform.OS === "android") || sheetOpen) return null;
  return (
    <View style={[styles.bar, { bottom: offset }]} pointerEvents="box-none">
      <Glass onLayout={onLayout} testID="tab-bar">
        <View role="tablist" style={styles.row}>
          {children}
        </View>
      </Glass>
    </View>
  );
}

/** One tab of the bar: an ink pill when it is the current one. */
export function TabBarItem({
  selected,
  label,
  testID,
  onPress,
  onLongPress,
  children,
}: {
  selected: boolean;
  /** Spoken name. */
  label: string;
  testID?: string | undefined;
  onPress: () => void;
  onLongPress?: () => void;
  children: ReactNode;
}) {
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected }}
      accessibilityLabel={label}
      testID={testID}
      onPress={onPress}
      onLongPress={onLongPress}
      style={({ pressed }) => [styles.item, selected && styles.focused, pressed && styles.pressed]}
    >
      {children}
    </Pressable>
  );
}

/**
 * The floating glass tab bar (028; HANDOFF "G-1 Home"): 16 pt in from the sides, `max(26, home indicator)` above the bottom, radius
 * 34, the current tab an ink pill with white icon and label. It draws each tab's own `tabBarIcon` and `tabBarLabel` (given the
 * `focused` flag), and keeps what the navigator's bar did: a `tabPress` event first (so the `markLeavingViaTab` listeners and
 * react-navigation's pop-to-root and scroll-to-top run), then navigate when the tab is not the current one. It reports its height
 * plus its offset, so screens can keep their last item clear (`useFrameInsets`).
 */
export function TabBar({ state, descriptors, emitter, navigateToTab }: BottomTabBarProps) {
  return (
    <TabBarFrame>
      {state.routes.map((route, index) => {
        const { options } = descriptors[route.key] ?? {};
        if (!options || isHidden(options)) return null;
        const focused = state.index === index;
        const onPress = () => {
          const event = emitter.emit({
            type: "tabPress",
            target: route.key,
            canPreventDefault: true,
          });
          if (!focused && !event.defaultPrevented) navigateToTab(route.key);
        };
        const label = typeof options.title === "string" ? options.title : route.name;
        const part = { focused, color: "", size: 0 };
        return (
          <TabBarItem
            key={route.key}
            selected={focused}
            label={options.tabBarAccessibilityLabel ?? label}
            testID={options.tabBarButtonTestID}
            onPress={onPress}
            onLongPress={() => emitter.emit({ type: "tabLongPress", target: route.key })}
          >
            {options.tabBarIcon?.(part)}
            {typeof options.tabBarLabel === "function" ? options.tabBarLabel(part as never) : null}
          </TabBarItem>
        );
      })}
    </TabBarFrame>
  );
}
