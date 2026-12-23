// areas: fees, registration
/**
 * [013 US1-AS7..AS14, AS-22 (pay-start side), AS-23, FR-005, FR-009, FR-016, FR-018, SC-003, SC-006, M14, spec edge cases] The guardian side: the link page `fee`,
 * the child's registrations `fee`, starting a payment (new, replay, refusals), and what the gateway is sent. Contracts: contracts/api.md §1.1, §2, §3.
 */
import { randomUUID } from "node:crypto";
import { StartPaymentResponse } from "@sm/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  cardPaymentCount,
  cardPaymentRow,
  connectViaFake,
  createFeesWorld,
  type FeesWorld,
  feesScene,
  gw,
  markPaid,
  payableScene,
  paymentsPage,
  seasonUrl,
  setFee,
  startPay,
  startPayOk,
  syncUrl,
  todays,
} from "./_fees-util.js";
import {
  childRegistrations,
  lookupPage,
  registerOk,
  regList,
  windowUrl,
} from "./_registration-util.js";
import { expectError, parsed, seasonDetail } from "./_util.js";

let w: FeesWorld;
beforeAll(async () => {
  w = await createFeesWorld();
});
afterAll(async () => {
  await w.close();
});

describe("[AS-7, FR-010] the link page's `fee`", () => {
  it("no fee: fee is null (today's 'Fees are paid … outside the app' line stays); a fee without Stripe: the amount and cardPayments false; connected: cardPayments true", async () => {
    const s = await feesScene(w, "gp-link");
    const none = await lookupPage(s.priya, s.code);
    if (none.state !== "open") throw new Error(`expected open, got ${none.state}`);
    expect(none.fee).toBeNull();

    await setFee(s, 15000);
    const unconnected = await lookupPage(s.priya, s.code);
    if (unconnected.state !== "open") throw new Error("open");
    expect(unconnected.fee).toEqual({ amountCents: 15000, cardPayments: false });

    await connectViaFake(w, s);
    const connected = await lookupPage(s.priya, s.code);
    if (connected.state !== "open") throw new Error("open");
    expect(connected.fee).toEqual({ amountCents: 15000, cardPayments: true });
  });

  it("a restricted Stripe account: the fee still shows, cardPayments false (AS-6: pay the org directly)", async () => {
    const s = await payableScene(w, "gp-link-restricted");
    const stripe = await w.sql<{ stripe_account_id: string }>(
      "select stripe_account_id from app.org_stripe_account where organization_id = $1::uuid",
      [s.org.orgId],
    );
    gw(w).setAccountState(stripe[0]?.stripe_account_id as string, {
      cardPaymentsStatus: "restricted",
    });
    expect((await s.admin.post(syncUrl(s.org.orgId), {})).status).toBe(200);
    const page = await lookupPage(s.priya, s.code);
    if (page.state !== "open") throw new Error("open");
    expect(page.fee).toEqual({ amountCents: 15000, cardPayments: false });
    const regs = await childRegistrations(s.priya, s.leo.id);
    expect(regs[0]?.fee).toMatchObject({
      status: "unpaid",
      amountCents: 15000,
      can: { pay: false },
    });
    expectError(await startPay(s.priya, s.leo.id, s.leoReg), 409, "card_payments_unavailable");
  });
});

