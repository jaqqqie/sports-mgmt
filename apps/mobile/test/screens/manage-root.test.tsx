/**
 * 015 T005 [US3] [FR-010] The Manage root (`@/app/(tabs)/admin/index`, ManageRoot; the gates are not part of the screen, see
 * manage-gate.test.tsx). US3 AS-5 (a coach with no admin role sees "My teams", today's Teams list: its heading, rows and words;
 * a team opens today's team page, now at `/(tabs)/admin/teams/<id>`), AS-6 (an admin with no team gets today's Admin root: one org is
 * that org's page, several are the sectioned list; no My teams), AS-7 (both: My teams first, then one row "Organizations and leagues"
 * that opens `/(tabs)/admin/orgs`; Back returns focus to that row), navigation contract (focus on the heading: My teams, or the Admin
 * root for admin-only), FR-013 (`expectAccessible`, light/dark, phone/iPad, largest text).
 * Ids: manage-my-teams (the My teams block), manage-admin-row; today's ids inside (my-teams-heading, my-teams-row, org-name-heading,
 * admin-orgs-title).
 */
import { describe, expect, it } from "@jest/globals";
import { waitFor } from "@testing-library/react-native";
import Manage from "@/app/(tabs)/admin/index";
import { allText, itIsAccessibleLargest, newApi, press } from "../_support";
import { adminWorld, chargers, colts } from "../admin-fixtures";
import { aliceMe } from "../fixtures";
import { renderApp } from "../render";
import {
  COACH_DETAIL015,
  COACH_TEAMS015,
  coachMe015,
  expectTapTargets,
  holdGets,
  ID,
  testIdsIn,
} from "../schedules-support";

const coachWorld = { coach: { teams: COACH_TEAMS015, details: { [ID.navy]: COACH_DETAIL015 } } };
const coachOnly = () => newApi({ me: coachMe015(aliceMe), ...coachWorld });
const adminOnly = (orgs = [chargers()]) => newApi(adminWorld(orgs));
const both = (orgs = [chargers(), colts()]) => {
  const w = adminWorld(orgs);
  return newApi({ ...w, me: coachMe015(w.me as never, orgs.length), ...coachWorld });
};
const open = (api = coachOnly(), extra: Record<string, unknown> = {}) =>
  renderApp(<Manage />, { api, ...extra });

describe("[US3 AS-5] a coach with no admin role", () => {
  it("sees My teams, today's Teams list, and no admin row", async () => {
    const r = await open();
    expect(r.queryByTestId("manage-my-teams")).not.toBeNull();
    expect(r.queryByTestId("my-teams-heading")).not.toBeNull();
    expect(allText(r)).toContain("3rd–4th Navy");
    expect(r.queryByTestId("manage-admin-row")).toBeNull();
    expect(r.queryByTestId("admin-orgs-title")).toBeNull();
  });

  it("focus lands on the My teams heading", async () => {
    const r = await open();
    expect(r.focus.testID()).toBe("my-teams-heading");
  });

  it("a team row opens today's team page, in the Manage stack: /(tabs)/admin/teams/<id>", async () => {
    const r = await open();
    await press(r, "my-teams-row");
    expect(r.router.lastHref()).toBe(`/(tabs)/admin/teams/${ID.navy}`);
    expect(r.router.calls.at(-1)?.method).toBe("push");
  });

  it("Back from the team page focuses the row that was opened", async () => {
    const r = await open();
    await press(r, "my-teams-row");
    await r.nav.refocus();
    expect(r.focus.testID()).toBe("my-teams-row");
  });
});

