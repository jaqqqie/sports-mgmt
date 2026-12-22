/**
 * 009 navigation-stack tests (plan "Navigation-stack tests", cases 3 to 5), written with `stack-sim.ts`: the jest router mock only records calls, so each test feeds the recorded
 * calls through `applyNav` and checks the whole stack. Each screen that closes or replaces itself, in every way it can be reached; Back must never land on a stale or removed page.
 * Spec: "Navigation and focus contract" (After Register, Registration > Remove, Season sign-up from a link, leaving controls), research R12, R17, R18.
 *
 * Cases 1, 2 and 6 (signing up and leaving it) are in `sign-up-stack.test.tsx` (037).
 *  3. Registrations -> registration -> Remove: dismissTo leaves [..., '/registrations?focusGroup=<d>'], not a second Registrations on top.
 *  4. Link page -> Add a child -> save (kids/add ends with back) -> the link page again, with the child listed.
 *  5. A pending registration link + finalRoute() -> /(tabs)/kids/sign-up?c=X (an admin, a guardian and a registration entry); a signed-out link is captured as a registration entry.
 */
import { describe, expect, it } from "@jest/globals";
import { userEvent } from "@testing-library/react-native";
import { View } from "react-native";
import Notifications from "@/app/(onboarding)/notifications";
import RegistrationPage from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/registrations/[registrationId]";
import RegistrationsList from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/registrations/index";
import SignUp from "@/app/(tabs)/kids/sign-up/index";
import { loadPendingInviteEntry, savePendingInvite } from "@/auth/pendingInvite";
import { inviteFromUrl } from "@/onboarding/captureInvite";
import { anchored, finalRoute } from "@/onboarding/next";
import { newApi, press } from "../_support";
import {
  CODE,
  DIVS,
  leoChild,
  openLinkPage,
  REG,
  registrationApi,
  regSeasonWorld,
  row,
} from "../fake-api/registrations";
import { aliceMe } from "../fixtures";
import { createFakeDevice, renderApp } from "../render";
import { ORG1, SID } from "../seasons-support";
import { applyNav } from "../stack-sim";

const KIDS = "/(tabs)/kids";
const LINK = `${KIDS}/sign-up?c=${CODE}`;
const BACK = { method: "back", href: null } as const;
const SEASON = `/(tabs)/admin/${ORG1}/seasons/${SID.fall27}`;
const calls = (r: {
  router: { calls: ReadonlyArray<{ method: string; href: string | null }> };
}) => [...r.router.calls];
describe("[stack 3] [US3-AS3] Remove replaces the registration with the Registrations list", () => {
  it("[..., list, registration] + Remove -> [..., list?focusGroup=<division>]: one list, no second one on top; Back from it leaves the season page", async () => {
    const api = registrationApi(regSeasonWorld(), {
      rows: [row({ id: REG.regLeo, childId: REG.leo, firstName: "Leo", lastName: "Ortega" })],
    });
    const r = await renderApp(<RegistrationPage />, {
      api,
      params: { orgId: ORG1, seasonId: SID.fall27, registrationId: REG.regLeo },
    });
    await press(r, "registration-remove");
    await press(r, "registration-remove-confirm");
    const LIST = `${SEASON}/registrations`;
    const stack = applyNav([SEASON, LIST, `${LIST}/${REG.regLeo}`], calls(r));
    expect(stack).toEqual([SEASON, `${LIST}?focusGroup=${DIVS[1].id}`]);
    expect(applyNav(stack, [BACK])).toEqual([SEASON]);
  });
  it("opened straight from the list: the list is in the stack, so dismissTo pops to it (when it is not, the view would REPLACE itself: the case the list-first order rules out)", async () => {
    const api = registrationApi(regSeasonWorld(), {
      rows: [
        row({
          id: REG.regMia,
          childId: REG.mia,
          firstName: "Mia",
          lastName: "Castillo",
          divisionId: null,
          grade: "7",
        }),
      ],
    });
    const r = await renderApp(<RegistrationsList />, {
      api,
      params: { orgId: ORG1, seasonId: SID.fall27 },
    });
    const rowNode = r.view.getAllByTestId("registrations-row")[0];
    await userEvent.press(rowNode as never);
    await r.settle();
    expect(applyNav([SEASON, `${SEASON}/registrations`], calls(r))).toEqual([
      SEASON,
      `${SEASON}/registrations`,
      `${SEASON}/registrations/${REG.regMia}`,
    ]);
  });
});

