/**
 * 013 (specs/013-registration-fees T017): helpers for the fee integration tests. Additive; `_util.ts` and `_registration-util.ts` are other lanes'.
 *
 * ASSUMPTIONS about `setup.ts` (API-B, tasks T059; contracts/api.md §3 "`setup.ts` passes `new FakeStripeGateway(...)` by default (opt out with
 * `{ payments: null }`)"): the world `createWorld({ payments: null })` opts out, and the returned world ALSO exposes
 *   - `payments: FakeStripeGateway | null`   (the gateway the app was built with)
 *   - `fetch(req: Request): Promise<Response>`  (the app's own `app.fetch`: the tests post signed webhook requests and follow the 302 chain with it,
 *     so the raw body and signature header reach the app untouched, which `Actor.post` can't do).
 * If API-B names them otherwise, change `FeesWorld` below: it is the only place.
 */
import { randomUUID } from "node:crypto";
import {
  ConnectStripeResponse,
  RegistrationPayment,
  type RegistrationPayment as RegistrationPaymentT,
  SeasonFees,
  SeasonPayments,
  StartPaymentResponse,
} from "@sm/contracts";
import { expect } from "vitest";
import { FakeStripeGateway } from "../../src/payments/fake-gateway.js";
import type { Actor, World } from "./_harness.js";
import { dobForAge, guardianWith, openWorld, registerOk } from "./_registration-util.js";
import { orgToday, parsed } from "./_util.js";
import { createWorld } from "./setup.js";

export type FeesWorld = World & {
  payments: FakeStripeGateway | null;
  fetch: (req: Request) => Promise<Response>;
};

/** `createWorld`, optionally with card payments off (`STRIPE_MODE=off`: `payments` is null). */
export async function createFeesWorld(opts: { payments?: null } = {}): Promise<FeesWorld> {
  const w = await (createWorld as (o?: unknown) => Promise<World>)(
    opts.payments === null ? { payments: null } : undefined,
  );
  return w as FeesWorld;
}

export const gw = (w: FeesWorld): FakeStripeGateway => {
  if (!(w.payments instanceof FakeStripeGateway))
    throw new Error("this world has no fake payments gateway");
  return w.payments;
};

// --- URLs ---
export const seasonUrl = (orgId: string, seasonId: string) =>
  `/v1/admin/orgs/${orgId}/seasons/${seasonId}`;
export const feesUrl = (o: { org: { orgId: string }; seasonId: string }) =>
  `${seasonUrl(o.org.orgId, o.seasonId)}/fees`;
export const paymentsUrl = (o: { org: { orgId: string }; seasonId: string }) =>
  `${seasonUrl(o.org.orgId, o.seasonId)}/payments`;
export const paymentUrl = (o: { org: { orgId: string }; seasonId: string }, regId: string) =>
  `${paymentsUrl(o)}/${regId}`;
export const connectUrl = (orgId: string) => `/v1/admin/orgs/${orgId}/stripe/connect`;
export const syncUrl = (orgId: string) => `/v1/admin/orgs/${orgId}/stripe/sync`;
export const payUrl = (childId: string, regId: string) =>
  `/v1/children/${childId}/registrations/${regId}/payments`;

/** The org-level fields every helper below needs. */
export interface FeeOrg {
  org: { orgId: string; orgName: string };
  admin: Actor;
  seasonId: string;
  seasonName: string;
  code: string;
  today: string;
}

// --- admin calls (asserting 200 and the contract schema) ---
export async function feesCard(o: FeeOrg, as: Actor = o.admin) {
  return parsed(await as.get(feesUrl(o)), 200, SeasonFees);
}
export async function setFee(
  o: FeeOrg,
  amountCents: number | null,
  expectedVersion: number | null = null,
) {
  return parsed(
    await o.admin.post(`${feesUrl(o)}/amount`, { expectedVersion, amountCents }),
    200,
    SeasonFees,
  );
}
export async function paymentsPage(o: FeeOrg) {
  return parsed(await o.admin.get(paymentsUrl(o)), 200, SeasonPayments);
}
export async function paymentDetail(o: FeeOrg, regId: string) {
  return parsed(await o.admin.get(paymentUrl(o, regId)), 200, RegistrationPayment);
}
export async function markPaid(
  o: FeeOrg,
  regId: string,
  method: "cash" | "cheque" = "cash",
  note: string | null = null,
): Promise<RegistrationPaymentT> {
  return parsed(
    await o.admin.post(`${paymentUrl(o, regId)}/mark`, { method, note }),
    200,
    RegistrationPayment,
  );
}

