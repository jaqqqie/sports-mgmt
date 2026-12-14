// areas: fees
/**
 * [013 US1-AS1..AS6, AS-15..AS-18, AS-21, AS-23, FR-004, FR-007, FR-011, FR-012, FR-015, M2, M11, M14, "Changed after approval" 7 and 8] The admin side:
 * the Fees card, the fee amount, the Payments page, the payment page, mark and undo, connecting Stripe through the fake onboarding and syncing.
 * Contracts: contracts/api.md §1.2, §1.3, §2. Each test makes its own org. `STRIPE_MODE=off` is in `fees-mode-off.test.ts` (a world has one gateway).
 */
import { randomUUID } from "node:crypto";
import {
  ConnectStripeResponse,
  OrgActivityResponse,
  RegistrationPayment,
  SeasonFees,
} from "@sm/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  cardPaymentRow,
  connectUrl,
  connectViaFake,
  createFeesWorld,
  type FeesWorld,
  feesCard,
  feesScene,
  feesUrl,
  get,
  gw,
  markPaid,
  payableScene,
  paymentDetail,
  paymentsPage,
  paymentUrl,
  registerFamily,
  seasonUrl,
  setFee,
  startPayOk,
  syncUrl,
} from "./_fees-util.js";
import { childRegistrations, registerOk, regList } from "./_registration-util.js";
import {
  conflictBody,
  createSeason,
  expectError,
  orgAuditCount,
  parsed,
  seasonDetail,
} from "./_util.js";

let w: FeesWorld;
beforeAll(async () => {
  w = await createFeesWorld();
});
afterAll(async () => {
  await w.close();
});

