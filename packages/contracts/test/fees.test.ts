import { describe, expect, it } from "vitest";
import { ORG_AUDIT_ACTIONS, OrgActivityItem } from "../src/api/admin.js";
import {
  ChildRegistrationFee,
  ConnectStripeResponse,
  LinkFee,
  MarkPaidRequest,
  PaymentHistoryItem,
  PaymentRow,
  RegistrationPayment,
  SeasonFees,
  SeasonPayments,
  SetFeeRequest,
  StartPaymentResponse,
} from "../src/api/fees.js";
import { ChildRegistration, RegistrationLinkPage } from "../src/api/registrations.js";
import { PERMISSION_KEYS } from "../src/api/staff.js";
import { API_ERROR_CODES, HTTP_STATUS_BY_ERROR_CODE, SM_CODES, SM_MAPPING } from "../src/errors.js";
import { parseIncomingUrl, toInternalPath } from "../src/links.js";

// 013 (specs/013-registration-fees T006; contracts/api.md §2 schemas, §5 activity, navigation.md §1 link kinds).
// Imports `../src/api/fees.js` directly: `api/index.ts` re-exports it only once T051 lands.

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const O = uuid(1);
const S = uuid(2);
const R = uuid(3);
const cfg = { linksHost: "links.example.invalid", appScheme: "sportsmgmt" };

describe("ChildRegistrationFee [FR-008, FR-010, H2]", () => {
  const unpaid = {
    status: "unpaid",
    amountCents: 15000,
    paid: null,
    refunded: null,
    can: { pay: true },
  };
  it("unpaid, paid by card, paid to the org, partly and fully refunded round-trip", () => {
    for (const v of [
      unpaid,
      { ...unpaid, status: "paid", paid: { via: "card", amountCents: 15000, on: "2027-07-10" } },
      { ...unpaid, status: "paid", paid: { via: "org", amountCents: null, on: "2027-07-10" } },
      {
        ...unpaid,
        status: "paid",
        paid: { via: "card", amountCents: 15000, on: "2027-07-10" },
        refunded: { amountCents: 5000, cardAmountCents: 15000, on: "2027-07-20" },
      },
      {
        ...unpaid,
        status: "refunded",
        paid: null,
        refunded: { amountCents: 15000, cardAmountCents: 15000, on: "2027-07-20" },
      },
    ]) {
      expect(ChildRegistrationFee.parse(v)).toEqual(v);
    }
  });
  it("amountCents is null when the fee was cleared after a payment", () => {
    expect(
      ChildRegistrationFee.safeParse({ ...unpaid, status: "paid", amountCents: null }).success,
    ).toBe(true);
  });
  it("refuses an unknown status, a non-card/org via and a missing can", () => {
    expect(ChildRegistrationFee.safeParse({ ...unpaid, status: "owing" }).success).toBe(false);
    expect(
      ChildRegistrationFee.safeParse({
        ...unpaid,
        paid: { via: "cash", amountCents: null, on: "2027-07-10" },
      }).success,
    ).toBe(false);
    const { can: _c, ...noCan } = unpaid;
    expect(ChildRegistrationFee.safeParse(noCan).success).toBe(false);
  });
  it("ChildRegistration.fee is accepted as null and as an object, and is required", () => {
    expect(ChildRegistration.shape.fee.safeParse(null).success).toBe(true);
    expect(ChildRegistration.shape.fee.safeParse(unpaid).success).toBe(true);
    expect(ChildRegistration.shape.fee.safeParse(undefined).success).toBe(false);
  });
});

describe("LinkFee and the open RegistrationLinkPage [FR-001]", () => {
  const open = {
    state: "open",
    orgName: "Boerne Youth Chargers",
    season: {
      name: "Fall 2027",
      sport: "tackle_football",
      startDate: "2027-08-03",
      endDate: "2027-11-14",
      ageAsOf: "2027-09-01",
    },
    closeDate: "2027-07-15",
    divisions: [
      {
        id: uuid(9),
        name: "3rd–4th",
        basis: "grade",
        rangeFrom: 3,
        rangeTo: 4,
        weightLimitLb: 100,
      },
    ],
    children: [],
  };
  it("LinkFee needs a fee in range and a cardPayments flag", () => {
    expect(LinkFee.parse({ amountCents: 15000, cardPayments: true })).toEqual({
      amountCents: 15000,
      cardPayments: true,
    });
    expect(LinkFee.safeParse({ amountCents: 15000 }).success).toBe(false);
    expect(LinkFee.safeParse({ amountCents: 99, cardPayments: true }).success).toBe(false);
  });
  it("the open page accepts fee null and a fee object", () => {
    expect(RegistrationLinkPage.safeParse({ ...open, fee: null }).success).toBe(true);
    expect(
      RegistrationLinkPage.safeParse({ ...open, fee: { amountCents: 15000, cardPayments: false } })
        .success,
    ).toBe(true);
    expect(RegistrationLinkPage.safeParse({ ...open, fee: { amountCents: 15000 } }).success).toBe(
      false,
    );
  });
});

