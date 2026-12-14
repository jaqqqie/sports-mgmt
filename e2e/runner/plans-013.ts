/**
 * Runner plans for the 013 flows (registration fees, fake Stripe). Seeds and checks go through the public API as harness
 * personas (Ida: an MFA-checked admin; Priya, Sam, Rosa: guardians) and the owner connection for read-only assertions.
 * Dana (a co-admin with no second step yet, the spec's "Dana") is on the phone in the admin flows; Priya is on the phone
 * in the guardian flows. The Stripe side is the API's fake gateway (STRIPE_MODE=fake, run.ts sets it, T104+): the
 * onboarding url is followed once by the harness without redirects, a card payment is `POST /stripe/fake/pay`, a refund is
 * `POST /stripe/fake/refund`. Every season is dated from the org's today, so the flows do not rot (any hour of the day).
 * Written and validated statically; NOT run (stage 5). Assumptions to confirm at the first run: the audit rows of the fee
 * actions carry `season_id` (as 009's registration rows do); `POST /stripe/fake/refund`'s `amountCents` is the amount of
 * ONE new refund (not a running total); a value a CHECK puts in `c.env` reaches the segments after it (as plans-009).
 */
import { randomUUID } from "node:crypto";
import type { Persona } from "./harness.ts";
import { assert, type Ctx, type Plan } from "./plans.ts";
import { addDays } from "./plans-004.ts";
import { count, dobForAge, openAsIda, registerAs, season } from "./plans-009.ts";

export const FEE_CENTS = 15000;
const PRIYA = { first: "Priya", last: "Ortega" };
const SAM = { first: "Sam", last: "Ortega" };
const ROSA = { first: "Rosa", last: "Castillo" };

const DANA = { first: "Dana", last: "Admin" };
const IDA = { first: "Ida", last: "Admin" };
const FALL = "Fall 2027";

/** League HCYFL, org Chargers; Ida (harness, MFA set up) first admin; Dana a co-admin with no second step (address in `danaKey` when given). Returns the org's today. */
async function chargersLike(c: Ctx, danaKey: string | null): Promise<string> {
  const league = await c.h.createLeague("HCYFL");
  c.s.orgId = await c.h.createOrg(league, "Boerne Youth Chargers");
  const ida = await c.h.firstAdmin(c.s.orgId, c.h.email("ida"), IDA, { rpId: c.linksHost });
  const dana = await c.h.adult(c.h.email("dana"), DANA);
  await c.h.addCoAdmin(c.s.orgId, ida, dana);
  if (danaKey) c.env[danaKey] = dana.email;
  c.s.hal = dana;
  c.s.ida = ida;
  c.s.seasons = {};
  c.s.divisions = {};
  return c.h.orgToday(ida, c.s.orgId);
}
const feesUrl = (c: Ctx) => `/v1/admin/orgs/${c.s.orgId}/seasons/${c.s.seasons[FALL]}/fees/amount`;

/** Ida takes the org through the fake onboarding (the url is followed once, redirects off) and syncs: Stripe state `connected`. */
export async function connectStripe(c: Ctx): Promise<void> {
  const r = await c.s.ida.post<{ url: string }>(`/v1/admin/orgs/${c.s.orgId}/stripe/connect`, {
    seasonId: c.s.seasons[FALL],
  });
  assert(r.status === 200, `connect answered ${r.status}`);
  const res = await fetch(r.body.url, { redirect: "manual" });
  assert(res.status === 302, `the fake onboarding answered ${res.status}, not a redirect`);
  const s = await c.s.ida.post<{ stripe: string }>(`/v1/admin/orgs/${c.s.orgId}/stripe/sync`, {});
  assert(
    s.status === 200 && s.body.stripe === "connected",
    "the org is connected to the fake Stripe",
  );
}

export async function setFee(
  c: Ctx,
  cents: number | null,
  version: number | null = null,
): Promise<void> {
  const r = await c.s.ida.post(feesUrl(c), { expectedVersion: version, amountCents: cents });
  assert(r.status === 200, `set fee answered ${r.status}`);
}

