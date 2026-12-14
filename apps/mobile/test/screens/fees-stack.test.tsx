/**
 * 013 navigation-stack tests, guardian side (contracts/navigation.md §5 cases 1–6, 12 and 13), with `stack-sim.ts`: the jest router mock records calls, so each test
 * feeds them through `applyNav` and checks the whole stack, and the focus target where the contract names one. Pay step route: `/(tabs)/kids/<childId>/pay?registrationId=<id>&from=register|child`.
 *  1. Register with a fee and card payments: [kids, link, form] -> dismissTo(kids), push(child?registered=R), push(pay?registrationId=R&from=register) -> [kids, child?registered=R, pay].
 *  2. Then Pay later -> [kids, child?registered=R]; focus `child-registered-banner`.
 *  3. Register with no fee, or `cardPayments: false` -> [kids, child?registered=R] (009; no pay push).
 *  4. From the child page [kids, child] -> Pay -> [kids, child, pay?from=child]; Done after Paid -> [kids, child]; focus the row's status line.
 *  5. "Payment sent …" -> [kids, child].
 *  6. Pay step 404 (child gone) -> [kids], the sentence announced.
 * 12. Pay step: the Kids tab re-pressed (from=register and from=child) -> [kids]; the step never holds the leaving back (the navigator's pop and a tab switch both go through).
 * 13. Pay step 410 (the registration ended) -> [kids, child]; the row is gone from the child page.
 */
import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { act, fireEvent } from "@testing-library/react-native";
import ChildProfile from "@/app/(tabs)/kids/[childId]/index";
import Pay from "@/app/(tabs)/kids/[childId]/pay";
import Form from "@/app/(tabs)/kids/sign-up/[childId]";
import { markLeavingViaTab } from "@/features/common/leaveViaTab";
import {
  markPayAfterRegister,
  payAfterRegisterPending,
} from "@/features/registration/payAfterRegister";
import { press } from "../_support";
import { childReg, FEE, feesGuardianApi } from "../fake-api/fees-guardian";
import {
  CODE,
  leoChild,
  openLinkPage,
  REG,
  registrationApi,
  regSeasonWorld,
} from "../fake-api/registrations";
import { aliceMe, c1AsAlice, ID } from "../fixtures";
import { sheet } from "../mocks/paymentSheet";
import { renderApp, setScreenFocused } from "../render";
import { applyNav } from "../stack-sim";

jest.mock("@/features/fees/paymentSheet", () => require("../mocks/paymentSheet"));

const KIDS = "/(tabs)/kids";
const LINK = `${KIDS}/sign-up?c=${CODE}`;
const FORM = `${KIDS}/sign-up/${REG.leo}?c=${CODE}`;
const CHILD = `${KIDS}/${ID.c1}`;
const BACK = { method: "back", href: null } as const;
const calls = (r: {
  router: { calls: ReadonlyArray<{ method: string; href: string | null }> };
}) => [...r.router.calls];
/** An href with its query sorted, so the order the screen writes the params in is not pinned. */
const canon = (href: string) => {
  const [path, query] = href.split("?");
  if (!query) return path as string;
  return `${path}?${[...new URLSearchParams(query)]
    .map(([k, v]) => `${k}=${v}`)
    .sort()
    .join("&")}`;
};
const payHref = (from: "register" | "child", id = FEE.regLeo) =>
  canon(`${CHILD}/pay?registrationId=${id}&from=${from}`);
const leo = () => c1AsAlice({ firstName: "Leo", preferredName: null });
const guardianApi = (items = [childReg()]) =>
  feesGuardianApi(
    { me: aliceMe, children: [leo()], activity: { [ID.c1]: [] } },
    { items: { [ID.c1]: items } },
  );
const openPay = (api = guardianApi(), from: "register" | "child" = "register") =>
  renderApp(<Pay />, { api, params: { childId: ID.c1, registrationId: FEE.regLeo, from } });

const register = async (fee: Record<string, unknown> | null) => {
  const api = registrationApi(regSeasonWorld(), {
    link: openLinkPage({ children: [leoChild()], fee }),
  });
  const r = await renderApp(<Form />, { api, params: { childId: REG.leo, c: CODE } });
  await press(r, "register-grade-3");
  await press(r, "register-submit");
  const id = ((api.reg.requests.at(-1)?.body ?? {}) as { id: string }).id;
  return { r, id };
};

beforeEach(() => sheet.reset());
afterEach(() => {
  jest.useRealTimers();
});

