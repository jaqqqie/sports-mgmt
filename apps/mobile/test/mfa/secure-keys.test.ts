/** [R10] [FR-020] The 002 SecureStore keys: all cleared on a reinstall (first-launch wipe); the e2e passkey keys are SECURE_KEYS. */
import { beforeEach, describe, expect, it } from "@jest/globals";
import {
  ADULT_KEYS,
  ensureFreshInstall,
  resetFreshInstallCheck,
  SECURE_KEYS,
  setAdultSecure,
  setSecure,
} from "@/auth/secure-storage";
import { asImpl, createFakeDevice } from "../fake-api/device";
import { harness } from "../fake-api/harness";

let device = asImpl(createFakeDevice());
beforeEach(() => {
  device = asImpl(createFakeDevice());
  harness.device = device;
  resetFreshInstallCheck();
});

describe("002 keys", () => {
  it("names the e2e passkey keys, the admin consent mirror and the per-adult admin flags", () => {
    expect(SECURE_KEYS.e2eSoftPasskey).toBe("e2eSoftPasskey");
    expect(SECURE_KEYS.e2ePasskeyMode).toBe("e2ePasskeyMode");
    expect(SECURE_KEYS.pushAdminConsentAdult).toBe("pushAdminConsentAdult");
    expect(ADULT_KEYS.adminPushPromptAnswered).toBe("adminPushPromptAnswered");
  });

  it("a reinstall (no marker file) clears every one of them, like the e2e 'new phone'", async () => {
    device.installMarker.present = false;
    await setSecure(SECURE_KEYS.e2eSoftPasskey, "{}");
    await setSecure(SECURE_KEYS.e2ePasskeyMode, "unsupported");
    await setSecure(SECURE_KEYS.pushAdminConsentAdult, "adult-1");
    await setAdultSecure(ADULT_KEYS.adminPushPromptAnswered, "adult-1", "true");
    await ensureFreshInstall();
    expect(device.secureStore.keys()).toEqual([SECURE_KEYS.installationId]);
  });
});