// --- Stripe through the fake ---
/** Connect Stripe as the org's admin and follow the fake onboarding. Returns the fake account id and each hop. */
export async function connectViaFake(w: FeesWorld, o: FeeOrg) {
  const res = await o.admin.post(connectUrl(o.org.orgId), { seasonId: o.seasonId });
  const { url } = parsed(res, 200, ConnectStripeResponse);
  const accountId = new URL(url).searchParams.get("a") as string;
  expect(accountId, "the fake onboarding link names the account").toMatch(/^acct_/);
  const hops: Response[] = [];
  let next: string | null = url;
  for (let i = 0; i < 4 && next !== null && /^https?:/.test(next); i++) {
    const r: Response = await get(w, next);
    hops.push(r);
    next = r.status === 302 ? r.headers.get("location") : null;
  }
  return { accountId, url, hops, last: next };
}

/** GET a path or URL on the app itself, no session (the Stripe return pages and fake onboarding have none). Redirects are not followed. */
export const get = (w: FeesWorld, pathOrUrl: string): Promise<Response> =>
  w.fetch(new Request(new URL(pathOrUrl, "http://api.test"), { redirect: "manual" }));

/** POST a Request built by `gateway.signedRequest(...)` (or by hand) and read the JSON answer. */
export async function deliver(
  w: FeesWorld,
  req: Request,
): Promise<{ status: number; body: unknown }> {
  const res = await w.fetch(req);
  const text = await res.text();
  let body: unknown = text;
  try {
    body = JSON.parse(text);
  } catch {
    /* plain text */
  }
  return { status: res.status, body };
}

/**
 * Runs `fn` with the fake gateway's deliveries HELD: it records each signed request instead of sending it (the gateway's state still moves), and returns
 * them in the order they were made. The caller releases them in any order, any number of times, with `release`.
 */
export async function holdEvents(w: FeesWorld, fn: () => Promise<void>): Promise<Request[]> {
  const held: Request[] = [];
  gw(w).attach(async (req) => {
    held.push(req);
    return new Response(JSON.stringify({ received: true }), { status: 200 });
  });
  try {
    await fn();
  } finally {
    gw(w).attach((req) => w.fetch(req));
  }
  return held;
}
/** Sends clones of `reqs` in order (a request body can be read once, so the held ones stay replayable). */
export async function release(
  w: FeesWorld,
  reqs: Request[],
): Promise<{ status: number; body: unknown }[]> {
  const out: { status: number; body: unknown }[] = [];
  for (const r of reqs) out.push(await deliver(w, r.clone()));
  return out;
}

// --- guardian side ---
export async function startPay(
  actor: Actor,
  childId: string,
  regId: string,
  attemptId = randomUUID(),
) {
  return actor.post(payUrl(childId, regId), { attemptId });
}
/** Starts a payment and asserts 201; returns the response and the fake PaymentIntent id (from the client secret `pi_fake_<n>_secret_<x>`). */
export async function startPayOk(
  actor: Actor,
  childId: string,
  regId: string,
  attemptId = randomUUID(),
) {
  const res = await startPay(actor, childId, regId, attemptId);
  const out = parsed(res, 201, StartPaymentResponse);
  const piId = out.stripe.paymentIntentClientSecret.split("_secret_")[0] as string;
  expect(piId).toMatch(/^pi_/);
  return { ...out, attemptId, piId };
}

