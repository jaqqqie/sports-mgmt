import { useSyncExternalStore } from "react";

/**
 * How many route sheets (`RouteSheet`) and screens with their own bar (`Screen`'s `footer`, 037) are on screen. The floating tab bar belongs to the tab navigator, which draws it over every
 * screen of the tab's stack, so it would float over a sheet's lower edge: it hides while one is there.
 */
let open = 0;
const listeners = new Set<() => void>();
const emit = () => {
  for (const l of [...listeners]) l();
};

/** A route sheet mounted; returns what to call when it unmounts. */
export function noteRouteSheet(): () => void {
  open += 1;
  emit();
  return () => {
    open -= 1;
    emit();
  };
}

export const useRouteSheetOpen = (): boolean =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => open > 0,
    () => open > 0,
  );