describe("[AS-1, AS-4, FR-007] the Fees card", () => {
  it("a new season: no fee, Stripe not connected, 0 payments; the admin can connect and set a fee but has no one to see", async () => {
    const s = await feesScene(w, "fa-card");
    const card = await feesCard(s);
    expect(card).toEqual({
      fee: null,
      stripe: "not_connected",
      counts: { paid: 0, active: 0 },
      hasPayments: false,
      can: { connect: true, setFee: true, seePayments: false },
    });
  });

  it("set 150: the card shows the fee, version 1, 'paid of active' counts over ACTIVE registrations, and who set it; the change is audited with the amounts", async () => {
    const s = await feesScene(w, "fa-set");
    await registerOk(s.priya, s.code, s.leo.id, { grade: "3" });
    await registerOk(s.priya, s.code, s.sofia.id, { grade: "3" });
    const before = await orgAuditCount(w, s.org.orgId, "fee.amount_changed");
    const card = await setFee(s, 15000);
    expect(card.fee).toMatchObject({ amountCents: 15000, version: 1 });
    expect(card.fee?.updatedBy).toMatchObject({ isMe: true });
    expect(card.counts).toEqual({ paid: 0, active: 2 });
    expect(card.can.seePayments).toBe(true);
    expect(await orgAuditCount(w, s.org.orgId, "fee.amount_changed")).toBe(before + 1);
    const row = (
      await w.sql<{ before: unknown; after: unknown }>(
        "select before, after from audit.entry where season_id = $1::uuid and action = 'fee.amount_changed' order by occurred_at desc limit 1",
        [s.seasonId],
      )
    )[0];
    expect(row?.after).toMatchObject({ amountCents: 15000 });
  });

  it("[AS-5, FR-007] $1.00 and $2,000.00 are accepted; $0.99, $2,000.01, a fraction of a cent and a string are 422 with fields.amountCents 'range' (nothing saved)", async () => {
    const s = await feesScene(w, "fa-range");
    let version: number | null = null;
    for (const ok of [100, 200000, 15050]) {
      const c = await setFee(s, ok, version);
      expect(c.fee?.amountCents).toBe(ok);
      version = c.fee?.version ?? null;
    }
    for (const bad of [99, 200001, 0, -100]) {
      const res = await s.admin.post(`${feesUrl(s)}/amount`, {
        expectedVersion: version,
        amountCents: bad,
      });
      expectError(res, 422, "validation_failed");
      expect((res.body as { error: { fields: Record<string, string> } }).error.fields).toEqual({
        amountCents: "range",
      });
    }
    for (const bad of [150.5, "150"]) {
      const res = await s.admin.post(`${feesUrl(s)}/amount`, {
        expectedVersion: version,
        amountCents: bad,
      });
      expect(res.status, JSON.stringify(res.body)).toBe(422);
    }
    expect((await feesCard(s)).fee).toMatchObject({ amountCents: 15050, version });
  });

  it("[AS-5] clearing the fee (amountCents null) leaves the season with no fee; the version it was cleared at is required", async () => {
    const s = await feesScene(w, "fa-clear");
    const first = await setFee(s, 15000);
    const cleared = await setFee(s, null, first.fee?.version ?? null);
    expect(cleared.fee).toBeNull();
    expect(cleared.can.seePayments).toBe(false);
    // set again from "no fee": expectedVersion null
    expect((await setFee(s, 12000, null)).fee?.amountCents).toBe(12000);
  });

  it("[Changed after approval 7] a stale expectedVersion is 409 edit_conflict with who and when, and NO `current`; nothing is saved", async () => {
    const s = await feesScene(w, "fa-conflict");
    const first = await setFee(s, 15000);
    await setFee(s, 17500, first.fee?.version ?? null);
    const res = await s.admin.post(`${feesUrl(s)}/amount`, {
      expectedVersion: first.fee?.version,
      amountCents: 20000,
    });
    expectError(res, 409, "edit_conflict");
    const conflict = conflictBody(res.body);
    expect(conflict?.changedAt).toEqual(expect.any(String));
    expect(conflict?.changedBy).toMatchObject({ name: expect.any(String) });
    expect(conflict).not.toHaveProperty("current");
    expect((await feesCard(s)).fee?.amountCents).toBe(17500);
  });

  it("[principal 6, ADR 0014] a stale expectedVersion after another admin cleared the fee, and after they cleared and set it again, is 409 edit_conflict: a fee's version never repeats", async () => {
    const s = await feesScene(w, "fa-clear-conflict");
    const first = await setFee(s, 15000);
    const stale = first.fee?.version ?? null;
    expect(stale).toBe(1);
    // B clears
    expect((await setFee(s, null, stale)).fee).toBeNull();
    const afterClear = await s.admin.post(`${feesUrl(s)}/amount`, {
      expectedVersion: stale,
      amountCents: 20000,
    });
    expectError(afterClear, 409, "edit_conflict");
    expect((await feesCard(s)).fee).toBeNull();
    // B sets it again from "no fee"; A's old version 1 must not match the new row
    const reset = await setFee(s, 12000, null);
    expect(reset.fee?.version).toBeGreaterThan(1);
    const afterReset = await s.admin.post(`${feesUrl(s)}/amount`, {
      expectedVersion: stale,
      amountCents: 20000,
    });
    expectError(afterReset, 409, "edit_conflict");
    expect((await feesCard(s)).fee?.amountCents).toBe(12000);
  });

  it("[principal 7] marking paid a registration that is Refunded, or whose season has no fee, is 409 fee_not_owed", async () => {
    const s = await payableScene(w, "fa-mark-owed");
    const pay = await startPayOk(s.priya, s.leo.id, s.leoReg);
    await gw(w).succeed(pay.piId);
    await gw(w).refund(pay.piId, 15000);
    expect((await paymentDetail(s, s.leoReg)).status).toBe("refunded");
    expectError(
      await s.admin.post(`${paymentUrl(s, s.leoReg)}/mark`, { method: "cash", note: null }),
      409,
      "fee_not_owed",
    );
    // clear the fee: Sofia (unpaid) now owes nothing
    await setFee(s, null, (await feesCard(s)).fee?.version ?? null);
    expectError(
      await s.admin.post(`${paymentUrl(s, s.sofiaReg)}/mark`, { method: "cash", note: null }),
      409,
      "fee_not_owed",
    );
    expect(
      (
        await w.sql<{ n: number }>(
          "select count(*)::int as n from app.fee_mark where season_id = $1::uuid",
          [s.seasonId],
        )
      )[0]?.n,
    ).toBe(0);
  });

  it("[AS-21] without a fresh second-step check every fee route is 403 mfa_required", async () => {
    const s = await payableScene(w, "fa-mfa");
    const regId = s.leoReg;
    const stale = await w.secondSession(s.admin);
    expectError(await stale.get(feesUrl(s)), 403, "mfa_required");
    expectError(
      await stale.post(`${feesUrl(s)}/amount`, { expectedVersion: 1, amountCents: 10000 }),
      403,
      "mfa_required",
    );
    expectError(
      await stale.get(`${seasonUrl(s.org.orgId, s.seasonId)}/payments`),
      403,
      "mfa_required",
    );
    expectError(await stale.get(paymentUrl(s, regId)), 403, "mfa_required");
    expectError(
      await stale.post(`${paymentUrl(s, regId)}/mark`, { method: "cash", note: null }),
      403,
      "mfa_required",
    );
    expectError(await stale.post(`${paymentUrl(s, regId)}/undo-mark`, {}), 403, "mfa_required");
    expectError(
      await stale.post(connectUrl(s.org.orgId), { seasonId: s.seasonId }),
      403,
      "mfa_required",
    );
    expectError(await stale.post(syncUrl(s.org.orgId), {}), 403, "mfa_required");
    expect((await feesCard(s)).fee?.amountCents).toBe(15000);
  });

  it("an archived season: its fee can't be changed (409 season_archived, can.setFee false), the card and payments stay readable", async () => {
    const s = await payableScene(w, "fa-arch");
    const season = await seasonDetail(s.admin, s.org.orgId, s.seasonId);
    const arch = await s.admin.post(`${seasonUrl(s.org.orgId, s.seasonId)}/archive`, {
      expectedVersion: season.version,
    });
    expect(arch.status, JSON.stringify(arch.body)).toBe(200);
    const card = await feesCard(s);
    expect(card.can.setFee).toBe(false);
    expectError(
      await s.admin.post(`${feesUrl(s)}/amount`, {
        expectedVersion: card.fee?.version,
        amountCents: 9000,
      }),
      409,
      "season_archived",
    );
    expect((await paymentsPage(s)).season.archived).toBe(true);
    // marks too (AS-16 in an archived season)
    expectError(
      await s.admin.post(`${paymentUrl(s, s.leoReg)}/mark`, { method: "cash", note: null }),
      409,
      "season_archived",
    );
  });
});

