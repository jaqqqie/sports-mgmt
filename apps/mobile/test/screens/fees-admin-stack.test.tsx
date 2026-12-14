/**
 * 013 navigation-stack tests, admin side (contracts/navigation.md §5 cases 7–11 and 14–18), with `stack-sim.ts`. The jest router mock records calls, so each test feeds them
 * through `applyNav`; focus targets are read from the render. Routes: `/(tabs)/admin/<O>/seasons/<S>` (the Fees card), `…/payments`, `…/payments/<registrationId>`.
 *  7. [admin, org, season] -> Who has paid -> [.., payments] -> row -> [.., payments, payment]; Back -> [.., payments]; focus on that row.
 *  8. Set fee, Mark paid and the Undo dialog don't change the stack.
 *  9. `stripe_return` cold start: the initial URL `/admin/O/seasons/S?focus=fees`; the expected stack is written from `(tabs)/admin/_layout.tsx`'s `initialRouteName`
 *     ("index": the Manage root goes under a link-opened page, and only it); Back -> the Manage root.
 * 10. `stripe_return` with the season page on top (Android delivery) -> the stack ends with ONE season page.
 * 11. Payments page 404 -> today's admin lost-access result (Home, the sentence), not an error page on the stack.
 * 14. Payment page and Payments page, the Manage tab re-pressed -> the tab's root (leaving is never held back).
 * 15. Payment page 404 -> the same result as 11 (not a stack of two error pages).
 * 16. Payment page 403 mfa_required -> AdminGate's check over the same stack; after the check the payment page is still on top.
 * 17. The in-app browser closes with each result -> the stack is unchanged; focus Connect Stripe / Finish Stripe setup / "Connected".
 * 18. Mark paid and Undo -> unchanged, focus `payment-status`; Set fee Save and Cancel -> unchanged, focus `fees-set`.
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { act, fireEvent } from "@testing-library/react-native";
import { unstable_settings } from "@/app/(tabs)/admin/_layout";
import Season from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/index";
import Payment from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/payments/[registrationId]";
import Payments from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/payments/index";
import { ADULT_KEYS } from "@/auth/secure-storage";
import { AdminGate } from "@/features/admin/AdminGate";
import { markLeavingViaTab } from "@/features/common/leaveViaTab";
import { press } from "../_support";
import {
  exampleSeason,
  FEE_PERMISSIONS,
  feesAdminApi,
  PAY,
  seasonFees,
} from "../fake-api/fees-admin";
import { harness } from "../fake-api/harness";
import { emptyMfaWorld, mfaStatus } from "../fake-api/mfa";
import { changeParams } from "../fake-api/mocks/expo-router";
import { browser } from "../mocks/expo-web-browser";
import { createFakeDevice, renderApp } from "../render";

type RenderedApp = Awaited<ReturnType<typeof renderApp>>;

import { applyNav } from "../stack-sim";

jest.mock("expo-web-browser", () => require("../mocks/expo-web-browser"), { virtual: true });
jest.mock("@/mfa/passkey/impl", () => require("../fake-api/mocks/passkey-impl"));

const ADMIN = "/(tabs)/admin";
const ORG = `${ADMIN}/${PAY.org}`;
const SEASON = `${ORG}/seasons/${PAY.season}`;
const PAYMENTS = `${SEASON}/payments`;
const PAYMENT = `${PAYMENTS}/${PAY.leo}`;
const BACK = { method: "back", href: null } as const;
const calls = (r: {
  router: { calls: ReadonlyArray<{ method: string; href: string | null }> };
}) => [...r.router.calls];
const params = { orgId: PAY.org, seasonId: PAY.season };
const nav = (r: { router: { calls: ReadonlyArray<{ method: string }> } }) =>
  r.router.calls.filter((c) => c.method !== "setParams");

beforeEach(() => browser.reset());

/** jest has no layout pass: the season page's ScrollView (registered by its `useScrollToTop`) gets a `scrollTo` spy. */
function watchScroll() {
  const scrollTo = jest.fn();
  for (const ref of harness.scrollRefs) (ref.current as { scrollTo?: unknown }).scrollTo = scrollTo;
  return scrollTo;
}
/** Puts the Fees card at `y` in the page. */
const layOutCard = async (r: RenderedApp, y: number) => {
  const wrapper = r.byTestId("fees-card").parent;
  if (!wrapper) throw new Error("no card wrapper");
  await act(async () => {
    fireEvent(wrapper, "layout", { nativeEvent: { layout: { x: 0, y, width: 390, height: 300 } } });
  });
  await r.settle();
};

