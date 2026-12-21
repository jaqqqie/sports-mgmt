/**
 * T013 [FR-009, FR-016, R7, F7, F8] The Admin gate and the Account switches follow role facts from `GET /v1/me`:
 *  - Admin gate: `me.admin.receivesUpdates === false` (registrar, treasurer) goes straight to the Admin stack with no admin-updates prompt;
 *    an admin and an admin who is also office staff keep the one-time prompt.
 *  - Account: the "Admin updates" switch (`account-admin-notifications-switch`) only with `receivesUpdates`; the staff-notices switch
 *    (`account-staff-notifications-switch`) with `teams.memberOrgCount > 0`, so an office-only person gets it and sees no Admin updates.
 */
import { describe, expect, it } from "@jest/globals";
import { Text } from "react-native";
import Account from "@/app/(tabs)/home/account/index";
import { ADULT_KEYS } from "@/auth/secure-storage";
import { AdminGate } from "@/features/admin/AdminGate";
import { allText, itIsAccessibleLargest, newApi, press } from "../_support";
import { adminMe } from "../admin-fixtures";
import { aliceMe } from "../fixtures";
import { officeMe, withReceivesUpdates } from "../office-support";
import { createFakeDevice, renderApp } from "../render";

const ADULT = "00000000-0000-4000-8000-0000000000a1";
const ORG = <Text testID="org-page">Chargers</Text>;

const gate = async (me: ReturnType<typeof officeMe>, answered = false) => {
  const device = createFakeDevice();
  if (answered) device.secureStore.set(`${ADULT_KEYS.adminPushPromptAnswered}.${ADULT}`, "true");
  const api = newApi({ me });
  const r = await renderApp(<AdminGate>{ORG}</AdminGate>, { api, device });
  return { r, api };
};

describe("[FR-009] the Admin gate's admin-updates prompt", () => {
  it("a registrar or treasurer (receivesUpdates false) goes straight to Admin", async () => {
    const { r } = await gate(officeMe());
    expect(r.queryByTestId("admin-push-heading")).toBeNull();
    expect(r.queryByTestId("org-page")).not.toBeNull();
  });

  it("an admin (receivesUpdates) who has not answered is asked once", async () => {
    const { r } = await gate(withReceivesUpdates(adminMe(1), true));
    expect(r.queryByTestId("admin-push-heading")).not.toBeNull();
    expect(r.queryByTestId("org-page")).toBeNull();
    await press(r, "admin-push-later");
    expect(r.queryByTestId("org-page")).not.toBeNull();
  });

  it("an admin who is also office staff keeps the prompt (one flag: any admin role)", async () => {
    const me = { ...withReceivesUpdates(adminMe(1), true), teams: { count: 0, memberOrgCount: 1 } };
    const { r } = await gate(me as never);
    expect(r.queryByTestId("admin-push-heading")).not.toBeNull();
  });

  it("the prompt is never asked of someone who already answered it", async () => {
    const { r } = await gate(withReceivesUpdates(adminMe(1), true), true);
    expect(r.queryByTestId("admin-push-heading")).toBeNull();
    expect(r.queryByTestId("org-page")).not.toBeNull();
  });
});

describe("[FR-016, F8] the Account switches", () => {
  const open = (me: ReturnType<typeof officeMe>, extra: Record<string, unknown> = {}) => {
    const device = createFakeDevice();
    device.push.permission = "granted";
    return renderApp(<Account />, { api: newApi({ me }), device, ...extra });
  };

  it("an office-only person: the staff-notices switch, no Admin updates", async () => {
    const r = await open(officeMe());
    expect(r.queryByTestId("account-staff-notifications-switch")).not.toBeNull();
    expect(r.queryByTestId("account-admin-notifications-switch")).toBeNull();
  });

  it("an admin only: Admin updates, no staff-notices switch", async () => {
    const r = await open(withReceivesUpdates(adminMe(1), true));
    expect(r.queryByTestId("account-admin-notifications-switch")).not.toBeNull();
    expect(r.queryByTestId("account-staff-notifications-switch")).toBeNull();
  });

  it("an admin who is also office staff: both", async () => {
    const r = await open({
      ...withReceivesUpdates(adminMe(1), true),
      teams: { count: 0, memberOrgCount: 1 },
    } as never);
    expect(r.queryByTestId("account-admin-notifications-switch")).not.toBeNull();
    expect(r.queryByTestId("account-staff-notifications-switch")).not.toBeNull();
  });

  it("a guardian with no role: neither", async () => {
    const r = await open(withReceivesUpdates(aliceMe, false));
    expect(r.queryByTestId("account-admin-notifications-switch")).toBeNull();
    expect(r.queryByTestId("account-staff-notifications-switch")).toBeNull();
  });

  it("an admin org count alone is not enough for Admin updates: a registrar has orgCount 1 and receivesUpdates false", async () => {
    const r = await open(officeMe());
    expect(r.queryByTestId("account-admin-notifications-switch")).toBeNull();
    expect(allText(r)).not.toMatch(/Admin updates|Admin notifications/i);
  });

  it("the staff-notices switch of an office-only person records a staff_notices yes (same consent as a coach's)", async () => {
    const api = newApi({ me: officeMe() });
    const device = createFakeDevice();
    device.push.permission = "granted";
    const r = await renderApp(<Account />, { api, device });
    await press(r, "account-staff-notifications-switch");
    expect(api.callsTo("POST", "/v1/consent").at(-1)?.body).toMatchObject({
      purpose: "staff_notices",
      granted: true,
    });
  });
});

itIsAccessibleLargest("[FR-017] [SC-006]", "account of an office-staff member", (v) =>
  renderApp(<Account />, { api: newApi({ me: officeMe() }), ...v }),
);