describe("[stack 1] Register with a fee and card payments opens the pay step over the child page", () => {
  it("[kids, link, form] -> dismissTo(kids), push(child?registered=R), push(pay?…&from=register) -> [kids, child?registered=R, pay]", async () => {
    const { r, id } = await register({ amountCents: 15000, cardPayments: true });
    expect(calls(r).map((c) => c.method)).toEqual(["dismissTo", "push", "push"]);
    const stack = applyNav([KIDS, LINK, FORM], calls(r)).map(canon);
    expect(stack).toEqual([
      KIDS,
      `${CHILD}?registered=${id}`,
      canon(`${CHILD}/pay?registrationId=${id}&from=register`),
    ]);
  });
});

describe("[stack 2] Pay later", () => {
  it("[kids, child?registered=R, pay] + Pay later -> [kids, child?registered=R], and the child page focuses its after-Register card", async () => {
    const api = guardianApi();
    const r = await openPay(api);
    await press(r, "pay-step-later");
    const before = [KIDS, `${CHILD}?registered=${FEE.regLeo}`, payHref("register")];
    expect(applyNav(before, calls(r))).toEqual(before.slice(0, 2));
    // the page under it: the registered card takes focus on opening and again on coming back
    const page = await renderApp(<ChildProfile />, {
      api,
      params: { childId: ID.c1, registered: FEE.regLeo },
    });
    expect(page.focus.testID()).toBe("child-registered-banner");
    await page.nav.refocus();
    expect(page.focus.testID()).toBe("child-registered-banner");
  });

  it("Back (the header) is the same as Pay later: [kids, child?registered=R]", async () => {
    const r = await openPay();
    await r.nav.requestBack();
    expect(r.nav.left).toBe(true);
    const before = [KIDS, `${CHILD}?registered=${FEE.regLeo}`, payHref("register")];
    expect(applyNav(before, [BACK])).toEqual(before.slice(0, 2));
  });
});

describe("[stack 2b] the after-Register line clears on blur (009), except for the push to the pay step", () => {
  const openChild = () =>
    renderApp(<ChildProfile />, {
      api: guardianApi(),
      params: { childId: ID.c1, registered: FEE.regLeo },
    });
  const bannerFocuses = (r: { focus: { history(): string[] } }) =>
    r.focus.history().filter((id) => id === "child-registered-banner").length;

  it("Register marks the push to the pay step", async () => {
    const { id } = await register({ amountCents: 15000, cardPayments: true });
    expect(payAfterRegisterPending(id)).toBe(true);
  });

  it("Register -> pay step -> Pay later: the line is still there and takes focus again", async () => {
    const r = await openChild();
    expect(bannerFocuses(r)).toBe(1);
    markPayAfterRegister(FEE.regLeo); // what the form does just before pushing the pay step
    await setScreenFocused(false);
    await setScreenFocused(true);
    expect(r.queryByTestId("child-registered-banner")).not.toBeNull();
    expect(bannerFocuses(r)).toBeGreaterThan(1);
    expect(r.focus.testID()).toBe("child-registered-banner");
  });

  it("Register -> another page (Invite a guardian) -> Back: no line, and focus is not moved to it", async () => {
    const r = await openChild();
    await press(r, "child-invite");
    await setScreenFocused(false);
    await setScreenFocused(true);
    expect(r.queryByTestId("child-registered-banner")).toBeNull();
    expect(bannerFocuses(r)).toBe(1);
  });
});

describe("[stack 3] no fee, or no card payments: Register is as 009", () => {
  it.each([
    ["no fee", null],
    ["cardPayments false", { amountCents: 15000, cardPayments: false }],
  ])("%s -> [kids, child?registered=R], no pay push", async (_name, fee) => {
    const { r, id } = await register(fee);
    expect(calls(r).map((c) => c.method)).toEqual(["dismissTo", "push"]);
    expect(applyNav([KIDS, LINK, FORM], calls(r))).toEqual([KIDS, `${CHILD}?registered=${id}`]);
  });
});