describe("[AS-2, AS-3, FR-004, M14] connecting Stripe through the fake onboarding", () => {
  it("connect answers a url; the onboarding 302s to /stripe/return, which 302s to sportsmgmt://stripe-return?o&s&r=done with Cache-Control: no-store; the card then says connected", async () => {
    const s = await feesScene(w, "fa-connect");
    const c = await connectViaFake(w, s);
    const [onboard, ret] = c.hops;
    expect(onboard?.status).toBe(302);
    const retUrl = new URL(onboard?.headers.get("location") as string);
    expect(retUrl.pathname).toBe("/stripe/return");
    expect(retUrl.searchParams.get("o")).toBe(s.org.orgId);
    expect(retUrl.searchParams.get("s")).toBe(s.seasonId);
    expect(ret?.status).toBe(302);
    expect(ret?.headers.get("location")).toBe(
      `sportsmgmt://stripe-return?o=${s.org.orgId}&s=${s.seasonId}&r=done`,
    );
    expect(ret?.headers.get("cache-control")).toContain("no-store");
    const card = await feesCard(s);
    expect(card.stripe).toBe("connected");
    expect(card.can.connect).toBe(false);
    expect(await orgAuditCount(w, s.org.orgId, "fee.stripe_connected")).toBe(1);
  });

  it("the gateway got the org's name once at account creation and our return and refresh URLs for this org and season; a second Connect creates no second account", async () => {
    const s = await feesScene(w, "fa-connect-once");
    const mark = gw(w).requests.length;
    await connectViaFake(w, s);
    const calls = gw(w).requests.slice(mark);
    const creates = calls.filter((r) => r.method === "createAccount");
    expect(creates).toHaveLength(1);
    expect(JSON.stringify(creates[0]?.args)).toContain(s.org.orgName);
    const link = calls.find((r) => r.method === "createAccountLink");
    const json = JSON.stringify(link?.args);
    expect(json).toContain(`/stripe/return?o=${s.org.orgId}&s=${s.seasonId}`);
    expect(json).toContain(`/stripe/refresh?o=${s.org.orgId}&s=${s.seasonId}`);
    // connect again (a finished account): a new link at most, never a new account
    const again = await s.admin.post(connectUrl(s.org.orgId), { seasonId: s.seasonId });
    expect(again.status, JSON.stringify(again.body)).toBeLessThan(500);
    expect(
      gw(w)
        .requests.slice(mark)
        .filter((r) => r.method === "createAccount"),
    ).toHaveLength(1);
  });

  it("[AS-3, M14] after connecting from Fall 2027, the org's other season (Spring 2028) shows connected too", async () => {
    const s = await feesScene(w, "fa-spring");
    await connectViaFake(w, s);
    const spring = await createSeason(s.admin, s.org.orgId, {
      name: "Spring 2028",
      startDate: shiftDays(s.today, 240),
      endDate: shiftDays(s.today, 330),
      ageAsOf: shiftDays(s.today, 270),
    });
    const card = parsed(
      await s.admin.get(`${seasonUrl(s.org.orgId, spring.id)}/fees`),
      200,
      SeasonFees,
    );
    expect(card.stripe).toBe("connected");
  });

  it("the refresh page 302s to the same app link with r=refresh; non-UUID o or s is a plain 404; no other query value is echoed anywhere", async () => {
    const o = "3f1c2a4e-5b6d-4e8f-9a0b-1c2d3e4f5a6b";
    const sId = "4f1c2a4e-5b6d-4e8f-9a0b-1c2d3e4f5a6c";
    const r = await get(w, `/stripe/refresh?o=${o}&s=${sId}&evil=<script>alert(1)</script>&r=done`);
    expect(r.status).toBe(302);
    expect(r.headers.get("location")).toBe(`sportsmgmt://stripe-return?o=${o}&s=${sId}&r=refresh`);
    expect(r.headers.get("cache-control")).toContain("no-store");
    expect(JSON.stringify([...r.headers.entries()])).not.toContain("script");
    expect(await r.text()).not.toContain("script");
    for (const path of [
      `/stripe/return?o=not-a-uuid&s=${sId}`,
      `/stripe/return?o=${o}&s=1`,
      `/stripe/return?o=${o}`,
      "/stripe/return",
      `/stripe/refresh?o=${o}&s=${sId}%0d%0aX-Evil:1x`,
      "/stripe/refresh?o=<b>x</b>&s=y",
    ]) {
      const res = await get(w, path);
      expect(res.status, path).toBe(404);
      expect(res.headers.get("location"), path).toBeNull();
      const text = await res.text();
      expect(text, path).not.toContain("<b>");
      expect(() => JSON.parse(text), `${path} is plain text`).toThrow();
    }
  });

  it("[contracts §1.3, L4] the fake onboarding accepts only a next on the return base's origin and path /stripe/return or /stripe/refresh", async () => {
    const s = await feesScene(w, "fa-onboard-next");
    const res = await s.admin.post(connectUrl(s.org.orgId), { seasonId: s.seasonId });
    const { url } = parsed(res, 200, ConnectStripeResponse);
    const u = new URL(url);
    const acct = u.searchParams.get("a") as string;
    const next = new URL(u.searchParams.get("next") as string);
    const hostile = [
      `${next.origin}.evil.example/stripe/return?o=${s.org.orgId}&s=${s.seasonId}`, // string-prefix passes, origin differs
      `${next.origin}@evil.example/stripe/return`,
      `${next.origin}/v1/me`,
      `${next.origin}/stripe/fake/pay`,
      "https://evil.example/stripe/return",
      "sportsmgmt://stripe-return",
      "not a url",
    ];
    for (const n of hostile) {
      const r = await get(w, `/stripe/fake/onboard?a=${acct}&next=${encodeURIComponent(n)}`);
      expect(r.status, n).toBe(404);
      expect(r.headers.get("location"), n).toBeNull();
    }
    expect((await feesCard(s)).stripe, "a refused onboarding connects nothing").not.toBe(
      "connected",
    );
  });

  it("[M2] sync reads as the caller and stores only what the gateway says: pending with details submitted -> needs_details; active -> connected; the stored row equals the gateway's values", async () => {
    const s = await feesScene(w, "fa-sync");
    const mark = gw(w).requests.length;
    // no row: nothing to sync, nothing written, the gateway isn't called
    const none = await s.admin.post(syncUrl(s.org.orgId), {});
    expect(none.status, JSON.stringify(none.body)).toBe(200);
    expect(none.body).toEqual({ stripe: "not_connected" });
    expect(
      gw(w)
        .requests.slice(mark)
        .filter((r) => r.method === "retrieveAccount"),
    ).toHaveLength(0);

    const { accountId } = await connectViaFake(w, s);
    gw(w).setAccountState(accountId, { cardPaymentsStatus: "pending", detailsSubmitted: true });
    // a caller-supplied status in the body changes nothing
    const synced = await s.admin.post(syncUrl(s.org.orgId), {
      stripe: "connected",
      cardPaymentsStatus: "active",
    });
    expect([200, 422]).toContain(synced.status);
    const stored = async () =>
      (
        await w.sql<{ card_payments_status: string; details_submitted: boolean }>(
          "select card_payments_status, details_submitted from app.org_stripe_account where organization_id = $1::uuid",
          [s.org.orgId],
        )
      )[0];
    expect(await stored()).toEqual({ card_payments_status: "pending", details_submitted: true });
    expect((await feesCard(s)).stripe).toBe("needs_details");
    for (const status of ["restricted", "unsupported", "inactive"] as const) {
      gw(w).setAccountState(accountId, { cardPaymentsStatus: status });
      expect((await s.admin.post(syncUrl(s.org.orgId), {})).body).toEqual({
        stripe: "needs_details",
      });
    }
    gw(w).setAccountState(accountId, { cardPaymentsStatus: "active", detailsSubmitted: true });
    expect((await s.admin.post(syncUrl(s.org.orgId), {})).body).toEqual({ stripe: "connected" });
    expect((await stored())?.card_payments_status).toBe("active");
  });

  it("[M11] an account Stripe closed shows not_connected and can.connect; connecting creates a NEW account, replaces the row, audits both; a late event for the old account's payment still applies", async () => {
    const s = await payableScene(w, "fa-closed");
    const oldAcct = s.accountId;
    const pay = await startPayOk(s.priya, s.leo.id, s.leoReg);
    gw(w).setAccountState(oldAcct, { cardPaymentsStatus: "closed" });
    const closed = await s.admin.post(syncUrl(s.org.orgId), {});
    expect(closed.body).toEqual({ stripe: "not_connected" });
    const card = await feesCard(s);
    expect(card.stripe).toBe("not_connected");
    expect(card.can.connect).toBe(true);

    const mark = gw(w).requests.length;
    const again = await connectViaFake(w, s);
    expect(again.accountId).not.toBe(oldAcct);
    const create = gw(w)
      .requests.slice(mark)
      .find((r) => r.method === "createAccount");
    expect(JSON.stringify(create?.args)).toContain(`sm-acct-${s.org.orgId}-after-${oldAcct}`);
    const rows = await w.sql<{ stripe_account_id: string }>(
      "select stripe_account_id from app.org_stripe_account where organization_id = $1::uuid",
      [s.org.orgId],
    );
    expect(rows).toEqual([{ stripe_account_id: again.accountId }]);
    expect(await orgAuditCount(w, s.org.orgId, "fee.stripe_connected")).toBe(2);
    expect((await feesCard(s)).stripe).toBe("connected");

    // the payment started on the old account is still ours: its event arrives late and applies
    await gw(w).succeed(pay.piId);
    expect((await cardPaymentRow(w, pay.piId))?.status).toBe("succeeded");
    expect((await cardPaymentRow(w, pay.piId))?.stripe_account_id).toBe(oldAcct);
    expect((await paymentDetail(s, s.leoReg)).status).toBe("paid");
  });
});

