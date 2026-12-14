/**
 * T041 [US1-9] The Admin area's tab, now Manage (015: the route stays `admin`, ADR 0021): shown only to an adult who is an admin of at least one organization (`GET /v1/me`
 * `admin.orgCount + leagueCount > 0`, 008b), last in the bar, test id `tab-manage`; every Admin page sits behind `AdminGate`
 * (R14: the gate is picked per page by the layout, manage-gate.test.tsx). The Tabs and the gate are test doubles here: the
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
  it("has Home, Schedule, Chat, Family and, last, Manage", async () => {
    captured.length = 0;
    await renderApp(<TabsLayout />, { api: newApi({ me: adminMe() }) });
    expect([...new Set(captured.map((c) => c.name))]).toEqual([
      "home",
      "schedule",
      "chat",
      "kids",
      "admin",
    ]);
    expect(adminTab()?.options).toMatchObject({
      title: "Manage",
      tabBarAccessibilityLabel: "Manage",
      tabBarButtonTestID: "tab-manage",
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

  /**
   * [013 nav-01] Until me has loaded, Manage's button is hidden but its route stays reachable: Expo Router sends a focused hidden
   * (`href: null`) tab to Home, which dropped a cold-start link or notice into a Manage page (the stripe-return link).
   */
  it("hides Manage's button until me has loaded, keeping its route for a cold-start link", async () => {
    captured.length = 0;
    const api = newApi({ me: adminMe() });
    api.setOffline(true);
    await renderApp(<TabsLayout />, { api });
    const options = adminTab()?.options ?? {};
    expect(options.href).toBeUndefined();
    expect(typeof options.tabBarButton === "function" && options.tabBarButton({})).toBeNull();
    expect(options.tabBarItemStyle).toEqual({ display: "none" });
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
 * 015 (ADR 0021): the gate is no longer one wrapper around the whole Manage stack, so a layout render under the router double (whose
 * `Stack` ignores `screenLayout`) shows no gate; which gate stands in front of which page is proven in the real router by
 * manage-gate.test.tsx. What stays here: a link-opened page gets the Manage root under it.
 */
describe("[R14] the Manage stack", () => {
  it("starts at its index", () => {
    const { unstable_settings } = require("@/app/(tabs)/admin/_layout");
    expect(unstable_settings.initialRouteName).toBe("index");
  });
});