describe("[stack 7] Fees card -> Payments -> payment -> Back", () => {
  it("[admin, org, season] + Who has paid -> + row -> + Back -> [.., payments]; the Payments page focuses that row", async () => {
    const api = feesAdminApi();
    const season = await renderApp(<Season />, { api, params });
    await press(season, "fees-who-paid");
    let stack = applyNav([ADMIN, ORG, SEASON], calls(season));
    expect(stack).toEqual([ADMIN, ORG, SEASON, PAYMENTS]);
    const list = await renderApp(<Payments />, { api, params });
    await press(list, `payments-row-${PAY.leo}`);
    stack = applyNav(stack, calls(list));
    expect(stack).toEqual([ADMIN, ORG, SEASON, PAYMENTS, PAYMENT]);
    stack = applyNav(stack, [BACK]);
    expect(stack).toEqual([ADMIN, ORG, SEASON, PAYMENTS]);
    await list.nav.refocus();
    expect(list.focus.testID()).toBe(`payments-row-${PAY.leo}`);
  });

  it("Back from the Payments page returns to the season page with focus on Who has paid", async () => {
    const api = feesAdminApi();
    const season = await renderApp(<Season />, { api, params });
    await press(season, "fees-who-paid");
    await season.nav.refocus();
    expect(season.focus.testID()).toBe("fees-who-paid");
  });
});

describe("[stack 8] and [stack 18] sheets and dialogs don't change the stack", () => {
  it("Set fee: Save and Cancel -> no navigation; focus on `fees-set`", async () => {
    const r = await renderApp(<Season />, { api: feesAdminApi(), params });
    await press(r, "fees-set");
    await press(r, "set-fee-cancel");
    expect(r.focus.testID()).toBe("fees-set");
    await press(r, "fees-set");
    await press(r, "set-fee-save");
    expect(r.focus.testID()).toBe("fees-set");
    expect(nav(r)).toEqual([]);
    expect(applyNav([ADMIN, ORG, SEASON], calls(r))).toEqual([ADMIN, ORG, SEASON]);
  });

  it("Mark paid and Cancel, then Undo -> no navigation; focus on `payment-status` each time", async () => {
    const r = await renderApp(<Payment />, {
      api: feesAdminApi(),
      params: { ...params, registrationId: PAY.leo },
    });
    await press(r, "payment-mark");
    await press(r, "mark-paid-cancel");
    expect(r.focus.testID()).toBe("payment-status");
    await press(r, "payment-mark");
    await press(r, "mark-paid-cash");
    await press(r, "mark-paid-submit");
    expect(r.focus.testID()).toBe("payment-status");
    await press(r, "payment-undo");
    await press(r, "payment-undo-confirm");
    expect(r.focus.testID()).toBe("payment-status");
    expect(nav(r)).toEqual([]);
    expect(applyNav([ADMIN, ORG, SEASON, PAYMENTS, PAYMENT], calls(r))).toEqual([
      ADMIN,
      ORG,
      SEASON,
      PAYMENTS,
      PAYMENT,
    ]);
  });
});

