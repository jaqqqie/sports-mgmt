import { useFocusEffect } from "expo-router";
import { useCallback, useRef } from "react";

/** Refetch when this screen regains focus (not on first mount: the query already loads then). */
export function useRefreshOnFocus(refetch: () => unknown): void {
  const first = useRef(true);
  useFocusEffect(
    useCallback(() => {
      if (first.current) {
        first.current = false;
        return;
      }
      void refetch();
    }, [refetch]),
  );
}
