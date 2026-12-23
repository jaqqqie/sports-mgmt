import type { FakeDeviceImpl } from "../device";
import { harness } from "../harness";

const device = (): FakeDeviceImpl => harness.device as FakeDeviceImpl;

export const WHEN_UNLOCKED = 5;
export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 6;
export const AFTER_FIRST_UNLOCK = 0;
export const AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY = 1;
export const ALWAYS = 2;
export const WHEN_PASSCODE_SET_THIS_DEVICE_ONLY = 3;
export const ALWAYS_THIS_DEVICE_ONLY = 4;

export async function getItemAsync(key: string): Promise<string | null> {
  return device().secureStore.get(key);
}
export async function setItemAsync(
  key: string,
  value: string,
  options: { keychainAccessible?: number } = {},
): Promise<void> {
  device().secureAccess.set(key, options.keychainAccessible);
  device().secureStore.set(key, value);
}
export async function deleteItemAsync(key: string): Promise<void> {
  device().deleteSecure(key);
}
export async function isAvailableAsync(): Promise<boolean> {
  return true;
}
