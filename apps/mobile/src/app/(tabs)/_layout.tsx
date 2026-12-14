import { useQuery } from "@tanstack/react-query";
import { useRouter, useSegments } from "expo-router";
import { Tabs } from "expo-router/js-tabs";
import { useEffect } from "react";
import { useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { api } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { useChatBadge } from "@/features/chat/useChatBadge";
import { markLeavingViaTab } from "@/features/common/leaveViaTab";
import { Icon, type IconName, makeStyles, Text, useTheme } from "@/ui";

/**
 * Tab bar (015, ADR 0021; spec "Navigation and focus contract", spikes S2/S3; decision recorded here):
 *  - Five icon tabs: Home, Schedule, Chat, Family, Manage. The route FOLDERS keep their names: `kids` is the Family tab and
 *    `admin` is the Manage tab (a tab's title, icon and test id are separate from its folder). Account and Activity are no
 *    tabs: they open over Home (`home/account`, `home/activity`).
 *  - `Tabs` from `expo-router/js-tabs`. Re-pressing the current tab pops its stack to the root, and a second press scrolls to
 *    the top: that is react-navigation's own behaviour plus `useScrollToTop(ref)` in each root list screen. The only custom
 *    tab-press code is the Manage and Family listener below.
 *  - The JS tab bar's default labels ignore Dynamic Type (spike S2), so every label is the themed `Text` primitive, which
 *    scales (to 2x, shrinking to fit). The icon sits above the label (`below-icon`). The focused tab is marked by an underline
 *    as well as colour, so it is not colour alone. UNVERIFIED on a device: the bar's own height at the largest content size
 *    (the Maestro dark / large-text pass checks it).
 *  - Tapping Manage or Family while a form is open discards it without the "Discard?" dialog (spec: the tab tap counts as
 *    leaving), so the `admin` and `kids` tabs' `tabPress` listener marks it (`leaveViaTab.ts`).
 *    Switching to another tab removes no screen, so it never asks and the stack is kept.
 *  - Manage shows for an admin of an org or league, or an adult with at least one team (`me`). A coach with no admin role who
 *    loses their last team while on Manage lands on Home.
 *  - The `chat` tab (012) shows once `GET /v1/chat/badge` says `showTab`, and carries the unread count on its icon, with the
 *    accessibility label "Chat, 3 unread".
 */
const useStyles = makeStyles((t) => ({
  label: { alignItems: "center" as const, alignSelf: "stretch" as const, gap: t.space.xs },
  iconBox: { alignItems: "center" as const, justifyContent: "center" as const },
  badge: {
    position: "absolute" as const,
    top: -t.space.xs,
    right: -t.space.md,
    minWidth: t.space.lg,
    paddingHorizontal: t.space.xs,
    borderRadius: t.radius.full,
    backgroundColor: t.color.accent,
    alignItems: "center" as const,
  },
  underline: {
    height: t.space.xs,
    alignSelf: "stretch" as const,
    borderRadius: t.radius.full,
    backgroundColor: t.color.accent,
  },
  none: { height: t.space.xs, alignSelf: "stretch" as const },
}));

function TabIcon({
  icon,
  focused,
  badge,
}: {
  icon: IconName;
  focused: boolean;
  /** The chat tab's unread count ("3", "99+"); the tab's own accessibility label says it, so this is not read twice. */
  badge?: string | undefined;
}) {
  const styles = useStyles();
  return (
    <View style={styles.iconBox}>
      <Icon name={icon} tone={focused ? "default" : "muted"} />
      {badge ? (
        <View style={styles.badge} importantForAccessibility="no-hide-descendants">
          <Text
            variant="caption"
            tone="onAccent"
            numberOfLines={1}
            maxFontSizeMultiplier={TAB_LABEL_MAX_FONT_SCALE}
          >
            {badge}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

function TabLabel({ title, focused }: { title: string; focused: boolean }) {
  const styles = useStyles();
  return (
    <View style={styles.label}>
      <Text
        variant="label"
        tone={focused ? "default" : "muted"}
        numberOfLines={1}
        // At the largest sizes a label is wider than a fifth of an SE screen: shrink to fit rather than clip.
        // Fills the tab width (label `alignSelf: stretch`) so iOS can measure.
        adjustsFontSizeToFit
        minimumFontScale={0.7}
        maxFontSizeMultiplier={TAB_LABEL_MAX_FONT_SCALE}
      >
        {title}
      </Text>
      <View style={focused ? styles.underline : styles.none} />
    </View>
  );
}

/** The bar grows with its labels up to this multiple, so the labels are never clipped (e2e a11y pass, T069). */
const TAB_LABEL_MAX_FONT_SCALE = 2;

// `kids` is the Family tab and `admin` is the Manage tab (ADR 0021): folders keep their names.
const TABS = [
  { name: "home", title: "Home", icon: "home", testID: "tab-home" },
  { name: "schedule", title: "Schedule", icon: "schedule", testID: "tab-schedule" },
  { name: "chat", title: "Chat", icon: "chat", testID: "tab-chat" },
  { name: "kids", title: "Family", icon: "family", testID: "tab-family" },
  { name: "admin", title: "Manage", icon: "manage", testID: "tab-manage" },
] as const satisfies readonly {
  name: string;
  title: string;
  icon: IconName;
  testID: string;
}[];

/** A link-opened route gets Home underneath, so Back lands there. */
export const unstable_settings = { initialRouteName: "home" };

export default function TabsLayout() {
  const t = useTheme();
  // Manage exists for an admin of at least one org or league (US1-9, 008b FR-007) or an adult with at least one team (FR-019);
  // `me` is refetched on app focus and after an admin invite is accepted or access is lost, so the tab appears and goes
  // without a restart.
  const me = useQuery({ queryKey: queryKeys.me, queryFn: api.me });
  const showManage =
    (me.data?.admin.orgCount ?? 0) + (me.data?.admin.leagueCount ?? 0) > 0 ||
    (me.data?.teams.count ?? 0) > 0;
  const router = useRouter();
  const segments: readonly string[] = useSegments();
  const onManage = segments[1] === "admin";
  const chat = useChatBadge();
  const meLoaded = me.data !== undefined;
  // A coach with no admin role who loses their last team while on Manage lands on Home (spec "Navigation"); on another tab nothing moves.
  useEffect(() => {
    if (meLoaded && !showManage && onManage) router.replace("/(tabs)/home");
  }, [meLoaded, showManage, onManage, router]);
  const insets = useSafeAreaInsets();
  const { fontScale } = useWindowDimensions();
  const labelHeight = Math.ceil(
    t.type.label.lineHeight * Math.min(fontScale, TAB_LABEL_MAX_FONT_SCALE),
  );
  const barHeight = Math.max(
    t.size.minTapTarget + t.space.xs,
    t.size.icon + labelHeight + 2 * t.space.xs + 2 * t.space.sm,
  );
  return (
    <Tabs
      backBehavior="history"
      screenOptions={{
        headerShown: false,
        tabBarLabelPosition: "below-icon",
        tabBarStyle: {
          height: barHeight + insets.bottom,
          backgroundColor: t.color.surface,
          borderTopColor: t.color.border,
          borderTopWidth: t.size.hairline,
        },
        tabBarItemStyle: {
          minHeight: t.size.minTapTarget,
          minWidth: t.size.minTapTarget,
          paddingHorizontal: t.space.xs,
        },
        sceneStyle: { backgroundColor: t.color.background },
      }}
    >
      {TABS.map(({ name, title, icon, testID }) => (
        <Tabs.Screen
          key={name}
          name={name}
          {...(name === "admin" || name === "kids"
            ? { listeners: { tabPress: markLeavingViaTab } }
            : null)}
          options={{
            title,
            // `href: null` hides the tab. Expo Router treats a hidden tab as unreachable and sends a focused one to Home, so while `me`
            // is loading (a cold start from a link or a notice into a Manage page, 013 nav-01) Manage keeps its route and only its
            // button is hidden; once `me` says the adult has no Manage, the tab goes.
            ...((name === "admin" && meLoaded && !showManage) || (name === "chat" && !chat.showTab)
              ? { href: null }
              : name === "admin" && !meLoaded
                ? { tabBarButton: () => null, tabBarItemStyle: { display: "none" as const } }
                : null),
            tabBarAccessibilityLabel: name === "chat" ? chat.a11yLabel : title,
            tabBarButtonTestID: testID,
            tabBarLabel: ({ focused }) => <TabLabel title={title} focused={focused} />,
            tabBarIcon: ({ focused }) => (
              <TabIcon
                icon={icon}
                focused={focused}
                badge={name === "chat" ? chat.badge : undefined}
              />
            ),
          }}
        />
      ))}
    </Tabs>
  );
}