/** The guardian pays through the real pay-start route, then the fake sheet's `Pay` (signed webhook delivered by the API). */
export async function payByCard(
  p: Persona,
  childId: string,
  registrationId: string,
): Promise<string> {
  const r = await p.post<{ stripe: { paymentIntentClientSecret: string } }>(
    `/v1/children/${childId}/registrations/${registrationId}/payments`,
    { attemptId: randomUUID() },
  );
  assert(r.status === 201, `pay-start answered ${r.status}`);
  const pay = await p.post<{ ok: boolean }>("/stripe/fake/pay", {
    clientSecret: r.body.stripe.paymentIntentClientSecret,
  });
  assert(pay.status === 200, `the fake pay answered ${pay.status}`);
  return registrationId;
}

const paymentIntentOf = async (c: Ctx, registrationId: string): Promise<string> => {
  const rows = await c.h.sql<{ pi: string }>(
    "select stripe_payment_intent_id as pi from app.card_payment where registration_id = $1 and status = 'succeeded'",
    [registrationId],
  );
  assert(rows.length === 1, "one succeeded card payment");
  return (rows[0] as { pi: string }).pi;
};

async function refund(c: Ctx, registrationId: string, amountCents: number): Promise<void> {
  const r = await c.s.alice.post("/stripe/fake/refund", {
    paymentIntentId: await paymentIntentOf(c, registrationId),
    amountCents,
  });
  assert(r.status === 200, `the fake refund answered ${r.status}`);
}

const refundedCents = async (c: Ctx, registrationId: string): Promise<number> =>
  Number(
    (
      (await c.h.sql<{ n: string }>(
        "select coalesce(sum(amount_refunded_cents), 0)::text as n from app.card_payment where registration_id = $1",
        [registrationId],
      )) as { n: string }[]
    )[0]?.n,
  );

/** League, org, Ida (harness), Dana (co-admin); Fall 2027 starts in 60 days; registration open; REG_LINK set. */
async function world(c: Ctx, danaKey: string | null): Promise<{ asOf: string; today: string }> {
  const today = await chargersLike(c, danaKey);
  await season(c, today, FALL, 60);
  const { code } = await openAsIda(c, FALL);
  c.env.REG_LINK = `${c.scheme}://r#c=${code}`;
  c.env.ORG_ID = c.s.orgId;
  c.env.SEASON_ID = c.s.seasons[FALL] as string;
  return { today, asOf: addDays(addDays(today, 60), 30) };
}

/** Priya (c.s.alice) with Leo (9 on the as-of date) and Sofia (10); Sam (c.s.bob) is a guardian of both. */
async function ortegas(
  c: Ctx,
  asOf: string,
  priyaKey: string | null,
  samKey: string | null,
): Promise<{ leo: string; sofia: string }> {
  const priya = await c.h.adult(c.h.email("priya"), PRIYA);
  const sam = await c.h.adult(c.h.email("sam"), SAM);
  c.s.alice = priya;
  c.s.bob = sam;
  if (priyaKey) c.env[priyaKey] = priya.email;
  if (samKey) c.env[samKey] = sam.email;
  const leo = (await c.h.createChild(priya, { first: "Leo", last: "Ortega" }, dobForAge(asOf, 9)))
    .id;
  const sofia = (
    await c.h.createChild(priya, { first: "Sofia", last: "Ortega" }, dobForAge(asOf, 10))
  ).id;
  await c.h.addGuardian(priya, leo, sam, "father");
  await c.h.addGuardian(priya, sofia, sam, "father");
  c.env.LEO_ID = leo;
  c.env.SOFIA_ID = sofia;
  return { leo, sofia };
}

const division = (c: Ctx, name: string) => c.s.divisions[`${FALL}:${name}`] as string;

const auditCount = (c: Ctx, action: string) =>
  count(c, "select count(*)::text as n from audit.entry where action = $1 and season_id = $2", [
    action,
    c.s.seasons[FALL],
  ]);

