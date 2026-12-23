/** The fake phone: everything native the screens touch (`FakeDevice` in ../_helpers.d.ts). */
import { randomUUID } from "expo-crypto";
import type { FakeDevice } from "../_helpers";
import { createFakeDisk, type FakeDisk } from "./disk";

type AppStateValue = "active" | "inactive" | "background";

export interface FakeDeviceImpl extends FakeDevice {
  /** Removal for the SecureStore mock (`deleteItemAsync`). */
  deleteSecure(key: string): void;
  /** The first-launch marker file in the app sandbox (gone after an uninstall); present on a phone that has launched before. */
  installMarker: { present: boolean };
  /** 048: the other files in the app sandbox. */
  readonly disk: FakeDisk;
  /** 048: the phone has a screen lock (`getEnrolledLevelAsync` is NONE without one). */
  screenLock: boolean;
  /** 048: the `keychainAccessible` each secure-store key was last written with. */
  readonly secureAccess: Map<string, number | undefined>;
  /** AppState 'change' listeners registered through the spied `AppState.addEventListener`. */
  readonly appStateListeners: Set<(state: AppStateValue) => void>;
  /** Milliseconds `advance()` has moved the clock. */
  readonly clockOffset: number;
  setPermission(next: "undetermined" | "granted" | "denied"): void;
  recordPermissionRequest(): void;
  recordShare(message: string): void;
  recordPrompt(prompt: { promptMessage?: string; disableDeviceFallback?: boolean }): void;
}

export function createFakeDevice(): FakeDevice {
  const store = new Map<string, string>();
  const installationId = randomUUID();
  // A phone that has launched the app before: the first-launch keychain clear must not wipe test state.
  store.set("installationId", installationId);
  const listeners = new Set<(state: AppStateValue) => void>();
  const shares: Array<{ message: string }> = [];
  const prompts: Array<{ promptMessage?: string; disableDeviceFallback?: boolean }> = [];
  let permissionRequests = 0;
  let offset = 0;

  const device: FakeDeviceImpl = {
    secureStore: {
      get: (key) => store.get(key) ?? null,
      set: (key, value) => {
        store.set(key, value);
      },
      keys: () => [...store.keys()],
    },
    biometrics: {
      hasHardware: true,
      enrolled: true,
      queue: [],
      get prompts() {
        return prompts;
      },
    },
    push: {
      permission: "undetermined",
      onRequest: "granted",
      get permissionRequests() {
        return permissionRequests;
      },
      token: "ExponentPushToken[fake-token-for-tests]",
    },
    share: {
      get calls() {
        return shares;
      },
    },
    clipboard: { text: null },
    appState: {
      current: "active",
      emit(next) {
        device.appState.current = next;
        for (const listener of [...listeners]) listener(next);
      },
    },
    clock: {
      now: () => Date.now(),
      advance(ms) {
        offset += ms;
      },
    },
    installationId,
    installMarker: { present: true },
    disk: createFakeDisk(),
    screenLock: true,
    secureAccess: new Map(),
    deleteSecure: (key) => {
      store.delete(key);
    },
    appStateListeners: listeners,
    get clockOffset() {
      return offset;
    },
    setPermission(next) {
      device.push.permission = next;
    },
    recordPermissionRequest() {
      permissionRequests += 1;
    },
    recordShare(message) {
      shares.push({ message });
    },
    recordPrompt(prompt) {
      prompts.push(prompt);
    },
  };
  return device;
}

export const asImpl = (device: FakeDevice): FakeDeviceImpl => device as FakeDeviceImpl;
