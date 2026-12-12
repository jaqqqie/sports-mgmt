/**
 * T061 [US3] Account tab: `@/app/(tabs)/home/account/index`. FR-003 (biometric toggle), FR-005 (sign out here /
 * everywhere), FR-034 ("Notifications on this phone" off records an opt-out), FR-012 entry point.
 * Local state (secure store keys): `biometricEnabled` and `pushEnabled` ("true"|"false"; the API has no
 * GET for a phone's registration, so the app remembers it). Ids: account-name, account-edit-profile,
 * account-biometric, account-notifications (switches), account-sign-out, account-sign-out-everywhere.
 */
import { describe, expect, it } from "@jest/globals";
import Account from "@/app/(tabs)/home/account/index";
import { allText, biometricKey, itIsAccessible, newApi, press } from "../_support";
import { aliceMe } from "../fixtures";
import { createFakeDevice, renderApp } from "../render";

const checked = (n: { props: Record<string, unknown> }) =>
  (n.props.accessibilityState as { checked?: unknown } | undefined)?.checked ??
  n.props["aria-checked"] ??
  n.props.value;

const open = (device = createFakeDevice(), api = newApi({ me: aliceMe }), extra = {}) =>
  renderApp(<Account />, { api, device, ...extra });

describe("account basics", () => {
  it("shows the signed-in adult's name and own sign-in email, and opens Edit my profile", async () => {
    const r = await open();
    expect(allText(r)).toContain("Alice Rivera");
    expect(allText(r)).toContain("alice.rivera@example.test");
    await press(r, "account-edit-profile");
    expect(r.router.lastHref()).toMatch(/\/account\/edit$/);
  });
});

describe("[FR-003] biometric unlock switch", () => {
  it("reflects the stored flag; turning it off stores false without a prompt", async () => {
    const device = createFakeDevice();
    device.secureStore.set(biometricKey(), "true");
    const r = await open(device);
    expect(checked(r.byTestId("account-biometric"))).toBe(true);
    await press(r, "account-biometric");
    expect(device.secureStore.get(biometricKey())).toBe("false");
    expect(device.biometrics.prompts.length).toBe(0);
  });

  it("turning it on needs one successful biometric check", async () => {
    const device = createFakeDevice();
    const r = await open(device);
    await press(r, "account-biometric");
    expect(device.biometrics.prompts.length).toBe(1);
    expect(device.secureStore.get(biometricKey())).toBe("true");
  });

  it("a failed check leaves it off", async () => {
    const device = createFakeDevice();
    device.biometrics.queue.push({ success: false, error: "authentication_failed" });
    const r = await open(device);
    await press(r, "account-biometric");
    expect(device.secureStore.get(biometricKey())).not.toBe("true");
  });
});

describe("[FR-034] notifications on this phone", () => {
  it("turning it off records an opt-out for this phone (DELETE ...?optOut=true) and shows off", async () => {
    const device = createFakeDevice();
    device.secureStore.set("pushEnabled", "true");
    device.push.permission = "granted";
    const a = newApi({ me: aliceMe });
    const r = await open(device, a);
    expect(checked(r.byTestId("account-notifications"))).toBe(true);
    await press(r, "account-notifications");
    expect(
      a.callsTo("DELETE", `/v1/push-registrations/${device.installationId}?optOut=true`).length,
    ).toBe(1);
    expect(checked(r.byTestId("account-notifications"))).toBe(false);
    expect(device.secureStore.get("pushEnabled")).toBe("false");
  });

  it("if recording the opt-out fails the switch does not claim it is off", async () => {
    const device = createFakeDevice();
    device.secureStore.set("pushEnabled", "true");
    const a = newApi({ me: aliceMe });
    a.fail("DELETE", /push-registrations/, { status: 500, code: "internal" });
    const r = await open(device, a);
    await press(r, "account-notifications");
    expect(checked(r.byTestId("account-notifications"))).toBe(true);
  });
});

describe("[FR-005] signing out", () => {
  it("Sign out unregisters this phone's push without an opt-out, signs out locally, clears the cache, opens sign-in", async () => {
    const device = createFakeDevice();
    const a = newApi({ me: aliceMe });
    const r = await open(device, a);
    r.queryClient.setQueryData(["children"], [{ id: "x" }]);
    await press(r, "account-sign-out");
    expect(
      a.callsTo("DELETE", `/v1/push-registrations/${device.installationId}?optOut=false`).length,
    ).toBe(1);
    expect(a.auth.signOuts).toEqual(["local"]);
    expect(r.queryClient.getQueryCache().getAll().length).toBe(0);
    expect(r.router.lastHref()).toMatch(/sign-in/);
  });

  it("Sign out everywhere removes all push registrations, then signs out globally", async () => {
    const a = newApi({ me: aliceMe });
    const r = await open(createFakeDevice(), a);
    await press(r, "account-sign-out-everywhere");
    expect(a.callsTo("DELETE", "/v1/push-registrations").length).toBe(1);
    expect(a.auth.signOuts).toEqual(["global"]);
    expect(r.router.lastHref()).toMatch(/sign-in/);
  });

  it("signing out still works when the push call fails (a failed cleanup never traps the user)", async () => {
    const a = newApi({ me: aliceMe });
    a.fail("DELETE", /push-registrations/, "network", Infinity);
    const r = await open(createFakeDevice(), a);
    await press(r, "account-sign-out");
    expect(a.auth.signOuts).toEqual(["local"]);
    expect(r.router.lastHref()).toMatch(/sign-in/);
  });
});

itIsAccessible("[FR-030]", "account", (v) => open(createFakeDevice(), newApi({ me: aliceMe }), v));

describe("[FR-020] [FR-034] guardian switch with admin notices on (T063)", () => {
  it("off keeps the registration (no DELETE), records the guardian no, and shows off after a reload", async () => {
    const device = createFakeDevice();
    device.push.permission = "granted";
    const a = newApi({ me: aliceMe });
    const r = await open(device, a);
    await press(r, "account-notifications"); // on
    const adult = device.secureStore.get("pushConsentAdult") as string;
    device.secureStore.set("pushAdminConsentAdult", adult);
    await press(r, "account-notifications"); // off
    expect(a.callsTo("DELETE", /push-registrations/).length).toBe(0);
    expect(a.callsTo("POST", "/v1/consent").at(-1)?.body).toMatchObject({
      purpose: "guardian_notices",
      granted: false,
    });
    expect(checked(r.byTestId("account-notifications"))).toBe(false);
    const r2 = await open(device, a);
    expect(checked(r2.byTestId("account-notifications"))).toBe(false);
  });
});

describe("[FR-025] team notifications switch (T055)", () => {
  const staffMe = { ...aliceMe, teams: { count: 1, memberOrgCount: 1 } };

  it("is not shown while the caller is on staff in no org", async () => {
    const r = await open();
    expect(r.queryByTestId("account-staff-notifications-switch")).toBeNull();
  });

  it("is shown for staff, 'Team notifications on this phone', off until they turn it on", async () => {
    const device = createFakeDevice();
    device.push.permission = "granted";
    const a = newApi({ me: staffMe });
    const r = await open(device, a);
    expect(allText(r)).toContain("Team notifications on this phone");
    expect(checked(r.byTestId("account-staff-notifications-switch"))).toBe(false);
    await press(r, "account-staff-notifications-switch");
    expect(a.callsTo("POST", "/v1/consent").at(-1)?.body).toMatchObject({
      purpose: "staff_notices",
      granted: true,
    });
    expect(checked(r.byTestId("account-staff-notifications-switch"))).toBe(true);
  });
});