describe("fee bounds [FR-002, R21]", () => {
  it("SetFeeRequest: version null for a first fee, amount null clears", () => {
    expect(SetFeeRequest.safeParse({ expectedVersion: null, amountCents: 15000 }).success).toBe(
      true,
    );
    expect(SetFeeRequest.safeParse({ expectedVersion: 2, amountCents: null }).success).toBe(true);
    expect(SetFeeRequest.safeParse({ expectedVersion: 0, amountCents: 15000 }).success).toBe(false);
    expect(SetFeeRequest.safeParse({ expectedVersion: 1, amountCents: 1.5 }).success).toBe(false);
    // range (100..200000) is the server's 422 `fields.amountCents: "range"`, not the schema's
    expect(SetFeeRequest.safeParse({ expectedVersion: 1, amountCents: 50 }).success).toBe(true);
  });
  it("SeasonFees round-trips with and without a fee", () => {
    const base = {
      fee: {
        amountCents: 15000,
        version: 3,
        updatedAt: "2027-07-10T15:00:00.000Z",
        updatedBy: { name: "Dana Whitfield", isMe: false },
      },
      stripe: "connected",
      counts: { paid: 41, active: 55 },
      hasPayments: true,
      can: { connect: false, setFee: true, seePayments: true },
    };
    expect(SeasonFees.parse(base)).toEqual(base);
    expect(SeasonFees.safeParse({ ...base, fee: null, stripe: "not_connected" }).success).toBe(
      true,
    );
    expect(SeasonFees.safeParse({ ...base, fee: { ...base.fee, updatedBy: null } }).success).toBe(
      true,
    );
    expect(
      SeasonFees.safeParse({ ...base, fee: { ...base.fee, amountCents: 200_001 } }).success,
    ).toBe(false);
    expect(SeasonFees.safeParse({ ...base, stripe: "restricted" }).success).toBe(false);
  });
});

describe("payments page schemas [FR-009, FR-010, M13]", () => {
  const row = {
    registrationId: R,
    child: { firstName: "Leo", lastName: "Ortega" },
    divisionName: null,
    registrationStatus: "active",
    registeredOn: "2027-07-01",
    status: "paid",
    paidVia: "cheque",
    paidOn: "2027-07-10",
    refundedOn: null,
  };
  it("PaymentRow round-trips; paidVia is card|cash|cheque", () => {
    expect(PaymentRow.parse(row)).toEqual(row);
    expect(PaymentRow.safeParse({ ...row, paidVia: "org" }).success).toBe(false);
    expect(PaymentRow.safeParse({ ...row, registrationStatus: "archived" }).success).toBe(false);
  });
  it("SeasonPayments round-trips", () => {
    const v = {
      season: { id: S, name: "Fall 2027", archived: false },
      orgName: "Boerne Youth Chargers",
      feeCents: 15000,
      summary: {
        paid: { count: 41, totalCents: 615000 },
        unpaid: { count: 14, owedCents: 210000 },
        refunded: { count: 1, totalCents: 15000 },
      },
      rows: [row],
    };
    expect(SeasonPayments.parse(v)).toEqual(v);
    expect(SeasonPayments.safeParse({ ...v, feeCents: null }).success).toBe(true);
    expect(
      SeasonPayments.safeParse({
        ...v,
        summary: { ...v.summary, paid: { count: -1, totalCents: 0 } },
      }).success,
    ).toBe(false);
  });
  it("PaymentHistoryItem: card, refund, mark (with and without an undo)", () => {
    for (const v of [
      { kind: "card", amountCents: 15000, on: "2027-07-10" },
      { kind: "refund", amountCents: 5000, on: "2027-07-20" },
      {
        kind: "mark",
        method: "cash",
        note: null,
        by: "Dana Whitfield",
        on: "2027-07-10",
        undone: null,
      },
      {
        kind: "mark",
        method: "cheque",
        note: "Cheque 1042",
        by: "Dana Whitfield",
        on: "2027-07-10",
        undone: { by: "Marcus Reyes", on: "2027-07-11" },
      },
    ]) {
      expect(PaymentHistoryItem.parse(v)).toEqual(v);
    }
    expect(
      PaymentHistoryItem.safeParse({
        kind: "mark",
        method: "card",
        note: null,
        by: "x",
        on: "2027-07-10",
        undone: null,
      }).success,
    ).toBe(false);
    expect(
      PaymentHistoryItem.safeParse({ kind: "chargeback", amountCents: 1, on: "2027-07-10" })
        .success,
    ).toBe(false);
  });
  it("RegistrationPayment round-trips; status may be null (no fee)", () => {
    const v = {
      registrationId: R,
      seasonName: "Fall 2027",
      child: { firstName: "Leo", lastName: "Ortega" },
      divisionName: "3rd–4th",
      registrationStatus: "active",
      feeCents: 15000,
      status: "paid",
      paidTwice: false,
      history: [{ kind: "card", amountCents: 15000, on: "2027-07-10" }],
      can: { markPaid: false, undoMark: false },
    };
    expect(RegistrationPayment.parse(v)).toEqual(v);
    expect(RegistrationPayment.safeParse({ ...v, status: null, feeCents: null }).success).toBe(
      true,
    );
    expect(RegistrationPayment.safeParse({ ...v, paidTwice: undefined }).success).toBe(false);
  });
});

