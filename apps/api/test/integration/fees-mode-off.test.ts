// areas: fees, registration
/**
 * [013 "Changed after approval" 8, FR-004, M3, contracts/api.md §1.3, §3 "opt out with { payments: null }"] A server with `STRIPE_MODE=off`: no gateway. Fees
 * and marks still work (the org collects directly); card payments are not offered: connect and pay-start are 409 `card_payments_unavailable`, `can.connect`
 * is false, the link page says cardPayments false, and the Stripe routes answer 404. In its own file because a world has one gateway.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  connectUrl,
  createFeesWorld,
  type FeesWorld,
  feesCard,
  feesScene,
  get,
  markPaid,
  paymentDetail,
  paymentsPage,
  setFee,
  startPay,
  syncUrl,
} from "./_fees-util.js";
import { childRegistrations, lookupPage, registerOk } from "./_registration-util.js";
import { expectError } from "./_util.js";

let w: FeesWorld;
beforeAll(async () => {
  w = await createFeesWorld({ payments: null });
});
afterAll(async () => {
  await w.close();
});

describe("[Changed after approval 8] STRIPE_MODE=off", () => {
  it("the world really has no gateway", () => {
    expect(w.payments).toBeNull();
  });

  it("the Fees card: not connected, can.connect false, but the fee can be set and the payments page works", async () => {
    const s = await feesScene(w, "mo-card");
    const card = await setFee(s, 15000);
    expect(card.stripe).toBe("not_connected");
    expect(card.can).toMatchObject({ connect: false, setFee: true, seePayments: true });
    expect((await feesCard(s)).can.connect).toBe(false);
    expect((await paymentsPage(s)).feeCents).toBe(15000);
  });

  it("connect is 409 card_payments_unavailable and creates nothing; sync is 409 too", async () => {
    const s = await feesScene(w, "mo-connect");
    expectError(
      await s.admin.post(connectUrl(s.org.orgId), { seasonId: s.seasonId }),
      409,
      "card_payments_unavailable",
    );
    expectError(await s.admin.post(syncUrl(s.org.orgId), {}), 409, "card_payments_unavailable");
    const rows = await w.sql<{ n: number }>(
      "select count(*)::int as n from app.org_stripe_account where organization_id = $1::uuid",
      [s.org.orgId],
    );
    expect(rows[0]?.n).toBe(0);
  });

  it("the guardian sees the fee ('paid to … directly'), no Pay button, and pay-start is 409 card_payments_unavailable before anything is stored", async () => {
    const s = await feesScene(w, "mo-guardian");
    await setFee(s, 15000);
    const page = await lookupPage(s.priya, s.code);
    if (page.state !== "open") throw new Error("open");
    expect(page.fee).toEqual({ amountCents: 15000, cardPayments: false });
    const reg = await registerOk(s.priya, s.code, s.leo.id, { grade: "3" });
    expect((await childRegistrations(s.priya, s.leo.id))[0]?.fee).toMatchObject({
      status: "unpaid",
      amountCents: 15000,
      can: { pay: false },
    });
    expectError(
      await startPay(s.priya, s.leo.id, reg, randomUUID()),
      409,
      "card_payments_unavailable",
    );
    const n = await w.sql<{ n: number }>(
      "select count(*)::int as n from app.card_payment where registration_id = $1::uuid",
      [reg],
    );
    expect(n[0]?.n).toBe(0);
  });

  it("[T133] an org whose stored Stripe state is active still advertises no card payment: cardPayments false on the link, can.pay false on the child's page, pay-start 409", async () => {
    const s = await feesScene(w, "mo-active");
    await setFee(s, 15000);
    await w.sql(
      `insert into app.org_stripe_account (organization_id, stripe_account_id, card_payments_status, details_submitted, connected_by_adult_id)
       select $1::uuid, 'acct_modeoffactive', 'active', true, a.id from app.adult a order by a.id limit 1`,
      [s.org.orgId],
    );
    const page = await lookupPage(s.priya, s.code);
    if (page.state !== "open") throw new Error("open");
    expect(page.fee).toEqual({ amountCents: 15000, cardPayments: false });
    const reg = await registerOk(s.priya, s.code, s.leo.id, { grade: "3" });
    expect((await childRegistrations(s.priya, s.leo.id))[0]?.fee).toMatchObject({
      status: "unpaid",
      can: { pay: false },
    });
    expectError(
      await startPay(s.priya, s.leo.id, reg, randomUUID()),
      409,
      "card_payments_unavailable",
    );
  });

  it("[AS-6] marking paid outside the app still works and the family sees Paid to the org", async () => {
    const s = await feesScene(w, "mo-mark");
    await setFee(s, 15000);
    const reg = await registerOk(s.priya, s.code, s.leo.id, { grade: "3" });
    expect((await markPaid(s, reg, "cash")).status).toBe("paid");
    expect((await paymentDetail(s, reg)).status).toBe("paid");
    expect((await childRegistrations(s.priya, s.leo.id))[0]?.fee).toMatchObject({
      status: "paid",
      paid: { via: "org" },
    });
  });

  it("[contracts §1.3] the webhooks answer 404, and so do the fake routes (they exist only in fake mode)", async () => {
    for (const path of [
      "/stripe/webhooks/payments",
      "/stripe/webhooks/accounts",
      "/stripe/fake/pay",
      "/stripe/fake/refund",
    ]) {
      const res = await w.fetch(
        new Request(new URL(path, "http://api.test"), {
          method: "POST",
          body: "{}",
          headers: { "content-type": "application/json" },
        }),
      );
      expect(res.status, path).toBe(404);
    }
    expect(
      (
        await get(
          w,
          "/stripe/fake/onboard?a=acct_x&next=http%3A%2F%2F127.0.0.1%3A8787%2Fstripe%2Freturn",
        )
      ).status,
    ).toBe(404);
  });
});
