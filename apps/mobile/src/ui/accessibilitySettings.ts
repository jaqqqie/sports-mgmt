import { useSyncExternalStore } from "react";
import { AccessibilityInfo } from "react-native";

/** A phone setting held outside React, so a component that mounts later reads the real value on its first render. */
export type SettingStore = {
  get: () => boolean;
  subscribe: (listener: () => void) => () => void;
};

/**
 * Pure-ish factory (unit-tested): `read` gives the value once (it may reject, or be absent on a platform with no such setting: false),
 * `listen` subscribes to changes and returns its unsubscribe. Reading starts at once, so by the time a screen mounts the value is known.
 */
export function createSettingStore(
  read: (() => Promise<boolean>) | undefined,
  listen: (onChange: (value: boolean) => void) => () => void,
): SettingStore {
  let value = false;
  const listeners = new Set<() => void>();
  const set = (next: boolean) => {
    if (next === value) return;
    value = next;
    for (const l of [...listeners]) l();
  };
  listen(set);
  void read?.()
    .then(set)
    .catch(() => {});
  return {
    get: () => value,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

const listenTo =
  (event: "reduceMotionChanged" | "reduceTransparencyChanged") =>
  (onChange: (value: boolean) => void) => {
    const sub = AccessibilityInfo.addEventListener(event, onChange);
    return () => sub.remove();
  };

const reduceMotion = createSettingStore(
  AccessibilityInfo.isReduceMotionEnabled,
  listenTo("reduceMotionChanged"),
);
const reduceTransparency = createSettingStore(
  AccessibilityInfo.isReduceTransparencyEnabled,
  listenTo("reduceTransparencyChanged"),
);

export const useSetting = (store: SettingStore): boolean =>
  useSyncExternalStore(store.subscribe, store.get, store.get);

/** The phone's Reduce Motion setting, live; read at startup, so it is right on a component's first render. */
export function useReduceMotion(): boolean {
  return useSetting(reduceMotion);
}

/** The phone's Reduce Transparency setting (iOS), live; false on Android. */
export function useReduceTransparency(): boolean {
  return useSetting(reduceTransparency);
}
