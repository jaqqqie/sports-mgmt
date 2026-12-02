import { useFocusEffect, useNavigation } from "expo-router";
import { useCallback, useState } from "react";

/** Whether this screen is the one in front (a screen pushed over it is not). Screens use it so only the top one acts on a shared event. */
export function useIsScreenFocused(): boolean {
  const navigation = useNavigation();
  const [focused, setFocused] = useState(() => navigation.isFocused());
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );
  return focused;
}