describe("MarkPaidRequest [FR-011, AS-16]", () => {
  it("trims the note", () => {
    expect(MarkPaidRequest.parse({ method: "cash", note: "  Cheque 1042  " })).toEqual({
      method: "cash",
      note: "Cheque 1042",
    });
  });
  it("a null note is allowed; an empty or blank note is refused", () => {
    expect(MarkPaidRequest.safeParse({ method: "cheque", note: null }).success).toBe(true);
    expect(MarkPaidRequest.safeParse({ method: "cheque", note: "" }).success).toBe(false);
    expect(MarkPaidRequest.safeParse({ method: "cheque", note: "   " }).success).toBe(false);
  });
  it("200 chars accepted, 201 refused", () => {
    expect(MarkPaidRequest.safeParse({ method: "cash", note: "a".repeat(200) }).success).toBe(true);
    expect(MarkPaidRequest.safeParse({ method: "cash", note: "a".repeat(201) }).success).toBe(
      false,
    );
  });
  it("method is cash or cheque only", () => {
    expect(MarkPaidRequest.safeParse({ method: "card", note: null }).success).toBe(false);
    expect(MarkPaidRequest.safeParse({ note: null }).success).toBe(false);
  });
});

describe("StartPaymentResponse [FR-003, R3]", () => {
  const ok = {
    attemptId: uuid(7),
    amountCents: 15000,
    stripe: {
      publishableKey: "pk_test_sm_fake",
      accountId: "acct_fake_1",
      paymentIntentClientSecret: "pi_fake_1_secret_abc",
      merchantDisplayName: "Boerne Youth Chargers",
    },
  };
  it("round-trips", () => {
    expect(StartPaymentResponse.parse(ok)).toEqual(ok);
  });
  it("refuses an account id that isn't acct_", () => {
    for (const accountId of ["pi_fake_1", "acct_", "acct_ab-c", "ACCT_1", ""]) {
      expect(
        StartPaymentResponse.safeParse({ ...ok, stripe: { ...ok.stripe, accountId } }).success,
      ).toBe(false);
    }
  });
  it("refuses empty secrets and an out-of-range amount", () => {
    expect(
      StartPaymentResponse.safeParse({
        ...ok,
        stripe: { ...ok.stripe, paymentIntentClientSecret: "" },
      }).success,
    ).toBe(false);
    expect(StartPaymentResponse.safeParse({ ...ok, amountCents: 99 }).success).toBe(false);
  });
  it("ConnectStripeResponse needs a url", () => {
    expect(
      ConnectStripeResponse.safeParse({ url: "https://connect.stripe.com/setup/x" }).success,
    ).toBe(true);
    expect(ConnectStripeResponse.safeParse({ url: "not a url" }).success).toBe(false);
  });
});

describe("permissions and audit actions [FR-012, FR-015]", () => {
  it("PERMISSION_KEYS has fees.read, fees.manage before the two listing keys", () => {
    expect(PERMISSION_KEYS.slice(-4, -2)).toEqual(["fees.read", "fees.manage"]);
    expect(PERMISSION_KEYS[PERMISSION_KEYS.length - 5]).toBe("own_team_chat.moderate");
  });
  it("ORG_AUDIT_ACTIONS has the six fee actions in contracts order, before the listing one", () => {
    expect(ORG_AUDIT_ACTIONS.slice(-7, -1)).toEqual([
      "fee.amount_changed",
      "fee.stripe_connected",
      "fee.marked_paid",
      "fee.mark_undone",
      "fee.card_paid",
      "fee.card_refunded",
    ]);
    expect(ORG_AUDIT_ACTIONS[ORG_AUDIT_ACTIONS.length - 8]).toBe("team_event.deleted");
  });
  it("OrgActivityItem.fee is optional, with the four fields nullable", () => {
    const fee = OrgActivityItem.shape.fee;
    expect(fee.safeParse(undefined).success).toBe(true);
    const ok = {
      childName: "Leo Ortega",
      amountCents: 15000,
      fromAmountCents: null,
      method: "cash",
    };
    expect(fee.safeParse(ok).success).toBe(true);
    expect(
      fee.safeParse({ childName: null, amountCents: null, fromAmountCents: null, method: null })
        .success,
    ).toBe(true);
    expect(fee.safeParse({ ...ok, method: "card" }).success).toBe(false);
    expect(fee.safeParse({ ...ok, amountCents: 1.5 }).success).toBe(false);
  });
});

