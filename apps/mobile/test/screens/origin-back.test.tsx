/**
 * FR-031 / navigation contract: a child screen (child profile, confirm acceptance) opened from a notice in
 * Activity goes back to Activity at its prior scroll, however the user goes back: the header button, the iOS
 * swipe (POP) or Android's back (GO_BACK). A screen opened any other way keeps the default Back.
 */
import { describe, expect, it } from "@jest/globals";
import AdminConfirm from "@/app/(tabs)/admin/[orgId]/confirm/[inviteId]";
import ConfirmAcceptance from "@/app/(tabs)/kids/[childId]/confirm/[inviteId]";
import ChildProfile from "@/app/(tabs)/kids/[childId]/index";
import SignUp from "@/app/(tabs)/kids/sign-up/index";
import { markOpenedFrom, markOpenedFromActivity } from "@/features/notices/origin";
import { newApi, press } from "../_support";
import { harness } from "../fake-api/harness";
import { CODE, openLinkPage, registrationApi, regSeasonWorld } from "../fake-api/registrations";
import { acceptance, activityFeed, aliceMe, c1AsAlice, ID } from "../fixtures";
import { renderApp, setScreenFocused } from "../render";

const world = () =>
  newApi({
    me: aliceMe,
    children: [c1AsAlice()],
    activity: { [ID.c1]: activityFeed(3) },
    acceptances: { [ID.invite1]: acceptance },
  });
const profile = (api = world()) => renderApp(<ChildProfile />, { api, params: { childId: ID.c1 } });
const confirm = (api = world()) =>
  renderApp(<ConfirmAcceptance />, { api, params: { childId: ID.c1, inviteId: ID.invite1 } });

const toActivity = (r: { router: { hrefs(): string[] } }) =>
  r.router.hrefs().filter((h) => h === "/(tabs)/home/activity");

describe.each([
  ["child profile", profile],
  ["confirm acceptance", confirm],
])("[FR-031] %s opened from Activity", (_name, open) => {
  it.each([
    ["Android back", "GO_BACK"],
    ["iOS swipe back", "POP"],
  ])("%s pops the screen and switches to Activity", async (_how, action) => {
    markOpenedFromActivity(ID.c1);
    const r = await open();
    await r.nav.requestBack(action);
    expect(r.nav.left).toBe(true);
    expect(toActivity(r)).toHaveLength(1);
  });

  it("the header Back reads 'Back to Activity' and ends up in Activity too", async () => {
    markOpenedFromActivity(ID.c1);
    const r = await open();
    await press(r, "back-to-activity");
    expect(r.router.wentBack()).toBe(true);
    await r.nav.requestBack(); // the router's back runs through the same guard
    expect(toActivity(r)).toHaveLength(1);
  });

  it("leaving by another action (dismissTo, replace) is not turned into Back to Activity", async () => {
    markOpenedFromActivity(ID.c1);
    const r = await open();
    await r.nav.requestBack("POP_TO");
    expect(r.nav.left).toBe(true);
    expect(toActivity(r)).toHaveLength(0);
  });
});

describe("[FR-031] opened any other way", () => {
  it.each([
    ["child profile", profile],
    ["confirm acceptance", confirm],
  ])("%s keeps the default Back", async (_name, open) => {
    const r = await open();
    expect(r.queryByTestId("back-to-activity")).toBeNull();
    await r.nav.requestBack("POP");
    expect(r.nav.left).toBe(true);
    expect(toActivity(r)).toHaveLength(0);
  });
});

describe("[FR-031] the admin confirmation alone in its stack (a notice creates the Admin stack)", () => {
  const AID = "9f1d1b6e-0000-4000-8000-000000000001";
  const adminConfirm = async (routes: number) => {
    markOpenedFromActivity(AID);
    const r = await renderApp(<AdminConfirm />, {
      api: newApi({ me: aliceMe }),
      params: { orgId: AID, inviteId: ID.invite1 },
    });
    harness.stackRoutes = routes;
    return r;
  };

  it("alone: the header Back replaces it with the stack root, then switches to Activity", async () => {
    const r = await adminConfirm(1);
    await press(r, "back-to-activity");
    expect(harness.dispatched).toEqual([{ type: "REPLACE", payload: { name: "index" } }]);
    expect(toActivity(r)).toHaveLength(1);
    expect(r.router.wentBack()).toBe(false);
  });

  it("with a screen below it: the header Back pops", async () => {
    const r = await adminConfirm(2);
    await press(r, "back-to-activity");
    expect(harness.dispatched).toHaveLength(0);
    expect(r.router.wentBack()).toBe(true);
  });
});

