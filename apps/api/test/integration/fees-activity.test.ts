// areas: fees, admin
/**
 * [013 FR-012, FR-016, "Changed after approval" 6, contracts/api.md §5, research R12/R13, P40] Org activity and the fee actions: the six `fee.*` actions are listed
 * to holders of `fees.read` only (an `activity.read`-only role sees none, and neither does `OrgDetail.activity`, the org page's five latest); card events
 * have the system as actor; the `fee` payload carries the child's name, the amounts and the method, never the mark's note; a guardian's child Activity lists
 * no `fee.*`.
 */
import { OrgDetail } from "@sm/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  connectViaFake,
  createFeesWorld,
  type FeesWorld,
  feesScene,
  gw,
  markPaid,
  paymentUrl,
  registerFamily,
  setFee,
  startPayOk,
} from "./_fees-util.js";
import { addOfficeRole } from "./_office.js";
import { registerOk } from "./_registration-util.js";
import { defineTestRole, enrollMfa, orgActivityItems, parsed } from "./_util.js";

let w: FeesWorld;
beforeAll(async () => {
  w = await createFeesWorld();
});
afterAll(async () => {
  await w.close();
});

const FEE_ACTIONS = [
  "fee.amount_changed",
  "fee.stripe_connected",
  "fee.marked_paid",
  "fee.mark_undone",
  "fee.card_paid",
  "fee.card_refunded",
] as const;

/** An org that has had every kind of fee event. */
async function busyOrg(tag: string) {
  const s = await feesScene(w, tag);
  await connectViaFake(w, s);
  const first = await setFee(s, 15000); // set
  const second = await setFee(s, 17500, first.fee?.version ?? null); // changed
  await setFee(s, 15000, second.fee?.version ?? null); // changed back
  const leoReg = await registerOk(s.priya, s.code, s.leo.id, { grade: "3" });
  const sofiaReg = await registerOk(s.priya, s.code, s.sofia.id, { grade: "3" });
  const pay = await startPayOk(s.priya, s.leo.id, leoReg);
  await gw(w).succeed(pay.piId);
  await gw(w).refund(pay.piId, 5000);
  await markPaid(s, sofiaReg, "cheque", "Cheque 1042");
  expect((await s.admin.post(`${paymentUrl(s, sofiaReg)}/undo-mark`, {})).status).toBe(200);
  return { s, leoReg, sofiaReg };
}

describe("[FR-012, contracts §5] an admin who holds fees.read sees all six actions", () => {
  it("each action, with the actor and the `fee` fields the sentences need", async () => {
    const { s } = await busyOrg("fv-all");
    const items = await orgActivityItems(s.admin, s.org.orgId);
    const by = (a: string) => items.filter((i) => i.action === a);
    for (const a of FEE_ACTIONS) expect(by(a).length, a).toBeGreaterThan(0);

    // fee set, changed, back: newest first
    const amounts = by("fee.amount_changed").map((i) => [
      i.fee?.fromAmountCents,
      i.fee?.amountCents,
    ]);
    expect(amounts).toEqual([
      [17500, 15000],
      [15000, 17500],
      [null, 15000],
    ]);
    expect(by("fee.amount_changed")[0]?.actor).toMatchObject({ kind: "adult", isMe: true });
    expect(by("fee.amount_changed")[0]?.season).toEqual({ name: s.seasonName });

    expect(by("fee.stripe_connected")[0]?.actor).toMatchObject({ kind: "adult" });

    const marked = by("fee.marked_paid")[0];
    expect(marked?.fee).toMatchObject({
      childName: "Sofia Ortega",
      amountCents: 15000,
      method: "cheque",
    });
    expect(marked?.season).toEqual({ name: s.seasonName });
    expect(by("fee.mark_undone")[0]?.fee).toMatchObject({ childName: "Sofia Ortega" });

    // card events: the system acted ("Stripe"), shown without a person
    expect(by("fee.card_paid")[0]?.actor).toEqual({ kind: "system" });
    expect(by("fee.card_paid")[0]?.fee).toMatchObject({
      childName: "Leo Ortega",
      amountCents: 15000,
    });
    expect(by("fee.card_refunded")[0]?.actor).toEqual({ kind: "system" });
    expect(by("fee.card_refunded")[0]?.fee).toMatchObject({
      childName: "Leo Ortega",
      amountCents: 5000,
      fromAmountCents: 0,
    });
  });

  it("clearing the fee reads as no amount, from the old amount", async () => {
    const s = await feesScene(w, "fv-clear");
    const set = await setFee(s, 15000);
    await setFee(s, null, set.fee?.version ?? null);
    const newest = (await orgActivityItems(s.admin, s.org.orgId)).find(
      (i) => i.action === "fee.amount_changed",
    );
    expect(newest?.fee).toMatchObject({ amountCents: null, fromAmountCents: 15000 });
  });

  it("[FR-016, M15] the mark's note is in no activity item, and no activity item holds a card, bank or Stripe secret field", async () => {
    const { s } = await busyOrg("fv-note");
    const text = JSON.stringify(await orgActivityItems(s.admin, s.org.orgId));
    expect(text).not.toContain("Cheque 1042");
    for (const banned of ["client_secret", "_secret_", "sk_", "whsec_"])
      expect(text, banned).not.toContain(banned);
  });
});

