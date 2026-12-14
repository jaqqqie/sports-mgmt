// areas: fees
/**
 * [013 SC-002, FR-005, FR-006, FR-017, M3, L3, R14, contracts/api.md §1.3] The Stripe webhooks, through the app with the fake gateway's correctly signed events
 * (stripe-node's `webhooks.generateTestHeaderString`): applied once, replayed, reversed; a bad signature; unknown account and payment; a gateway fetch failure;
 * an event with no `account`; an oversize body; thin account events. `STRIPE_MODE=off` (404) is in `fees-mode-off.test.ts`.
 * The re-fetch rule: the stored state is what the gateway says NOW, whatever an event's payload claims.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  cardPaymentRow,
  createFeesWorld,
  deliver,
  type FeesScene,
  type FeesWorld,
  feesCard,
  gw,
  holdEvents,
  payableScene,
  paymentDetail,
  registerFamily,
  release,
  startPayOk,
  stripeEventCount,
} from "./_fees-util.js";
import { childRegistrations } from "./_registration-util.js";
import { orgAuditCount } from "./_util.js";

let w: FeesWorld;
beforeAll(async () => {
  w = await createFeesWorld();
});
afterAll(async () => {
  await w.close();
});

const evtId = () => `evt_${randomUUID().replaceAll("-", "")}`;
const paymentEvent = (
  type: string,
  piId: string,
  account: string | null,
  id = evtId(),
): Record<string, unknown> => {
  const object = type.startsWith("payment_intent.")
    ? { id: piId, object: "payment_intent" }
    : { id: `ch_${randomUUID().slice(0, 8)}`, object: "charge", payment_intent: piId };
  return {
    id,
    object: "event",
    api_version: "2026-11-18.endive",
    created: Math.floor(Date.now() / 1000),
    type,
    ...(account === null ? {} : { account }),
    data: { object },
  };
};
const thinEvent = (type: string, accountId: string, id = evtId()) => ({
  id,
  object: "v2.core.event",
  type,
  created: new Date().toISOString(),
  related_object: { id: accountId, type: "v2.core.account", url: `/v2/core/accounts/${accountId}` },
});
const eventRow = async (id: string) =>
  (
    await w.sql<{ outcome: string; reason: string | null }>(
      "select outcome, reason from app.stripe_event where id = $1",
      [id],
    )
  )[0];

/** What a payment ends as, from both the stored row and the admin's payment page. */
async function finalState(s: FeesScene, piId: string, regId: string) {
  const row = await cardPaymentRow(w, piId);
  const d = await paymentDetail(s, regId);
  return {
    status: row?.status,
    amount: row?.amount_cents,
    refundedCents: row?.amount_refunded_cents,
    refundAmounts: row?.refunds.map((r) => r.amountCents),
    hasSucceededAt: row?.succeeded_at !== null,
    feeStatus: d.status,
    history: d.history.map((h) => [h.kind, "amountCents" in h ? h.amountCents : null]),
  };
}

