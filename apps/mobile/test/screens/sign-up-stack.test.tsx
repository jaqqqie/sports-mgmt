/**
 * 037 (A5, A6) with `stack-sim.ts`: where signing up, closing and discarding leave the stack, from every way
 * sign-up is opened. No page is ever in it twice.
 */
import { describe, expect, it } from "@jest/globals";
import { markLeavingViaTab } from "@/features/common/leaveViaTab";
import { markOpenedFrom } from "@/features/notices/origin";
import { payAfterRegisterPending } from "@/features/registration/payAfterRegister";
import { press } from "../_support";
import { CODE, REG } from "../fake-api/registrations";
import {
  expectStep,
  type Flow,
  linkApi,
  open,
  pickGrade,
  start,
  toCheck,
  watchRegistrations,
} from "../sign-up-support";
import { applyNav, routeName } from "../stack-sim";

const KIDS = "/(tabs)/kids";
const LINK = `${KIDS}/sign-up?c=${CODE}`;
const CHILD = `${KIDS}/${REG.leo}`;
const OTHER = `${KIDS}/${REG.sofia}`;
const HOME = "/(tabs)/home";
const BACK = { method: "back", href: null } as const;
const CARDS = { amountCents: 15000, cardPayments: true };
const DIRECT = { amountCents: 15000, cardPayments: false };
const calls = (r: Flow) => [...r.router.calls];
const toHome = (r: Flow) => r.router.hrefs().filter((h) => h === HOME);
const noCopies = (stack: string[]) => expect(new Set(stack.map(routeName)).size).toBe(stack.length);

async function signUp(fee: Record<string, unknown> | null) {
  const api = linkApi({ fee });
  const { sent } = watchRegistrations(api);
  const r = await open(api);
  await toCheck(r);
  await press(r, "register-submit");
  return { r, id: sent.at(-1)?.id as string };
}

const openedFrom = [
  ["a link", [KIDS, LINK]],
  ["the child's page", [KIDS, CHILD, LINK]],
  ["another child's page", [KIDS, OTHER, LINK]],
] as const;

describe.each(openedFrom)("[A6] after signing up, opened from %s", (_from, before) => {
  it("with card payments: the child's page, then the pay step", async () => {
    const { r, id } = await signUp(CARDS);
    const stack = applyNav(before, calls(r));
    expect(stack.slice(0, -1)).toEqual([KIDS, `${CHILD}?registered=${id}`]);
    expect(stack.at(-1)).toContain(`${CHILD}/pay?`);
    expect(stack.at(-1)).toContain(`registrationId=${id}`);
    noCopies(stack);
    expect(payAfterRegisterPending(id)).toBe(true);
  });

  it.each([
    ["a direct fee", DIRECT],
    ["no fee", null],
  ])("with %s: the child's page only, and Back is the Family list", async (_name, fee) => {
    const { r, id } = await signUp(fee);
    const stack = applyNav(before, calls(r));
    expect(stack).toEqual([KIDS, `${CHILD}?registered=${id}`]);
    expect(applyNav(stack, [BACK])).toEqual([KIDS]);
  });
});

describe("[A6] the guard lets the sign-up's own navigation through", () => {
  it.each([
    ["a link", null],
    ["Home's Needs you", "home"],
  ] as const)("opened from %s: nothing holds the page or goes to Home", async (_from, origin) => {
    if (origin) markOpenedFrom(CODE, origin);
    const { r } = await signUp(CARDS);
    expect(calls(r).map((c) => c.method)).toEqual(["dismissTo", "push", "push"]);
    await r.nav.requestBack("POP_TO");
    expect(r.nav.left).toBe(true);
    expect(r.queryByTestId("discard-dialog")).toBeNull();
    expect(toHome(r)).toHaveLength(0);
  });
});

/** `router.back()` in the app runs through the page's own guard; the mock only records it, so run it. */
async function expectLeft(r: Flow): Promise<void> {
  if (!r.nav.left && r.router.wentBack()) await r.nav.requestBack();
  expect(r.nav.left).toBe(true);
}
/** However the page went (a recorded back, or a held Back repeated), the page under it is what is left. */
const under = (r: Flow, before: readonly string[]) =>
  applyNav(before, r.router.wentBack() ? calls(r) : [...calls(r), BACK]);

const closeUntouched = async (r: Flow) => {
  await start(r);
  await press(r, "signup-close");
  expect(r.queryByTestId("discard-dialog")).toBeNull();
};
const closeAndDiscard = async (r: Flow) => {
  await start(r);
  await pickGrade(r, "3");
  await press(r, "signup-close");
  await press(r, "discard-confirm");
};
const backAndDiscard = async (r: Flow) => {
  await start(r);
  await pickGrade(r, "3");
  await r.nav.requestBack();
  expectStep(r, 1);
  await r.nav.requestBack();
  await press(r, "discard-confirm");
};
const ways = [
  ["Close with nothing picked", closeUntouched],
  ["Close and Discard", closeAndDiscard],
  ["Back, Back and Discard", backAndDiscard],
] as const;

describe.each(ways)("[A5] %s returns to where sign-up was opened from", (_how, leave) => {
  it.each(openedFrom)("opened from %s", async (_from, before) => {
    const r = await open();
    await leave(r);
    await expectLeft(r);
    expect(under(r, before)).toEqual(before.slice(0, -1));
    expect(toHome(r)).toHaveLength(0);
  });

  it("opened from Home's Needs you: back to Home", async () => {
    markOpenedFrom(CODE, "home");
    const r = await open();
    await leave(r);
    // Close only sends the Back: a switch of tab in the same go would leave the page behind on the Family tab.
    if (!r.nav.left) expect(toHome(r)).toHaveLength(0);
    await expectLeft(r);
    expect(toHome(r)).toHaveLength(1);
    expect(r.router.calls.map((c) => c.method)).not.toContain("push");
  });
});

describe("[A5] the Family tab pressed with a grade picked", () => {
  it("nothing is asked and the page leaves (nothing has been saved)", async () => {
    const r = await open();
    await start(r);
    await pickGrade(r, "3");
    await press(r, "signup-back");
    markLeavingViaTab();
    await r.nav.requestBack();
    expect(r.queryByTestId("discard-dialog")).toBeNull();
    expect(r.nav.left).toBe(true);
  });
});

describe("[SC-001] the link page to a saved registration", () => {
  it("takes 5 presses when the grade preselects the division", async () => {
    const api = linkApi();
    const { sent } = watchRegistrations(api);
    const r = await open(api);
    await press(r, `signup-register-${REG.leo}`);
    await press(r, "register-grade-3");
    await press(r, "register-continue");
    await press(r, "details-continue");
    await press(r, "register-submit");
    expect(sent).toHaveLength(1);
  });
});
