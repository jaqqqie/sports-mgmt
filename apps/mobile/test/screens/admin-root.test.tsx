/**
 * T041 [US1] Admin root: `@/app/(tabs)/admin/orgs` (015: the Admin root moved off the Manage root, which shows My teams for a coach)` (after the MFA gate, which wraps the stack in `_layout`).
 * Navigation contract: one org -> that org's page as the root, focus on the org name heading; several ->
 * the list of orgs, focus on the title. R14: a 403 mfa_required anywhere shows the gate again.
 * Ids: admin-orgs-title (focus), admin-org-list, admin-org-row-<orgId>, org-name-heading.
 * 008b adds the League section and the one-page rule over leagues and orgs together (admin-league-root.test.tsx).
 */
import { describe, expect, it } from "@jest/globals";
import { queryKeys } from "@/api/keys";
import AdminRoot from "@/app/(tabs)/admin/orgs";
import { allText, itIsAccessible, newApi, press, textOf } from "../_support";
import { AID, adminWorld, chargers, colts, pressRow } from "../admin-fixtures";
import { renderApp } from "../render";

const one = () => newApi(adminWorld([chargers()]));
const several = () => newApi(adminWorld([chargers(), colts()]));
const open = (a = one(), extra: Record<string, unknown> = {}) =>
  renderApp(<AdminRoot />, { api: a, ...extra });

describe("[FR-027] one organization", () => {
  it("[020] lists it (the org page is never drawn here: a later dismissTo [orgId] would stack a second copy)", async () => {
    const a = one();
    const r = await open(a);
    expect(r.focus.testID()).toBe("admin-orgs-title");
    expect(r.queryByTestId("admin-org-list")).not.toBeNull();
    expect(r.queryByTestId("org-name-heading")).toBeNull();
    expect(allText(r)).toContain("Boerne Youth Chargers");
  });
});

describe("[FR-027] several organizations", () => {
  it("lists them by name with their league, focused on the title", async () => {
    const r = await open(several());
    expect(r.focus.testID()).toBe("admin-orgs-title");
    expect(r.queryByTestId("admin-org-list")).not.toBeNull();
    expect(allText(r)).toContain("Boerne Youth Chargers");
    expect(allText(r)).toContain("Comfort Colts");
    expect(allText(r)).toContain("HCYFL");
  });

  it("[008b] has no League section without leagues, and 'Choose an organization.' is gone", async () => {
    const r = await open(several());
    expect(r.queryByTestId("admin-leagues-heading")).toBeNull();
    expect(textOf(r.byTestId("admin-orgs-heading"))).toBe("Organizations");
    expect(allText(r)).not.toContain("Choose an organization.");
  });

  it("a row opens that org's page", async () => {
    const r = await open(several());
    await pressRow(r, "admin-org-row", /Comfort Colts/);
    expect(r.router.lastHref()).toBe(`/(tabs)/admin/${AID.org2}`);
  });
});

describe("states", () => {
  it("an adult with no orgs left sees a short explanation, not a blank page", async () => {
    const r = await open(newApi(adminWorld([])));
    expect(allText(r)).toMatch(/not an admin of any organization/i);
  });

  it("a 403 mfa_required invalidates the MFA status", async () => {
    const a = one();
    a.fail("GET", "/v1/admin/orgs", { status: 403, code: "mfa_required" }, Infinity);
    const r = await renderApp(<AdminRoot />, { api: a });
    r.queryClient.setQueryData(queryKeys.mfa, { adminOrgCount: 1, adminLeagueCount: 0 });
    await r.queryClient.refetchQueries({ queryKey: queryKeys.adminOrgs });
    await r.settle();
    expect(r.queryClient.getQueryState(queryKeys.mfa)?.isInvalidated).toBe(true);
  });

  it("offline: banner with Retry", async () => {
    const a = several();
    a.setOffline(true);
    const r = await open(a);
    expect(JSON.stringify(r.view.toJSON())).toMatch(/offline/i);
    a.setOffline(false);
    await press(r, "banner-retry");
    expect(r.queryByTestId("admin-org-list")).not.toBeNull();
  });
});

itIsAccessible("[FR-026] [SC-007]", "admin root, several orgs", (v) => open(several(), v));
itIsAccessible("[FR-026] [SC-007]", "admin root, one org", (v) => open(one(), v));
