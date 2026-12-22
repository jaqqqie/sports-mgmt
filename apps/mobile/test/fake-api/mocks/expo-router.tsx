/** Test double for `expo-router` (the hooks and components screens use). Reads `../harness`. */
import { type ReactNode, useEffect, useState } from "react";
import { Pressable, Text } from "react-native";
import { harness, normaliseHref } from "../harness";

type Href = string | { pathname: string; params?: Record<string, string | undefined> };

const record = (
  method: "push" | "replace" | "navigate" | "dismissTo" | "back" | "dismiss" | "dismissAll",
  href: Href | null,
  options?: { withAnchor?: boolean },
) => {
  harness.router.calls.push({
    method,
    href: href === null ? null : normaliseHref(href),
    ...(options?.withAnchor ? { withAnchor: true } : {}),
  });
};

export const router = {
  push: (href: Href, options?: { withAnchor?: boolean }) => record("push", href, options),
  replace: (href: Href, options?: { withAnchor?: boolean }) => record("replace", href, options),
  navigate: (href: Href, options?: { withAnchor?: boolean }) => record("navigate", href, options),
  dismissTo: (href: Href) => record("dismissTo", href),
  back: () => record("back", null),
  dismiss: () => record("dismiss", null),
  dismissAll: () => record("dismissAll", null),
  canGoBack: () => true,
  canDismiss: () => true,
  setParams: (params: Record<string, string | undefined>) => void harness.setParams.push(params),
  prefetch: () => {},
};

export const useRouter = () => router;
const paramListeners = new Set<() => void>();
/** Test control: the route's params change while the screen stays mounted (as on returning to a list with `focusGroup`). */
export const changeParams = (params: typeof harness.params): void => {
  harness.params = params;
  for (const listener of paramListeners) listener();
};
export const useLocalSearchParams = () => {
  const [, rerender] = useState(0);
  useEffect(() => {
    const listener = () => rerender((n) => n + 1);
    paramListeners.add(listener);
    return () => {
      paramListeners.delete(listener);
    };
  }, []);
  return harness.params;
};
export const useGlobalSearchParams = () => harness.params;
export const useSegments = () => [] as string[];
export const usePathname = () => "/";
export const useCanGoBack = () => true;
export const useRootNavigationState = () => ({ key: "test" });

/**
 * Runs on mount (the test screen is always focused) and again each time `NavSim.refocus()` simulates
 * leaving the screen and coming back to it. `callback` must be memoised, as in the real hook.
 */
export function useFocusEffect(callback: () => (() => void) | undefined) {
  const [returns, setReturns] = useState(0);
  const [focused, setFocused] = useState(harness.focused);
  useEffect(() => {
    const onReturn = () => setReturns((n) => n + 1);
    harness.refocusListeners.add(onReturn);
    harness.focusListeners.add(setFocused);
    return () => {
      harness.refocusListeners.delete(onReturn);
      harness.focusListeners.delete(setFocused);
    };
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `returns` re-runs the effect on a simulated return
  useEffect(() => (focused ? callback() : undefined), [callback, returns, focused]);
}

/** Like react-navigation's: true while the test screen is focused (`harness.focused`, which a test can flip). */
export function useIsFocused(): boolean {
  const [focused, setFocused] = useState(harness.focused);
  useEffect(() => {
    harness.focusListeners.add(setFocused);
    return () => {
      harness.focusListeners.delete(setFocused);
    };
  }, []);
  return focused;
}

/** Like react-navigation's: a re-press of the focused tab scrolls the list (`scrollTo({ y: 0 })`) to the top. */
export function useScrollToTop(ref: {
  current: { scrollTo?: (o: { y: number; animated: boolean }) => void } | null;
}) {
  useEffect(() => {
    const onRepress = () => ref.current?.scrollTo?.({ y: 0, animated: true });
    harness.tabRepress.add(onRepress);
    harness.scrollRefs.add(ref);
    return () => {
      harness.tabRepress.delete(onRepress);
      harness.scrollRefs.delete(ref);
    };
  }, [ref]);
}

export function useNavigation() {
  return {
    addListener: () => () => {},
    setOptions: () => {},
    goBack: () => record("back", null),
    canGoBack: () => true,
    dispatch: (action: { type: string; payload?: unknown }) => void harness.dispatched.push(action),
    getParent: () => undefined,
    isFocused: () => harness.focused,
    setParams: (params: Record<string, string | undefined>) => void harness.setParams.push(params),
    getState: () => ({
      routes: Array.from({ length: harness.stackRoutes }, (_, i) => ({ key: `r${i}` })),
    }),
  };
}

/** Registers the handler `NavSim.requestBack()` runs while `preventRemove` is true. */
export function usePreventRemove(
  preventRemove: boolean,
  callback?: (o: { data: { action: { type: string } }; repeat: () => void }) => void,
) {
  // Latest registration wins; replaced every render, dropped on unmount.
  harness.prevent[0] = { prevent: preventRemove, callback };
  useEffect(
    () => () => {
      harness.prevent.length = 0;
    },
    [],
  );
}

export function Redirect({ href, withAnchor }: { href: Href; withAnchor?: boolean }) {
  useEffect(() => {
    record("replace", href, { withAnchor: withAnchor === true });
  }, [href, withAnchor]);
  return null;
}

export function Link({
  href,
  children,
  push,
  ...rest
}: {
  href: Href;
  children?: ReactNode;
  push?: boolean;
  asChild?: boolean;
  testID?: string;
  accessibilityLabel?: string;
}) {
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={rest.accessibilityLabel}
      testID={rest.testID}
      onPress={() => record(push ? "push" : "navigate", href)}
    >
      {typeof children === "string" ? <Text>{children}</Text> : children}
    </Pressable>
  );
}

const Passthrough = ({ children }: { children?: ReactNode }) => <>{children}</>;
const Nothing = () => null;
/** Renders the header's left button, so tests can press a custom Back; nothing else of the header. */
const ScreenOptions = ({
  options,
}: {
  options?: { title?: string; headerLeft?: () => ReactNode };
}) => {
  if (options?.title !== undefined) harness.title = options.title;
  return <>{options?.headerLeft ? options.headerLeft() : null}</>;
};
export const Stack = Object.assign(Passthrough, {
  Screen: ScreenOptions,
  Protected: Passthrough,
});
export const Tabs = Object.assign(({ children }: { children?: ReactNode }) => <>{children}</>, {
  Screen: Nothing,
});
export const Slot = Passthrough;