describe("[SC-002, FR-006] order and repetition change nothing", () => {
  it("success + partial refund + full refund: once in order, three times each in order, and reversed give the SAME final state, equal to what Stripe holds (0 differences)", async () => {
    const s = await payableScene(w, "wh-sc002");
    const fam = [
      { reg: s.leoReg, child: s.leo, actor: s.priya },
      { reg: s.sofiaReg, child: s.sofia, actor: s.priya },
      await registerFamily(w, s, "Tia", "Thirdkid").then((f) => ({
        reg: f.regId,
        child: f.child,
        actor: f.actor,
      })),
    ];
    const pis: string[] = [];
    for (const f of fam) pis.push((await startPayOk(f.actor, f.child.id, f.reg)).piId);

    // every payment goes through the same Stripe story: paid $150, then $50 refunded, then $100 more (fully refunded)
    const story = async (pi: string) => {
      await gw(w).succeed(pi);
      await gw(w).refund(pi, 5000);
      await gw(w).refund(pi, 10000);
    };
    // 0: delivered as they happen (once, in order)
    await story(pis[0] as string);
    // 1 and 2: Stripe's state moves on while the events wait; then each event arrives three times in order / the whole set reversed
    const held1 = await holdEvents(w, () => story(pis[1] as string));
    const held2 = await holdEvents(w, () => story(pis[2] as string));
    expect(held1).toHaveLength(3);
    expect(held2).toHaveLength(3);
    const threeTimes = held1.flatMap((r) => [r, r, r]);
    for (const out of await release(w, threeTimes))
      expect(out).toMatchObject({ status: 200, body: { received: true } });
    for (const out of await release(w, [...held2].reverse())) expect(out.status).toBe(200);

    const expected = {
      status: "succeeded",
      amount: 15000,
      refundedCents: 15000,
      refundAmounts: [5000, 10000],
      hasSucceededAt: true,
      feeStatus: "refunded",
      history: [
        ["refund", 10000],
        ["refund", 5000],
        ["card", 15000],
      ],
    };
    for (const [i, f] of fam.entries())
      expect(await finalState(s, pis[i] as string, f.reg), `payment ${i}`).toEqual(expected);
    // the child's own page agrees (AS-13): Refunded
    expect((await childRegistrations(s.priya, s.leo.id))[0]?.fee?.status).toBe("refunded");
    // one card_paid entry per payment, however often or in whatever order its events came
    expect(await orgAuditCount(w, s.org.orgId, "fee.card_paid")).toBe(3);
    expect(await orgAuditCount(w, s.org.orgId, "fee.card_refunded")).toBeGreaterThanOrEqual(3);
  });

  it("[AS-22] a refund event delivered BEFORE the success event: once both have arrived the registration shows Stripe's state (Refunded)", async () => {
    const s = await payableScene(w, "wh-reversed");
    const p = await startPayOk(s.priya, s.leo.id, s.leoReg);
    const held = await holdEvents(w, async () => {
      await gw(w).succeed(p.piId);
      await gw(w).refund(p.piId, 15000);
    });
    await release(w, [...held].reverse());
    expect((await childRegistrations(s.priya, s.leo.id))[0]?.fee?.status).toBe("refunded");
  });

  it("[AS-22] the same event twice: the second changes nothing and is acknowledged; one event row, one card_paid entry", async () => {
    const s = await payableScene(w, "wh-dup");
    const p = await startPayOk(s.priya, s.leo.id, s.leoReg);
    const held = await holdEvents(w, () => gw(w).succeed(p.piId));
    const first = await release(w, held);
    const row1 = await cardPaymentRow(w, p.piId);
    const second = await release(w, held);
    expect(first[0]).toMatchObject({ status: 200, body: { received: true } });
    expect(second[0]).toMatchObject({ status: 200, body: { received: true } });
    expect(await cardPaymentRow(w, p.piId)).toEqual(row1);
    expect(await orgAuditCount(w, s.org.orgId, "fee.card_paid")).toBe(1);
    const eventId = (JSON.parse(await (held[0] as Request).clone().text()) as { id: string }).id;
    expect(await stripeEventCount(w, eventId)).toBe(1);
  });

  it("[FR-005, R14] the stored state is what Stripe holds, not what an event claims: a signed 'succeeded' event for a payment Stripe says is unpaid changes nothing", async () => {
    const s = await payableScene(w, "wh-lie");
    const p = await startPayOk(s.priya, s.leo.id, s.leoReg);
    const out = await deliver(
      w,
      gw(w).signedRequest(
        "payments",
        paymentEvent("payment_intent.succeeded", p.piId, s.accountId),
      ),
    );
    expect(out.status).toBe(200);
    expect((await cardPaymentRow(w, p.piId))?.status).not.toBe("succeeded");
    expect((await childRegistrations(s.priya, s.leo.id))[0]?.fee?.status).toBe("unpaid");
  });
});

