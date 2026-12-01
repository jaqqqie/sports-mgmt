/** Test double for `expo-router/js-tabs`: renders nothing, records every `Tabs.Screen` (name and options). */
import type { ReactNode } from "react";

export const captured: Array<{ name: string; options: Record<string, unknown> }> = [];

function Screen({ name, options }: { name: string; options?: Record<string, unknown> }) {
  captured.push({ name, options: options ?? {} });
  return null;
}

export const Tabs = Object.assign(
  ({ children }: { children?: ReactNode; screenOptions?: unknown; backBehavior?: string }) => (
    <>{children}</>
  ),
  { Screen },
);
