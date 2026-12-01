/** T034: SecureStore adapter (chunking, device-only accessibility, first-launch keychain clear). */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import * as SecureStore from "expo-secure-store";
import { loadPendingInvite, savePendingInvite } from "@/auth/pendingInvite";
import {
  ADULT_KEYS,
  AUTH_STORAGE_KEY,
  authStorage,
  chunkValue,
  ensureFreshInstall,
  getInstallationId,
  getSecure,
  MAX_ITEM_BYTES,
  resetFreshInstallCheck,
  SECURE_KEYS,
  setAdultSecure,
  setSecure,
  utf8Length,
} from "@/auth/secure-storage";
import { asImpl, createFakeDevice } from "../fake-api/device";
import { harness } from "../fake-api/harness";

let device = asImpl(createFakeDevice());
beforeEach(() => {
  device = asImpl(createFakeDevice());
  harness.device = device;
  resetFreshInstallCheck();
});

const sessionLike = (bytes: number) => JSON.stringify({ access_token: "a".repeat(bytes) });

describe("[FR-005] SecureStore: values over 2,000 bytes are chunked", () => {
  it("keeps a small value in a single item", async () => {
    await setSecure("k", "hello");
    expect(device.secureStore.get("k")).toBe("hello");
    expect(device.secureStore.get("k.count")).toBeNull();
    expect(await getSecure("k")).toBe("hello");
  });

  it("splits a large value into key.0..n with key.count, none over 2,000 bytes, and reads it back whole", async () => {
    const value = sessionLike(7000);
    await setSecure("k", value);
    const count = Number(device.secureStore.get("k.count"));
    expect(count).toBeGreaterThan(1);
    expect(device.secureStore.get("k")).toBeNull();
    for (let i = 0; i < count; i++) {
      expect(utf8Length(device.secureStore.get(`k.${i}`) ?? "")).toBeLessThanOrEqual(
        MAX_ITEM_BYTES,
      );
    }
    expect(await getSecure("k")).toBe(value);
  });

  it("never splits a surrogate pair and respects UTF-8 bytes (names with accents and emoji)", async () => {
    const value = "é😀".repeat(900);
    const chunks = chunkValue(value);
    for (const c of chunks) {
      expect(utf8Length(c)).toBeLessThanOrEqual(MAX_ITEM_BYTES);
      expect(c.charCodeAt(c.length - 1) >= 0xd800 && c.charCodeAt(c.length - 1) <= 0xdbff).toBe(
        false,
      );
    }
    expect(chunks.join("")).toBe(value);
    await setSecure("k", value);
    expect(await getSecure("k")).toBe(value);
  });

  it("replacing a large value with a small one leaves no stale chunks", async () => {
    await setSecure("k", sessionLike(7000));
    await setSecure("k", "small");
    expect(device.secureStore.keys().filter((k) => k.startsWith("k."))).toEqual([]);
    expect(await getSecure("k")).toBe("small");
  });

  it("a torn write (a missing chunk) reads as absent and is cleaned up", async () => {
    await setSecure("k", sessionLike(7000));
    device.deleteSecure("k.1");
    expect(await getSecure("k")).toBeNull();
    expect(device.secureStore.keys().filter((k) => k.startsWith("k"))).toEqual([]);
  });

  it("the auth storage adapter removes every chunk", async () => {
    await authStorage.setItem(AUTH_STORAGE_KEY, sessionLike(7000));
    await authStorage.removeItem(AUTH_STORAGE_KEY);
    expect(device.secureStore.keys().filter((k) => k.startsWith(AUTH_STORAGE_KEY))).toEqual([]);
  });
});

describe("[FR-005] SecureStore: this device only, only while unlocked", () => {
  it("passes WHEN_UNLOCKED_THIS_DEVICE_ONLY on every write", async () => {
    const spy = jest.spyOn(SecureStore, "setItemAsync");
    await setSecure("k", "v");
    await setSecure("big", sessionLike(5000));
    expect(spy).toHaveBeenCalled();
    for (const call of spy.mock.calls) {
      expect(call[2]).toEqual({ keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
    }
    spy.mockRestore();
  });
});

describe("first launch after install clears leftover keychain items (research S14)", () => {
  const leftovers = async () => {
    device.installMarker.present = false; // a fresh install has no marker file; the Keychain still has the old id
    await setAdultSecure(ADULT_KEYS.biometricEnabled, "adult-1", "true"); // per-adult settings too
    await setAdultSecure(ADULT_KEYS.onboarded, "adult-2", "true");
    device.secureStore.set(SECURE_KEYS.pendingInvite, '{"token":"x","savedAt":1}');
    device.secureStore.set(SECURE_KEYS.pushEnabled, "true");
    device.secureStore.set(SECURE_KEYS.lastActiveAt, "1");
    await setSecure(AUTH_STORAGE_KEY, sessionLike(5000)); // a session from a previous install
  };

  it("deletes them all (even though the Keychain still holds the old installationId) and records a new one and the marker", async () => {
    await leftovers();
    expect(device.secureStore.get(SECURE_KEYS.installationId)).toBe(device.installationId);
    expect(await ensureFreshInstall()).toEqual({ firstLaunch: true });
    expect(device.secureStore.keys()).toEqual([SECURE_KEYS.installationId]);
    expect(device.secureStore.get(SECURE_KEYS.installationId)).not.toBe(device.installationId);
    expect(device.installMarker.present).toBe(true);
    expect(device.secureStore.get(SECURE_KEYS.installationId)).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("a second launch with the marker present does not wipe", async () => {
    await leftovers();
    await ensureFreshInstall();
    await setAdultSecure(ADULT_KEYS.biometricEnabled, "adult-1", "true");
    resetFreshInstallCheck();
    expect(await ensureFreshInstall()).toEqual({ firstLaunch: false });
    expect(device.secureStore.get("biometricEnabled.adult-1")).toBe("true");
  });

  it("does nothing on later launches", async () => {
    expect(await ensureFreshInstall()).toEqual({ firstLaunch: false });
    await setAdultSecure(ADULT_KEYS.biometricEnabled, "adult-1", "true");
    resetFreshInstallCheck();
    expect(await ensureFreshInstall()).toEqual({ firstLaunch: false });
    expect(device.secureStore.get("biometricEnabled.adult-1")).toBe("true");
  });

  it("the auth storage never hands out a session left by a previous install", async () => {
    await leftovers();
    expect(await authStorage.getItem(AUTH_STORAGE_KEY)).toBeNull();
  });

  it("getInstallationId is stable across calls", async () => {
    const id = await getInstallationId();
    expect(id).toBe(device.installationId);
    expect(await getInstallationId()).toBe(id);
  });
});

describe("an invite link that opens a freshly installed app (found by the e2e run, T035)", () => {
  it("is kept: saving the token waits for the first-launch keychain clear, which would otherwise delete it", async () => {
    device.installMarker.present = false; // a fresh install has no marker file; the Keychain still has the old id
    const token = "t".repeat(43);
    // The link handler and the first-launch check start together, the link first.
    await Promise.all([savePendingInvite(token), ensureFreshInstall()]);
    expect(await loadPendingInvite()).toBe(token);
  });
});
