import { useSyncExternalStore } from "react";

/**
 * "You're no longer an admin of <org>." as visible text on Kids, next to the screen-reader announcement
 * (spec "Losing admin access while on an admin page": the next screen load shows it). Kept until Kids loses focus.
 */
let message: string | null = null;
const listeners = new Set<() => void>();

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

export function getGoneNotice(): string | null {
  return message;
}

/** Names of orgs found lost in the current notice's burst of 404s (cleared with the notice). */
const goneOrgNames = new Map<string, string>();

export function rememberGoneOrgName(orgId: string, name: string | undefined): string | undefined {
  const known = name ?? goneOrgNames.get(orgId);
  if (known) goneOrgNames.set(orgId, known);
  return known;
}

export function setGoneNotice(next: string | null): void {
  message = next;
  if (next === null) goneOrgNames.clear();
  for (const l of listeners) l();
}

export function useGoneNotice(): string | null {
  return useSyncExternalStore(
    subscribe,
    () => message,
    () => null,
  );
}
