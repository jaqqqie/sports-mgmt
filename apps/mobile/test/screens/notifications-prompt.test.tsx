/**
 * T039 [US1] Notifications pre-prompt: `@/app/(onboarding)/notifications`.
 * FR-034 (explanation before the OS permission; a yes is stored as a consent record with the wording
 * version), FR-024, contracts/api.md `PUT /v1/push-registrations/{installationId}`, FR-031 (row
 * "notifications pre-prompt": focus heading, no Back, "Skip"/"Not now" continues).
 * Controls: `notifications-allow`, `notifications-skip`. After this screen the user lands on Kids.
 */
import { describe, expect, it } from "@jest/globals";
import Notifications from "@/app/(onboarding)/notifications";
import { itIsAccessible, newApi, press } from "../_support";
import { aliceMe } from "../fixtures";
import { createFakeDevice, renderApp } from "../render";

const open = (device = createFakeDevice(), extra = {}) =>
  renderApp(<Notifications />, { api: newApi({ me: aliceMe }), device, ...extra });

describe("[FR-031] pre-prompt: focus and Back", () => {
  it("focuses the explanation heading and has no Back", async () => {
    const r = await open();
    expect(r.focus.testID()).toBe("notifications-heading");
    await r.nav.requestBack();
    expect(r.nav.left).toBe(false);
  });
});

describe("[FR-034] explanation comes before the permission", () => {
  it("says what will be sent and that it carries no names; the OS has not been asked yet", async () => {
    const device = createFakeDevice();
    const r = await open(device);
    expect(JSON.stringify(r.byTestId("notifications-explanation").children)).toMatch(/name/i);
    expect(device.push.permissionRequests).toBe(0);
  });

  it("'Allow' asks the OS once, then records the yes with the wording version and this install", async () => {
    const device = createFakeDevice();
    const api = newApi({ me: aliceMe });
    const r = await renderApp(<Notifications />, { api, device });
    await press(r, "notifications-allow");
    expect(device.push.permissionRequests).toBe(1);
    const puts = api.callsTo("PUT", `/v1/push-registrations/${device.installationId}`);
    expect(puts.length).toBe(1);
    expect(puts[0]?.body).toEqual({
      expoPushToken: device.push.token,
      platform: "ios",
      consentWordingVersion: "push.guardian_notices.v1",
    });
    expect(r.router.lastHref()).toMatch(/kids|^\/$/);
  });

  it("if the OS says no after 'Allow', no token is sent; the no is recorded as consent granted=false (T082)", async () => {
    const device = createFakeDevice();
    device.push.onRequest = "denied";
    const api = newApi({ me: aliceMe });
    const r = await renderApp(<Notifications />, { api, device });
    await press(r, "notifications-allow");
    expect(device.push.permissionRequests).toBe(1);
    expect(api.callsTo("PUT", /push-registrations/)).toEqual([]);
    const consent = api.callsTo("POST", "/v1/consent");
    expect(consent.length).toBe(1);
    expect(consent[0]?.body).toEqual({
      installationId: device.installationId,
      channel: "push",
      purpose: "guardian_notices",
      granted: false,
      consentWordingVersion: "push.guardian_notices.v1",
    });
    expect(r.router.lastHref()).toMatch(/kids|^\/$/);
  });

  it("'Not now' never asks the OS, sends nothing and continues", async () => {
    const device = createFakeDevice();
    const api = newApi({ me: aliceMe });
    const r = await renderApp(<Notifications />, { api, device });
    await press(r, "notifications-skip");
    expect(device.push.permissionRequests).toBe(0);
    expect(api.callsTo("PUT", /push-registrations/)).toEqual([]);
    expect(r.router.lastHref()).toMatch(/kids|^\/$/);
  });
});

itIsAccessible("[FR-030]", "notifications pre-prompt", (v) => open(createFakeDevice(), v));
