/** Test double for `expo-router/js-tabs`: renders nothing, records every `Tabs.Screen` (name and options). */
import type { ReactNode } from "react";

export const captured: Array<{
  name: string;
  options: Record<string, unknown>;
  listeners?: unknown;
}> = [];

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
  ({ children }: { children?: ReactNode; screenOptions?: unknown; backBehavior?: string }) => (
    <>{children}</>
  ),
  { Screen },
);