export const PLANS_013: Record<string, Plan> = {
  // 1: Dana connects Stripe through the (fake) hosted onboarding and sets the fee. Leo is registered, so the card says "0 of 1 paid".
  "fees-013-us1-connect-and-fee": {
    seed: async (c) => {
      const { asOf } = await world(c, "EMAIL");
      const { leo } = await ortegas(c, asOf, null, null);
      await registerAs(
        c.s.alice,
        c.env.REG_LINK?.split("c=")[1] as string,
        leo,
        "3",
        division(c, "3rd–4th"),
      );
    },
    checks: [
      async (c) => {
        const acct = await c.h.sql<{ s: string }>(
          "select card_payments_status as s from app.org_stripe_account where organization_id = $1",
          [c.s.orgId],
        );
        assert(
          acct.length === 1 && acct[0]?.s === "active",
          "the org's fake Stripe account is active",
        );
        const fee = await c.h.sql<{ cents: number }>(
          "select amount_cents as cents from app.season_fee where season_id = $1",
          [c.s.seasons[FALL]],
        );
        assert(
          fee.length === 1 && fee[0]?.cents === FEE_CENTS,
          "the season fee is 15000 cents (0.50 was refused)",
        );
        assert((await auditCount(c, "fee.amount_changed")) === 1, "one fee.amount_changed entry");
      },
    ],
  },

  // 2: Priya opens the link (a fee, Stripe connected), registers Leo, pays through the fake sheet and sees Paid.
  "fees-013-us1-register-and-pay": {
    seed: async (c) => {
      const { asOf } = await world(c, null);
      await connectStripe(c);
      await setFee(c, FEE_CENTS);
      await ortegas(c, asOf, "EMAIL", "EMAIL2");
      c.env.D34 = division(c, "3rd–4th");
    },
    checks: [
      async (c) => {
        const rows = await c.h.sql<{ status: string; cents: number; by: string; reg: string }>(
          "select cp.status, cp.amount_cents as cents, cp.started_by_adult_id::text as by, cp.registration_id::text as reg from app.card_payment cp join app.season_registration sr on sr.id = cp.registration_id where sr.child_id = $1",
          [c.env.LEO_ID],
        );
        assert(
          rows.length === 1 && rows[0]?.status === "succeeded" && rows[0]?.cents === FEE_CENTS,
          "one succeeded card payment of 15000 cents for Leo",
        );
        assert(rows[0]?.by === c.s.alice.userId, "Priya started it");
        assert((await auditCount(c, "fee.card_paid")) === 1, "one fee.card_paid entry");
      },
    ],
  },

  // 3: Sofia is registered and Pay later is tapped; the sheet is declined; Sam (the other guardian) sees the same Pay button.
  "fees-013-us1-pay-later-and-decline": {
    seed: async (c) => {
      const { asOf } = await world(c, null);
      await connectStripe(c);
      await setFee(c, FEE_CENTS);
      await ortegas(c, asOf, "EMAIL", "EMAIL2");
    },
    checks: [
      async (c) => {
        const regs = await c.h.sql<{ id: string; status: string }>(
          "select id::text, status::text from app.season_registration where child_id = $1",
          [c.env.SOFIA_ID],
        );
        assert(regs.length === 1 && regs[0]?.status === "active", "Sofia is registered");
        const paid = await count(
          c,
          "select count(*)::text as n from app.card_payment where registration_id = $1 and status = 'succeeded'",
          [regs[0]?.id],
        );
        assert(paid === 0, "the declined payment left nothing paid");
        assert((await auditCount(c, "fee.card_paid")) === 0, "no fee.card_paid entry");
      },
    ],
  },

  // 4: Dana's Payments page: summary, the Unpaid filter, marks (cheque with a note, undone; cash in the SC-005 five taps).
  "fees-013-us1-who-has-paid": {
    seed: async (c) => {
      const { asOf } = await world(c, "EMAIL");
      await connectStripe(c);
      await setFee(c, FEE_CENTS);
      const { leo, sofia } = await ortegas(c, asOf, null, null);
      const rosa = await c.h.adult(c.h.email("rosa"), ROSA);
      const mia = (
        await c.h.createChild(rosa, { first: "Mia", last: "Castillo" }, dobForAge(asOf, 9))
      ).id;
      const code = (c.env.REG_LINK as string).split("c=")[1] as string;
      c.env.LEO_REG = await registerAs(c.s.alice, code, leo, "3", division(c, "3rd–4th"));
      c.env.SOFIA_REG = await registerAs(c.s.alice, code, sofia, "5", division(c, "5th"));
      c.env.MIA_REG = await registerAs(rosa, code, mia, "3", division(c, "3rd–4th"));
      await payByCard(rosa, mia, c.env.MIA_REG);
    },
    checks: [
      async (c) => {
        const marks = await c.h.sql<{
          reg: string;
          method: string;
          note: string | null;
          undone: boolean;
        }>(
          "select registration_id::text as reg, method, note, (undone_at is not null) as undone from app.fee_mark where season_id = $1 order by marked_at",
          [c.s.seasons[FALL]],
        );
        assert(marks.length === 2, "two marks: Leo's (undone) and Sofia's");
        assert(
          marks[0]?.reg === c.env.LEO_REG &&
            marks[0]?.method === "cheque" &&
            marks[0]?.note === "Cheque 1042" &&
            marks[0]?.undone,
          "Leo's mark is a cheque with the note, and undone",
        );
        assert(
          marks[1]?.reg === c.env.SOFIA_REG &&
            marks[1]?.method === "cash" &&
            marks[1]?.note === null &&
            !marks[1]?.undone,
          "Sofia's mark is cash with no note, standing",
        );
        assert((await auditCount(c, "fee.marked_paid")) === 2, "two fee.marked_paid entries");
        assert((await auditCount(c, "fee.mark_undone")) === 1, "one fee.mark_undone entry");
      },
    ],
  },

  // 5: Leo paid by card (seed); the runner refunds 5000, then the rest, through the fake; Priya's phone shows each state.
  "fees-013-us1-refund-shows": {
    seed: async (c) => {
      const { asOf } = await world(c, null);
      await connectStripe(c);
      await setFee(c, FEE_CENTS);
      const { leo } = await ortegas(c, asOf, "EMAIL", null);
      const code = (c.env.REG_LINK as string).split("c=")[1] as string;
      c.env.LEO_REG = await registerAs(c.s.alice, code, leo, "3", division(c, "3rd–4th"));
      await payByCard(c.s.alice, leo, c.env.LEO_REG);
    },
    checks: [
      async (c) => {
        await refund(c, c.env.LEO_REG as string, 5000);
        assert((await refundedCents(c, c.env.LEO_REG as string)) === 5000, "5000 cents refunded");
      },
      async (c) => {
        await refund(c, c.env.LEO_REG as string, 10000);
        assert(
          (await refundedCents(c, c.env.LEO_REG as string)) === FEE_CENTS,
          "the whole 15000 cents refunded",
        );
        assert((await auditCount(c, "fee.card_refunded")) >= 1, "refunds were audited");
      },
    ],
  },

  // 6: the stripe-return link opens the season page of a signed-in admin, on a cold start; Back goes to the admin root.
  "fees-013-nav-01-stripe-return-link": {
    seed: async (c) => {
      await world(c, "EMAIL");
      c.env.RETURN_LINK = `${c.scheme}://stripe-return?o=${c.s.orgId}&s=${c.s.seasons[FALL]}&r=done`;
    },
  },

  // 7: a11y: Dana is also Leo's guardian. The child row and pay step, then the Fees card, Payments page and payment page,
  // in dark mode (iPhone 15) and at the largest text (iPhone SE). Sofia is paid by card, Mia by a cash mark.
  "fees-013-a11y": {
    seed: async (c) => {
      const { asOf } = await world(c, "EMAIL");
      await connectStripe(c);
      await setFee(c, FEE_CENTS);
      const dana = c.s.hal;
      const code = (c.env.REG_LINK as string).split("c=")[1] as string;
      const leo = (await c.h.createChild(dana, { first: "Leo", last: "Admin" }, dobForAge(asOf, 9)))
        .id;
      c.env.LEO_REG = await registerAs(dana, code, leo, "3", division(c, "3rd–4th"));
      const { sofia } = await ortegas(c, asOf, null, null);
      c.env.SOFIA_REG = await registerAs(c.s.alice, code, sofia, "5", division(c, "5th"));
      await payByCard(c.s.alice, sofia, c.env.SOFIA_REG);
      const rosa = await c.h.adult(c.h.email("rosa"), ROSA);
      const mia = (
        await c.h.createChild(rosa, { first: "Mia", last: "Castillo" }, dobForAge(asOf, 9))
      ).id;
      const miaReg = await registerAs(rosa, code, mia, "3", division(c, "3rd–4th"));
      const m = await c.s.ida.post(
        `/v1/admin/orgs/${c.s.orgId}/seasons/${c.s.seasons[FALL]}/payments/${miaReg}/mark`,
        { method: "cash", note: null },
      );
      assert(m.status === 200, `mark paid answered ${m.status}`);
    },
  },
};