describe("[AS-11, AS-12, AS-13, AS-14, FR-008, FR-016] the child's registrations `fee`", () => {
  it("no fee and no payment: fee is null", async () => {
    const s = await feesScene(w, "gp-nofee");
    await registerOk(s.priya, s.code, s.leo.id, { grade: "3" });
    expect((await childRegistrations(s.priya, s.leo.id))[0]?.fee).toBeNull();
  });

  it("[AS-14, first-time fee mid-season] a registration made before the fee was set becomes Unpaid at the current fee; both guardians see the same Pay button (AS-11)", async () => {
    const s = await feesScene(w, "gp-late-fee");
    await connectViaFake(w, s);
    const sofiaReg = await registerOk(s.priya, s.code, s.sofia.id, { grade: "3" });
    await setFee(s, 15000);
    const expectedUnpaid = {
      status: "unpaid",
      amountCents: 15000,
      paid: null,
      refunded: null,
      can: { pay: true },
      payBy: null,
    };
    expect((await childRegistrations(s.priya, s.sofia.id))[0]?.fee).toEqual(expectedUnpaid);
    await w.addGuardian(s.sofia.id, s.priya, s.sam);
    expect((await childRegistrations(s.sam, s.sofia.id))[0]?.fee).toEqual(expectedUnpaid);
    expect(sofiaReg).toBeDefined();
  });

  it("[AS-12] paid by card: Paid, how, the FIRST card payment's amount and its org-local date; no Pay button; nobody's name or note", async () => {
    const s = await payableScene(w, "gp-paid-card");
    const day = await todays(s);
    const p = await startPayOk(s.priya, s.leo.id, s.leoReg);
    await gw(w).succeed(p.piId);
    const fee = (await childRegistrations(s.priya, s.leo.id))[0]?.fee;
    expect(fee).toMatchObject({
      status: "paid",
      amountCents: 15000,
      paid: { via: "card", amountCents: 15000 },
      refunded: null,
      can: { pay: false },
    });
    day(fee?.paid?.on ?? null);
  });

  it("[AS-12] paid to the org (a mark): via 'org', no amount, no note, no admin name", async () => {
    const s = await payableScene(w, "gp-paid-org");
    await markPaid(s, s.leoReg, "cash", "Cheque 1042");
    const res = await s.priya.get(`/v1/children/${s.leo.id}/registrations`);
    const fee = (res.body as { items: { fee: unknown }[] }).items[0]?.fee;
    expect(fee).toMatchObject({
      status: "paid",
      paid: { via: "org", amountCents: null },
      can: { pay: false },
    });
    for (const banned of ["Cheque 1042", s.admin.firstName, s.admin.lastName, "cash"])
      expect(JSON.stringify(res.body), banned).not.toContain(banned);
  });

  it("[principal 3] a card payment fully refunded while a mark stands: the guardian reads 'paid to the org' on the mark's date with no card amount, and the Payments page says cash the same day", async () => {
    const s = await payableScene(w, "gp-card-then-mark");
    const day = await todays(s);
    const p = await startPayOk(s.priya, s.leo.id, s.leoReg);
    await markPaid(s, s.leoReg, "cash");
    await gw(w).succeed(p.piId);
    await gw(w).refund(p.piId, 15000);
    const fee = (await childRegistrations(s.priya, s.leo.id))[0]?.fee;
    expect(fee).toMatchObject({ status: "paid", paid: { via: "org", amountCents: null } });
    day(fee?.paid?.on ?? null);
    const row = (await paymentsPage(s)).rows.find((r) => r.registrationId === s.leoReg);
    expect(row).toMatchObject({ status: "paid", paidVia: "cash" });
    expect(row?.paidOn).toBe(fee?.paid?.on);
  });

  it("[Changed after approval 4] a guardian sees no fee for a withdrawn or a removed registration, even one with a card payment", async () => {
    const s = await payableScene(w, "gp-ended-fee");
    for (const [child, reg] of [
      [s.leo, s.leoReg],
      [s.sofia, s.sofiaReg],
    ] as const) {
      const p = await startPayOk(s.priya, child.id, reg);
      await gw(w).succeed(p.piId);
      expect((await childRegistrations(s.priya, child.id))[0]?.fee?.status).toBe("paid");
    }
    expect(
      (await s.priya.post(`/v1/children/${s.leo.id}/registrations/${s.leoReg}/withdraw`)).status,
    ).toBe(204);
    expect(
      (
        await s.admin.post(
          `${seasonUrl(s.org.orgId, s.seasonId)}/registrations/${s.sofiaReg}/remove`,
          { expectedVersion: 1 },
        )
      ).status,
    ).toBe(204);
    expect(await childRegistrations(s.priya, s.leo.id)).toEqual([]);
    expect(await childRegistrations(s.priya, s.sofia.id)).toEqual([]);
  });

  it("[AS-13] a partial refund of $50 stays Paid and shows 'refunded 5000 of 15000'; a full refund is Refunded with no Pay button", async () => {
    const s = await payableScene(w, "gp-refund");
    const p = await startPayOk(s.priya, s.leo.id, s.leoReg);
    await gw(w).succeed(p.piId);
    await gw(w).refund(p.piId, 5000);
    let fee = (await childRegistrations(s.priya, s.leo.id))[0]?.fee;
    expect(fee).toMatchObject({
      status: "paid",
      refunded: { amountCents: 5000, cardAmountCents: 15000 },
      can: { pay: false },
    });
    await gw(w).refund(p.piId, 10000);
    fee = (await childRegistrations(s.priya, s.leo.id))[0]?.fee;
    expect(fee).toMatchObject({
      status: "refunded",
      refunded: { amountCents: 15000, cardAmountCents: 15000 },
      can: { pay: false },
    });
    expect(fee?.refunded?.on).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("[edge: fee changes] unpaid owe the NEW amount; Paid stays Paid whatever the new amount; clearing the fee leaves Paid rows Paid (amountCents null) and takes the label off the rest", async () => {
    const s = await payableScene(w, "gp-fee-change");
    const p = await startPayOk(s.priya, s.leo.id, s.leoReg);
    await gw(w).succeed(p.piId);
    await setFee(s, 17500, 1);
    expect((await childRegistrations(s.priya, s.leo.id))[0]?.fee).toMatchObject({
      status: "paid",
      amountCents: 17500,
      can: { pay: false },
    });
    expect((await childRegistrations(s.priya, s.sofia.id))[0]?.fee).toMatchObject({
      status: "unpaid",
      amountCents: 17500,
      can: { pay: true },
    });
    await setFee(s, null, 2);
    expect((await childRegistrations(s.priya, s.leo.id))[0]?.fee).toMatchObject({
      status: "paid",
      amountCents: null,
    });
    expect((await childRegistrations(s.priya, s.sofia.id))[0]?.fee).toBeNull();
  });

  it("[AS-20, Principle I] a guardian of another child can't read this child's registrations (404); the fee is never in another family's answer", async () => {
    const s = await payableScene(w, "gp-other");
    const other = await w.signIn("gp-other-adult");
    expectError(await other.get(`/v1/children/${s.leo.id}/registrations`), 404, "not_found");
  });
});

describe("[FR-009, FR-005, AS-8..AS-10, AS-22] starting a payment", () => {
  it("201: the amount is the fee, the stripe block names the org's account, the publishable key, a client secret and the org's name; a row is stored; the registration stays UNPAID (the client never marks paid)", async () => {
    const s = await payableScene(w, "gp-start");
    const attemptId = randomUUID();
    const res = await startPay(s.priya, s.leo.id, s.leoReg, attemptId);
    const out = parsed(res, 201, StartPaymentResponse);
    expect(out.attemptId).toBe(attemptId);
    expect(out.amountCents).toBe(15000);
    expect(out.stripe.accountId).toBe(s.accountId);
    expect(out.stripe.merchantDisplayName).toBe(s.org.orgName);
    expect(out.stripe.paymentIntentClientSecret).toMatch(/^pi_.+_secret_.+/);
    const piId = out.stripe.paymentIntentClientSecret.split("_secret_")[0] as string;
    const row = await cardPaymentRow(w, piId);
    expect(row).toMatchObject({
      id: attemptId,
      registration_id: s.leoReg,
      amount_cents: 15000,
      stripe_account_id: s.accountId,
    });
    expect(row?.status).not.toBe("succeeded");
    expect((await childRegistrations(s.priya, s.leo.id))[0]?.fee).toMatchObject({
      status: "unpaid",
      can: { pay: true },
    });
  });

  it("[ADR 0014] the same attemptId again: 200, the same client secret, still one stored payment and one PaymentIntent created", async () => {
    const s = await payableScene(w, "gp-replay");
    const attemptId = randomUUID();
    const first = parsed(
      await startPay(s.priya, s.leo.id, s.leoReg, attemptId),
      201,
      StartPaymentResponse,
    );
    const mark = gw(w).requests.length;
    const again = parsed(
      await startPay(s.priya, s.leo.id, s.leoReg, attemptId),
      200,
      StartPaymentResponse,
    );
    expect(again.stripe.paymentIntentClientSecret).toBe(first.stripe.paymentIntentClientSecret);
    expect(again.amountCents).toBe(15000);
    expect(await cardPaymentCount(w, s.leoReg)).toBe(1);
    expect(
      gw(w)
        .requests.slice(mark)
        .filter((r) => r.method === "createPaymentIntent"),
    ).toHaveLength(0);
  });

  it("[AS-23] a second guardian's own attempt is allowed (two rows); another adult's attemptId is 404, not a replay; the amount is the CURRENT fee at that moment", async () => {
    const s = await payableScene(w, "gp-two-guardians");
    const mine = await startPayOk(s.priya, s.leo.id, s.leoReg);
    await setFee(s, 17500, 1);
    const sams = await startPayOk(s.sam, s.leo.id, s.leoReg);
    expect(mine.amountCents).toBe(15000);
    expect(sams.amountCents).toBe(17500);
    expect(await cardPaymentCount(w, s.leoReg)).toBe(2);
    expectError(await startPay(s.sam, s.leo.id, s.leoReg, mine.attemptId), 404, "not_found");
    expectError(await startPay(s.priya, s.leo.id, s.leoReg, sams.attemptId), 404, "not_found");
  });

  it("404: not my child, a registration that isn't this child's, an unknown registration", async () => {
    const s = await payableScene(w, "gp-404");
    const stranger = await w.signIn("gp-404-stranger");
    expectError(await startPay(stranger, s.leo.id, s.leoReg), 404, "not_found");
    expectError(await startPay(s.priya, s.leo.id, s.sofiaReg), 404, "not_found");
    expectError(await startPay(s.priya, s.leo.id, randomUUID()), 404, "not_found");
    expect(await cardPaymentCount(w, s.leoReg)).toBe(0);
    expect(await cardPaymentCount(w, s.sofiaReg)).toBe(0);
  });

  it("409 fee_already_paid after a card payment or a mark; the refusal stores nothing", async () => {
    const s = await payableScene(w, "gp-paid");
    const p = await startPayOk(s.priya, s.leo.id, s.leoReg);
    await gw(w).succeed(p.piId);
    expectError(await startPay(s.priya, s.leo.id, s.leoReg), 409, "fee_already_paid");
    await markPaid(s, s.sofiaReg, "cash");
    expectError(await startPay(s.priya, s.sofia.id, s.sofiaReg), 409, "fee_already_paid");
    expect(await cardPaymentCount(w, s.leoReg)).toBe(1);
    expect(await cardPaymentCount(w, s.sofiaReg)).toBe(0);
  });

  it("409 fee_not_owed when the season has no fee (or the fee was cleared and nothing was paid)", async () => {
    const s = await payableScene(w, "gp-notowed");
    await setFee(s, null, 1);
    expectError(await startPay(s.priya, s.leo.id, s.leoReg), 409, "fee_not_owed");
  });

  it("409 card_payments_unavailable: Stripe not connected, or the account not active", async () => {
    const s = await feesScene(w, "gp-unavail");
    await setFee(s, 15000);
    const reg = await registerOk(s.priya, s.code, s.leo.id, { grade: "3" });
    expectError(await startPay(s.priya, s.leo.id, reg), 409, "card_payments_unavailable");
    expect(await cardPaymentCount(w, reg)).toBe(0);
    expect(
      gw(w).requests.filter(
        (r) => r.method === "createPaymentIntent" && JSON.stringify(r.args).includes(s.org.orgId),
      ),
    ).toHaveLength(0);
  });

  it("409 season_archived; the child's row can't be paid in an archived season", async () => {
    const s = await payableScene(w, "gp-archived");
    const season = await seasonDetail(s.admin, s.org.orgId, s.seasonId);
    expect(
      (
        await s.admin.post(`${seasonUrl(s.org.orgId, s.seasonId)}/archive`, {
          expectedVersion: season.version,
        })
      ).status,
    ).toBe(200);
    expectError(await startPay(s.priya, s.leo.id, s.leoReg), 409, "season_archived");
  });

  it("410 gone: a withdrawn registration, and one the org removed", async () => {
    const s = await payableScene(w, "gp-gone");
    expect(
      (await s.priya.post(`/v1/children/${s.leo.id}/registrations/${s.leoReg}/withdraw`)).status,
    ).toBe(204);
    expectError(await startPay(s.priya, s.leo.id, s.leoReg), 410, "gone");
    expect(
      (
        await s.admin.post(
          `${seasonUrl(s.org.orgId, s.seasonId)}/registrations/${s.sofiaReg}/remove`,
          { expectedVersion: 1 },
        )
      ).status,
    ).toBe(204);
    expectError(await startPay(s.priya, s.sofia.id, s.sofiaReg), 410, "gone");
  });

  it("[spec edge case, M14] after the registration window closed, an existing registration's fee can still be paid", async () => {
    const s = await payableScene(w, "gp-window-closed");
    const closed = await s.admin.post(`${windowUrl(s.org.orgId, s.seasonId)}/close`, {
      expectedVersion: 1,
    });
    expect(closed.status, JSON.stringify(closed.body)).toBe(200);
    const p = await startPayOk(s.priya, s.leo.id, s.leoReg);
    await gw(w).succeed(p.piId);
    expect((await childRegistrations(s.priya, s.leo.id))[0]?.fee?.status).toBe("paid");
  });

  it("[AS-10] a declined payment records nothing: still Unpaid with Pay offered, and a new attempt can start", async () => {
    const s = await payableScene(w, "gp-decline");
    const p = await startPayOk(s.priya, s.leo.id, s.leoReg);
    await gw(w).fail(p.piId);
    expect((await childRegistrations(s.priya, s.leo.id))[0]?.fee).toMatchObject({
      status: "unpaid",
      can: { pay: true },
    });
    await startPayOk(s.priya, s.leo.id, s.leoReg);
  });

  it("[FR-018] an Unpaid registration is an ordinary active registration: the org's registration list counts it; the data-level cases (placement, schedules, chat) are in pgTAP 105", async () => {
    const s = await payableScene(w, "gp-nonblocking");
    expect((await regList(s.admin, s.org.orgId, s.seasonId)).total).toBe(2);
    expect((await childRegistrations(s.priya, s.leo.id))[0]?.fee?.status).toBe("unpaid");
  });
});

describe("[FR-009, spec: a failed Stripe call changes nothing] payment_provider_failed", () => {
  it("502 when creating the PaymentIntent fails; nothing is stored, nothing leaks; the next attempt works", async () => {
    const s = await payableScene(w, "gp-502");
    const fw = gw(w);
    const original = fw.createPaymentIntent.bind(fw);
    fw.createPaymentIntent = async () => {
      throw new Error("stripe is down marker-secret-4242");
    };
    try {
      const res = await startPay(s.priya, s.leo.id, s.leoReg);
      expectError(res, 502, "payment_provider_failed");
      expect(JSON.stringify(res.body)).not.toContain("marker-secret-4242");
      expect(JSON.stringify(w.logs)).not.toContain("marker-secret-4242");
    } finally {
      fw.createPaymentIntent = original;
    }
    expect(await cardPaymentCount(w, s.leoReg)).toBe(0);
    await startPayOk(s.priya, s.leo.id, s.leoReg);
  });

  it("502 when a replay can't fetch the PaymentIntent; the stored payment stays as it was", async () => {
    const s = await payableScene(w, "gp-502-replay");
    const first = await startPayOk(s.priya, s.leo.id, s.leoReg);
    const fw = gw(w);
    const original = fw.retrievePaymentIntent.bind(fw);
    fw.retrievePaymentIntent = async () => {
      throw new Error("stripe is down");
    };
    try {
      expectError(
        await startPay(s.priya, s.leo.id, s.leoReg, first.attemptId),
        502,
        "payment_provider_failed",
      );
    } finally {
      fw.retrievePaymentIntent = original;
    }
    expect(await cardPaymentCount(w, s.leoReg)).toBe(1);
    expect((await startPay(s.priya, s.leo.id, s.leoReg, first.attemptId)).status).toBe(200);
  });
});

describe("[FR-001, FR-003, SC-003, SC-006] what the gateway is sent", () => {
  it("createPaymentIntent gets exactly: the account, the fee to the cent, 'Season · Org', our payment id as the reference and the idempotency key; no child, registration or adult data", async () => {
    const s = await payableScene(w, "gp-request");
    const mark = gw(w).requests.length;
    const p = await startPayOk(s.priya, s.leo.id, s.leoReg);
    const call = gw(w)
      .requests.slice(mark)
      .find((r) => r.method === "createPaymentIntent");
    expect(call, "createPaymentIntent was called once").toBeDefined();
    const args = (Array.isArray(call?.args) ? call?.args[0] : call?.args) as Record<
      string,
      unknown
    >;
    expect(args).toEqual({
      accountId: s.accountId,
      amountCents: 15000, // SC-006: the fee, to the cent
      description: `${s.seasonName} · ${s.org.orgName}`, // FR-003 wording: "Fall 2027 · Boerne Youth Chargers"
      paymentRef: p.attemptId, // our card_payment row's UUID (L2)
      idempotencyKey: `sm-pi-${p.attemptId}`,
    });
    const text = JSON.stringify(call?.args);
    for (const banned of [
      s.leo.firstName,
      s.leo.lastName,
      s.leo.id,
      s.leoReg,
      s.priya.userId,
      s.priya.email,
      s.priya.firstName,
      s.priya.lastName,
      s.org.orgId,
    ])
      expect(text, banned).not.toContain(banned);
  });

  it("no other call carries child data either (account creation, links, retrievals)", async () => {
    const s = await payableScene(w, "gp-request-all");
    await startPayOk(s.priya, s.leo.id, s.leoReg);
    const text = JSON.stringify(
      gw(w).requests.filter(
        (r) =>
          JSON.stringify(r.args).includes(s.accountId) ||
          JSON.stringify(r.args).includes(s.org.orgName),
      ),
    );
    for (const banned of [
      s.leo.firstName,
      s.leo.lastName,
      s.leo.id,
      s.sofia.firstName,
      s.priya.email,
    ])
      expect(text, banned).not.toContain(banned);
  });
});
