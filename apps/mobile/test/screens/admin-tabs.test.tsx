/**
 * T041 [US1-9] The admin route of the tabs layout (ADR 0021): there only for an adult with a club or league role (`GET /v1/me`
 * `admin.orgCount + leagueCount > 0`, 008b); every Admin page sits behind `AdminGate` (R14: picked per page, page-gate.test.tsx). The Tabs and the gate are test doubles here: the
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
  /** 038: admin mode is entered from Home, so its route never has a button in the family bar. */
  const drawsButton = (options: Record<string, unknown> = {}) =>
    typeof options.tabBarButton !== "function" || options.tabBarButton({}) !== null;

  it("[038 A1] admin mode has a route but no button in the family bar", async () => {
    captured.length = 0;
    await renderApp(<TabsLayout />, { api: newApi({ me: adminMe() }) });
    expect(adminTab()?.options.href).toBeUndefined();
    expect(drawsButton(adminTab()?.options)).toBe(false);
  });

  it("keeps the admin route when the caller administers at least one org", async () => {
    captured.length = 0;
    await renderApp(<TabsLayout />, { api: newApi({ me: adminMe(2) }) });
    expect(adminTab()?.options.href).toBeUndefined();
  });

  it("[008b FR-007] keeps it for a league-only admin: orgCount 0 and leagueCount above 0", async () => {
    captured.length = 0;
    const me = { ...adminMe(0), admin: { orgCount: 0, leagueCount: 1, receivesUpdates: false } };
    await renderApp(<TabsLayout />, { api: newApi({ me }) });
    expect(adminTab()?.options.href).toBeUndefined();
  });

  it("drops it (href null) when orgCount and leagueCount are 0", async () => {
    captured.length = 0;
    await renderApp(<TabsLayout />, { api: newApi({ me: aliceMe }) });
    expect(adminTab()?.options.href).toBeNull();
  });

  /**
   * [013 nav-01] Until me has loaded, the route stays reachable: Expo Router sends a focused hidden
   * (`href: null`) tab to Home, which dropped a cold-start link or notice into an admin page (the stripe-return link).
   */
  it("until me has loaded the route stays, for a cold-start link", async () => {
    captured.length = 0;
    const api = newApi({ me: adminMe() });
    api.setOffline(true);
    await renderApp(<TabsLayout />, { api });
    expect(adminTab()?.options.href).toBeUndefined();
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
 * 015 (ADR 0021): the gate is no longer one wrapper around the whole admin stack, so a layout render under the router double (whose
 * `Stack` ignores `screenLayout`) shows no gate; which gate stands in front of which page is proven in the real router by
 * page-gate.test.tsx. What stays here: a link-opened page gets admin mode's root under it.
 */
describe("[R14] the admin stack", () => {
  it("starts at its index", () => {
    const { unstable_settings } = require("@/app/(tabs)/admin/_layout");
    expect(unstable_settings.initialRouteName).toBe("index");
  });
});
