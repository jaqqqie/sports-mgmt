import Constants from "expo-constants";
import * as LocalAuthentication from "expo-local-authentication";
import { ADULT_KEYS, getAdultSecure, setAdultSecure } from "@/auth/secure-storage";
import { currentAdultId } from "@/auth/session";

/** The name shown in the prompt ("Unlock <App>"). */
export const appDisplayName = (): string => Constants.expoConfig?.name ?? "the app";

export type PromptResult = { success: true } | { success: false; error: string };

/** Face ID / Touch ID / fingerprint hardware is present and enrolled. */
export async function biometricsAvailable(): Promise<boolean> {
  try {
    return (
      (await LocalAuthentication.hasHardwareAsync()) &&
      (await LocalAuthentication.isEnrolledAsync())
    );
  } catch {
    return false;
  }
}

/**
 * One biometric prompt. No device-passcode fallback: unlocking is biometric or "sign in with email"
 * (FR-004). A thrown error counts as "unavailable".
 */
export async function promptBiometrics(): Promise<PromptResult> {
  try {
    const result = await LocalAuthentication.authenticateAsync({
      promptMessage: `Unlock ${appDisplayName()}`,
      disableDeviceFallback: true,
      fallbackLabel: "",
      cancelLabel: "Cancel",
    });
    return result.success ? { success: true } : { success: false, error: result.error };
  } catch {
    return { success: false, error: "not_available" };
  }
}

/** The signed-in adult's own unlock setting on this phone (FR-003). False when nobody is signed in. */
export async function isBiometricEnabled(): Promise<boolean> {
  const adult = await currentAdultId();
  return adult !== null && (await getAdultSecure(ADULT_KEYS.biometricEnabled, adult)) === "true";
}

export async function setBiometricEnabled(on: boolean): Promise<void> {
  const adult = await currentAdultId();
  if (adult) await setAdultSecure(ADULT_KEYS.biometricEnabled, adult, on ? "true" : "false");
}
