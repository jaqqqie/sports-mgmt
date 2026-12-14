/**
 * [US1-AS8, US1-AS9, US1-AS10, US1-AS11, FR-005, FR-009, R18] The pay step (`@/app/(tabs)/kids/[childId]/pay`, params `{ childId, registrationId, from }`).
 * Wording (contracts/api.md §7): heading `Leo is signed up for Fall 2027` (from=register) or `Pay Leo's Fall 2027 fee` (from=child); `<Division> · <Org>`
 * (`Needs a division` when null); `Season fee $150`; `Card details go to Stripe, not to this app.`; `Pay $150`, `Pay later`;
 * `Leo stays registered either way. You can pay any time from Leo's page.`; `Confirming…`; `Paid. Thank you.` + Done; `Payment sent. It will show as Paid once
 * Stripe confirms it.`; refusals `This fee is already paid.` and `Card payments aren't available right now. Pay <Org> directly.`; a provider failure and
 * offline show 014's error box with Try again (`banner-retry`); a decline or cancel returns to the ready state with no message.
 * Test ids (navigation.md §6): pay-step, pay-step-heading, pay-step-division, pay-step-fee, pay-step-pay, pay-step-later, pay-step-result, pay-step-done, pay-step-error.
 * The states (plan "Flows"): ready -> starting -> sheet -> confirming (polls the child's registrations) -> paid | sent. The attempt id is made once per mount.
 * Navigation-stack cases 6 and 13 are in `fees-stack.test.tsx`; their screen-level half (the call made, the sentence announced) is here.
 */
import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { act, fireEvent, waitFor, within } from "@testing-library/react-native";
import Pay from "@/app/(tabs)/kids/[childId]/pay";
import { allText, itIsAccessibleLargest, press, textOf } from "../_support";
import { childReg, FEE, feesGuardianApi, paidByCard, unpaidFee } from "../fake-api/fees-guardian";
import { ORG_NAME } from "../fake-api/registrations";
import { aliceMe, c1AsAlice, ID } from "../fixtures";
import { sheet } from "../mocks/paymentSheet";
import { renderApp } from "../render";

jest.mock("@/features/fees/paymentSheet", () => require("../mocks/paymentSheet"));

const leo = () => c1AsAlice({ firstName: "Leo", preferredName: null });
const apiWith = (items: Record<string, unknown>[] = [childReg()], cardPayments = true) =>
  feesGuardianApi(
    { me: aliceMe, children: [leo()], activity: { [ID.c1]: [] } },
    { items: { [ID.c1]: items }, cardPayments },
  );
const open = (api = apiWith(), from: "register" | "child" = "register") =>
  renderApp(<Pay />, {
    api,
    params: { childId: ID.c1, registrationId: FEE.regLeo, from },
  });
const startBodies = (api: ReturnType<typeof apiWith>) =>
  api.callsTo("POST", /\/payments$/).map((c) => c.body as { attemptId: string });

beforeEach(() => sheet.reset());
afterEach(() => {
  jest.useRealTimers();
});

