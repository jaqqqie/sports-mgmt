import { type RefObject, useCallback, useRef } from "react";
import { useReturnFocus } from "@/a11y/focus";

/**
 * Return focus for a list of openers (cards, rows): `refFor(id)` goes on each opener, `opened(id)` is called just before navigating, and
 * coming back from the page above focuses that opener, or `fallback` (the heading) when it is gone.
 */
export function useOpeners(fallback: RefObject<unknown>): {
  refFor: (id: string) => (node: unknown) => void;
  opened: (id: string) => void;
} {
  const remember = useReturnFocus(fallback);
  const holders = useRef(new Map<string, { current: unknown }>());
  const refFor = useCallback(
    (id: string) => (node: unknown) => {
      let holder = holders.current.get(id);
      if (!holder) {
        holder = { current: null };
        holders.current.set(id, holder);
      }
      holder.current = node;
    },
    [],
  );
  const opened = useCallback(
    (id: string) => {
      const holder = holders.current.get(id);
      if (holder) remember(holder);
    },
    [remember],
  );
  return { refFor, opened };
}