describe("[stack 9] `stripe_return` cold start", () => {
  it("the Manage layout opens a link-opened page over its root (initialRouteName 'index'): the expected stack is [admin root, season?focus=fees]; Back -> [admin root]", async () => {
    expect(unstable_settings.initialRouteName).toBe("index");
    const cold = [ADMIN, `${SEASON}?focus=fees`];
    expect(applyNav(cold, [BACK])).toEqual([ADMIN]);
    // the page opened that way: scrolled to the card, focus on its heading, then the param is cleared so a later Back doesn't repeat it
    const r = await renderApp(<Season />, {
      api: feesAdminApi(),
      params: { ...params, focus: "fees" },
    });
    const scrollTo = watchScroll();
    await layOutCard(r, 640);
    expect(scrollTo).toHaveBeenCalledWith({ y: 640, animated: false });
    expect(r.focus.testID()).toBe("fees-heading");
    expect(harness.setParams).toContainEqual({ focus: "" });
    expect(nav(r)).toEqual([]);
  });

  it("a season the caller can't read (unknown or inaccessible): today's admin fallback, as for any admin page link", async () => {
    const api = feesAdminApi();
    api.fail(
      "GET",
      /\/seasons\/[^/]+$/,
      { status: 404, code: "not_found" },
      Number.POSITIVE_INFINITY,
    );
    const r = await renderApp(<Season />, { api, params: { ...params, focus: "fees" } });
    await r.settle();
    expect(r.queryByTestId("fees-card")).toBeNull();
    expect(r.router.lastHref()).toBe("/(tabs)/home");
  });
});

describe("[stack 10] `stripe_return` while the season page is on top", () => {
  it("[admin, org, season] + navigate(season?focus=fees) -> ONE season page; the open page moves to the card and focuses its heading", async () => {
    const r = await renderApp(<Season />, { api: feesAdminApi(), params });
    const scrollTo = watchScroll();
    await layOutCard(r, 640);
    expect(scrollTo).not.toHaveBeenCalled();
    const stack = applyNav(
      [ADMIN, ORG, SEASON],
      [{ method: "navigate", href: `${SEASON}?focus=fees` }],
    );
    expect(stack).toEqual([ADMIN, ORG, `${SEASON}?focus=fees`]);
    expect(stack.filter((s) => s.startsWith(SEASON))).toHaveLength(1);
    await changeParams({ ...params, focus: "fees" }); // the whole param set: `changeParams` replaces it
    await r.settle();
    expect(scrollTo).toHaveBeenCalledWith({ y: 640, animated: false });
    expect(r.focus.testID()).toBe("fees-heading");
    expect(harness.setParams).toContainEqual({ focus: "" });
  });
});

describe("[stack 11] and [stack 15] a 404: the fees permission was taken away", () => {
  const lostAccess = (r: {
    router: { calls: ReadonlyArray<{ method: string; href: string | null }> };
  }) => r.router.calls.map((c) => [c.method, c.href]);

  it("Payments page 404 -> today's admin lost-access result (Home, then dismissAll), no error page pushed", async () => {
    const api = feesAdminApi();
    const r = await renderApp(<Payments />, { api, params });
    api.fail("GET", /\/payments$/, { status: 404, code: "not_found" }, Number.POSITIVE_INFINITY);
    await r.queryClient.refetchQueries({
      queryKey: ["admin", "orgs", PAY.org, "seasons", PAY.season, "payments"],
    });
    await r.settle();
    expect(lostAccess(r)).toEqual([
      ["navigate", "/(tabs)/home"],
      ["dismissAll", null],
    ]);
    expect(r.announcements.join(" ")).toMatch(/no longer/i);
  });

  it("Payment page 404 -> the same result, not a stack of two error pages", async () => {
    const api = feesAdminApi();
    const r = await renderApp(<Payment />, { api, params: { ...params, registrationId: PAY.leo } });
    api.fail(
      "GET",
      /\/payments\/[^/]+$/,
      { status: 404, code: "not_found" },
      Number.POSITIVE_INFINITY,
    );
    await r.queryClient.refetchQueries({
      queryKey: ["admin", "orgs", PAY.org, "seasons", PAY.season, "payments", PAY.leo],
    });
    await r.settle();
    expect(lostAccess(r)).toEqual([
      ["navigate", "/(tabs)/home"],
      ["dismissAll", null],
    ]);
  });
});

describe("[stack 14] the Manage tab re-pressed", () => {
  it.each([
    ["the Payments page", <Payments key="a" />, params, [ADMIN, ORG, SEASON, PAYMENTS]],
    [
      "the payment page",
      <Payment key="b" />,
      { ...params, registrationId: PAY.leo },
      [ADMIN, ORG, SEASON, PAYMENTS, PAYMENT],
    ],
  ])(
    "%s: leaving is never held back, and the tab's pop ends at its root",
    async (_n, ui, p, stack) => {
      const r = await renderApp(ui, { api: feesAdminApi(), params: p });
      markLeavingViaTab();
      await r.nav.requestBack();
      expect(r.nav.left).toBe(true);
      expect(r.queryByTestId("discard-dialog")).toBeNull();
      expect(applyNav(stack, [{ method: "dismissAll", href: null }])).toEqual([ADMIN]);
    },
  );
});