describe("[US1-AS8] the ready step", () => {
  it("after Register: focuses the heading `Leo is signed up for Fall 2027`; division and org, the fee, the Stripe sentence, both buttons and the stays-registered line", async () => {
    const r = await open();
    expect(r.queryByTestId("pay-step")).not.toBeNull();
    expect(r.focus.testID()).toBe("pay-step-heading");
    expect(textOf(r.byTestId("pay-step-heading"))).toBe("Leo is signed up for Fall 2027");
    expect(textOf(r.byTestId("pay-step-division"))).toBe(`3rd–4th · ${ORG_NAME}`);
    expect(textOf(r.byTestId("pay-step-fee"))).toBe("Season fee $150");
    expect(allText(r)).toContain("Card details go to Stripe, not to this app.");
    expect(textOf(r.byTestId("pay-step-pay"))).toBe("Pay $150");
    expect(textOf(r.byTestId("pay-step-later"))).toBe("Pay later");
    expect(allText(r)).toContain(
      "Leo stays registered either way. You can pay any time from Leo's page.",
    );
  });

  it("from the child page: the heading is `Pay Leo's Fall 2027 fee` and takes focus", async () => {
    const r = await open(apiWith(), "child");
    expect(textOf(r.byTestId("pay-step-heading"))).toBe("Pay Leo's Fall 2027 fee");
    expect(r.focus.testID()).toBe("pay-step-heading");
  });

  it("a registration with no division reads `Needs a division · <Org>`; the amount is the current fee in cents ($150.50)", async () => {
    const r = await open(
      apiWith([childReg({ division: null, fee: unpaidFee({ amountCents: 15050 }) })]),
    );
    expect(textOf(r.byTestId("pay-step-division"))).toBe(`Needs a division · ${ORG_NAME}`);
    expect(textOf(r.byTestId("pay-step-fee"))).toBe("Season fee $150.50");
    expect(textOf(r.byTestId("pay-step-pay"))).toBe("Pay $150.50");
  });

  it("Pay later goes back (to the child page) and starts nothing", async () => {
    const api = apiWith();
    const r = await open(api);
    await press(r, "pay-step-later");
    expect(r.router.wentBack()).toBe(true);
    expect(api.callsTo("POST", /\/payments$/)).toHaveLength(0);
  });

  it("a registration already Paid when the step opens offers no Pay and says `This fee is already paid.`", async () => {
    const r = await open(apiWith([childReg({ fee: paidByCard() })]));
    expect(r.queryByTestId("pay-step-pay")).toBeNull();
    expect(allText(r)).toContain("This fee is already paid.");
  });
});

describe("[US1-AS9, FR-005] paying", () => {
  it("Pay $150 starts one payment with an attempt id, hands Stripe's values to the sheet, then confirms from the registrations read: `Paid. Thank you.` + Done (back)", async () => {
    const api = apiWith();
    sheet.next("completed", () => api.fees.webhookPaid(ID.c1, FEE.regLeo));
    const r = await open(api);
    await press(r, "pay-step-pay");
    const [body] = startBodies(api);
    expect(body?.attemptId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    );
    expect(Object.keys(body ?? {})).toEqual(["attemptId"]); // no amount from the client (FR-009: the server decides)
    expect(sheet.presented).toEqual([
      {
        publishableKey: "pk_test_sm_fake",
        accountId: "acct_fake_1",
        paymentIntentClientSecret: "pi_fake_1_secret_abc",
        merchantDisplayName: ORG_NAME,
      },
    ]);
    await waitFor(() => expect(textOf(r.byTestId("pay-step-result"))).toBe("Paid. Thank you."), {
      timeout: 6000,
    });
    expect(r.focus.testID()).toBe("pay-step-result");
    await press(r, "pay-step-done");
    expect(r.router.wentBack()).toBe(true);
  });

  it("[FR-005] the sheet saying `completed` is not Paid: until the registrations read says paid the step says `Confirming…` and never `Paid`", async () => {
    const api = apiWith();
    sheet.next("completed"); // Stripe's webhook has not arrived
    const r = await open(api);
    await press(r, "pay-step-pay");
    expect(textOf(r.byTestId("pay-step-result"))).toBe("Confirming…");
    expect(r.focus.testID()).toBe("pay-step-result");
    expect(allText(r)).not.toMatch(/Paid\. Thank you/);
    expect(r.queryByTestId("pay-step-done")).toBeNull();
    // now the webhook arrives: the next read says paid
    api.fees.webhookPaid(ID.c1, FEE.regLeo);
    await waitFor(() => expect(textOf(r.byTestId("pay-step-result"))).toBe("Paid. Thank you."), {
      timeout: 6000,
    });
  });

  it("if Stripe's confirmation has not arrived after the polling window: `Payment sent. It will show as Paid once Stripe confirms it.` and back to the child page (poll every 2 s up to 10 s: unmeasured, plan)", async () => {
    const api = apiWith();
    sheet.next("completed");
    const r = await open(api);
    jest.useFakeTimers();
    await act(async () => {
      fireEvent.press(r.byTestId("pay-step-pay"));
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(12_000);
    });
    expect(allText(r)).toContain("Payment sent. It will show as Paid once Stripe confirms it.");
    expect(allText(r)).not.toMatch(/Paid\. Thank you/);
    expect(r.router.wentBack()).toBe(true);
  });

  it("[US1-AS10] cancelling the sheet: back on the ready step, Pay focused, no message, nothing recorded as paid", async () => {
    const api = apiWith();
    sheet.next("canceled");
    const r = await open(api);
    await press(r, "pay-step-pay");
    expect(r.queryByTestId("pay-step-pay")).not.toBeNull();
    expect(r.queryByTestId("pay-step-error")).toBeNull();
    expect(r.queryByTestId("pay-step-result")).toBeNull();
    expect(r.focus.testID()).toBe("pay-step-pay");
    expect(allText(r)).not.toMatch(/declined|failed|Paid\. Thank you/i);
    expect(r.router.wentBack()).toBe(false);
  });

  it("[US1-AS10] a declined card (the sheet fails) is the same: ready again, no message of ours (Stripe's sheet showed the decline), Pay focused", async () => {
    const r = await open();
    sheet.next("failed");
    await press(r, "pay-step-pay");
    expect(r.queryByTestId("pay-step-pay")).not.toBeNull();
    expect(r.queryByTestId("pay-step-error")).toBeNull();
    expect(allText(r)).not.toContain("Your card was declined.");
    expect(r.focus.testID()).toBe("pay-step-pay");
  });

  it("the attempt id is made once per mount: Pay, cancel, Pay again sends the same id (the server replays it); a new mount makes a new one", async () => {
    const api = apiWith();
    sheet.next("canceled");
    sheet.next("canceled");
    const r = await open(api);
    await press(r, "pay-step-pay");
    await press(r, "pay-step-pay");
    const ids = startBodies(api).map((b) => b.attemptId);
    expect(ids).toHaveLength(2);
    expect(ids[1]).toBe(ids[0]);
    expect(api.fees.newStarts()).toBe(1);
    expect(api.fees.replays()).toBe(1);
    await r.view.unmount();
    sheet.next("canceled");
    const again = await open(api);
    await press(again, "pay-step-pay");
    expect(startBodies(api).at(-1)?.attemptId).not.toBe(ids[0]);
  });
});

