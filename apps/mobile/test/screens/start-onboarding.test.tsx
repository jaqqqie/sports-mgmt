/**
 * 051 A1: the one question after a new profile, kept per adult until used, and every way through or around it: a new person, a
 * link waiting or arriving later, a profile that already existed, closing the app halfway, and the Account row.
 */
import { describe, expect, it } from "@jest/globals";
import { act, waitFor } from "@testing-library/react-native";
import Intent from "@/app/(onboarding)/intent";
import Profile from "@/app/(onboarding)/profile";
import Account from "@/app/(tabs)/home/account/index";
import { savePendingInvite } from "@/auth/pendingInvite";
import { nextOnboardingRoute } from "@/onboarding/next";
import { fillAll, itIsAccessibleLargest, newApi, onboardedKey, press } from "../_support";
import { newUserMe, PHONE_TYPED } from "../fixtures";
import { createFakeDevice, renderApp } from "../render";

const ADULT = "00000000-0000-4000-8000-0000000000a1";
const KEY = `startIntent.${ADULT}`;
const TOKEN = "t".repeat(43);

const createProfile = async (device = createFakeDevice(), api = newApi({ me: newUserMe })) => {
  const r = await renderApp(<Profile />, { api, device });
  await fillAll(r, {
    "profile-first-name": "Alice",
    "profile-last-name": "Rivera",
    "profile-phone": PHONE_TYPED,
  });
  await press(r, "profile-age-adult");
  await press(r, "profile-submit");
  return r;
};
const link = async () => {
  await act(async () => {
    await savePendingInvite(TOKEN, Date.now(), "admin");
  });
};

describe("[A1] the question", () => {
  it("is asked right after a new profile and kept until answered, also after closing the app", async () => {
    const device = createFakeDevice();
    const r = await createProfile(device);
    expect(r.router.lastHref()).toBe("/(onboarding)/intent");
    expect(device.secureStore.get(KEY)).toBe("ask");
    expect(await nextOnboardingRoute()).toBe("/(onboarding)/intent");
  });

  it("is not asked when an invite link is waiting", async () => {
    const device = createFakeDevice();
    device.secureStore.set(
      "pendingInvite",
      JSON.stringify({ kind: "admin", token: TOKEN, savedAt: Date.now() }),
    );
    const r = await createProfile(device);
    expect(r.router.lastHref()).not.toBe("/(onboarding)/intent");
    expect(device.secureStore.get(KEY)).toBeNull();
  });

  it("is not asked of anyone who already had a profile", async () => {
    const device = createFakeDevice();
    const api = newApi({ me: newUserMe });
    api.fail("POST", "/v1/me/profile", { status: 409, code: "profile_exists" });
    const r = await createProfile(device, api);
    expect(r.router.lastHref()).not.toBe("/(onboarding)/intent");
    expect(device.secureStore.get(KEY)).toBeNull();
  });

  it("is still asked when the first answer was lost and the next try finds the profile", async () => {
    const device = createFakeDevice();
    const api = newApi({ me: newUserMe });
    api.fail("POST", "/v1/me/profile", "network");
    const r = await createProfile(device, api);
    expect(r.router.calls).toHaveLength(0);
    api.fail("POST", "/v1/me/profile", { status: 409, code: "profile_exists" });
    await press(r, "profile-submit");
    expect(r.router.lastHref()).toBe("/(onboarding)/intent");
  });

  it("'parent' ends it for good and goes on to the first-sign-in prompts", async () => {
    const device = createFakeDevice();
    device.secureStore.set(KEY, "ask");
    const r = await renderApp(<Intent />, { device });
    await press(r, "start-intent-parent");
    expect(device.secureStore.get(KEY)).toBeNull();
    expect(r.router.lastHref()).toBe("/(onboarding)/biometric-offer");
    device.secureStore.set(onboardedKey(), "true");
    expect(await nextOnboardingRoute()).toBe("/(tabs)/home");
  });

  it("'I run one' goes on to the prompts, then to starting one, and resumes there", async () => {
    const device = createFakeDevice();
    device.secureStore.set(KEY, "ask");
    const r = await renderApp(<Intent />, { device });
    await press(r, "start-intent-run");
    expect(device.secureStore.get(KEY)).toBe("create");
    expect(r.router.lastHref()).toBe("/(onboarding)/biometric-offer");
    device.secureStore.set(onboardedKey(), "true");
    expect(await nextOnboardingRoute()).toBe("/(onboarding)/start");
  });

  it.each(["ask", "create"])("a link that arrives later wins and ends it (%s)", async (intent) => {
    const device = createFakeDevice();
    device.secureStore.set(KEY, intent);
    device.secureStore.set(onboardedKey(), "true");
    await renderApp(<Intent />, { device });
    await link();
    expect(await nextOnboardingRoute()).toEqual({
      pathname: "/admin-invite/accept",
      params: { t: TOKEN },
    });
    expect(device.secureStore.get(KEY)).toBeNull();
  });
});

describe("[A1] Account", () => {
  it("always has the row, which opens the start screen", async () => {
    const r = await renderApp(<Account />);
    await press(r, "account-start");
    await waitFor(() => expect(r.router.lastHref()).toBe("/(tabs)/home/account/start"));
  });
});

itIsAccessibleLargest("[A1]", "the one question", (v) => renderApp(<Intent />, v));
