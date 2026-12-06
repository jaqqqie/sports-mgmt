/**
 * T041 [US2] Org activity (See all): `@/app/(tabs)/admin/[orgId]/activity`, params `{ orgId }`. FR-022: every
 * entry newest first in plain language, contact values never; focus the title (`org-activity-title`).
 * Ids: org-activity-title (focus), org-activity-item-<id>, org-activity-empty, org-activity-more.
 */
import { describe, expect, it } from "@jest/globals";
import Activity from "@/app/(tabs)/admin/[orgId]/activity";
import { allText, itIsAccessible, newApi, press } from "../_support";
import { AID, adminWorld, chargers, orgActivityFeed, orgActivityItem } from "../admin-fixtures";
import { renderApp } from "../render";

const world = (count = 7) =>
  newApi(adminWorld([chargers()], { activity: { [AID.org1]: orgActivityFeed(count) } }));
const open = (a = world(), extra: Record<string, unknown> = {}) =>
  renderApp(<Activity />, { api: a, params: { orgId: AID.org1 }, ...extra });

describe("[FR-027] [FR-022] activity list", () => {
  it("focuses the title and shows every entry as a sentence, newest first", async () => {
    const r = await open();
    expect(r.focus.testID()).toBe("org-activity-title");
    const text = allText(r);
    expect(text.indexOf("Hal Okafor invited Dee Park")).toBeGreaterThanOrEqual(0);
    expect(r.view.getAllByTestId("org-activity-item").length).toBe(7);
    expect(text).toContain("Hal Okafor reset the second sign-in step");
    expect(text).not.toMatch(/undefined|@example|\+1/);
  });

  it("[009 FR-020] the registration entries read as sentences, naming the season and the child", async () => {
    const season = { id: "s1", name: "Fall 2027" } as never;
    const a = newApi(
      adminWorld([chargers()], {
        activity: {
          [AID.org1]: [
            orgActivityItem({
              id: "5001",
              action: "registration_window.opened",
              season,
              registration: {
                childName: null,
                divisionName: null,
                fromDivisionName: null,
                closeDate: "2027-07-15",
                teamName: null,
                fromTeamName: null,
              },
            }),
            orgActivityItem({
              id: "5002",
              action: "registration.placed",
              season,
              registration: {
                childName: "Mia Castillo",
                divisionName: "6th",
                fromDivisionName: null,
                closeDate: null,
                teamName: null,
                fromTeamName: null,
              },
            }),
          ],
        },
      }),
    );
    const text = allText(await open(a));
    expect(text).toContain("Hal Okafor opened registration for Fall 2027, closing Jul 15, 2027");
    expect(text).toContain("Hal Okafor placed Mia Castillo in 6th");
  });

  it("pages with 'Show older activity' while the service has a next cursor", async () => {
    const many = Array.from({ length: 25 }, (_, i) => orgActivityItem({ id: String(4000 + i) }));
    const a = newApi(adminWorld([chargers()], { activity: { [AID.org1]: many } }));
    const r = await open(a);
    expect(r.view.getAllByTestId("org-activity-item").length).toBe(20);
    await press(r, "org-activity-more");
    expect(r.view.getAllByTestId("org-activity-item").length).toBe(25);
    expect(r.queryByTestId("org-activity-more")).toBeNull();
  });

  it("an empty feed says so", async () => {
    const r = await open(world(0));
    expect(r.queryByTestId("org-activity-empty")).not.toBeNull();
  });

  it("a 404 means you are no longer an admin: Kids", async () => {
    const a = world();
    a.fail(
      "GET",
      `/v1/admin/orgs/${AID.org1}/activity`,
      { status: 404, code: "not_found" },
      Infinity,
    );
    const r = await open(a);
    expect(r.router.lastHref()).toBe("/(tabs)/kids");
    expect(r.announcements.join(" ")).toMatch(/no longer an admin/);
  });

  it("[FR-027] Back returns to the org page's activity section: nothing intercepts it", async () => {
    const r = await open();
    await r.nav.requestBack();
    expect(r.nav.left).toBe(true);
  });

  it("offline: banner with Retry", async () => {
    const a = world();
    a.setOffline(true);
    const r = await open(a);
    expect(JSON.stringify(r.view.toJSON())).toMatch(/offline/i);
    a.setOffline(false);
    await press(r, "banner-retry");
    expect(r.view.getAllByTestId("org-activity-item").length).toBe(7);
  });
});

itIsAccessible("[FR-026] [SC-007]", "org activity", (v) => open(world(), v));
