/**
 * FR-003 on a shared phone: the first-sign-in prompts and the unlock setting belong to each adult, not
 * to the phone. A second adult is offered biometrics themselves, and is not locked by the first adult's setting.
 */
import { describe, expect, it } from "@jest/globals";
import { LockGate } from "@/lock/LockGate";
import { nextOnboardingRoute } from "@/onboarding/next";
import { Text } from "@/ui";
import { biometricKey, newApi, onboardedKey } from "../_support";
import { aliceMe } from "../fixtures";
import { createFakeDevice, renderApp } from "../render";

const BOB = "00000000-0000-4000-8000-0000000000b2";

describe("[FR-003] per-adult first-sign-in prompts", () => {
  it("a second adult on an onboarded phone is offered biometrics, then notifications", async () => {
    const device = createFakeDevice();
    device.secureStore.set(onboardedKey(), "true"); // Alice finished her prompts
    device.secureStore.set(biometricKey(), "true");
    const api = newApi({ me: aliceMe });
    await renderApp(<Text variant="body">x</Text>, { api, device });
    api.auth.adultId = BOB;
    expect(await nextOnboardingRoute()).toBe("/(onboarding)/biometric-offer");
  });

  it("the first adult, already onboarded, is not asked again", async () => {
    const device = createFakeDevice();
    device.secureStore.set(onboardedKey(), "true");
    const api = newApi({ me: aliceMe });
    await renderApp(<Text variant="body">x</Text>, { api, device });
    expect(await nextOnboardingRoute()).toBe("/(tabs)/kids");
  });
});

describe("[FR-003] per-adult unlock setting", () => {
  const mount = async (adultId: string) => {
    const device = createFakeDevice();
    device.secureStore.set(biometricKey(), "true"); // Alice turned unlock on
    const api = newApi({ me: aliceMe });
    api.auth.adultId = adultId;
    return renderApp(
      <LockGate>
        <Text variant="body">Sam Rivera</Text>
      </LockGate>,
      { api, device },
    );
  };

  it("locks the adult who turned it on", async () => {
    const alice = await mount("00000000-0000-4000-8000-0000000000a1");
    expect(alice.device.biometrics.prompts.length).toBeGreaterThan(0);
  });

  it("does not lock a different adult on the same phone", async () => {
    const bob = await mount(BOB);
    expect(bob.queryByTestId("lock-screen")).toBeNull();
    expect(bob.device.biometrics.prompts.length).toBe(0);
  });
});
