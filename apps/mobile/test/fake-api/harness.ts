/**
 * Shared mutable state between `renderApp` and the module mocks (expo-router, expo-secure-store, the
 * auth client, ...). The mocks are registered once per test file (`setup.ts`) and read this at call
 * time, so each `renderApp` just swaps what they point at.
 */
import type { FakeDevice, NavSim } from "../_helpers";
import type { FakeAuthImpl } from "./auth";
import { createFakeDevice } from "./device";

export interface RouterImpl {
  calls: Array<{
    method: "push" | "replace" | "navigate" | "dismissTo" | "back" | "dismiss" | "dismissAll";
    href: string | null;
    /** `navigate`/`replace(href, { withAnchor: true })` or `<Redirect withAnchor>`: the stack's initial route is put under the page. */
    withAnchor?: true;
  }>;
}

export interface PreventHandler {
  prevent: boolean;
  callback: ((o: { data: { action: { type: string } }; repeat: () => void }) => void) | undefined;
}

export interface Harness {
  device: FakeDevice;
  auth: FakeAuthImpl | null;
  router: RouterImpl;
  params: Record<string, string>;
  /** `usePreventRemove` registrations, most recent last. */
  prevent: PreventHandler[];
  nav: { left: boolean };
  /** `useFocusEffect` hooks, told when `NavSim.refocus()` simulates coming back to the screen. */
  refocusListeners: Set<() => void>;
  /** How many routes the screen's stack holds (`useNavigation().getState()`); a screen opened across tabs can be alone in it. */
  stackRoutes: number;
  /** Whether the rendered screen is the focused one (`setScreenFocused` simulates a screen stacked on top). */
  focused: boolean;
  focusListeners: Set<(focused: boolean) => void>;
  /** The last `<Stack.Screen options={{ title }} />` the rendered screen set (the native header's title). */
  title: string | null;
  /** `useScrollToTop` registrations: calling one is a re-press of the focused tab (it scrolls its list to the top). */
  tabRepress: Set<() => void>;
  /** The refs those registrations scroll (a test can put a `scrollTo` spy on `ref.current`). */
  scrollRefs: Set<{ current: unknown }>;
  /** Actions the screen dispatched on its own navigation (`useNavigation().dispatch`). */
  dispatched: { type: string; payload?: unknown }[];
  /** `router.setParams` calls, in order (recorded only: the params stay as they are until a test calls `changeParams`). */
  setParams: Record<string, string | undefined>[];
}

export const harness: Harness = {
  device: createFakeDevice(),
  auth: null,
  router: { calls: [] },
  params: {},
  prevent: [],
  nav: { left: false },
  refocusListeners: new Set(),
  stackRoutes: 2,
  focused: true,
  focusListeners: new Set(),
  title: null,
  tabRepress: new Set(),
  scrollRefs: new Set(),
  dispatched: [],
  setParams: [],
};

export type { NavSim };

/** Turns a router href (string or `{ pathname, params }`) into `pathname?query` with segments filled in. */
export function normaliseHref(
  href: string | { pathname: string; params?: Record<string, string | undefined> },
): string {
  if (typeof href === "string") return href;
  const params = { ...(href.params ?? {}) };
  const path = href.pathname.replace(/\[(?:\.\.\.)?([^\]]+)\]/g, (_m, key: string) => {
    const value = params[key];
    delete params[key];
    return value ?? "";
  });
  const query = Object.entries(params)
    .filter((e): e is [string, string] => e[1] !== undefined)
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join("&");
  return query ? `${path}?${query}` : path;
}
