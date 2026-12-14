import { describe, expect, it } from "vitest";
import {
  childFeeLines,
  feeStatusLabel,
  feeStatusTone,
  formatMoney,
  parseMoneyInput,
  paymentSummary,
} from "../src/fees.js";

// 013 (specs/013-registration-fees T007; contracts/api.md §7 wording, research R21 and R23, spec "Changed after approval" 1 and 5).
//
// Signatures assumed (contracts/api.md does not give them; the implementer may rename, tell the tester):
//   parseMoneyInput(text): { ok: true, cents: number | null } | { ok: false }   ("" -> { ok: true, cents: null })
//   paymentSummary(rows, feeCents): rows are `app.season_payment_rows` facts { status, netPaidCents, refundedCents }
//   feeStatusLabel(status) / feeStatusTone(status)
//   childFeeLines(fee: ChildRegistrationFee, orgName): string[]   (the status line(s) of the child page row; the Pay button is not a line)

const ORG = "Boerne Youth Chargers";

describe("formatMoney [R21, contracts §7 Money]", () => {
  it.each([
    [100, "$1"],
    [15000, "$150"],
    [15050, "$150.50"],
    [615000, "$6,150"],
    [200000, "$2,000"],
    [101, "$1.01"],
    [15005, "$150.05"],
  ])("%i -> %s", (cents, text) => {
    expect(formatMoney(cents)).toBe(text);
  });
});

describe("parseMoneyInput [R21, A2 error box: $1 to $2,000, at most two decimals]", () => {
  it.each([
    ["150", 15000],
    ["150.5", 15050],
    ["150.50", 15050],
    ["$150.50", 15050],
    ["$150", 15000],
    ["1", 100],
    ["2000", 200000],
    ["  150  ", 15000],
  ])("accepts %j as %i cents", (text, cents) => {
    expect(parseMoneyInput(text)).toEqual({ ok: true, cents });
  });
  it.each(["150.505", "0.99", "2000.01", "abc", "1e3", "-5", "15 0", "0"])("refuses %j", (text) => {
    expect(parseMoneyInput(text)).toEqual({ ok: false });
  });
  it("empty clears the fee: ok with null cents", () => {
    expect(parseMoneyInput("")).toEqual({ ok: true, cents: null });
    expect(parseMoneyInput("   ")).toEqual({ ok: true, cents: null });
  });
  it("is exact where floating point is not (never parseFloat x 100)", () => {
    // 1.15 * 100 = 114.99999999999999 and 0.29 * 100 = 28.999999999999996 in IEEE doubles.
    expect(parseMoneyInput("1.15")).toEqual({ ok: true, cents: 115 });
    expect(parseMoneyInput("8.20")).toEqual({ ok: true, cents: 820 });
    expect(parseMoneyInput("1000.29")).toEqual({ ok: true, cents: 100029 });
  });
});

describe("paymentSummary [spec 'Changed after approval' 1 as amended, R23, M13, AS-15]", () => {
  const FEE = 15000;
  const card = { status: "paid", netPaidCents: 15000, refundedCents: 0 } as const;
  // Fixture: the spec's rule and the obvious alternatives give different answers.
  const rows = [
    card,
    card,
    // Paid row with a $50 partial refund: net 15000 - 5000 = 10000, refunded 5000. Not in the Refunded total (M13).
    { status: "paid", netPaidCents: 10000, refundedCents: 5000 },
    // Standing mark made when the fee was $120: it counts at the fee when marked (12000), not at today's 15000.
    { status: "paid", netPaidCents: 12000, refundedCents: 0 },
    { status: "unpaid", netPaidCents: 0, refundedCents: 0 },
    { status: "unpaid", netPaidCents: 0, refundedCents: 0 },
    { status: "unpaid", netPaidCents: 0, refundedCents: 0 },
    // Refunded row: the whole card payment was refunded.
    { status: "refunded", netPaidCents: 0, refundedCents: 15000 },
  ] as const;
  it("paid = count and sum of net paid of paid rows", () => {
    // 15000 + 15000 + 10000 + 12000 = 52000 over 4 rows
    expect(paymentSummary(rows, FEE).paid).toEqual({ count: 4, totalCents: 52000 });
  });
  it("unpaid owed = count x the current fee", () => {
    // 3 x 15000 = 45000
    expect(paymentSummary(rows, FEE).unpaid).toEqual({ count: 3, owedCents: 45000 });
    // the fee changes: unpaid rows owe the new amount (spec owner answer 2026-12-13)
    expect(paymentSummary(rows, 17500).unpaid).toEqual({ count: 3, owedCents: 52500 });
  });
  it("refunded = rows in status refunded and their refunds only; a partial refund on a Paid row is not counted (M13)", () => {
    // Σ over refunded-status rows only = 15000 (the all-rows sum, 20000, is the wrong rule).
    expect(paymentSummary(rows, FEE).refunded).toEqual({ count: 1, totalCents: 15000 });
  });
  it("no rows is all zeros; no fee owes nothing", () => {
    expect(paymentSummary([], FEE)).toEqual({
      paid: { count: 0, totalCents: 0 },
      unpaid: { count: 0, owedCents: 0 },
      refunded: { count: 0, totalCents: 0 },
    });
    expect(paymentSummary(rows, null).unpaid).toEqual({ count: 3, owedCents: 0 });
  });
});

