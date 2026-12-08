/**
 * T041 [US1-9] The Admin tab: shown only to an adult who is an admin of at least one organization (`GET /v1/me`
 * `admin.orgCount + leagueCount > 0`, 008b), last in the bar, test id `tab-admin`; the Admin stack is wrapped in `AdminGate`
 * (R14: every Admin destination sits behind the MFA gate). The Tabs and the gate are test doubles here: the
 * gate itself is T040's.
 */

import { describe, expect, it, jest } from "@jest/globals";
import TabsLayout from "@/app/(tabs)/_layout";
import { newApi } from "../_support";
import { adminMe } from "../admin-fixtures";
import { captured } from "../fake-api/mocks/expo-router-js-tabs";
import { aliceMe } from "../fixtures";
import { renderApp } from "../render";

jest.mock("expo-router/js-tabs", () => require("../fake-api/mocks/expo-router-js-tabs"));
const adminTab = () => captured.filter((c) => c.name === "admin").at(-1);

describe("[US1-9] the tab bar", () => {
  it("has Kids, Teams, Activity, Account and, last, Admin", async () => {
    captured.length = 0;
    await renderApp(<TabsLayout />, { api: newApi({ me: adminMe() }) });
    expect([...new Set(captured.map((c) => c.name))]).toEqual([
      "kids",
      "teams",
      "chat",
      "activity",
      "account",
      "admin",
    ]);
    expect(adminTab()?.options).toMatchObject({
      title: "Admin",
      tabBarAccessibilityLabel: "Admin",
      tabBarButtonTestID: "tab-admin",
    });
  });

  it("shows Admin when the caller administers at least one org", async () => {
    captured.length = 0;
    await renderApp(<TabsLayout />, { api: newApi({ me: adminMe(2) }) });
    expect(adminTab()?.options.href).toBeUndefined();
  });

  it("[008b FR-007] shows Admin for a league-only admin: orgCount 0 and leagueCount above 0", async () => {
    captured.length = 0;
    const me = { ...adminMe(0), admin: { orgCount: 0, leagueCount: 1, receivesUpdates: false } };
    await renderApp(<TabsLayout />, { api: newApi({ me }) });
    expect(adminTab()?.options.href).toBeUndefined();
  });

  it("hides Admin (href null) when orgCount and leagueCount are 0", async () => {
    captured.length = 0;
    await renderApp(<TabsLayout />, { api: newApi({ me: aliceMe }) });
    expect(adminTab()?.options.href).toBeNull();
  });

  it("hides Admin until me has loaded", async () => {
    captured.length = 0;
    const api = newApi({ me: adminMe() });
    api.setOffline(true);
    await renderApp(<TabsLayout />, { api });
    expect(adminTab()?.options.href).toBeNull();
  });

  /**
   * [FR-027] Leaving controls. The pop-to-root on a second press of Admin and the kept stack on a switch to
   * another tab are react-navigation's own behaviour (see the layout's comment: no custom tab-press code), and
   * jest has no real navigator, so what is provable here is that the layout does nothing to defeat them: it is
   * the JS tab bar with history back-behaviour, and the Admin tab is not set to unmount, reset or lazily
   * remount when blurred. That the stack really is kept and pops to its root is an e2e check.
   */
  it("[FR-027] the Admin tab keeps its stack when another tab is chosen: no unmount or reset on blur", async () => {
    captured.length = 0;
    await renderApp(<TabsLayout />, { api: newApi({ me: adminMe() }) });
    const options = adminTab()?.options ?? {};
    for (const key of ["unmountOnBlur", "popToTopOnBlur", "freezeOnBlur", "lazy"]) {
      expect(options[key]).toBeUndefined();
    }
    // Every tab is treated alike: none is set to reset on blur.
    for (const c of captured) {
      expect(c.options.unmountOnBlur).toBeUndefined();
      expect(c.options.popToTopOnBlur).toBeUndefined();
    }
  });

  it("the tab goes when me is refreshed and the adult is no longer an admin", async () => {
    captured.length = 0;
    const api = newApi({ me: adminMe() });
    const r = await renderApp(<TabsLayout />, { api });
    expect(adminTab()?.options.href).toBeUndefined();
    api.seed({ me: aliceMe });
    await r.queryClient.invalidateQueries({ queryKey: ["me"] });
    await r.settle();
    expect(adminTab()?.options.href).toBeNull();
  });
});

/**
 * The Admin layout imports `AdminGate` (T040's file). Until that file exists the mapped module cannot be
 * resolved, so this block is skipped; it runs, against a stand-in gate, as soon as T040 lands.
 */
let hasGate = false;
try {
  require("@/features/admin/AdminGate");
  hasGate = true;
} catch {
  // T040's file is not there yet
}
(hasGate ? describe : describe.skip)("[R14] the Admin stack", () => {
  it("is rendered inside the MFA gate and starts at its index", async () => {
    jest.doMock("@/features/admin/AdminGate", () => require("../fake-api/mocks/admin-gate"));
    const { default: AdminLayout, unstable_settings } = require("@/app/(tabs)/admin/_layout");
    const r = await renderApp(<AdminLayout />, { api: newApi({ me: adminMe() }) });
    expect(r.queryByTestId("admin-gate")).not.toBeNull();
    expect(unstable_settings.initialRouteName).toBe("index");
  });
});