describe("[FR-006, FR-017] refusals and ignored events", () => {
  it("a bad signature is 400 and nothing is stored: a wrong secret, a missing header, a tampered body", async () => {
    const s = await payableScene(w, "wh-badsig");
    const p = await startPayOk(s.priya, s.leo.id, s.leoReg);
    await holdEvents(w, () => gw(w).succeed(p.piId)); // Stripe moved; the app hasn't heard
    const ev = paymentEvent("payment_intent.succeeded", p.piId, s.accountId);
    const wrong = await deliver(w, gw(w).signedRequest("payments", ev, "whsec_not_the_secret"));
    expect(wrong.status).toBe(400);
    const good = gw(w).signedRequest("payments", ev);
    const unsigned = new Request(good.url, {
      method: "POST",
      body: await good.clone().text(),
      headers: { "content-type": "application/json" },
    });
    expect((await deliver(w, unsigned)).status).toBe(400);
    const tampered = new Request(good.url, {
      method: "POST",
      body: (await good.clone().text()).replace(p.piId, "pi_other"),
      headers: good.headers,
    });
    expect((await deliver(w, tampered)).status).toBe(400);
    expect(await stripeEventCount(w, ev.id as string)).toBe(0);
    expect((await cardPaymentRow(w, p.piId))?.status).not.toBe("succeeded");
    // the accounts endpoint refuses the payments secret
    const wrongEndpoint = gw(w).signedRequest(
      "accounts",
      thinEvent("v2.core.account.updated", s.accountId),
      "whsec_sm_fake_payments",
    );
    expect((await deliver(w, wrongEndpoint)).status).toBe(400);
  });

  it("an unknown payment (and one on an account that isn't the payment's) is 200 and recorded as ignored; nothing changes", async () => {
    const s = await payableScene(w, "wh-unknown");
    const p = await startPayOk(s.priya, s.leo.id, s.leoReg);
    const unknownPayment = paymentEvent(
      "payment_intent.succeeded",
      "pi_fake_does_not_exist_1",
      s.accountId,
    );
    expect(await deliver(w, gw(w).signedRequest("payments", unknownPayment))).toMatchObject({
      status: 200,
      body: { received: true },
    });
    expect(await eventRow(unknownPayment.id as string)).toEqual({
      outcome: "ignored",
      reason: "unknown_payment",
    });
    const wrongAccount = paymentEvent("payment_intent.succeeded", p.piId, "acct_fakesomebodyelse");
    expect((await deliver(w, gw(w).signedRequest("payments", wrongAccount))).status).toBe(200);
    expect(await eventRow(wrongAccount.id as string)).toEqual({
      outcome: "ignored",
      reason: "account_mismatch",
    });
    const unhandled = paymentEvent("customer.created", p.piId, s.accountId);
    expect((await deliver(w, gw(w).signedRequest("payments", unhandled))).status).toBe(200);
    expect(await eventRow(unhandled.id as string)).toEqual({
      outcome: "ignored",
      reason: "unhandled_type",
    });
    expect((await childRegistrations(s.priya, s.leo.id))[0]?.fee?.status).toBe("unpaid");
  });

  it("[L3] an event with no `account` applies through the payment row's own account", async () => {
    const s = await payableScene(w, "wh-noaccount");
    const p = await startPayOk(s.priya, s.leo.id, s.leoReg);
    await holdEvents(w, () => gw(w).succeed(p.piId));
    const ev = paymentEvent("payment_intent.succeeded", p.piId, null);
    expect(ev).not.toHaveProperty("account");
    expect(await deliver(w, gw(w).signedRequest("payments", ev))).toMatchObject({
      status: 200,
      body: { received: true },
    });
    expect(await eventRow(ev.id as string)).toEqual({ outcome: "applied", reason: null });
    expect((await childRegistrations(s.priya, s.leo.id))[0]?.fee?.status).toBe("paid");
    // the re-fetch went out on the row's own account, never an empty one
    const snaps = gw(w).requests.filter((r) => r.method === "paymentSnapshot");
    expect(snaps.at(-1)?.args).toEqual([s.accountId, p.piId]);
  });

  it("[M3] a Stripe fetch failure is answered 503 by the handler itself ({ received: false }, not an ApiProblem body), nothing is stored, and Stripe's retry applies", async () => {
    const s = await payableScene(w, "wh-503");
    const p = await startPayOk(s.priya, s.leo.id, s.leoReg);
    const held = await holdEvents(w, () => gw(w).succeed(p.piId));
    const eventId = (JSON.parse(await (held[0] as Request).clone().text()) as { id: string }).id;
    const fw = gw(w);
    const original = fw.paymentSnapshot.bind(fw);
    fw.paymentSnapshot = async () => {
      throw new Error("stripe unreachable marker-503");
    };
    try {
      const out = await release(w, held);
      expect(out[0]).toEqual({ status: 503, body: { received: false } });
    } finally {
      fw.paymentSnapshot = original;
    }
    expect(await stripeEventCount(w, eventId)).toBe(0);
    expect((await cardPaymentRow(w, p.piId))?.status).not.toBe("succeeded");
    expect(JSON.stringify(w.logs)).not.toContain("marker-503");
    // Stripe retries the same event
    expect((await release(w, held))[0]).toMatchObject({ status: 200, body: { received: true } });
    expect(await eventRow(eventId)).toEqual({ outcome: "applied", reason: null });
    expect((await childRegistrations(s.priya, s.leo.id))[0]?.fee?.status).toBe("paid");
  });

  it("a body over 256 KB is 413 and nothing is read into the database", async () => {
    const s = await payableScene(w, "wh-413");
    const p = await startPayOk(s.priya, s.leo.id, s.leoReg);
    const ev = paymentEvent("payment_intent.succeeded", p.piId, s.accountId) as {
      data: { object: Record<string, unknown> };
    };
    ev.data.object.description = "x".repeat(300 * 1024);
    const out = await deliver(w, gw(w).signedRequest("payments", ev));
    expect(out.status).toBe(413);
    expect(await stripeEventCount(w, (ev as unknown as { id: string }).id)).toBe(0);
  });

  it("[FR-017] the webhook needs no user session: a user's bearer token doesn't help a bad signature, and a good signature needs none", async () => {
    const s = await payableScene(w, "wh-nosession");
    const p = await startPayOk(s.priya, s.leo.id, s.leoReg);
    const bad = gw(w).signedRequest(
      "payments",
      paymentEvent("payment_intent.succeeded", p.piId, s.accountId),
      "whsec_nope",
    );
    const withBearer = new Request(bad.url, {
      method: "POST",
      body: await bad.clone().text(),
      headers: {
        ...Object.fromEntries(bad.headers),
        authorization: `Bearer ${s.admin.accessToken}`,
      },
    });
    expect((await deliver(w, withBearer)).status).toBe(400);
    const good = gw(w).signedRequest(
      "payments",
      paymentEvent("payment_intent.payment_failed", p.piId, s.accountId),
    );
    expect(good.headers.get("authorization")).toBeNull();
    expect((await deliver(w, good)).status).toBe(200);
  });
});

