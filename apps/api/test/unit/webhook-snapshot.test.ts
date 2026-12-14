/**
 * [013 contracts/api.md §2.2, research R14/S5, FR-006] The webhook snapshot: built from the re-fetched PaymentIntent (with `latest_charge` expanded) and the
 * payment intent's refunds; only succeeded refunds, oldest first; no charge means 0 refunded and a null charge date. The PaymentIntent id comes from
 * `data.object.id` for `payment_intent.*` events and from `data.object.payment_intent` for `charge.*` and `refund.*`.
 * The names `buildPaymentSnapshot(pi, refunds)` and `paymentIntentIdOfEvent(type, object)` are NOT in the contracts (§2.2 says only "built in
 * `payments/webhooks.ts`"): this file fixes them; API-B may rename them here.
 */
import { describe, expect, it } from "vitest";
import { buildPaymentSnapshot, paymentIntentIdOfEvent } from "../../src/payments/webhooks.js";

const T0 = 1_800_000_000; // 2027-01-15T08:00:00Z
const iso = (s: number) => new Date(s * 1000).toISOString();

const pi = (over: Record<string, unknown> = {}) => ({
  id: "pi_1",
  object: "payment_intent",
  status: "succeeded",
  amount: 15000,
  currency: "usd",
  latest_charge: { id: "ch_1", object: "charge", amount_refunded: 0, created: T0 },
  ...over,
});
const refund = (id: string, amount: number, status: string, created: number) => ({
  id,
  object: "refund",
  amount,
  status,
  created,
});

describe("[§2.2] buildPaymentSnapshot", () => {
  it("a paid PaymentIntent with a charge and no refunds", () => {
    expect(buildPaymentSnapshot(pi() as never, [])).toEqual({
      status: "succeeded",
      amountCents: 15000,
      currency: "usd",
      amountRefundedCents: 0,
      chargeCreatedAt: iso(T0),
      refunds: [],
    });
  });

  it("without latest_charge: 0 refunded, no charge date, whatever status Stripe holds", () => {
    for (const latest_charge of [null, undefined]) {
      const snap = buildPaymentSnapshot(
        pi({ status: "requires_payment_method", latest_charge }) as never,
        [],
      );
      expect(snap).toEqual({
        status: "requires_payment_method",
        amountCents: 15000,
        currency: "usd",
        amountRefundedCents: 0,
        chargeCreatedAt: null,
        refunds: [],
      });
    }
  });

  it("amountRefundedCents is the charge's amount_refunded (a partial refund of $50)", () => {
    const snap = buildPaymentSnapshot(
      pi({
        latest_charge: { id: "ch_1", object: "charge", amount_refunded: 5000, created: T0 },
      }) as never,
      [refund("re_1", 5000, "succeeded", T0 + 100)] as never,
    );
    expect(snap.amountRefundedCents).toBe(5000);
    expect(snap.refunds).toEqual([{ id: "re_1", amountCents: 5000, at: iso(T0 + 100) }]);
  });

  it("only succeeded refunds are listed (pending, failed and canceled are dropped), oldest first whatever order Stripe lists them", () => {
    const snap = buildPaymentSnapshot(
      pi({
        latest_charge: { id: "ch_1", object: "charge", amount_refunded: 15000, created: T0 },
      }) as never,
      [
        refund("re_new", 10000, "succeeded", T0 + 900),
        refund("re_pending", 700, "pending", T0 + 950),
        refund("re_failed", 800, "failed", T0 + 400),
        refund("re_canceled", 900, "canceled", T0 + 300),
        refund("re_old", 5000, "succeeded", T0 + 100),
      ] as never,
    );
    expect(snap.refunds).toEqual([
      { id: "re_old", amountCents: 5000, at: iso(T0 + 100) },
      { id: "re_new", amountCents: 10000, at: iso(T0 + 900) },
    ]);
  });

  it("a refund list with no succeeded refund is an empty list", () => {
    expect(
      buildPaymentSnapshot(pi() as never, [refund("re_1", 100, "pending", T0 + 1)] as never)
        .refunds,
    ).toEqual([]);
  });
});

describe("[R14 step 3] the PaymentIntent id by event type", () => {
  it.each([
    ["payment_intent.succeeded", { id: "pi_A", object: "payment_intent" }, "pi_A"],
    ["payment_intent.payment_failed", { id: "pi_B", object: "payment_intent" }, "pi_B"],
    ["charge.refunded", { id: "ch_1", object: "charge", payment_intent: "pi_C" }, "pi_C"],
    ["refund.updated", { id: "re_1", object: "refund", payment_intent: "pi_D" }, "pi_D"],
    ["refund.failed", { id: "re_2", object: "refund", payment_intent: "pi_E" }, "pi_E"],
  ])("%s -> %s", (type, object, expected) => {
    expect(paymentIntentIdOfEvent(type, object)).toBe(expected);
  });

  it("a charge's own id is never taken for the PaymentIntent", () => {
    expect(paymentIntentIdOfEvent("charge.refunded", { id: "ch_9", object: "charge" })).toBeNull();
  });

  it("a charge or refund with a null payment_intent, and a type we don't handle, give null", () => {
    expect(
      paymentIntentIdOfEvent("charge.refunded", { id: "ch_1", payment_intent: null }),
    ).toBeNull();
    expect(paymentIntentIdOfEvent("customer.created", { id: "cus_1" })).toBeNull();
  });
});