describe("errors SM054-SM057 and the five API codes [contracts §2 errors.ts]", () => {
  const rows = [
    ["SM054", "fee_already_paid"],
    ["SM055", "fee_not_owed"],
    ["SM056", "card_payments_unavailable"],
    ["SM057", "fee_already_marked"],
  ] as const;
  it.each(rows)("%s maps to %s, 409", (sm, code) => {
    expect(SM_CODES).toContain(sm);
    expect(SM_MAPPING[sm]).toEqual({ name: code, code, status: 409 });
    expect(API_ERROR_CODES).toContain(code);
    expect(HTTP_STATUS_BY_ERROR_CODE[code]).toBe(409);
  });
  it("payment_provider_failed is 502 and has no SM code", () => {
    expect(API_ERROR_CODES).toContain("payment_provider_failed");
    expect(HTTP_STATUS_BY_ERROR_CODE.payment_provider_failed).toBe(502);
    expect(Object.values(SM_MAPPING).some((m) => m.code === "payment_provider_failed")).toBe(false);
  });
  it("the five 021 API codes sit just before the two 025 codes, in contracts order", () => {
    expect(API_ERROR_CODES.slice(-7, -2)).toEqual([
      "fee_already_paid",
      "fee_not_owed",
      "card_payments_unavailable",
      "fee_already_marked",
      "payment_provider_failed",
    ]);
    expect(SM_CODES.slice(-6, -2)).toEqual(["SM054", "SM055", "SM056", "SM057"]);
  });
});

describe("link kinds stripe_return and payment_redirect [navigation.md §1]", () => {
  const base = `sportsmgmt://stripe-return?o=${O}&s=${S}`;
  const expectedPath = `/admin/${O}/seasons/${S}?focus=fees`;
  it("r=refresh", () => {
    expect(parseIncomingUrl(`${base}&r=refresh`, cfg)).toEqual({
      kind: "stripe_return",
      orgId: O,
      seasonId: S,
      result: "refresh",
      path: expectedPath,
    });
  });
  it("r defaults to done, and r=done is done", () => {
    expect(parseIncomingUrl(base, cfg)).toMatchObject({
      kind: "stripe_return",
      result: "done",
      path: expectedPath,
    });
    expect(parseIncomingUrl(`${base}&r=done`, cfg)).toMatchObject({ result: "done" });
  });
  it("the values may travel in the fragment", () => {
    expect(
      parseIncomingUrl(`sportsmgmt://stripe-return#o=${O}&s=${S}&r=refresh`, cfg),
    ).toMatchObject({
      kind: "stripe_return",
      result: "refresh",
    });
  });
  it("bad or missing ids, or an unknown r, are unknown", () => {
    expect(parseIncomingUrl(`sportsmgmt://stripe-return?o=nope&s=${S}`, cfg)).toEqual({
      kind: "unknown",
    });
    expect(parseIncomingUrl(`sportsmgmt://stripe-return?o=${O}&s=nope`, cfg)).toEqual({
      kind: "unknown",
    });
    expect(parseIncomingUrl(`sportsmgmt://stripe-return?o=${O}`, cfg)).toEqual({ kind: "unknown" });
    expect(parseIncomingUrl("sportsmgmt://stripe-return", cfg)).toEqual({ kind: "unknown" });
    expect(parseIncomingUrl(`${base}&r=maybe`, cfg)).toEqual({ kind: "unknown" });
  });
  it("the https form is not a stripe_return: it falls to home", () => {
    expect(
      parseIncomingUrl(`https://links.example.invalid/stripe-return?o=${O}&s=${S}`, cfg),
    ).toEqual({
      kind: "home",
      path: "/",
    });
  });
  it("stripe-redirect with any query is payment_redirect with no path", () => {
    expect(parseIncomingUrl("sportsmgmt://stripe-redirect?x", cfg)).toEqual({
      kind: "payment_redirect",
      path: null,
    });
    expect(parseIncomingUrl("sportsmgmt://stripe-redirect", cfg)).toMatchObject({
      kind: "payment_redirect",
    });
  });
  it("toInternalPath: stripe_return gives its path; payment_redirect gives / (P36)", () => {
    expect(toInternalPath(parseIncomingUrl(`${base}&r=done`, cfg) as never)).toBe(expectedPath);
    expect(toInternalPath({ kind: "payment_redirect", path: null } as never)).toBe("/");
  });
});
