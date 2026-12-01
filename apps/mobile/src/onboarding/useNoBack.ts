import { usePreventRemove } from "expo-router";

/**
 * A screen with no Back (profile setup, biometric offer, notifications pre-prompt; navigation contract):
 * the swipe and the Android back button are held. Call `allowLeaving()` right before the screen's own
 * `router.replace`: it switches the hold off first. (Releasing a held `replace` with `repeat()` did not
 * navigate on iOS in a Release build: found by the e2e run, T035.)
 */
export function useNoBack(): { allowLeaving: () => void } {
  const disablePrevention = usePreventRemove(true, () => {});
  return { allowLeaving: () => disablePrevention?.() };
}
