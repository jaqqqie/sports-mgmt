/** Test double for `expo-router/js-tabs`: renders nothing, records every `Tabs.Screen` (name and options). */
import type { ReactNode } from "react";

export const captured: Array<{
  name: string;
  options: Record<string, unknown>;
  listeners?: unknown;
}> = [];

/** 015: the `screenOptions` the last `Tabs` was given (`tabBarLabelPosition`, the bar's style). */
export const barOptions: { current: Record<string, unknown> | undefined } = { current: undefined };

function Screen({
  name,
  options,
  listeners,
}: {
  name: string;
  options?: Record<string, unknown>;
  listeners?: unknown;
}) {
  captured.push({ name, options: options ?? {}, listeners });
  return null;
}

export const Tabs = Object.assign(
  ({
    children,
    screenOptions,
  }: {
    children?: ReactNode;
    screenOptions?: Record<string, unknown>;
    backBehavior?: string;
  }) => {
    barOptions.current = screenOptions;
    return <>{children}</>;
  },
  { Screen },
);