/**
 * 016 FR-005 / navigation contract: a page opened from Home's Needs you (origin "home": the confirm page marked by its child id, the season
 * sign-up page by its link code) goes back to the Home tab, however the user goes back: the header button "Back" (`back-to-home-origin`),
 * the iOS swipe (POP) or Android's back (GO_BACK). Activity's behaviour above is unchanged.
 */
const signUp = (
  api = registrationApi(regSeasonWorld(), { link: openLinkPage({ children: [] }) }),
) => renderApp(<SignUp />, { api, params: { c: CODE } });
const toHome = (r: { router: { hrefs(): string[] } }) =>
  r.router.hrefs().filter((h) => h === "/(tabs)/home");

describe.each([
  ["confirm acceptance", confirm, ID.c1],
  ["season sign-up", signUp, CODE],
])("[016 FR-005] %s opened from Home (Needs you)", (_name, open, key) => {
  it.each([
    ["Android back", "GO_BACK"],
    ["iOS swipe back", "POP"],
  ])("%s pops the page and switches to the Home tab", async (_how, action) => {
    markOpenedFrom(key, "home");
    const r = await open();
    await r.nav.requestBack(action);
    expect(r.nav.left).toBe(true);
    expect(toHome(r)).toHaveLength(1);
    expect(r.router.hrefs()).not.toContain("/(tabs)/home/activity");
    // review fix: then Home's stack is popped to Home, so a page left over Home never gets a second Home on top (navigate, then dismissAll)
    const methods = r.router.calls.map((c) => c.method);
    expect(methods.lastIndexOf("dismissAll")).toBeGreaterThan(methods.lastIndexOf("navigate"));
  });

  it("the header Back reads 'Back' (back-to-home-origin) and ends up on Home too", async () => {
    markOpenedFrom(key, "home");
    const r = await open();
    expect(r.queryByTestId("back-to-activity")).toBeNull();
    expect(labelOfBack(r.byTestId("back-to-home-origin"))).toBe("Back");
    await press(r, "back-to-home-origin");
    expect(r.router.wentBack()).toBe(true);
    await r.nav.requestBack(); // the router's back runs through the same guard
    expect(toHome(r)).toHaveLength(1);
  });

  it("leaving by another action (dismissTo, replace) is not turned into Back to Home", async () => {
    markOpenedFrom(key, "home");
    const r = await open();
    await r.nav.requestBack("POP_TO");
    expect(r.nav.left).toBe(true);
    expect(toHome(r)).toHaveLength(0);
  });

  it("the mark is read once: the next visit keeps the default Back", async () => {
    markOpenedFrom(key, "home");
    await open();
    const again = await open();
    expect(again.queryByTestId("back-to-home-origin")).toBeNull();
  });
});

describe("[016] the marks keep apart", () => {
  it("markOpenedFromActivity still means Activity: Back to Activity, not Home", async () => {
    markOpenedFromActivity(ID.c1);
    const r = await confirm();
    expect(r.queryByTestId("back-to-home-origin")).toBeNull();
    await r.nav.requestBack("GO_BACK");
    expect(toActivity(r)).toHaveLength(1);
    expect(toHome(r)).toHaveLength(0);
  });

  it("the sign-up page opened any other way (a link) keeps the default Back", async () => {
    const r = await signUp();
    expect(r.queryByTestId("back-to-home-origin")).toBeNull();
    await r.nav.requestBack("POP");
    expect(r.nav.left).toBe(true);
    expect(toHome(r)).toHaveLength(0);
  });
});

const labelOfBack = (n: { props: { accessibilityLabel?: unknown } }): string =>
  typeof n.props.accessibilityLabel === "string" ? n.props.accessibilityLabel : "";

describe("[016 review fix] a page pushed over the marked page leaves it alone", () => {
  it("while the register form is over the sign-up page, nothing is held: its dismissTo and push run as sent", async () => {
    markOpenedFrom(CODE, "home");
    await signUp();
    expect(harness.prevent[0]?.prevent).toBe(true);
    await setScreenFocused(false);
    expect(harness.prevent[0]?.prevent).toBe(false);
    await setScreenFocused(true);
    expect(harness.prevent[0]?.prevent).toBe(true);
  });
});
