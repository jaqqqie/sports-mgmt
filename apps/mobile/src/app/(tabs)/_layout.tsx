import { useQuery } from "@tanstack/react-query";
import { useRouter, useSegments } from "expo-router";
import { Tabs } from "expo-router/js-tabs";
import { useEffect } from "react";
import { useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { api } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { markLeavingViaTab } from "@/features/common/leaveViaTab";
import { makeStyles, Text, useTheme } from "@/ui";

/**
 * Tab bar (spec "Navigation and focus contract", spikes S2/S3; decision recorded here):
 *  - `Tabs` from `expo-router/js-tabs`. Re-pressing the current tab pops its stack to the root, and a
 *    second press scrolls to the top: that is react-navigation's own behaviour plus `useScrollToTop(ref)`
 *    in each root list screen. The only custom tab-press code is the Admin listener below.
 *  - The JS tab bar's default labels ignore Dynamic Type (spike S2), so every label is the themed `Text`
 *    primitive, which scales. Native tabs (`expo-router/native-tabs`) were not evaluated: the JS bar
 *    keeps tab testIDs and one code path on iOS and Android. The focused tab is marked by an underline
 *    as well as colour, so it is not colour alone. UNVERIFIED on a device: the bar's own height at the
 *    largest content size (the Maestro dark / large-text pass checks it).
 *  - The one custom piece: tapping Admin (or, from the registration form, Kids) while a form is open discards it without the
 *    "Discard?" dialog (spec: the tab tap counts as leaving), so the `admin` and `kids` tabs' `tabPress` listener marks it
 *    (`leaveViaTab.ts`).
 *    Switching to another tab removes no screen, so it never asks and the stack is kept.
 *  - The `teams` tab (after Kids) shows while `me.teams.count > 0`; the default tab-press behaviour applies. If it is the
 *    focused tab when it goes, the app lands on Kids.
 *  - Labels only, no icons (an icon without a label is not accessible; three labels fit).
 */
const useStyles = makeStyles((t) => ({
  label: { alignItems: "center" as const, alignSelf: "stretch" as const, gap: t.space.xs },
  underline: {
    height: t.space.xs,
    alignSelf: "stretch" as const,
    borderRadius: t.radius.full,
    backgroundColor: t.color.accent,
  },
  none: { height: t.space.xs, alignSelf: "stretch" as const },
}));

function TabLabel({ title, focused }: { title: string; focused: boolean }) {
  const styles = useStyles();
  return (
    <View style={styles.label}>
      <Text
        variant="label"
        tone={focused ? "default" : "muted"}
        numberOfLines={1}
        // At the largest sizes "Account" is wider than a third of an SE screen (T076): shrink to fit
        // the tab rather than clip. Fills the tab width (label `alignSelf: stretch`) so iOS can measure.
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

const TABS = [
  { name: "kids", title: "Kids", testID: "tab-kids" },
  { name: "teams", title: "Teams", testID: "tab-teams" },
  { name: "activity", title: "Activity", testID: "tab-activity" },
  { name: "account", title: "Account", testID: "tab-account" },
  { name: "admin", title: "Admin", testID: "tab-admin" },
] as const;

export default function TabsLayout() {
  const t = useTheme();
  // The Admin tab exists only for an admin of at least one org or league (US1-9, 008b FR-007); `me` is refetched on app focus and after
  // an admin invite is accepted or access is lost, so the tab appears and goes without a restart.
  const me = useQuery({ queryKey: queryKeys.me, queryFn: api.me });
  const showAdmin = (me.data?.admin.orgCount ?? 0) + (me.data?.admin.leagueCount ?? 0) > 0;
  // The Teams tab exists for an adult with at least one team (FR-019); like Admin it comes and goes with `me`.
  const showTeams = (me.data?.teams.count ?? 0) > 0;
  const router = useRouter();
  const segments: readonly string[] = useSegments();
  const onTeams = segments[1] === "teams";
  const meLoaded = me.data !== undefined;
  // A coach who loses their last team while on Teams lands on Kids (spec "Navigation"); on another tab nothing moves.
  useEffect(() => {
    if (meLoaded && !showTeams && onTeams) router.replace("/(tabs)/kids");
  }, [meLoaded, showTeams, onTeams, router]);
  const insets = useSafeAreaInsets();
  const { fontScale } = useWindowDimensions();
  const labelHeight = Math.ceil(
    t.type.label.lineHeight * Math.min(fontScale, TAB_LABEL_MAX_FONT_SCALE),
  );
  const barHeight = Math.max(
    t.size.minTapTarget + t.space.xs,
    labelHeight + t.space.xs + 2 * t.space.sm,
  );
  return (
    <Tabs
      backBehavior="history"
      screenOptions={{
        headerShown: false,
        tabBarLabelPosition: "beside-icon",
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
        // Labels only: drop the (empty) icon slot so the label gets the whole tab width (T076).
        tabBarIconStyle: { display: "none" },
        sceneStyle: { backgroundColor: t.color.background },
      }}
    >
      {TABS.map(({ name, title, testID }) => (
        <Tabs.Screen
          key={name}
          name={name}
          {...(name === "admin" || name === "kids"
            ? { listeners: { tabPress: markLeavingViaTab } }
            : null)}
          options={{
            title,
            // `href: null` hides the tab (and its route from the bar) without removing the route.
            ...((name === "admin" && !showAdmin) || (name === "teams" && !showTeams)
              ? { href: null }
              : null),
            tabBarAccessibilityLabel: title,
            tabBarButtonTestID: testID,
            tabBarLabel: ({ focused }) => <TabLabel title={title} focused={focused} />,
            // Labels only (see above): the JS tab bar otherwise draws a placeholder triangle icon.
            tabBarIcon: () => null,
          }}
        />
      ))}
    </Tabs>
  );
}
