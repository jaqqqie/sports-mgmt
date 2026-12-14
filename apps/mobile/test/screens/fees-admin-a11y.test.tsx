/**
 * [T115, Principle XI] The admin fee screens by name and role: each control is a button with its visible words as its name, headings are
 * headings, the Payments summary is one stop that speaks one phrase per count, the filters say which is selected, the history reads as one
 * line per entry, and focus lands where navigation.md §4 says after each sheet. (The 2x text cap, 44 pt targets and light/dark/iPad passes are
 * `itIsAccessibleLargest` in each screen's own test file.)
 */
import { describe, expect, it } from "@jest/globals";
import Season from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/index";
import Payment from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/payments/[registrationId]";
import Payments from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/payments/index";
import { press } from "../_support";
import { feesAdminApi, PAY } from "../fake-api/fees-admin";
import { renderApp } from "../render";

const params = { orgId: PAY.org, seasonId: PAY.season };
const role = (r: { byTestId: (id: string) => { props: Record<string, unknown> } }, id: string) =>
  r.byTestId(id).props.accessibilityRole ?? r.byTestId(id).props.role;
const name = (r: { byTestId: (id: string) => { props: Record<string, unknown> } }, id: string) =>
  r.byTestId(id).props.accessibilityLabel;

describe("[XI] the Fees card", () => {
  it("heading is a header; the buttons are buttons named by their words", async () => {
    const r = await renderApp(<Season />, { api: feesAdminApi(), params });
    expect(role(r, "fees-heading")).toBe("header");
    expect(role(r, "fees-who-paid")).toBe("button");
    expect(name(r, "fees-who-paid")).toBe("Who has paid");
    expect(role(r, "fees-set")).toBe("button");
    expect(name(r, "fees-set")).toBe("Change fee");
  });

  it("the Set fee sheet: the field is named `Season fee`, Save and Cancel are buttons, focus starts on the field", async () => {
    const r = await renderApp(<Season />, { api: feesAdminApi(), params });
    await press(r, "fees-set");
    expect(name(r, "set-fee-input")).toBe("Season fee");
    expect(role(r, "set-fee-save")).toBe("button");
    expect(role(r, "set-fee-cancel")).toBe("button");
    expect(r.focus.testID()).toBe("set-fee-input");
  });
});

describe("[XI] the Payments page", () => {
  it("the heading is a header; the summary is one element whose name speaks one phrase per count", async () => {
    const r = await renderApp(<Payments />, { api: feesAdminApi(), params });
    expect(role(r, "payments-heading")).toBe("header");
    expect(r.byTestId("payments-summary").props.accessible).toBe(true);
    expect(name(r, "payments-summary")).toBe(
      "Paid, 41, 6,150 dollars. Unpaid, 17, 2,550 dollars owed. Refunded, 1, 150 dollars",
    );
  });

  it("the filters are buttons that say which is selected; a row is a button named by the child and what it says", async () => {
    const r = await renderApp(<Payments />, { api: feesAdminApi(), params });
    expect(role(r, "payments-filter-unpaid")).toBe("button");
    expect(r.byTestId("payments-filter-unpaid").props.accessibilityState).toMatchObject({
      selected: true,
    });
    expect(r.byTestId("payments-filter-paid").props.accessibilityState).toMatchObject({
      selected: false,
    });
    expect(role(r, `payments-row-${PAY.leo}`)).toBe("button");
    expect(name(r, `payments-row-${PAY.leo}`)).toBe("Leo Ortega, 3rd–4th · registered Jun 2");
  });
});

describe("[XI] the payment page", () => {
  const open = (id: string) =>
    renderApp(<Payment />, { api: feesAdminApi(), params: { ...params, registrationId: id } });

  it("the child's name is a header; the status line is one element that says the status; each history entry is one element", async () => {
    const r = await open(PAY.ava);
    expect(role(r, "payment-heading")).toBe("header");
    expect(name(r, "payment-status")).toBe("Paid");
    expect(name(r, "payment-history-item")).toBe(
      "Marked paid (Cash) by Dana Whitfield · Jun 3, 2027. Handed to Dana at practice",
    );
    expect(role(r, "payment-undo")).toBe("button");
  });

  it("the Mark paid sheet: choices are radios saying which is chosen, the sheet opens on its heading, and Mark paid waits for a choice", async () => {
    const r = await open(PAY.leo);
    await press(r, "payment-mark");
    expect(r.focus.testID()).toBe("mark-paid-heading");
    expect(role(r, "mark-paid-heading")).toBe("header");
    expect(role(r, "mark-paid-cash")).toBe("radio");
    expect(r.byTestId("mark-paid-submit").props.accessibilityState).toMatchObject({
      disabled: true,
    });
    await press(r, "mark-paid-cheque");
    expect(r.byTestId("mark-paid-cheque").props.accessibilityState).toMatchObject({
      selected: true,
    });
    expect(r.byTestId("mark-paid-submit").props.accessibilityState).toMatchObject({
      disabled: false,
    });
  });

  it("focus after each sheet and dialog is the status line", async () => {
    const r = await open(PAY.leo);
    await press(r, "payment-mark");
    await press(r, "mark-paid-cancel");
    expect(r.focus.testID()).toBe("payment-status");
    await press(r, "payment-mark");
    await press(r, "mark-paid-cash");
    await press(r, "mark-paid-submit");
    expect(r.focus.testID()).toBe("payment-status");
    await press(r, "payment-undo");
    await press(r, "payment-undo-cancel");
    expect(r.focus.testID()).toBe("payment-status");
  });
});
