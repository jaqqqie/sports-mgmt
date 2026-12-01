import { createContext, useContext } from "react";

/**
 * What screens (biometric offer, Account switch) tell the lock gate after they change the stored
 * `biometricEnabled` flag, so the change takes effect without a restart. Outside a `LockGate` (a bare
 * screen under test) both are no-ops.
 */
export type LockControls = {
  /** Biometric unlock was just turned on (the user authenticated to do it): unlocked until the next lock. */
  enabled: () => void;
  /** Biometric unlock was turned off. */
  disabled: () => void;
};

export const LockControlsContext = createContext<LockControls>({
  enabled: () => {},
  disabled: () => {},
});

export const useLockControls = (): LockControls => useContext(LockControlsContext);