describe("[stack 4] the link page, Add a child and back", () => {
  it("['/kids', link] + push kids/add + Back (kids/add ends with router.back) -> ['/kids', link]; the new child is listed on return", async () => {
    const api = registrationApi(regSeasonWorld(), { link: openLinkPage({ children: [] }) });
    const r = await renderApp(<SignUp />, { api, params: { c: CODE } });
    await press(r, "signup-add-child");
    const stack = applyNav([KIDS, LINK], calls(r));
    expect(stack).toEqual([KIDS, LINK, `${KIDS}/add`]);
    expect(applyNav(stack, [BACK])).toEqual([KIDS, LINK]);
    api.reg.link = openLinkPage({ children: [leoChild()] });
    await r.nav.refocus();
    await r.settle();
    expect(r.queryByTestId(`signup-register-${REG.leo}`)).not.toBeNull();
  });
});

describe("[stack 5] [research R18] a pending registration link and where first sign-in ends", () => {
  it("a registration entry opens the sign-up page; an admin entry the admin accept screen; a guardian entry the invite accept screen; none opens Home", async () => {
    await renderApp(<View />, { device: createFakeDevice() });
    expect(await finalRoute()).toBe("/(tabs)/home");
    await savePendingInvite(CODE, Date.now(), "registration" as never);
    expect(await finalRoute()).toEqual({ pathname: "/(tabs)/kids/sign-up", params: { c: CODE } });
    await savePendingInvite("T".repeat(43), Date.now(), "admin");
    expect(await finalRoute()).toEqual({
      pathname: "/admin-invite/accept",
      params: { t: "T".repeat(43) },
    });
    await savePendingInvite("T".repeat(43), Date.now(), "guardian");
    expect(await finalRoute()).toEqual({
      pathname: "/invite/accept",
      params: { t: "T".repeat(43) },
    });
  });
  it("[blocker 25] first sign-in ends on the sign-up page WITH the Kids list under it (withAnchor), so Back reaches Kids", async () => {
    const device = createFakeDevice();
    const r = await renderApp(<Notifications />, { api: newApi({ me: aliceMe }), device });
    await savePendingInvite(CODE, Date.now(), "registration" as never);
    await press(r, "notifications-skip");
    const last = r.router.calls.at(-1);
    expect(last?.method).toBe("replace");
    expect(last?.href).toBe(LINK);
    expect(last?.withAnchor).toBe(true);
  });

  it("[blocker 25] only routes inside a tab are anchored: the accept screens keep their own stack", () => {
    expect(anchored({ pathname: "/(tabs)/kids/sign-up" })).toBe(true);
    expect(anchored("/(tabs)/kids")).toBe(true);
    expect(anchored({ pathname: "/admin-invite/accept" })).toBe(false);
    expect(anchored({ pathname: "/invite/accept" })).toBe(false);
  });

  it("a registration link in a message is recognised for the signed-out capture: { kind: 'registration', token: <code> }", async () => {
    expect(inviteFromUrl(`sportsmgmt://r#c=${CODE}`)).toEqual({
      kind: "registration",
      token: CODE,
    });
    expect(inviteFromUrl(`https://links.example.invalid/r#c=${CODE}`)).toEqual({
      kind: "registration",
      token: CODE,
    });
    expect(inviteFromUrl(`sportsmgmt://r#c=short`)).toBeNull();
  });
  it("the saved entry expires after an hour like every pending link", async () => {
    await renderApp(<View />, { device: createFakeDevice() });
    await savePendingInvite(CODE, Date.now() - 61 * 60 * 1000, "registration" as never);
    expect(await loadPendingInviteEntry()).toBeNull();
  });
});

describe("[stack 7] the Admin tab pressed in the registration screens", () => {
  const ADMIN = "/(tabs)/admin";
  const LIST = `${SEASON}/registrations`;
  const dismissAll = [{ method: "dismissAll", href: null }] as const;
  it("from Registrations or one registration, the tab's re-press pops the Admin stack to its root", () => {
    expect(applyNav([ADMIN, SEASON, LIST], [...dismissAll])).toEqual([ADMIN]);
    expect(applyNav([ADMIN, SEASON, LIST, `${LIST}/${REG.regLeo}`], [...dismissAll])).toEqual([
      ADMIN,
    ]);
  });
});
