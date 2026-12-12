/**
 * [FR-020] The Account admin-notices switch against the REAL `recordAdminNoticesConsent` (only the OS permission
 * and the API are faked). Guards the meaning of its `false`: after a turn-off it is the normal answer; after a
 * turn-on it means the phone's Settings have notifications off.
 */
import { describe, expect, it } from "@jest/globals";
import Account from "@/app/(tabs)/home/account/index";
import { newApi, press } from "../_support";
import { adminMe } from "../admin-fixtures";
import { createFakeDevice, renderApp } from "../render";

const ID = "account-admin-notifications-switch";
const checked = (n: { props: Record<string, unknown> }) =>
  (n.props.accessibilityState as { checked?: unknown } | undefined)?.checked ??
  n.props["aria-checked"] ??
  n.props.value;
const text = (r: { view: { toJSON(): unknown } }) => JSON.stringify(r.view.toJSON());

describe("[FR-020] admin notices switch with the real consent helper", () => {
  it("turning on then off ends off with no Settings message", async () => {
    const r = await renderApp(<Account />, {
      api: newApi({ me: adminMe() }),
      device: createFakeDevice(),
    });
    await press(r, ID);
    expect(checked(r.byTestId(ID))).toBe(true);
    await press(r, ID);
    expect(checked(r.byTestId(ID))).toBe(false);
    expect(text(r)).not.toMatch(/Settings/);
    expect(r.queryByTestId("banner")).toBeNull();
  });

  it("turning on when the OS refuses shows the Settings message and leaves the switch off", async () => {
    const device = createFakeDevice();
    device.push.onRequest = "denied";
    const r = await renderApp(<Account />, { api: newApi({ me: adminMe() }), device });
    await press(r, ID);
    expect(checked(r.byTestId(ID))).toBe(false);
    expect(text(r)).toMatch(/Settings/);
  });
});
