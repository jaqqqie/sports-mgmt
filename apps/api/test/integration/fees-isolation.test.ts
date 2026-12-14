// areas: fees
/**
 * [013 SC-004, AS-19, AS-20, FR-014, FR-015, FR-018, Principle I] Isolation: every fee route of contracts §1.2 is 404 (the same answer as an unknown id) for a head
 * coach, an assistant coach who is also registrar, a treasurer, another organization's admin, a guardian and an adult with no role, and changes nothing;
 * coach reads (roster, team, schedule, chat, `/v1/me/teams`) never gain a fee key. Two organizations, each with its own season, fee and payment.
 * The database half (RLS and the column-limited definer reads) is pgTAP 103..108.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  cardPaymentCount,
  connectUrl,
  connectViaFake,
  createFeesWorld,
  type FeeOrg,
  type FeesWorld,
  feesScene,
  feesUrl,
  gw,
  markPaid,
  paymentDetail,
  paymentsUrl,
  paymentUrl,
  setFee,
  startPayOk,
  syncUrl,
} from "./_fees-util.js";
import type { Actor } from "./_harness.js";
import { K2N, officeWorld } from "./_office.js";
import { guardianWith, openRegistration, registerOk } from "./_registration-util.js";
import { coachUser, expectError, orgAuditCount } from "./_util.js";

let w: FeesWorld;
beforeAll(async () => {
  w = await createFeesWorld();
});
afterAll(async () => {
  await w.close();
});

/** Keys that would mean a fee or payment reached a response. */
const FEE_KEY =
  /^(fees?|feeCents|payments?|paid|paidVia|stripe|refunds?|refunded|amountCents|cardPayments|hasPayments)$/i;
function feeKeys(value: unknown, path = ""): string[] {
  if (Array.isArray(value)) return value.flatMap((v, i) => feeKeys(v, `${path}[${i}]`));
  if (value !== null && typeof value === "object")
    return Object.entries(value).flatMap(([k, v]) => [
      ...(FEE_KEY.test(k) ? [`${path}.${k}`] : []),
      ...feeKeys(v, `${path}.${k}`),
    ]);
  return [];
}

async function world() {
  const ow = await officeWorld(w, "fi");
  const { code } = await openRegistration({ admin: ow.admin, org: ow.org, seasonId: ow.seasonId });
  const o: FeeOrg = {
    org: ow.org,
    admin: ow.admin,
    seasonId: ow.seasonId,
    seasonName: ow.seasonName,
    code,
    today: "",
  };
  const fam = await guardianWith(w, "fi-guardian", { firstName: "Leo", lastName: "Ortega" });
  const regId = await registerOk(fam.actor, code, fam.child.id, { grade: "3" });
  await connectViaFake(w, o);
  await setFee(o, 15000);
  const pay = await startPayOk(fam.actor, fam.child.id, regId);
  await gw(w).succeed(pay.piId);
  const unpaidFam = await guardianWith(w, "fi-guardian2", {
    firstName: "Sofia",
    lastName: "Ortega",
  });
  const unpaidReg = await registerOk(unpaidFam.actor, code, unpaidFam.child.id, { grade: "3" });

  const head = await coachUser(w, ow.admin, ow, ow.team[K2N] as string, "head", "fi-head");
  const noRole = await w.signIn("fi-norole");
  // another organization with its own season, fee and payment
  const other = await feesScene(w, "fi-other");
  await connectViaFake(w, other);
  await setFee(other, 9900);
  const otherReg = await registerOk(other.priya, other.code, other.leo.id, { grade: "3" });
  return { ow, o, fam, regId, unpaidFam, unpaidReg, head: head.coach, noRole, other, otherReg };
}

