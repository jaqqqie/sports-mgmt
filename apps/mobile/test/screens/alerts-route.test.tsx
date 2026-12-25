/**
 * 057: the create-account alerts switch decides whether first sign-in opens the notifications question.
 * Driven through the screens and routing only. Off: no question, no consent row, no registration, no OS prompt.
 */
import { beforeEach, describe, expect, it } from "@jest/globals";
import CreateAccount from "@/app/(auth)/create-account";
import BiometricOffer from "@/app/(onboarding)/biometric-offer";
import Profile from "@/app/(onboarding)/profile";
import { savePendingInvite } from "@/auth/pendingInvite";
import { signOut } from "@/auth/session";
import { firstPushPromptRoute, nextOnboardingRoute } from "@/onboarding/next";
import { endStartIntent } from "@/onboarding/startIntent";
import { Text } from "@/ui";
import { fill, newApi, onboardedKey, press } from "../_support";
import { createFakeAuth } from "../fake-api/auth";
import { harness } from "../fake-api/harness";
import { aliceMe, newUserMe, PHONE_TYPED } from "../fixtures";
import { createFakeDevice, renderApp } from "../render";

/** The address the fake sign-in is signed in with. */
const EMAIL = "alice.rivera@example.test";

async function createAccountWithSwitchOff() {
  const r = await renderApp(<CreateAccount />, { api: newApi({}, { signedIn: false }) });
  const typed = {
    "create-account-first-name": "Sarah",
    "create-account-last-name": "Carter",
    "create-account-email": EMAIL,
    "create-account-phone": PHONE_TYPED,
  };
  for (const [id, value] of Object.entries(typed)) await fill(r, id, value);
  await press(r, "create-account-terms");
  await press(r, "create-account-submit");
}

function expectNothingAsked(r: Awaited<ReturnType<typeof renderApp>>) {
  expect(r.api.callsTo("POST", "/v1/consent")).toEqual([]);
  expect(r.api.callsTo("PUT", /push-registrations/)).toEqual([]);
  expect(r.device.push.permissionRequests).toBe(0);
}

beforeEach(async () => {
  harness.auth = createFakeAuth();
  harness.device = createFakeDevice();
  await signOut("local");
});

describe("[057] switch left off", () => {
  it("T2 first sign-in skips the notifications question and is done", async () => {
    await createAccountWithSwitchOff();
    const device = createFakeDevice();
    device.biometrics.enrolled = false;
    const r = await renderApp(<Text variant="body">x</Text>, {
      api: newApi({ me: aliceMe }),
      device,
    });
    expect(await nextOnboardingRoute()).toBe("/(tabs)/home");
    expect(device.secureStore.get(onboardedKey())).toBe("true");
    expectNothingAsked(r);
  });

  it("T2 the choice survives saving the profile", async () => {
    await createAccountWithSwitchOff();
    const device = createFakeDevice();
    device.biometrics.enrolled = false;
    const r = await renderApp(<Profile />, { api: newApi({ me: newUserMe }), device });
    await press(r, "profile-age-adult");
    await press(r, "profile-submit");
    // A new person's "what brings you here" comes first; once it is over, routing runs again.
    await endStartIntent();
    expect(await nextOnboardingRoute()).toBe("/(tabs)/home");
    expectNothingAsked(r);
  });

  it.each(["biometric-offer-skip", "biometric-offer-enable"])(
    "T5 the Face ID offer goes past the question (%s)",
    async (button) => {
      await createAccountWithSwitchOff();
      const device = createFakeDevice();
      const r = await renderApp(<BiometricOffer />, { api: newApi({ me: aliceMe }), device });
      await press(r, button);
      expect(r.router.lastHref()).toMatch(/home/);
      expect(device.secureStore.get(onboardedKey())).toBe("true");
      expectNothingAsked(r);
    },
  );

  it("review: asking for the route twice still goes past the question", async () => {
    await createAccountWithSwitchOff();
    const device = createFakeDevice();
    device.biometrics.enrolled = false;
    const r = await renderApp(<Text variant="body">x</Text>, {
      api: newApi({ me: aliceMe }),
      device,
    });
    expect(await firstPushPromptRoute()).toBe("/(tabs)/home");
    expect(await firstPushPromptRoute()).toBe("/(tabs)/home");
    expectNothingAsked(r);
  });

  it("review: a registration link waiting at profile setup opens with its tab's root under it", async () => {
    await createAccountWithSwitchOff();
    const device = createFakeDevice();
    device.biometrics.enrolled = false;
    const r = await renderApp(<Profile />, { api: newApi({ me: newUserMe }), device });
    await savePendingInvite("ABC123", Date.now(), "registration");
    await press(r, "profile-age-adult");
    await press(r, "profile-submit");
    const call = r.router.calls.at(-1);
    expect(JSON.stringify(call?.href)).toMatch(/sign-up/);
    expect(call?.withAnchor).toBe(true);
  });
});