describe("[stack 16] the payment page's 403 mfa_required", () => {
  it("AdminGate's check shows over the same stack (no navigation); once checked again the payment page is on top", async () => {
    const api = feesAdminApi({
      world: { mfa: { ...emptyMfaWorld(), status: mfaStatus({ factor: "passkey", fresh: true }) } },
    });
    // The admin-updates prompt was answered on this phone (as `admin-gate.test.tsx` sets it up), so the gate asks only the MFA check.
    const device = createFakeDevice();
    device.secureStore.set(
      `${ADULT_KEYS.adminPushPromptAnswered}.00000000-0000-4000-8000-0000000000a1`,
      "true",
    );
    const r = await renderApp(
      <AdminGate root={false}>
        <Payment />
      </AdminGate>,
      { api, device, params: { ...params, registrationId: PAY.leo } },
    );
    expect(r.queryByTestId("payment-heading")).not.toBeNull();
    api.seed({ mfa: { ...emptyMfaWorld(), status: mfaStatus({ factor: "passkey" }) } } as never);
    api.fail("GET", /\/payments\/[^/]+$/, { status: 403, code: "mfa_required" });
    await r.queryClient.refetchQueries({
      queryKey: ["admin", "orgs", PAY.org, "seasons", PAY.season, "payments", PAY.leo],
    });
    await r.settle();
    expect(r.queryByTestId("mfa-check-heading")).not.toBeNull();
    expect(r.queryByTestId("payment-heading")).toBeNull();
    expect(nav(r)).toEqual([]);
    api.seed({
      mfa: { ...emptyMfaWorld(), status: mfaStatus({ factor: "passkey", fresh: true }) },
    } as never);
    await r.queryClient.invalidateQueries({ queryKey: ["mfa"] });
    await r.settle();
    expect(r.queryByTestId("payment-heading")).not.toBeNull();
    expect(nav(r)).toEqual([]);
  });
});

describe("[stack 17] the in-app browser closes", () => {
  const unconnected = (stripe: "not_connected" | "needs_details") =>
    exampleSeason({
      card: seasonFees({ stripe, can: { connect: true, setFee: true, seePayments: true } }),
    });
  const stripeReturn = (result: "done" | "refresh") =>
    `sportsmgmt://stripe-return?o=${PAY.org}&s=${PAY.season}&r=${result}`;

  it.each([
    ["cancel", "fees-connect", "not_connected", null],
    ["dismiss", "fees-connect", "not_connected", null],
    ["cancel", "fees-finish-setup", "needs_details", null],
    ["success", "fees-connect", "not_connected", "connected"], // the button pressed; focus ends on `fees-connected`
  ] as const)(
    "%s from %s: no navigation, focus on the state the refetch shows",
    async (type, opener, state, syncTo) => {
      const api = feesAdminApi({ season: unconnected(state), permissions: FEE_PERMISSIONS });
      api.fees.state.syncTo = syncTo;
      const r = await renderApp(<Season />, { api, params });
      browser.next(type, type === "success" ? stripeReturn("done") : "");
      await press(r, opener);
      await r.settle();
      expect(nav(r)).toEqual([]);
      expect(applyNav([ADMIN, ORG, SEASON], calls(r))).toEqual([ADMIN, ORG, SEASON]);
      expect(r.focus.testID()).toBe(syncTo === "connected" ? "fees-connected" : opener);
    },
  );

  it("`r=refresh` reopens once with a fresh link and then the stack is still unchanged", async () => {
    const api = feesAdminApi({ season: unconnected("not_connected") });
    const r = await renderApp(<Season />, { api, params });
    browser.next("success", stripeReturn("refresh"));
    browser.next("cancel");
    await press(r, "fees-connect");
    await r.settle();
    expect(browser.opened).toHaveLength(2);
    expect(api.fees.requestsOf("connect")).toHaveLength(2);
    expect(nav(r)).toEqual([]);
  });
});