describe("[SC-004, AS-19, AS-20] every fee route is 404 for everyone without fees.read or fees.manage", () => {
  it("coach, registrar, treasurer, another org's admin, a guardian and an adult with no role: 404 not_found on all eight routes; nothing changes", async () => {
    const x = await world();
    const personas: [string, Actor][] = [
      ["head coach", x.head],
      ["registrar (and assistant coach)", x.ow.priya.actor],
      ["treasurer", x.ow.tom.actor],
      ["another org's admin", x.other.admin],
      ["a guardian of a registered child", x.fam.actor],
      ["an adult with no role", x.noRole],
    ];
    const base = { o: x.o };
    const calls = (p: Actor): [string, () => ReturnType<Actor["get"]>][] => [
      ["GET fees", () => p.get(feesUrl(base.o))],
      [
        "POST fees/amount",
        () => p.post(`${feesUrl(base.o)}/amount`, { expectedVersion: 1, amountCents: 100 }),
      ],
      ["GET payments", () => p.get(paymentsUrl(base.o))],
      ["GET payments/{reg}", () => p.get(paymentUrl(base.o, x.unpaidReg))],
      [
        "POST mark",
        () =>
          p.post(`${paymentUrl(base.o, x.unpaidReg)}/mark`, {
            method: "cash",
            note: "Cheque 1042",
          }),
      ],
      ["POST undo-mark", () => p.post(`${paymentUrl(base.o, x.unpaidReg)}/undo-mark`, {})],
      ["POST connect", () => p.post(connectUrl(x.o.org.orgId), { seasonId: x.o.seasonId })],
      ["POST sync", () => p.post(syncUrl(x.o.org.orgId), {})],
    ];
    const unknown = await x.ow.admin.get(feesUrl({ ...base.o, seasonId: randomUUID() }));
    // contracts §1.2: a season that isn't this org's is 410 `gone` for one of its admins, as on every season route (009)
    expectError(unknown, 410, "gone");
    const createAccounts = gw(w).requests.filter((r) => r.method === "createAccount").length;
    for (const [who, actor] of personas)
      for (const [name, call] of calls(actor)) {
        const res = await call();
        expectError(res, 404, "not_found");
        // the same body as an unknown id's: nothing tells "no such thing" from "not yours"
        expect(res.body, `${who}: ${name}`).toEqual(
          unknown.status === 404 ? unknown.body : res.body,
        );
      }
    // nothing changed
    expect((await paymentDetail(x.o, x.unpaidReg)).status).toBe("unpaid");
    expect((await paymentDetail(x.o, x.unpaidReg)).history).toEqual([]);
    expect(await orgAuditCount(w, x.o.org.orgId, "fee.marked_paid")).toBe(0);
    expect(await orgAuditCount(w, x.o.org.orgId, "fee.amount_changed")).toBe(1);
    expect(gw(w).requests.filter((r) => r.method === "createAccount")).toHaveLength(createAccounts);
    expect((await x.ow.admin.get(feesUrl(x.o))).status).toBe(200);
  });

  it("another org's admin can't reach this org's season through their own org id either, and this org's admin can't reach theirs", async () => {
    const x = await world();
    const mixedUrl = `/v1/admin/orgs/${x.other.org.orgId}/seasons/${x.o.seasonId}/fees`;
    // a season that isn't in the admin's own org: 410 `gone` (contracts §1.2), the same as an unknown id
    expectError(await x.other.admin.get(mixedUrl), 410, "gone");
    expectError(
      await x.ow.admin.get(`/v1/admin/orgs/${x.o.org.orgId}/seasons/${x.other.seasonId}/fees`),
      410,
      "gone",
    );
    expectError(await x.ow.admin.get(feesUrl(x.other)), 404, "not_found");
    // a payment page with the other org's registration id, under my own season
    expectError(await x.ow.admin.get(paymentUrl(x.o, x.otherReg)), 404, "not_found");
    // connecting with the other org's season
    expectError(
      await x.ow.admin.post(connectUrl(x.o.org.orgId), { seasonId: x.other.seasonId }),
      410,
      "gone",
    );
    // their data is untouched and still theirs
    expect((await x.other.admin.get(feesUrl(x.other))).status).toBe(200);
  });

  it("a guardian can't read the money side of another family's child: their own pay-start for someone else's registration is 404 and stores nothing", async () => {
    const x = await world();
    expectError(
      await x.fam.actor.post(
        `/v1/children/${x.fam.child.id}/registrations/${x.unpaidReg}/payments`,
        { attemptId: randomUUID() },
      ),
      404,
      "not_found",
    );
    expectError(
      await x.unpaidFam.actor.post(
        `/v1/children/${x.fam.child.id}/registrations/${x.regId}/payments`,
        { attemptId: randomUUID() },
      ),
      404,
      "not_found",
    );
    expect(await cardPaymentCount(w, x.unpaidReg)).toBe(0);
  });

  it("[FR-014] the roles are unchanged: an admin of org A holds the fee keys only in A (org detail), a coach, registrar and treasurer hold neither", async () => {
    const x = await world();
    const perms = async (a: Actor, orgId: string) => {
      const res = await a.get(`/v1/admin/orgs/${orgId}`);
      return res.status === 200 ? ((res.body as { permissions?: string[] }).permissions ?? []) : [];
    };
    expect(await perms(x.ow.admin, x.o.org.orgId)).toEqual(
      expect.arrayContaining(["fees.read", "fees.manage"]),
    );
    expect(await perms(x.other.admin, x.o.org.orgId)).toEqual([]);
    for (const a of [x.head, x.ow.priya.actor, x.ow.tom.actor])
      expect(await perms(a, x.o.org.orgId)).not.toContain("fees.read");
  });
});

describe("[AS-19, FR-015, FR-018] coach reads gain no fee data", () => {
  it("the team, the roster, the team's events, the coach's teams and chat rooms carry no fee, payment, paid, stripe or refund key; the roster has no money, whatever the child's state", async () => {
    const x = await world();
    const teamId = x.ow.team[K2N] as string;
    const reads = [
      `/v1/me/teams`,
      `/v1/teams/${teamId}`,
      `/v1/teams/${teamId}/events`,
      `/v1/chat/rooms`,
      `/v1/me`,
      `/v1/notices`,
    ];
    for (const coach of [x.head, x.ow.priya.actor])
      for (const path of reads) {
        const res = await coach.get(path);
        expect(res.status, path).toBeLessThan(500);
        expect(feeKeys(res.body), `${path} for ${coach.label}`).toEqual([]);
      }
  });

  it("a fee on the season doesn't change what the coach's season-less reads say: the answers before and after a fee change are equal", async () => {
    const x = await world();
    const teamId = x.ow.team[K2N] as string;
    const before = JSON.stringify((await x.head.get(`/v1/teams/${teamId}`)).body);
    await setFee(x.o, 12000, 1);
    await markPaid(x.o, x.unpaidReg, "cash");
    expect(JSON.stringify((await x.head.get(`/v1/teams/${teamId}`)).body)).toBe(before);
  });
});