describe("[US1-AS9] refusals before the sheet", () => {
  it("fee_already_paid (409): `This fee is already paid.`, no sheet", async () => {
    const api = apiWith();
    api.fail("POST", /\/payments$/, { status: 409, code: "fee_already_paid" });
    const r = await open(api);
    await press(r, "pay-step-pay");
    expect(allText(r)).toContain("This fee is already paid.");
    expect(sheet.presented).toHaveLength(0);
  });

  it("card_payments_unavailable (409): `Card payments aren't available right now. Pay Boerne Youth Chargers directly.`", async () => {
    const api = apiWith();
    api.fail("POST", /\/payments$/, { status: 409, code: "card_payments_unavailable" });
    const r = await open(api);
    await press(r, "pay-step-pay");
    expect(allText(r)).toContain(
      `Card payments aren't available right now. Pay ${ORG_NAME} directly.`,
    );
    expect(sheet.presented).toHaveLength(0);
  });

  it("payment_provider_failed (502): 014's error box with Try again, not a sentence of ours; Try again asks again with the same attempt id", async () => {
    const api = apiWith();
    api.fail("POST", /\/payments$/, { status: 502, code: "payment_provider_failed" });
    const r = await open(api);
    await press(r, "pay-step-pay");
    expect(r.view.queryAllByTestId("banner-retry")).toHaveLength(1);
    expect(sheet.presented).toHaveLength(0);
    sheet.next("canceled");
    await press(r, "banner-retry");
    const ids = startBodies(api).map((b) => b.attemptId);
    expect(ids).toHaveLength(2);
    expect(ids[1]).toBe(ids[0]);
    expect(sheet.presented).toHaveLength(1);
  });

  it("offline: the same error box with Try again; no sheet; nothing recorded", async () => {
    const api = apiWith();
    const r = await open(api);
    api.setOffline(true);
    await press(r, "pay-step-pay");
    expect(r.view.queryAllByTestId("banner-retry").length).toBeGreaterThan(0);
    expect(sheet.presented).toHaveLength(0);
  });
});