describe("[AS-15, AS-18, FR-007, FR-015, Changed after approval 1 and M13] the Payments page", () => {
  /**
   * Fee $150. Eight children, last names that sort A..H:
   *   Aa paid by card ($150) · Bb marked cash · Cc unpaid · Dd unpaid · Ee card then fully refunded ($150)
   *   Ff withdrawn, never paid (leaves the page) · Gg removed after a card payment (stays) · Hh card $150, partial refund $50 (Paid, NOT counted as refunded: M13)
   */
  async function ledger(tag: string) {
    const s = await payableScene(w, tag);
    const fam = {
      aa: await registerFamily(w, s, "Ann", "Aa"),
      bb: await registerFamily(w, s, "Bo", "Bb"),
      cc: await registerFamily(w, s, "Cy", "Cc"),
      dd: await registerFamily(w, s, "Di", "Dd"),
      ee: await registerFamily(w, s, "Ed", "Ee"),
      ff: await registerFamily(w, s, "Flo", "Ff"),
      gg: await registerFamily(w, s, "Gus", "Gg"),
      hh: await registerFamily(w, s, "Hal", "Hh"),
    };
    const pay = async (f: { actor: typeof s.priya; child: { id: string }; regId: string }) =>
      startPayOk(f.actor, f.child.id, f.regId);
    const aa = await pay(fam.aa);
    await gw(w).succeed(aa.piId);
    await markPaid(s, fam.bb.regId, "cash");
    const ee = await pay(fam.ee);
    await gw(w).succeed(ee.piId);
    await gw(w).refund(ee.piId, 15000);
    const gg = await pay(fam.gg);
    await gw(w).succeed(gg.piId);
    const hh = await pay(fam.hh);
    await gw(w).succeed(hh.piId);
    await gw(w).refund(hh.piId, 5000);
    const wd = await fam.ff.actor.post(
      `/v1/children/${fam.ff.child.id}/registrations/${fam.ff.regId}/withdraw`,
    );
    expect(wd.status, JSON.stringify(wd.body)).toBe(204);
    return { s, fam };
  }

  it("the summary counts and totals follow the spec's rule (Paid net of refunds + marks at the fee; Unpaid = count x current fee; Refunded = refunds of Refunded rows only)", async () => {
    const { s } = await ledger("fa-ledger");
    const page = await paymentsPage(s);
    expect(page.feeCents).toBe(15000);
    expect(page.season).toMatchObject({ id: s.seasonId, name: s.seasonName, archived: false });
    expect(page.orgName).toBe(s.org.orgName);
    // Paid rows: Aa (card 15000), Bb (mark at the fee, 15000), Gg (card 15000), Hh (15000 - 5000 refunded = 10000): 4 rows, 55000.
    // Unpaid: Cc, Dd, plus Leo and Sofia of the scene (registered, never paid) = 4 x 15000 = 60000 owed. Refunded: Ee only, 15000.
    // The obvious alternative (every refund counted under Refunded) would say 20000 here, Hh's $50 included: M13.
    expect(page.summary.refunded).toEqual({ count: 1, totalCents: 15000 });
    expect(page.summary.unpaid).toEqual({ count: 4, owedCents: 60000 });
    expect(page.summary.paid.count).toBe(4);
    expect(page.summary.paid.totalCents).toBe(15000 + 15000 + 10000 + 15000);
  });

  it("rows: last name then first name; no row for Ff (withdrawn, never paid); Gg stays as 'removed' with its money; statuses, how and when, refunded date", async () => {
    const { s, fam } = await ledger("fa-rows");
    await s.admin.post(
      `/v1/admin/orgs/${s.org.orgId}/seasons/${s.seasonId}/registrations/${fam.gg.regId}/remove`,
      { expectedVersion: 1 },
    );
    const page = await paymentsPage(s);
    const names = page.rows.map((r) => r.child.lastName);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
    expect(names).not.toContain("Ff");
    const by = (last: string) => page.rows.find((r) => r.child.lastName === last);
    expect(by("Aa")).toMatchObject({
      status: "paid",
      paidVia: "card",
      registrationStatus: "active",
      divisionName: null,
    });
    expect(by("Bb")).toMatchObject({ status: "paid", paidVia: "cash" });
    expect(by("Cc")).toMatchObject({
      status: "unpaid",
      paidVia: null,
      paidOn: null,
      refundedOn: null,
    });
    expect(by("Ee")).toMatchObject({ status: "refunded" });
    expect(by("Ee")?.refundedOn).toEqual(expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/));
    expect(by("Gg")).toMatchObject({
      registrationStatus: "removed",
      status: "paid",
      paidVia: "card",
    });
    expect(by("Hh")).toMatchObject({ status: "paid", paidVia: "card" });
    for (const r of page.rows)
      expect(r.registeredOn).toEqual(expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/));
    // FR-015: names, division, status and dates only
    const text = JSON.stringify(page);
    for (const banned of [
      "dateOfBirth",
      "birth",
      "guardian",
      "phone",
      "email",
      "grade",
      "stripe_",
      "pi_fake",
      "acct_",
    ])
      expect(text, banned).not.toContain(banned);
  });

  it("[AS-18] a registration withdrawn before it had a payment leaves the list; one removed after a payment stays", async () => {
    const { s, fam } = await ledger("fa-withdrawn");
    const before = await regList(s.admin, s.org.orgId, s.seasonId);
    expect(before.total).toBeGreaterThan(0);
    const page = await paymentsPage(s);
    expect(page.rows.some((r) => r.child.lastName === "Ff")).toBe(false);
    expect(page.rows.some((r) => r.child.lastName === "Gg")).toBe(true);
    expect(fam.ff.regId).toBeDefined();
  });
});

