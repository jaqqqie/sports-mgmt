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
  /** Actions the screen dispatched on its own navigation (`useNavigation().dispatch`). */
  dispatched: { type: string; payload?: unknown }[];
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
  dispatched: [],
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
