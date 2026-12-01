/**
 * T039 [US1] Biometric offer: `@/app/(onboarding)/biometric-offer`.
 * US1-3 (offer on first sign-in, accept), FR-003, FR-031 (row "Biometric offer": focus the explanation
 * heading; no Back; "Not now" continues). Turning it on needs one successful prompt (plan "Biometric lock").
 * Next step of the onboarding flow is the notifications pre-prompt.
 */
import { describe, expect, it } from "@jest/globals";
import BiometricOffer from "@/app/(onboarding)/biometric-offer";
import { biometricKey, itIsAccessible, newApi, press } from "../_support";
import { aliceMe } from "../fixtures";
import { createFakeDevice, renderApp } from "../render";

const open = (device = createFakeDevice(), extra = {}) =>
  renderApp(<BiometricOffer />, { api: newApi({ me: aliceMe }), device, ...extra });

describe("[FR-031] Biometric offer: focus and Back", () => {
  it("focuses the explanation heading", async () => {
    const r = await open();
    expect(r.focus.testID()).toBe("biometric-offer-heading");
  });

  it("has no Back", async () => {
    const r = await open();
    await r.nav.requestBack();
    expect(r.nav.left).toBe(false);
  });
});

describe("[US1-3] accepting", () => {
  it("asks for one biometric check, stores the on-flag, and continues to notifications", async () => {
    const device = createFakeDevice();
    const r = await open(device);
    await press(r, "biometric-offer-enable");
    expect(device.biometrics.prompts.length).toBe(1);
    expect(device.secureStore.get(biometricKey())).toBe("true");
    expect(r.router.lastHref()).toMatch(/notifications/);
  });

  it("a failed or cancelled check does not turn unlock on", async () => {
    const device = createFakeDevice();
    device.biometrics.queue.push({ success: false, error: "user_cancel" });
    const r = await open(device);
    await press(r, "biometric-offer-enable");
    expect(device.secureStore.get(biometricKey())).not.toBe("true");
    expect(r.router.lastHref()).toBeNull();
  });

  it("no enrolled biometrics: says so, does not turn it on, 'Not now' still works", async () => {
    const device = createFakeDevice();
    device.biometrics.enrolled = false;
    device.biometrics.queue.push({ success: false, error: "not_enrolled" });
    const r = await open(device);
    await press(r, "biometric-offer-enable");
    expect(r.queryByTestId("biometric-offer-error")).not.toBeNull();
    expect(device.secureStore.get(biometricKey())).not.toBe("true");
    await press(r, "biometric-offer-skip");
    expect(r.router.lastHref()).toMatch(/notifications/);
  });
});

describe("[US1-3] declining", () => {
  it("'Not now' asks for nothing, leaves unlock off and continues", async () => {
    const device = createFakeDevice();
    const r = await open(device);
    await press(r, "biometric-offer-skip");
    expect(device.biometrics.prompts.length).toBe(0);
    expect(device.secureStore.get(biometricKey())).not.toBe("true");
    expect(r.router.lastHref()).toMatch(/notifications/);
  });
});

itIsAccessible("[FR-030]", "biometric offer", (v) => open(createFakeDevice(), v));