describe("[US3 AS-6] an admin with no team", () => {
  it("one org: that org's page is the root, as on today's Admin tab; no My teams, no row", async () => {
    const r = await open(adminOnly());
    // me → the org list → that org's page: three reads in a row, and `settle` can return between two of them.
    await waitFor(() => expect(r.queryByTestId("org-name-heading")).not.toBeNull());
    expect(r.queryByTestId("manage-my-teams")).toBeNull();
    expect(r.queryByTestId("manage-admin-row")).toBeNull();
  });

  it("several orgs: today's sectioned Admin list, focus on its title", async () => {
    const r = await open(adminOnly([chargers(), colts()]));
    expect(r.queryByTestId("admin-orgs-title")).not.toBeNull();
    expect(r.queryByTestId("manage-my-teams")).toBeNull();
    expect(r.focus.testID()).toBe("admin-orgs-title");
  });
});

describe("[US3 AS-7] an adult who is both", () => {
  it("sees My teams first, then the row 'Organizations and leagues'", async () => {
    const r = await open(both());
    const ids = testIdsIn(r.view.container);
    expect(ids).toContain("manage-my-teams");
    expect(ids).toContain("manage-admin-row");
    expect(ids.indexOf("manage-my-teams")).toBeLessThan(ids.indexOf("manage-admin-row"));
    expect(JSON.stringify(r.byTestId("manage-admin-row").children)).toContain(
      "Organizations and leagues",
    );
    expect(r.queryByTestId("admin-orgs-title")).toBeNull();
  });

  it("the row pushes /(tabs)/admin/orgs, and Back focuses it again", async () => {
    const r = await open(both());
    await press(r, "manage-admin-row");
    expect(r.router.lastHref()).toBe("/(tabs)/admin/orgs");
    expect(r.router.calls.at(-1)?.method).toBe("push");
    await r.nav.refocus();
    expect(r.focus.testID()).toBe("manage-admin-row");
  });

  it("the row makes no admin read: the check is asked when it is opened, and the list is read there", async () => {
    const api = both();
    await open(api);
    expect(api.callsTo("GET", /^\/v1\/admin\/orgs/)).toEqual([]);
    expect(api.callsTo("GET", /^\/v1\/mfa/)).toEqual([]);
  });

  it("a team row still opens the team page", async () => {
    const r = await open(both());
    await press(r, "my-teams-row");
    expect(r.router.lastHref()).toBe(`/(tabs)/admin/teams/${ID.navy}`);
  });

  it("[FR-013] rows reach 44 pt", async () => {
    const r = await open(both());
    expectTapTargets(r, "manage-admin-row", "my-teams-row");
  });
});

itIsAccessibleLargest("[FR-013] [US3 AS-5]", "Manage, a coach", (v) => open(coachOnly(), v));
itIsAccessibleLargest("[FR-013] [US3 AS-7]", "Manage, a coach who is an admin", (v) =>
  open(both(), v),
);

describe("[Edge] `me` is not here yet, or failed, with nothing cached", () => {
  it("while it loads the 014 placeholder shows, not a blank screen", async () => {
    const api = coachOnly();
    const hold = holdGets(api, /^\/v1\/me$/);
    const r = await open(api);
    expect(r.queryByTestId("manage-loading")).not.toBeNull();
    expect(r.queryByTestId("placeholder")).not.toBeNull();
    expect(r.queryByTestId("manage-my-teams")).toBeNull();
    hold.release();
    await r.settle();
    expect(r.queryByTestId("manage-my-teams")).not.toBeNull();
    expect(r.queryByTestId("manage-loading")).toBeNull();
  });

  it("when it fails the error box shows with Try again, and Try again loads My teams", async () => {
    const api = coachOnly();
    api.fail("GET", "/v1/me", { status: 500, code: "internal" }, 3);
    const r = await open(api);
    await waitFor(() => expect(r.queryByTestId("manage-load-error")).not.toBeNull());
    expect(r.queryByTestId("banner-retry")).not.toBeNull();
    await press(r, "banner-retry");
    await waitFor(() => expect(r.queryByTestId("manage-my-teams")).not.toBeNull());
    expect(r.queryByTestId("manage-load-error")).toBeNull();
  });
});
