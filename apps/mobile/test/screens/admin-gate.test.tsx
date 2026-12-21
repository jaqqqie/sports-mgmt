/**
 * [FR-020] AdminGate in place: it renders its children for an admin at once, asks the one-time admin-updates prompt first, and shows
 * the offline banner with Retry when `me` can't be read.
 */
import { describe, expect, it } from "@jest/globals";
import { Text } from "react-native";
import { ADULT_KEYS } from "@/auth/secure-storage";
import { AdminGate } from "@/features/admin/AdminGate";
import { allText, newApi, press } from "../_support";
import { adminMe } from "../admin-fixtures";
import { createFakeDevice, renderApp } from "../render";

const ADULT = "00000000-0000-4000-8000-0000000000a1";
const key = (name: string) => `${name}.${ADULT}`;
const ORG = <Text testID="org-page">Chargers</Text>;

const open = async ({ answered = true } = {}) => {
  const device = createFakeDevice();
  if (answered) device.secureStore.set(key(ADULT_KEYS.adminPushPromptAnswered), "true");
  const api = newApi({ me: adminMe(1) });
  const r = await renderApp(<AdminGate>{ORG}</AdminGate>, { api, device });
  return { r, api, device };
};

describe("[FR-020] admin notifications prompt", () => {
  it("everything answered: the Admin stack", async () => {
    const { r } = await open();
    expect(r.queryByTestId("org-page")).not.toBeNull();
  });

  it("is asked once: an admin who has not answered sees it first, then the stack", async () => {
    const { r } = await open({ answered: false });
    expect(r.queryByTestId("admin-push-heading")).not.toBeNull();
    expect(r.queryByTestId("org-page")).toBeNull();
    await press(r, "admin-push-later");
    expect(r.queryByTestId("org-page")).not.toBeNull();
  });
});

describe("loading `me`", () => {
  it("an offline load shows the offline banner with Retry, never the stack", async () => {
    const device = createFakeDevice();
    device.secureStore.set(key(ADULT_KEYS.adminPushPromptAnswered), "true");
    const api = newApi({ me: adminMe(1) });
    api.setOffline(true);
    const r = await renderApp(<AdminGate>{ORG}</AdminGate>, { api, device });
    expect(allText(r)).toContain("You're offline");
    expect(r.queryByTestId("org-page")).toBeNull();
    api.setOffline(false);
    await press(r, "banner-retry");
    expect(r.queryByTestId("org-page")).not.toBeNull();
  });
});
