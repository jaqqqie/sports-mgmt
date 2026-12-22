import { useNavigationContainerRef, useRootNavigationState } from "expo-router";
import type { BottomTabBarProps } from "expo-router/js-tabs";
import { markLeavingViaTab } from "@/features/common/leaveViaTab";
import { TabBarFrame, TabBarItem, TabIcon, TabLabel } from "@/ui";
import { type AdminTab, activeTab, type StackState, TABS, tabHref } from "./tabs";
import { useAdminData } from "./useAdminData";
import { ADMIN } from "./wording";

type Stack = StackState & { key?: string | undefined };
type Nested = { index?: number; routes: readonly { name: string; key?: string; state?: Nested }[] };

/** The admin stack inside the app's whole navigation state (the bar's own props don't carry what is inside a tab). */
function adminStack(root: Nested | undefined): Stack | undefined {
  const here = root?.routes?.[root.index ?? root.routes.length - 1];
  if (!here) return undefined;
  return here.name === "admin" ? (here.state as Stack | undefined) : adminStack(here.state);
}

/**
 * Admin mode's bar (038 A1, A6), in the family bar's place. A tab always opens its first page: Season pops the stack to its root (the
 * navigator's own answer to `tabPress`); another tab sets the stack to [root, first page] in ONE action, so a form that asks before it
 * is left asks once, and answering "Discard" finishes the move.
 */
export function AdminTabBar({ state, emitter }: BottomTabBarProps) {
  const { tabs, counts, choice } = useAdminData();
  const route = state.routes[state.index];
  const container = useNavigationContainerRef();
  const stack = adminStack(useRootNavigationState() as unknown as Nested);
  const active = activeTab(stack);

  const open = (tab: AdminTab) => {
    if (!route) return;
    if (tab === "season") {
      emitter.emit({ type: "tabPress", target: route.key, canPreventDefault: true });
      return;
    }
    const spec = TABS.find((t) => t.tab === tab);
    const href = choice && tabHref(tab, choice);
    if (!spec || !href || !stack?.key) return;
    const [root, on] = stack.routes;
    const was = (on?.params ?? {}) as Record<string, unknown>;
    // The page already there is kept (its scroll, its search) only while it is for the chosen season.
    const same =
      on?.name === spec.route && Object.entries(href.params).every(([k, v]) => was[k] === v);
    if (tab === active && stack.routes.length === 2) return;
    markLeavingViaTab();
    container.dispatch({
      type: "RESET",
      target: stack.key,
      // The whole state as it is, with other routes: the router takes no partial one, and gives the new route its key.
      payload: {
        ...stack,
        index: 1,
        routes: [
          root?.name === "index" ? root : { name: "index" },
          same ? on : { name: spec.route, params: href.params },
        ],
      },
    });
  };

  return (
    <TabBarFrame>
      {tabs.map(({ tab, title, icon, testID }) => {
        const count = tab === "signUps" ? counts.signUps : tab === "teams" ? counts.teams : 0;
        const selected = tab === active;
        return (
          <TabBarItem
            key={tab}
            selected={selected}
            label={ADMIN.tabSpoken(title, count)}
            testID={testID}
            onPress={() => open(tab)}
          >
            <TabIcon
              icon={icon}
              focused={selected}
              badge={count === 0 ? undefined : count > 99 ? "99+" : String(count)}
            />
            <TabLabel title={title} focused={selected} />
          </TabBarItem>
        );
      })}
    </TabBarFrame>
  );
}