describe("[R18, 014] reads and endings", () => {
  const heldGet = (api: ReturnType<typeof apiWith>) => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const inner = api.handle.bind(api);
    api.handle = async (input, init) => {
      const p = new URL(String(input), "http://fake.test").pathname;
      if ((init?.method ?? "GET") === "GET" && /\/registrations$/.test(p)) await gate;
      return inner(input, init);
    };
    return release;
  };

  it("while the child's registrations load: one `Loading` placeholder, no Pay button; then the step", async () => {
    const api = apiWith();
    const release = heldGet(api);
    const r = await open(api);
    expect(r.view.queryAllByLabelText("Loading")).toHaveLength(1);
    expect(r.queryByTestId("pay-step-pay")).toBeNull();
    await act(async () => {
      release();
    });
    await r.settle();
    expect(r.queryByTestId("pay-step-pay")).not.toBeNull();
    expect(r.view.queryAllByLabelText("Loading")).toHaveLength(0);
  });

  it("a failed read shows the error box with Try again, not the step", async () => {
    const api = apiWith();
    api.fail("GET", /\/registrations$/, "network", Number.POSITIVE_INFINITY);
    const r = await open(api);
    expect(r.view.queryAllByTestId("banner-retry").length).toBeGreaterThan(0);
    expect(r.queryByTestId("pay-step-pay")).toBeNull();
  });

  it("[stack 13] 410 from the start route (the registration ended while the step was open): back to the child page, no sheet", async () => {
    const api = apiWith();
    const r = await open(api);
    api.fail("POST", /\/payments$/, { status: 410, code: "gone" });
    await press(r, "pay-step-pay");
    expect(r.router.wentBack()).toBe(true);
    expect(sheet.presented).toHaveLength(0);
    // the child page's read no longer lists it
    api.fees.end(FEE.regLeo);
    const res = (await api.handle(`http://fake/v1/children/${ID.c1}/registrations`)) as {
      json(): Promise<{ items: unknown[] }>;
    };
    expect((await res.json()).items).toHaveLength(0);
  });

  it("[stack 6] 404 from the start route (the child was removed from me): 018's child-gone handling, the sentence announced", async () => {
    const api = apiWith();
    const r = await open(api);
    api.fail("POST", /\/payments$/, { status: 404, code: "not_found" });
    await press(r, "pay-step-pay");
    expect(r.announcements.join(" ")).toMatch(/You no longer have access to Leo/);
    expect(sheet.presented).toHaveLength(0);
  });
});

describe("[XI] accessibility", () => {
  itIsAccessibleLargest("[US1-AS8]", "the pay step", (v) =>
    renderApp(<Pay />, {
      api: apiWith(),
      params: { childId: ID.c1, registrationId: FEE.regLeo, from: "register" },
      ...v,
    }),
  );

  it("the status result is announced to a screen reader (a live region or focus), not only drawn", async () => {
    const api = apiWith();
    sheet.next("completed");
    const r = await open(api);
    await press(r, "pay-step-pay");
    const result = r.byTestId("pay-step-result");
    expect(
      result.props.accessibilityLiveRegion ?? result.props["aria-live"] ?? r.focus.testID(),
    ).toBeTruthy();
    expect(within(result).queryAllByText(/Confirming/).length).toBeGreaterThan(0);
  });
});

describe("[converge 4, 5] the step says what is true now", () => {
  it("no fee any more: `This season has no fee to pay.`, no Pay button, no Stripe sentence", async () => {
    const r = await open(apiWith([childReg({ fee: null })]));
    expect(allText(r)).toContain("This season has no fee to pay.");
    expect(r.queryByTestId("pay-step-pay")).toBeNull();
    expect(allText(r)).not.toContain("Card details go to Stripe");
  });

  it("unpaid but the guardian can't pay by card: `Pay <Org> directly.`, no Pay button, no Stripe sentence", async () => {
    const r = await open(apiWith([childReg({ fee: unpaidFee({ can: { pay: false } }) })]));
    expect(allText(r)).toContain(
      `Card payments aren't available right now. Pay ${ORG_NAME} directly.`,
    );
    expect(r.queryByTestId("pay-step-pay")).toBeNull();
    expect(allText(r)).not.toContain("Card details go to Stripe");
  });

  it("a sheet that could not be set up: 014's error box with Try again, and Try again asks again", async () => {
    const api = apiWith();
    const r = await open(api);
    sheet.next("setup_failed");
    await press(r, "pay-step-pay");
    expect(r.view.queryAllByTestId("banner-retry")).toHaveLength(1);
    expect(r.queryByTestId("pay-step-pay")).not.toBeNull();
    sheet.next("canceled");
    await press(r, "banner-retry");
    expect(sheet.presented).toHaveLength(2);
  });
});
