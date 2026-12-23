import type { FakeDeviceImpl } from "../device";
import { harness } from "../harness";

const device = (): FakeDeviceImpl => harness.device as FakeDeviceImpl;

export enum AuthenticationType {
  FINGERPRINT = 1,
  FACIAL_RECOGNITION = 2,
  IRIS = 3,
}

export enum SecurityLevel {
  NONE = 0,
  SECRET = 1,
  BIOMETRIC_WEAK = 2,
  BIOMETRIC_STRONG = 3,
}

/** NONE without a screen lock; SECRET with a passcode only. */
export async function getEnrolledLevelAsync(): Promise<SecurityLevel> {
  if (!device().screenLock) return SecurityLevel.NONE;
  return device().biometrics.enrolled ? SecurityLevel.BIOMETRIC_STRONG : SecurityLevel.SECRET;
}
export async function hasHardwareAsync(): Promise<boolean> {
  return device().biometrics.hasHardware;
}
export async function isEnrolledAsync(): Promise<boolean> {
  return device().biometrics.enrolled;
}
export async function supportedAuthenticationTypesAsync(): Promise<AuthenticationType[]> {
  return device().biometrics.hasHardware ? [AuthenticationType.FACIAL_RECOGNITION] : [];
}
export async function authenticateAsync(
  options: { promptMessage?: string; disableDeviceFallback?: boolean } = {},
): Promise<{ success: true } | { success: false; error: string }> {
  const d = device();
  d.recordPrompt({
    ...(options.promptMessage !== undefined ? { promptMessage: options.promptMessage } : null),
    ...(options.disableDeviceFallback !== undefined
      ? { disableDeviceFallback: options.disableDeviceFallback }
      : null),
  });
  return d.biometrics.queue.shift() ?? { success: true };
}
