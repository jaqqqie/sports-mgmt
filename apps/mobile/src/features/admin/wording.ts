import { Platform } from "react-native";

/** "Face ID" on iPhone, "fingerprint" on Android (spec US1: "Face ID or fingerprint"). */
export const biometricName = (): string => (Platform.OS === "ios" ? "Face ID" : "fingerprint");

export const WRONG_CODE = "That didn't work. Try again.";
export const LOCKED_MESSAGE = "Too many tries. Wait a few minutes.";

/** "Try again after 3:15 PM." for a lock end time, or "" when it isn't known. */
export function retryAfter(lockedUntil: string | null): string {
  if (!lockedUntil) return "";
  const at = new Date(lockedUntil);
  if (Number.isNaN(at.getTime())) return "";
  return `Try again after ${at.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}.`;
}
