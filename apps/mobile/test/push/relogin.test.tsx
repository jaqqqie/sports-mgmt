/**
 * T079 [US1] Push after a re-sign-in on an onboarded phone (FR-024, FR-034): when the OS permission is
 * granted and this adult's latest consent here is yes, the phone registers again silently; otherwise the
 * pre-prompt is shown again (also for a different adult). Cold starts of a live session do not ask again.
 */
import { describe, expect, it } from "@jest/globals";
import { nextOnboardingRoute } from "@/onboarding/next";
import {
  disablePush,
  enablePush,
  recordAdminNoticesConsent,
  recordPushDeclined,
} from "@/push/registration";
import { Text } from "@/ui";
import type { FakeDevice } from "../_helpers";
import { newApi, onboardedKey } from "../_support";
import { aliceMe } from "../fixtures";
import { createFakeDevice, renderApp } from "../render";

async function setup(over: { permission?: "granted" | "denied" | "undetermined" } = {}) {
  const device = createFakeDevice();
  device.secureStore.set(onboardedKey(), "true");
  device.push.permission = over.permission ?? "granted";
  const api = newApi({ me: aliceMe });
  const r = await renderApp(<Text variant="body">x</Text>, { api, device });
  return { api, device, r };
}

const signedOutBefore = (d: FakeDevice) => d.secureStore.set("pushPromptDue", "true");

describe("[FR-024] [FR-034] sign-in on an onboarded phone", () => {
  it("granted permission and a recorded yes: registers silently (no consent field) and goes on to Kids", async () => {
    const { api, device } = await setup();
    expect((await enablePush()).ok).toBe(true); // the yes, given earlier
    signedOutBefore(device); // ...then a local sign-out (registration removed, consent unchanged)
    device.secureStore.set("pushEnabled", "false");
    const before = api.callsTo("PUT", /push-registrations/).length;
    expect(await nextOnboardingRoute()).toBe("/(tabs)/kids");
    const puts = api.callsTo("PUT", `/v1/push-registrations/${device.installationId}`);
    expect(puts.length - before).toBe(1);
    expect(puts.at(-1)?.body).toEqual({ expoPushToken: device.push.token, platform: "ios" });
    expect(device.secureStore.get("pushEnabled")).toBe("true");
    expect(device.secureStore.get("pushPromptDue")).toBeNull();
    expect(device.push.permissionRequests).toBe(0);
  });

  it("a recorded yes but the OS permission was revoked: shows the pre-prompt", async () => {
    const { device } = await setup();
    await enablePush();
    device.push.permission = "denied";
    signedOutBefore(device);
    expect(await nextOnboardingRoute()).toBe("/(onboarding)/notifications");
  });

  it("no yes recorded (declined before): shows the pre-prompt again", async () => {
    const { device } = await setup();
    await recordPushDeclined();
    signedOutBefore(device);
    expect(await nextOnboardingRoute()).toBe("/(onboarding)/notifications");
  });

  it("the yes was turned off in Account: shows the pre-prompt again", async () => {
    const { device } = await setup();
    await enablePush();
    await disablePush();
    signedOutBefore(device);
    expect(await nextOnboardingRoute()).toBe("/(onboarding)/notifications");
  });

  it("a different adult on the same phone gets the pre-prompt", async () => {
    const { device } = await setup();
    await enablePush();
    device.secureStore.set("pushConsentAdult", "00000000-0000-4000-8000-0000000000bb");
    signedOutBefore(device);
    expect(await nextOnboardingRoute()).toBe("/(onboarding)/notifications");
  });

  it("a cold start of a live session (no sign-out in between) does not ask again", async () => {
    const { api, device } = await setup();
    await recordPushDeclined();
    const before = api.calls.length;
    expect(await nextOnboardingRoute()).toBe("/(tabs)/kids");
    expect(api.calls.length).toBe(before);
    expect(device.secureStore.get("pushPromptDue")).toBeNull();
  });
});

describe("[FR-020] [FR-034] guardian off while admin notices are on (T063)", () => {
  const ADMIN = "pushAdminConsentAdult";

  it("records only the guardian no and keeps the registration", async () => {
    const { api, device } = await setup();
    await enablePush();
    await recordAdminNoticesConsent(true);
    const adult = device.secureStore.get("pushConsentAdult");
    device.secureStore.set(ADMIN, adult as string);
    await disablePush();
    expect(api.callsTo("DELETE", /push-registrations/).length).toBe(0);
    expect(api.callsTo("POST", "/v1/consent").at(-1)?.body).toMatchObject({
      purpose: "guardian_notices",
      granted: false,
    });
    expect(device.secureStore.get("pushEnabled")).toBe("true");
    expect(device.secureStore.get("pushConsentAdult")).toBeNull();
    expect(device.secureStore.get(ADMIN)).toBe(adult);
  });

  it("admin off while guardian on keeps the registration", async () => {
    const { api } = await setup();
    await enablePush();
    await recordAdminNoticesConsent(true);
    await recordAdminNoticesConsent(false);
    expect(api.callsTo("DELETE", /push-registrations/).length).toBe(0);
  });

  it("admin off while guardian is already off drops the registration (optOut=false)", async () => {
    const { api, device } = await setup();
    await enablePush();
    await recordAdminNoticesConsent(true);
    await disablePush();
    await recordAdminNoticesConsent(false);
    expect(
      api.callsTo("DELETE", `/v1/push-registrations/${device.installationId}?optOut=false`).length,
    ).toBe(1);
    expect(device.secureStore.get("pushEnabled")).toBe("false");
  });
});