describe("[AS-2, M11] thin account events update the Fees card", () => {
  it("pending -> needs_details -> connected -> closed -> not_connected, each from a signed thin event and the gateway's account state; no sync call", async () => {
    const s = await payableScene(w, "wh-account");
    const send = async (
      type = "v2.core.account[configuration.merchant].capability_status_updated",
    ) => deliver(w, gw(w).signedRequest("accounts", thinEvent(type, s.accountId)));
    expect((await feesCard(s)).stripe).toBe("connected");

    gw(w).setAccountState(s.accountId, { cardPaymentsStatus: "pending", detailsSubmitted: true });
    expect(await send()).toMatchObject({ status: 200, body: { received: true } });
    expect((await feesCard(s)).stripe).toBe("needs_details");

    gw(w).setAccountState(s.accountId, { cardPaymentsStatus: "active" });
    expect((await send("v2.core.account[requirements].updated")).status).toBe(200);
    expect((await feesCard(s)).stripe).toBe("connected");

    gw(w).setAccountState(s.accountId, { cardPaymentsStatus: "closed" });
    expect((await send("v2.core.account.closed")).status).toBe(200);
    expect((await feesCard(s)).stripe).toBe("not_connected");
  });

  it("a thin event for an account we don't know is 200 and ignored (unknown_account); a bad signature is 400", async () => {
    const s = await payableScene(w, "wh-account-unknown");
    const ev = thinEvent("v2.core.account.updated", "acct_fakenotours9");
    expect(await deliver(w, gw(w).signedRequest("accounts", ev))).toMatchObject({
      status: 200,
      body: { received: true },
    });
    expect(await eventRow(ev.id)).toEqual({ outcome: "ignored", reason: "unknown_account" });
    const bad = gw(w).signedRequest(
      "accounts",
      thinEvent("v2.core.account.updated", s.accountId),
      "whsec_nope",
    );
    expect((await deliver(w, bad)).status).toBe(400);
    expect((await feesCard(s)).stripe).toBe("connected");
  });

  it("the same thin event twice is applied once", async () => {
    const s = await payableScene(w, "wh-account-dup");
    const ev = thinEvent("v2.core.account.updated", s.accountId);
    await deliver(w, gw(w).signedRequest("accounts", ev));
    await deliver(w, gw(w).signedRequest("accounts", ev));
    expect(await stripeEventCount(w, ev.id)).toBe(1);
  });

  it("connecting through the fake onboarding delivers its own signed thin event (the route chain and the webhook agree)", async () => {
    const s = await payableScene(w, "wh-onboard-event");
    const before = await w.sql<{ n: number }>(
      "select count(*)::int as n from app.stripe_event where endpoint = 'accounts' and stripe_account_id = $1",
      [s.accountId],
    );
    expect((before[0] as { n: number }).n).toBeGreaterThanOrEqual(1);
  });
});
