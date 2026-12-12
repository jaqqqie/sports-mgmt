/**
 * T041 [US2] Account: the admin-notices switch (FR-020, Principle VII). Shown only to an admin
 * (`me.admin.orgCount > 0`); id `account-admin-notifications-switch`. It reads this phone's state with
 * `getAdminNoticesConsent()` and records a change with `recordAdminNoticesConsent(granted)` (both in
 * `@/push/registration`, added by T040). The switch only changes after the call succeeded.
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import Account from "@/app/(tabs)/home/account/index";
import { itIsAccessible, newApi, press } from "../_support";
import { adminMe } from "../admin-fixtures";
import { aliceMe } from "../fixtures";
import { renderApp } from "../render";

const mockState = { on: false, record: jest.fn<(granted: boolean) => Promise<unknown>>() };
jest.mock("@/push/registration", () => ({
  ...(jest.requireActual("@/push/registration") as object),
  getAdminNoticesConsent: async () => mockState.on,
  recordAdminNoticesConsent: (granted: boolean) => mockState.record(granted),
}));

const checked = (n: { props: Record<string, unknown> }) =>
  (n.props.accessibilityState as { checked?: unknown } | undefined)?.checked ??
  n.props["aria-checked"] ??
  n.props.value;

beforeEach(() => {
  mockState.on = false;
  mockState.record.mockReset();
  mockState.record.mockImplementation(async (granted) => granted); // the real helper resolves "now on"
});

const open = (me = adminMe(), extra = {}) =>
  renderApp(<Account />, { api: newApi({ me }), ...extra });

describe("[FR-020] admin notices switch", () => {
  it("is not shown to an adult who is not an admin", async () => {
    const r = await open(aliceMe);
    expect(r.queryByTestId("account-admin-notifications-switch")).toBeNull();
  });

  it("is shown to an admin, reflecting this phone's current choice", async () => {
    mockState.on = true;
    const r = await open();
    expect(checked(r.byTestId("account-admin-notifications-switch"))).toBe(true);
  });

  it("turning it on records a yes and shows on", async () => {
    const r = await open();
    expect(checked(r.byTestId("account-admin-notifications-switch"))).toBe(false);
    await press(r, "account-admin-notifications-switch");
    expect(mockState.record).toHaveBeenCalledWith(true);
    expect(checked(r.byTestId("account-admin-notifications-switch"))).toBe(true);
  });

  it("turning it off records a no", async () => {
    mockState.on = true;
    const r = await open();
    await press(r, "account-admin-notifications-switch");
    expect(mockState.record).toHaveBeenCalledWith(false);
    expect(checked(r.byTestId("account-admin-notifications-switch"))).toBe(false);
  });

  it("if recording fails the switch does not claim the change, and a message says so", async () => {
    mockState.record.mockRejectedValue(new Error("boom"));
    const r = await open();
    await press(r, "account-admin-notifications-switch");
    expect(checked(r.byTestId("account-admin-notifications-switch"))).toBe(false);
    expect(JSON.stringify(r.view.toJSON())).toMatch(/couldn.t change that/i);
  });

  it("if the phone's Settings have notifications off (helper answers false) it says where to turn them on", async () => {
    mockState.record.mockResolvedValue(false);
    const r = await open();
    await press(r, "account-admin-notifications-switch");
    expect(checked(r.byTestId("account-admin-notifications-switch"))).toBe(false);
    expect(JSON.stringify(r.view.toJSON())).toMatch(/Settings/);
  });
});

itIsAccessible("[FR-026] [SC-007]", "account (admin)", (v) => open(adminMe(), v));
