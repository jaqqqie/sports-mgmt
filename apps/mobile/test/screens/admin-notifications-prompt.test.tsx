/** [FR-020] Admin notifications pre-prompt: asked once per adult, under its own purpose and wording version. */

import { describe, expect, it, jest } from "@jest/globals";
import { View } from "react-native";
import { ADULT_KEYS } from "@/auth/secure-storage";
import { AdminNotificationsPrompt } from "@/features/admin/AdminNotificationsPrompt";
import { getAdminNoticesConsent, recordAdminNoticesConsent } from "@/push/registration";
import { allText, itIsAccessible, newApi, press } from "../_support";
import { createFakeDevice, renderApp } from "../render";

const ADULT = "00000000-0000-4000-8000-0000000000a1";
const answered = `${ADULT_KEYS.adminPushPromptAnswered}.${ADULT}`;
const open = (device = createFakeDevice(), extra = {}) => {
  const onDone = jest.fn();
  return {
    onDone,
    device,
    render: () =>
      renderApp(<AdminNotificationsPrompt onDone={onDone} />, { api: newApi(), device, ...extra }),
  };
};

describe("[FR-020] pre-prompt", () => {
  it("focuses the heading; says what is sent and that it carries no names", async () => {
    const { render } = open();
    const r = await render();
    expect(r.focus.testID()).toBe("admin-push-heading");
    expect(allText(r)).toContain("Get admin updates on this phone?");
    expect(allText(r)).toMatch(/never include names/i);
  });

  it("'Allow' asks the OS, registers this phone, records the admin consent, and is not asked again", async () => {
    const { render, device, onDone } = open();
    const r = await render();
    await press(r, "admin-push-allow");
    expect(device.push.permissionRequests).toBe(1);
    expect(
      r.api.callsTo("PUT", `/v1/push-registrations/${device.installationId}`)[0]?.body,
    ).toEqual({
      expoPushToken: device.push.token,
      platform: "ios",
    });
    expect(r.api.callsTo("POST", "/v1/consent")[0]?.body).toEqual({
      installationId: device.installationId,
      channel: "push",
      purpose: "admin_notices",
      granted: true,
      consentWordingVersion: "push.admin_notices.v1",
    });
    expect(device.secureStore.get(answered)).toBe("true");
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("'Not now' never asks the OS and records the no", async () => {
    const { render, device, onDone } = open();
    const r = await render();
    await press(r, "admin-push-later");
    expect(device.push.permissionRequests).toBe(0);
    expect(r.api.callsTo("POST", "/v1/consent")[0]?.body).toMatchObject({
      purpose: "admin_notices",
      granted: false,
    });
    expect(r.api.callsTo("PUT", /push-registrations/)).toEqual([]);
    expect(device.secureStore.get(answered)).toBe("true");
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("an OS refusal after 'Allow' is recorded as the user's no", async () => {
    const device = createFakeDevice();
    device.push.onRequest = "denied";
    const { render, onDone } = open(device);
    const r = await render();
    await press(r, "admin-push-allow");
    expect(r.api.callsTo("PUT", /push-registrations/)).toEqual([]);
    expect(r.api.callsTo("POST", "/v1/consent")[0]?.body).toMatchObject({ granted: false });
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("a failed registration stays on the screen so the user can retry", async () => {
    const { render, onDone } = open();
    const r = await render();
    r.api.fail("POST", "/v1/consent", { status: 500, code: "internal" });
    await press(r, "admin-push-allow");
    expect(onDone).not.toHaveBeenCalled();
    expect(r.queryByTestId("banner")).not.toBeNull();
  });
});

describe("consent helpers used by the Account switch", () => {
  it("recordAdminNoticesConsent(true/false) and getAdminNoticesConsent() keep a per-adult mirror", async () => {
    const device = createFakeDevice();
    await renderApp(<View />, { api: newApi(), device });
    expect(await getAdminNoticesConsent()).toBe(false);
    expect(await recordAdminNoticesConsent(true)).toBe(true);
    expect(await getAdminNoticesConsent()).toBe(true);
    expect(await recordAdminNoticesConsent(false)).toBe(false);
    expect(await getAdminNoticesConsent()).toBe(false);
  });

  it("an OS refusal returns denied and leaves the mirror off", async () => {
    const device = createFakeDevice();
    device.push.onRequest = "denied";
    await renderApp(<View />, { api: newApi(), device });
    expect(await recordAdminNoticesConsent(true)).toBe(false);
    expect(await getAdminNoticesConsent()).toBe(false);
  });
});

itIsAccessible("[FR-026] [SC-007]", "admin notifications pre-prompt", (v) =>
  open()
    .render()
    .then(() => renderApp(<AdminNotificationsPrompt onDone={() => {}} />, { api: newApi(), ...v })),
);