/** Rows of `app.card_payment` for one PaymentIntent (owner read). */
export async function cardPaymentRow(w: World, piId: string) {
  return (
    await w.sql<{
      id: string;
      registration_id: string;
      stripe_account_id: string;
      amount_cents: number;
      status: string;
      amount_refunded_cents: number;
      refunds: { id: string; amountCents: number; at: string }[];
      succeeded_at: string | null;
    }>(
      "select id, registration_id, stripe_account_id, amount_cents, status, amount_refunded_cents, refunds, succeeded_at from app.card_payment where stripe_payment_intent_id = $1",
      [piId],
    )
  )[0];
}
export async function cardPaymentCount(w: World, regId: string): Promise<number> {
  const r = await w.sql<{ n: number }>(
    "select count(*)::int as n from app.card_payment where registration_id = $1::uuid",
    [regId],
  );
  return (r[0] as { n: number }).n;
}
export async function stripeEventCount(w: World, eventId?: string): Promise<number> {
  const r = await w.sql<{ n: number }>(
    eventId === undefined
      ? "select count(*)::int as n from app.stripe_event"
      : "select count(*)::int as n from app.stripe_event where id = $1",
    eventId === undefined ? [] : [eventId],
  );
  return (r[0] as { n: number }).n;
}

// --- the world ---
export interface FeesScene extends FeeOrg {
  rw: Awaited<ReturnType<typeof openWorld>>;
  /** Priya, a guardian of Leo Ortega (9) and Sofia Ortega (9); Sam is Leo's other guardian. */
  priya: Actor;
  sam: Actor;
  leo: { id: string; firstName: string; lastName: string };
  sofia: { id: string; firstName: string; lastName: string };
}

/**
 * A fresh org (one MFA-checked admin), Fall 2027 with registration open and the four grade divisions, Priya with Leo and Sofia, Sam as Leo's
 * second guardian. Nobody is registered yet, no fee is set, Stripe isn't connected.
 */
export async function feesScene(w: World, tag: string): Promise<FeesScene> {
  const rw = await openWorld(w, tag);
  const g = await guardianWith(w, `${tag}-priya`, {
    firstName: "Leo",
    lastName: "Ortega",
    dateOfBirth: dobForAge(rw.ageAsOf, 9),
  });
  const sofia = await w.createChild(g.actor, {
    firstName: "Sofia",
    lastName: "Ortega",
    dateOfBirth: dobForAge(rw.ageAsOf, 9),
  });
  const sam = await w.signIn(`${tag}-sam`);
  await w.addGuardian(g.child.id, g.actor, sam);
  return {
    rw,
    org: rw.org,
    admin: rw.admin,
    seasonId: rw.seasonId,
    seasonName: rw.seasonName,
    code: rw.code,
    today: rw.today,
    priya: g.actor,
    sam,
    leo: g.child,
    sofia,
  };
}

/** `feesScene` + Stripe connected through the fake + a $150 fee + Leo and Sofia registered (division "Needs a division"). */
export async function payableScene(w: FeesWorld, tag: string) {
  const s = await feesScene(w, tag);
  const stripe = await connectViaFake(w, s);
  await setFee(s, 15000);
  const leoReg = await registerOk(s.priya, s.code, s.leo.id, { grade: "3" });
  const sofiaReg = await registerOk(s.priya, s.code, s.sofia.id, { grade: "3" });
  return { ...s, accountId: stripe.accountId, leoReg, sofiaReg };
}

/** Another child of a new family registered in the scene's season (Last name `last`), for the Payments page. */
export async function registerFamily(w: World, s: FeeOrg, first: string, last: string) {
  const actor = await w.signIn(`fam-${last.toLowerCase()}`);
  const child = await w.createChild(actor, { firstName: first, lastName: last });
  const regId = await registerOk(actor, s.code, child.id, { grade: "3" });
  return { actor, child, regId };
}

/** Today in the org's time zone; a date a step produced is `before` or `after` (the day can turn between two calls). */
export async function todays(o: FeeOrg): Promise<(d: string | null) => void> {
  const before = await orgToday(o.admin, o.org.orgId);
  return (d) => {
    // evaluated lazily by the caller after the action: accepts the day before the action or the day after it
    expect([before, nextDay(before)], `date ${d}`).toContain(d);
  };
}
function nextDay(iso: string): string {
  const d = new Date(`${iso}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}