describe("[AS-16, AS-17, FR-012, FR-016, M15] the payment page, mark and undo", () => {
  it("an unpaid registration: the fee, 'unpaid', no history, the buttons it can have", async () => {
    const s = await payableScene(w, "fa-detail");
    const d = await paymentDetail(s, s.leoReg);
    expect(d).toMatchObject({
      registrationId: s.leoReg,
      seasonName: s.seasonName,
      child: { firstName: "Leo", lastName: "Ortega" },
      divisionName: null,
      registrationStatus: "active",
      feeCents: 15000,
      status: "unpaid",
      paidTwice: false,
      history: [],
      can: { markPaid: true, undoMark: false },
    });
    expectError(
      await s.admin.get(paymentUrl(s, "0c1f6b0e-6f4a-4f55-9a53-6e0a7f3f9e11")),
      404,
      "not_found",
    );
  });

  it("mark cash with a note: Paid, history shows the method, the note and who; the family sees 'paid to the org' and never the note or the admin; audited", async () => {
    const s = await payableScene(w, "fa-mark");
    const before = await orgAuditCount(w, s.org.orgId, "fee.marked_paid");
    const d = await markPaid(s, s.sofiaReg, "cheque", "Cheque 1042");
    expect(d.status).toBe("paid");
    expect(d.can).toMatchObject({ markPaid: false, undoMark: true });
    expect(d.history).toHaveLength(1);
    expect(d.history[0]).toMatchObject({
      kind: "mark",
      method: "cheque",
      note: "Cheque 1042",
      undone: null,
    });
    expect(await orgAuditCount(w, s.org.orgId, "fee.marked_paid")).toBe(before + 1);

    // the family (AS-12 / FR-016)
    const res = await s.priya.get(`/v1/children/${s.sofia.id}/registrations`);
    const item = (res.body as { items: { fee: { status: string; paid: { via: string } } }[] })
      .items[0];
    expect(item?.fee).toMatchObject({ status: "paid", paid: { via: "org" } });
    const text = JSON.stringify(res.body);
    expect(text).not.toContain("Cheque 1042");
    expect(text).not.toContain(s.admin.firstName);
    expect(text).not.toContain(s.admin.lastName);
    expect(text).not.toContain("cheque");
    // M15: the note is in no log line
    expect(JSON.stringify(w.logs)).not.toContain("Cheque 1042");
  });

  it("a second mark is 409 fee_already_paid (the state check comes before the standing-mark check); the note never appears in the refusal or the logs", async () => {
    const s = await payableScene(w, "fa-mark-twice");
    await markPaid(s, s.leoReg, "cash");
    const res = await s.admin.post(`${paymentUrl(s, s.leoReg)}/mark`, {
      method: "cheque",
      note: "Cheque 1042 again",
    });
    expectError(res, 409, "fee_already_paid");
    expect(JSON.stringify(res.body)).not.toContain("Cheque 1042");
    expect(JSON.stringify(w.logs)).not.toContain("Cheque 1042 again");
  });

  it("a note of 201 characters or only spaces is 422 and nothing is marked; 200 is fine; the refusal doesn't echo the note", async () => {
    const s = await payableScene(w, "fa-note");
    const long = `Cheque 1042 ${"x".repeat(189)}`; // 201
    expect(long).toHaveLength(201);
    const res = await s.admin.post(`${paymentUrl(s, s.leoReg)}/mark`, {
      method: "cheque",
      note: long,
    });
    expectError(res, 422, "validation_failed");
    expect(JSON.stringify(res.body)).not.toContain("Cheque 1042");
    expectError(
      await s.admin.post(`${paymentUrl(s, s.leoReg)}/mark`, { method: "cheque", note: "   " }),
      422,
      "validation_failed",
    );
    expectError(
      await s.admin.post(`${paymentUrl(s, s.leoReg)}/mark`, { method: "barter", note: null }),
      422,
      "validation_failed",
    );
    expect((await paymentDetail(s, s.leoReg)).status).toBe("unpaid");
    expect(JSON.stringify(w.logs)).not.toContain(long);
    expect((await markPaid(s, s.leoReg, "cheque", long.slice(0, 200))).status).toBe("paid");
  });

  it("undo mark paid: back to Unpaid, the history keeps the mark with who undid it; a second undo is 410 gone; a new mark is a new history line; both audited", async () => {
    const s = await payableScene(w, "fa-undo");
    await markPaid(s, s.leoReg, "cash");
    const undone = parsed(
      await s.admin.post(`${paymentUrl(s, s.leoReg)}/undo-mark`, {}),
      200,
      RegistrationPayment,
    );
    expect(undone.status).toBe("unpaid");
    expect(undone.can).toMatchObject({ markPaid: true, undoMark: false });
    expect(undone.history[0]).toMatchObject({
      kind: "mark",
      method: "cash",
      undone: { by: expect.any(String) },
    });
    expect(await orgAuditCount(w, s.org.orgId, "fee.mark_undone")).toBe(1);
    expectError(await s.admin.post(`${paymentUrl(s, s.leoReg)}/undo-mark`, {}), 410, "gone");
    const again = await markPaid(s, s.leoReg, "cheque", "second");
    expect(again.history.filter((h) => h.kind === "mark")).toHaveLength(2);
    expect(await orgAuditCount(w, s.org.orgId, "fee.marked_paid")).toBe(2);
  });

  it("marking a withdrawn or removed registration is 410 gone; a card-paid one is 409 fee_already_paid", async () => {
    const s = await payableScene(w, "fa-mark-refuse");
    const paid = await startPayOk(s.priya, s.leo.id, s.leoReg);
    await gw(w).succeed(paid.piId);
    expectError(
      await s.admin.post(`${paymentUrl(s, s.leoReg)}/mark`, { method: "cash", note: null }),
      409,
      "fee_already_paid",
    );
    expect(
      (await s.priya.post(`/v1/children/${s.sofia.id}/registrations/${s.sofiaReg}/withdraw`))
        .status,
    ).toBe(204);
    expectError(
      await s.admin.post(`${paymentUrl(s, s.sofiaReg)}/mark`, { method: "cash", note: null }),
      410,
      "gone",
    );
  });

  it("[AS-23, M14] a card payment started before a mark and confirmed after it: both recorded, status Paid, paidTwice true; the pay step won't start another", async () => {
    const s = await payableScene(w, "fa-twice");
    const pay = await startPayOk(s.priya, s.leo.id, s.leoReg);
    await markPaid(s, s.leoReg, "cash");
    await gw(w).succeed(pay.piId);
    const d = await paymentDetail(s, s.leoReg);
    expect(d.status).toBe("paid");
    expect(d.paidTwice).toBe(true);
    expect(d.history.map((h) => h.kind).sort()).toEqual(["card", "mark"]);
    expect(d.can.markPaid).toBe(false);
    const regs = await childRegistrations(s.priya, s.leo.id);
    expect(regs[0]?.fee?.status).toBe("paid");
    const refused = await s.priya.post(
      `/v1/children/${s.leo.id}/registrations/${s.leoReg}/payments`,
      { attemptId: randomUUID() },
    );
    expectError(refused, 409, "fee_already_paid");
  });

  it("card payment and refund history, newest first, org-local dates; Paid twice needs both a card payment and a standing mark (two card payments alone aren't 'twice')", async () => {
    const s = await payableScene(w, "fa-history");
    const a = await startPayOk(s.priya, s.leo.id, s.leoReg);
    await gw(w).succeed(a.piId);
    await gw(w).refund(a.piId, 5000);
    const d = await paymentDetail(s, s.leoReg);
    expect(d.status).toBe("paid");
    expect(d.history.map((h) => h.kind)).toEqual(["refund", "card"]);
    expect(d.history[0]).toMatchObject({ kind: "refund", amountCents: 5000 });
    expect(d.history[1]).toMatchObject({ kind: "card", amountCents: 15000 });
    expect(d.paidTwice).toBe(false);
  });
});

describe("[FR-012] the org's own activity lists a fee action once per change", () => {
  it("setting the fee appears in the activity read of an admin (details are in fees-activity.test.ts)", async () => {
    const s = await feesScene(w, "fa-activity");
    await setFee(s, 15000);
    const res = await s.admin.get(`/v1/admin/orgs/${s.org.orgId}/activity`, {
      query: { limit: 50 },
    });
    const out = parsed(res, 200, OrgActivityResponse);
    expect(out.items.some((i) => i.action === "fee.amount_changed")).toBe(true);
  });
});

function shiftDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