describe("[stack 4] from the child page", () => {
  it("[kids, child] + Pay $150 -> [kids, child, pay?from=child]", async () => {
    const r = await renderApp(<ChildProfile />, { api: guardianApi(), params: { childId: ID.c1 } });
    await press(r, `child-season-pay-${FEE.regLeo}`);
    expect(applyNav([KIDS, CHILD], calls(r)).map(canon)).toEqual([KIDS, CHILD, payHref("child")]);
  });

  it("Back from the step returns to the row's Pay $150 (focus)", async () => {
    const r = await renderApp(<ChildProfile />, { api: guardianApi(), params: { childId: ID.c1 } });
    await press(r, `child-season-pay-${FEE.regLeo}`);
    await r.nav.refocus();
    expect(r.focus.testID()).toBe(`child-season-pay-${FEE.regLeo}`);
  });

  it("Done after `Paid. Thank you.` -> [kids, child], and the child page focuses the row's status line", async () => {
    const api = guardianApi();
    const page = await renderApp(<ChildProfile />, { api, params: { childId: ID.c1 } });
    await press(page, `child-season-pay-${FEE.regLeo}`);
    // the payment goes through on the pay step
    sheet.next("completed", () => api.fees.webhookPaid(ID.c1, FEE.regLeo));
    const r = await openPay(api, "child");
    await press(r, "pay-step-pay");
    await r.settle();
    await press(r, "pay-step-done");
    expect(applyNav([KIDS, CHILD, payHref("child")], calls(r))).toEqual([KIDS, CHILD].map(canon));
    // back on the child page, the read is fresh and the row has no Pay button any more: focus goes to its status line
    await act(async () => {
      await page.queryClient.invalidateQueries();
    });
    await page.nav.refocus();
    // The focus observer is global and belongs to the render made last (the pay step's), so its spy hears the child page's focus too.
    expect(r.focus.testID()).toBe(`child-season-fee-${FEE.regLeo}`);
  });
});

describe("[stack 5] `Payment sent …`", () => {
  it("[kids, child, pay?from=child] + the window passes without Stripe's confirmation -> [kids, child]", async () => {
    const api = guardianApi();
    sheet.next("completed");
    const r = await openPay(api, "child");
    jest.useFakeTimers();
    await act(async () => {
      fireEvent.press(r.byTestId("pay-step-pay"));
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(12_000);
    });
    expect(applyNav([KIDS, CHILD, payHref("child")], calls(r)).map(canon)).toEqual([KIDS, CHILD]);
  });
});

describe("[stack 6] the child was removed from me while the step was open", () => {
  it("404 from the start route -> [kids] (018's child-gone handling: dismissTo kids), the sentence announced", async () => {
    const api = guardianApi();
    const r = await openPay(api, "child");
    api.fail("POST", /\/payments$/, { status: 404, code: "not_found" });
    await press(r, "pay-step-pay");
    expect(r.announcements.join(" ")).toMatch(/You no longer have access to Leo/);
    expect(applyNav([KIDS, CHILD, payHref("child")], calls(r)).map(canon)).toEqual([KIDS]);
  });
});

describe("[stack 12] the Kids tab re-pressed on the pay step", () => {
  it.each(["register", "child"] as const)(
    "from=%s: leaving via the tab is never held back, in the ready state or while the sheet is open",
    async (from) => {
      const api = guardianApi();
      const r = await openPay(api, from);
      markLeavingViaTab();
      await r.nav.requestBack();
      expect(r.nav.left).toBe(true);
      expect(r.queryByTestId("discard-dialog")).toBeNull();
      // the navigator pops the Kids stack to its root; nothing the step did adds a route
      expect(
        applyNav([KIDS, CHILD, payHref(from)], [{ method: "dismissAll", href: null }]),
      ).toEqual([KIDS]);
    },
  );

  it("switching to another tab and back leaves the step in place and sends nothing", async () => {
    const api = guardianApi();
    const r = await openPay(api, "child");
    await r.nav.refocus();
    expect(r.queryByTestId("pay-step-pay")).not.toBeNull();
    expect(api.callsTo("POST", /\/payments$/)).toHaveLength(0);
    expect(calls(r)).toEqual([]); // a refocus is not a navigation
  });
});

describe("[stack 13] 410: the registration ended", () => {
  it("[kids, child, pay] -> back() -> [kids, child]; the child page no longer lists the row", async () => {
    const api = guardianApi();
    const r = await openPay(api, "child");
    // The registration ends while the step is open, before the refetch the 410 triggers answers: the 410 and the refetch's
    // "no longer listed" both want to leave, and only ONE back() may happen (a second would pop the child page too).
    api.fees.end(FEE.regLeo);
    await press(r, "pay-step-pay");
    expect(calls(r).filter((c) => c.method === "back")).toHaveLength(1);
    expect(applyNav([KIDS, CHILD, payHref("child")], calls(r)).map(canon)).toEqual([KIDS, CHILD]);
    const page = await renderApp(<ChildProfile />, { api, params: { childId: ID.c1 } });
    expect(page.queryByTestId(`child-season-fee-${FEE.regLeo}`)).toBeNull();
    expect(page.queryByTestId(`child-season-pay-${FEE.regLeo}`)).toBeNull();
  });
});