describe("fee status labels and tones [contracts §7 Child page row, FR-010]", () => {
  it("Paid neutral, Unpaid warning, Refunded info", () => {
    expect(feeStatusLabel("paid")).toBe("Paid");
    expect(feeStatusLabel("unpaid")).toBe("Unpaid");
    expect(feeStatusLabel("refunded")).toBe("Refunded");
    expect(feeStatusTone("paid")).toBe("neutral");
    expect(feeStatusTone("unpaid")).toBe("warning");
    expect(feeStatusTone("refunded")).toBe("info");
  });
});

describe("childFeeLines [FR-010, AS-11..AS-14, 'Changed after approval' 5, H2]", () => {
  const base = {
    status: "unpaid",
    amountCents: 15000,
    paid: null,
    refunded: null,
    can: { pay: true },
  } as const;
  it("unpaid, can pay: season fee, not paid yet", () => {
    expect(childFeeLines(base, ORG)).toEqual(["Season fee $150, not paid yet."]);
  });
  it("unpaid, cannot pay in the app: pay the org directly", () => {
    expect(childFeeLines({ ...base, can: { pay: false } }, ORG)).toEqual([
      `Season fee $150. Pay ${ORG} directly.`,
    ]);
  });
  it("paid by card: amount and date", () => {
    expect(
      childFeeLines(
        {
          ...base,
          status: "paid",
          paid: { via: "card", amountCents: 15000, on: "2027-07-10" },
          can: { pay: false },
        },
        ORG,
      ),
    ).toEqual(["Paid $150 on Jul 10, 2027"]);
  });
  it("two $150 card payments read Paid $150 on the first date: the amount is paid.amountCents, the first payment's (H2)", () => {
    // Fee since changed to $175 and a second $150 payment exists; the line follows `paid`, never the current fee or a sum.
    expect(
      childFeeLines(
        {
          ...base,
          amountCents: 17500,
          status: "paid",
          paid: { via: "card", amountCents: 15000, on: "2027-07-10" },
          can: { pay: false },
        },
        ORG,
      ),
    ).toEqual(["Paid $150 on Jul 10, 2027"]);
  });
  it("a card amount that differs from the fee shows the card amount", () => {
    expect(
      childFeeLines(
        {
          ...base,
          amountCents: 17500,
          status: "paid",
          paid: { via: "card", amountCents: 12000, on: "2027-07-10" },
          can: { pay: false },
        },
        ORG,
      ),
    ).toEqual(["Paid $120 on Jul 10, 2027"]);
  });
  it("paid to the org (a mark): never the amount, who or the note", () => {
    expect(
      childFeeLines(
        {
          ...base,
          status: "paid",
          paid: { via: "org", amountCents: null, on: "2027-07-11" },
          can: { pay: false },
        },
        ORG,
      ),
    ).toEqual([`Paid to ${ORG} on Jul 11, 2027`]);
  });
  it("partial refund on a paid row: the paid line, then Refunded $50 of $150", () => {
    expect(
      childFeeLines(
        {
          ...base,
          status: "paid",
          paid: { via: "card", amountCents: 15000, on: "2027-07-10" },
          refunded: { amountCents: 5000, cardAmountCents: 15000, on: "2027-07-20" },
          can: { pay: false },
        },
        ORG,
      ),
    ).toEqual(["Paid $150 on Jul 10, 2027", "Refunded $50 of $150"]);
  });
  it("fully refunded: the org refunded the amount on the date", () => {
    expect(
      childFeeLines(
        {
          ...base,
          status: "refunded",
          paid: null,
          refunded: { amountCents: 15000, cardAmountCents: 15000, on: "2027-07-20" },
          can: { pay: false },
        },
        ORG,
      ),
    ).toEqual([`${ORG} refunded $150 on Jul 20, 2027`]);
  });
  it("fee cleared after a payment (amountCents null) still reads the paid line", () => {
    expect(
      childFeeLines(
        {
          ...base,
          amountCents: null,
          status: "paid",
          paid: { via: "card", amountCents: 15000, on: "2027-07-10" },
          can: { pay: false },
        },
        ORG,
      ),
    ).toEqual(["Paid $150 on Jul 10, 2027"]);
  });
});