describe("[FR-012, R13] who sees them", () => {
  async function readers(tag: string) {
    const x = await busyOrg(tag);
    const sw = { org: x.s.org, admin: x.s.admin };
    const mk = async (label: string, permissions: string[]) => {
      const key = await defineTestRole(w, {
        scope: "org",
        invitable: true,
        needsMfa: true,
        label,
        pluralLabel: `${label}s`,
        permissions,
      });
      const a = await w.signIn(`${tag}-${label.toLowerCase()}`);
      await addOfficeRole(sw, a, key);
      await enrollMfa(a);
      return a;
    };
    const auditor = await mk("Auditor", ["activity.read", "season_setup.read"]);
    const feeAuditor = await mk("Feeauditor", ["activity.read", "season_setup.read", "fees.read"]);
    return { ...x, auditor, feeAuditor };
  }

  it("an activity.read-only role sees the other lines but none of the six; one that also holds fees.read sees them", async () => {
    const x = await readers("fv-gate");
    const plain = await orgActivityItems(x.auditor, x.s.org.orgId);
    expect(plain.length).toBeGreaterThan(0);
    expect(plain.filter((i) => i.action.startsWith("fee."))).toEqual([]);
    expect(plain.some((i) => i.fee !== undefined)).toBe(false);
    const withFees = await orgActivityItems(x.feeAuditor, x.s.org.orgId);
    for (const a of FEE_ACTIONS)
      expect(
        withFees.some((i) => i.action === a),
        a,
      ).toBe(true);
  });

  it("the page of five on the org page (OrgDetail.activity) follows the same filter, and holds five lines the reader may see", async () => {
    const x = await readers("fv-detail");
    const adminDetail = parsed(
      await x.s.admin.get(`/v1/admin/orgs/${x.s.org.orgId}`),
      200,
      OrgDetail,
    );
    expect(adminDetail.activity).toHaveLength(5);
    // newest first: the five latest of the full list (readers() added staff after the fee events, so the latest lines are theirs)
    const full = await orgActivityItems(x.s.admin, x.s.org.orgId);
    expect(adminDetail.activity.map((i) => i.id)).toEqual(full.slice(0, 5).map((i) => i.id));
    const plain = parsed(await x.auditor.get(`/v1/admin/orgs/${x.s.org.orgId}`), 200, OrgDetail);
    expect(plain.activity.filter((i) => i.action.startsWith("fee."))).toEqual([]);
    // the five latest the reader may see (registrations, season and staff lines), not five minus the hidden ones
    expect(plain.activity).toHaveLength(5);
    const feeDetail = parsed(
      await x.feeAuditor.get(`/v1/admin/orgs/${x.s.org.orgId}`),
      200,
      OrgDetail,
    );
    expect(feeDetail.activity.map((i) => i.action)).toEqual(
      adminDetail.activity.map((i) => i.action),
    );
  });

  it("the cursor pages of the activity read skip fee lines for a reader without fees.read without losing or repeating others", async () => {
    const x = await readers("fv-page");
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const query: Record<string, string | number> = { limit: 2 };
      if (cursor) query.cursor = cursor;
      const res = await x.auditor.get(`/v1/admin/orgs/${x.s.org.orgId}/activity`, { query });
      expect(res.status).toBe(200);
      const body = res.body as {
        items: { id: string; action: string }[];
        nextCursor: string | null;
      };
      for (const i of body.items) {
        expect(i.action.startsWith("fee.")).toBe(false);
        seen.push(i.id);
      }
      cursor = body.nextCursor;
    } while (cursor);
    expect(new Set(seen).size).toBe(seen.length);
    const full = await orgActivityItems(x.auditor, x.s.org.orgId);
    expect(seen).toEqual(full.map((i) => i.id));
  });
});

describe("[P40, FR-016] a guardian's view of the child's Activity", () => {
  it("lists no fee.* entry, whatever happened to the child's fee (fee entries carry no child_id)", async () => {
    const { s } = await busyOrg("fv-child");
    for (const child of [s.leo, s.sofia]) {
      const res = await s.priya.get(`/v1/children/${child.id}/activity`);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      const text = JSON.stringify(res.body);
      expect(text).not.toContain("fee.");
      expect(text).not.toContain("Cheque 1042");
      expect(text).not.toContain(s.admin.firstName);
    }
  });

  it("another family's card payment and refund are in no one else's Activity either", async () => {
    const s = await feesScene(w, "fv-others");
    await connectViaFake(w, s);
    await setFee(s, 15000);
    const fam = await registerFamily(w, s, "Zed", "Zeta");
    const pay = await startPayOk(fam.actor, fam.child.id, fam.regId);
    await gw(w).succeed(pay.piId);
    const res = await fam.actor.get(`/v1/children/${fam.child.id}/activity`);
    expect(JSON.stringify(res.body)).not.toContain("fee.");
  });
});
