import { useQuery } from "@tanstack/react-query";
import { useRouter, useSegments } from "expo-router";
import { Tabs } from "expo-router/js-tabs";
import { useEffect } from "react";
import { api } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { AdminTabBar } from "@/features/adminMode/AdminTabBar";
import { useChatBadge } from "@/features/chat/useChatBadge";
import { markLeavingViaTab } from "@/features/common/leaveViaTab";
import { type IconName, TabBar, TabIcon, TabLabel, useTheme } from "@/ui";

/**
 * Tab bar (015, ADR 0021 and its 038 amendment):
 *  - The family tabs: Home, Schedule, Chat, Family, and Teams for a coach. The route FOLDERS keep their names: `kids` is the Family
 *    tab. Account and Activity are no tabs: they open over Home (`home/account`, `home/activity`).
 *  - Admin mode is the `admin` folder: a route of this navigator with no button of its own. While a club's admin is on it, `AdminTabBar`
 *    takes the bar's place with that mode's four tabs. The way in is Home's Admin button; the way out is "Admin ✕" on each first page.
 *    A league-only admin keeps the family bar.
 *  - `Tabs` from `expo-router/js-tabs`. Re-pressing the current tab pops its stack to the root, and a second press scrolls to
 *    the top: that is react-navigation's own behaviour plus `useScrollToTop(ref)` in each root list screen.
 *  - The bar is the floating glass `TabBar` (028, `src/ui/TabBar.tsx`) given as the navigator's `tabBar`; it draws each tab's own
 *    `tabBarIcon` and `tabBarLabel` below. The focused tab is an ink pill with white icon and label, so it is not colour alone.
 *  - Tapping Teams, Family or an admin tab while a form is open discards it without the "Discard?" dialog (spec: the tab tap counts as
 *    leaving), so their `tabPress` listener marks it (`leaveViaTab.ts`).
 *    Switching to another tab removes no screen, so it never asks and the stack is kept.
 *  - An adult who loses their last team while on Teams, or their last admin role while in admin mode, lands on Home.
 *  - The `chat` tab (012) shows once `GET /v1/chat/badge` says `showTab`, and carries the unread count on its icon, with the
 *    accessibility label "Chat, 3 unread".
 */
// `kids` is the Family tab and `admin` is admin mode, which has its own bar (ADR 0021): folders keep their names.
const TABS = [
  { name: "home", title: "Home", icon: "home", testID: "tab-home" },
  { name: "schedule", title: "Schedule", icon: "schedule", testID: "tab-schedule" },
  { name: "chat", title: "Chat", icon: "chat", testID: "tab-chat" },
  { name: "kids", title: "Family", icon: "family", testID: "tab-family" },
  { name: "teams", title: "Teams", icon: "team", testID: "tab-teams" },
  { name: "admin", title: "Admin", icon: "admin", testID: "tab-admin" },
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
  // `me` is refetched on app focus and after an invite is accepted or access is lost, so Teams and admin mode come and go without a
  // restart.
  const me = useQuery({ queryKey: queryKeys.me, queryFn: api.me });
  const clubs = me.data?.admin.orgCount ?? 0;
  const allowed = {
    teams: (me.data?.teams.count ?? 0) > 0,
    admin: clubs + (me.data?.admin.leagueCount ?? 0) > 0,
  };
  const router = useRouter();
  const segments: readonly string[] = useSegments();
  const on = segments[1];
  const chat = useChatBadge();
  const meLoaded = me.data !== undefined;
  const lost = meLoaded && (on === "teams" || on === "admin") && !allowed[on];
  // Losing what the open tab was for leads Home (spec "Navigation"); on another tab nothing moves.
  useEffect(() => {
    if (lost) router.replace("/(tabs)/home");
  }, [lost, router]);
  return (
    <Tabs
      backBehavior="history"
      tabBar={(props) =>
        clubs > 0 && props.state.routes[props.state.index]?.name === "admin" ? (
          <AdminTabBar {...props} />
        ) : (
          <TabBar {...props} />
        )
      }
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: t.color.background },
      }}
    >
      {TABS.map(({ name, title, icon, testID }) => (
        <Tabs.Screen
          key={name}
          name={name}
          {...(name === "admin" || name === "teams" || name === "kids"
            ? { listeners: { tabPress: markLeavingViaTab } }
            : null)}
          options={{
            title,
            // `href: null` hides the tab. Expo Router treats a hidden tab as unreachable and sends a focused one to Home, so while `me`
            // is loading (a cold start from a link or a notice into a team or admin page, 013 nav-01) the route is kept and only its
            // button is hidden, as it always is for admin mode; once `me` says the adult has none, the route goes.
            ...(((name === "admin" || name === "teams") && meLoaded && !allowed[name]) ||
            (name === "chat" && !chat.showTab)
              ? { href: null }
              : name === "admin" || (name === "teams" && !meLoaded)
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
