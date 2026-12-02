import { useFocusEffect } from "expo-router";
import { useCallback, useSyncExternalStore } from "react";

/**
 * "Moved 5th White to 5th." (research R8): a line the division page shows once after a team form closes.
 * The form posts it and announces it before `router.back()`; the page reads it and clears it when it blurs.
 */
const notices = new Map<string, string>();
const listeners = new Set<() => void>();

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
const emit = () => {
  for (const l of listeners) l();
};

export function postDivisionNotice(divisionId: string, text: string): void {
  notices.set(divisionId, text);
  emit();
}

export function clearDivisionNotice(divisionId: string): void {
  if (notices.delete(divisionId)) emit();
}

/** The notice for the division, or null. Clears it when the page loses focus, so it shows once. */
export function useDivisionNotice(divisionId: string): string | null {
  const text = useSyncExternalStore(
    subscribe,
    () => notices.get(divisionId) ?? null,
    () => null,
  );
  useFocusEffect(
    useCallback(() => {
      return () => clearDivisionNotice(divisionId);
    }, [divisionId]),
  );
  return text;
}
