/**
 * T012 [US3] [FR-019] The Teams tab (`@/app/(tabs)/_layout`; 038: a tab of its own again, after it was part of Manage from 015).
 * FR-019 as written for 006 (the Teams tab appears for an adult with at least one assignment to a team in a non-archived season of any
 * org, and only for them; after Kids; the Admin tab keeps 002's rule), FR-003 (tabs appear by what `GET /v1/me` says
 * (`teams.count`, `admin.orgCount`), never by a role), US3-1 / US3-2 (an admin who also coaches gets both: five tabs),
 * spec Navigation ("Teams: another tab keeps the Teams stack"; a coach who loses their last team while on Teams lands on
 * Kids; 015: Home), SC-003 (tab id `tab-teams`).
 * Ids (plan Appendix A): tab-teams.
 *
 * NEEDS T040/T055: `me.teams` is `{ count, memberOrgCount }`. The Teams tab "is focused" is read from expo-router's
 * `useSegments()` / `usePathname()`; this file replaces those two with values the tests set, nothing else of the router.
 * The Tabs double is admin-tabs.test.tsx's (`captured`).
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import type { MeResponse } from "@sm/contracts";
import TabsLayout from "@/app/(tabs)/_layout";
import { newApi } from "../_support";
import { adminMe } from "../admin-fixtures";
import { captured } from "../fake-api/mocks/expo-router-js-tabs";
import { aliceMe } from "../fixtures";
import { renderApp } from "../render";

jest.mock("expo-router/js-tabs", () => require("../fake-api/mocks/expo-router-js-tabs"));
jest.mock("expo-router", () => ({
  ...require("../fake-api/mocks/expo-router"),
  useSegments: () => (globalThis as { __segments?: string[] }).__segments ?? [],
  usePathname: () => (globalThis as { __pathname?: string }).__pathname ?? "/",
}));
const focusTeamsTab = (on: boolean) => {
  (globalThis as { __segments?: string[] }).__segments = on ? ["(tabs)", "teams"] : [];
  (globalThis as { __pathname?: string }).__pathname = on ? "/teams" : "/";
};
beforeEach(() => focusTeamsTab(false));

const coachMe = (count: number, orgCount = 0): MeResponse => ({
  ...(orgCount > 0 ? adminMe(orgCount) : aliceMe),
  teams: { count, memberOrgCount: count > 0 ? 1 : 0 },
});
const tab = (name: string) => captured.filter((c) => c.name === name).at(-1);
const shown = (name: string) => tab(name)?.options.href !== null;

describe("[FR-019] the Teams tab", () => {
  it("shows for a coach, with its id and spoken name", async () => {
    captured.length = 0;
    await renderApp(<TabsLayout />, { api: newApi({ me: coachMe(1) }) });
    expect(shown("teams")).toBe(true);
    expect(tab("teams")?.options).toMatchObject({
      tabBarAccessibilityLabel: "Teams",
      tabBarButtonTestID: "tab-teams",
    });
  });

  it("[FR-019] hidden (href null) at teams.count 0, for a guardian with no team and no admin role", async () => {
    captured.length = 0;
    await renderApp(<TabsLayout />, { api: newApi({ me: coachMe(0) }) });
    expect(tab("teams")?.options.href).toBeNull();
    expect(["home", "schedule", "kids"].every(shown)).toBe(true);
  });

  it("hidden until me has loaded (013 nav-01: the button only, so a cold-start link into a team page keeps its route)", async () => {
    captured.length = 0;
    const api = newApi({ me: coachMe(2) });
    api.setOffline(true);
    await renderApp(<TabsLayout />, { api });
    const options = (tab("teams")?.options ?? {}) as {
      href?: unknown;
      tabBarButton?: (p: object) => unknown;
    };
    expect(options.href).toBeUndefined();
    expect(options.tabBarButton?.({})).toBeNull();
  });

  it("appears on the next load when the caller is assigned a team (no restart)", async () => {
    captured.length = 0;
    const api = newApi({ me: coachMe(0) });
    const r = await renderApp(<TabsLayout />, { api });
    expect(shown("teams")).toBe(false);
    api.seed({ me: coachMe(1) });
    await r.queryClient.invalidateQueries({ queryKey: ["me"] });
    await r.settle();
    expect(shown("teams")).toBe(true);
  });

  it("goes on the next load when the last team is gone", async () => {
    captured.length = 0;
    const api = newApi({ me: coachMe(1) });
    const r = await renderApp(<TabsLayout />, { api });
    expect(shown("teams")).toBe(true);
    api.seed({ me: coachMe(0) });
    await r.queryClient.invalidateQueries({ queryKey: ["me"] });
    await r.settle();
    expect(shown("teams")).toBe(false);
  });

  it("[nav] while Teams is focused and it disappears, the app lands on Home", async () => {
    captured.length = 0;
    const api = newApi({ me: coachMe(1) });
    focusTeamsTab(true);
    const r = await renderApp(<TabsLayout />, { api });
    expect(r.router.hrefs()).toEqual([]);
    api.seed({ me: coachMe(0) });
    await r.queryClient.invalidateQueries({ queryKey: ["me"] });
    await r.settle();
    expect(r.router.lastHref()).toBe("/(tabs)/home");
    expect(r.router.calls.some((c) => c.method === "replace")).toBe(true);
  });

  it("[nav] the same disappearance while another tab is focused changes nothing on screen", async () => {
    captured.length = 0;
    const api = newApi({ me: coachMe(1) });
    const r = await renderApp(<TabsLayout />, { api });
    api.seed({ me: coachMe(0) });
    await r.queryClient.invalidateQueries({ queryKey: ["me"] });
    await r.settle();
    expect(r.router.hrefs()).toEqual([]);
  });

  it("[nav] Teams keeps its stack when another tab is chosen: no unmount or reset on blur", async () => {
    captured.length = 0;
    await renderApp(<TabsLayout />, { api: newApi({ me: coachMe(1) }) });
    const options = tab("teams")?.options ?? {};
    for (const key of ["unmountOnBlur", "popToTopOnBlur", "freezeOnBlur", "lazy"]) {
      expect(options[key]).toBeUndefined();
    }
  });
});
