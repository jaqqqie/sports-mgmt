/**
 * 013 (specs/013-registration-fees T027): the guardian side of the fee routes of the fake API (contracts/api.md §1.1, §2).
 *
 * `installFeesGuardian(t)` registers, in the existing `installX(t: RouteTable)` style (Mobile-B adds it to `AREAS` in `index.ts`):
 *   GET  /v1/children/:childId/registrations                              the child's registrations with `fee` (from `world.feesGuardian.items`)
 *   POST /v1/children/:childId/registrations/:registrationId/payments     pay-start: 201 new, 200 replay of the same attempt id, and the
 *        refusals of §1.1: 404 (not my child / not its registration / an attempt started by another adult), 410 gone (registration ended),
 *        409 season_archived, fee_not_owed, fee_already_paid, card_payments_unavailable.
 * `502 payment_provider_failed` and a transport failure are injected with `api.fail(...)` / `api.setOffline(...)` as everywhere else.
 *
 * Use `feesGuardianApi(world, init)`: a `newApi(world)` that answers these routes (through `fees-wrap.ts`, until `index.ts` lists the installer) and holds the state and the test controls (`api.fees`). A test that needs the
 * registration write or the link page (sign-up, Register) wraps `registrationApi(...)` and puts `fee` into its `link` / `childItems` data instead:
 * that wrapper answers those two paths itself.
 *
 * `api.fees.webhookPaid(...)` stands for the Stripe webhook arriving: the next read of the child's registrations says Paid. Nothing else marks
 * a registration paid (FR-005: the client's "sheet succeeded" never does).
 */
import type { FakeApi, FakeWorld } from "../_helpers";
import { newApi } from "../_support";
import { created, fail, ok, type Reply, type RouteTable } from "./engine";
import { wrapWithRoutes } from "./fees-wrap";

export const FEE = {
  orgName: "Boerne Youth Chargers",
  seasonName: "Fall 2027",
  leo: "c1111111-0000-4000-8000-000000000001",
  sofia: "c2222222-0000-4000-8000-000000000002",
  regLeo: "a1000000-0000-4000-8000-000000000001",
  regSofia: "a1000000-0000-4000-8000-000000000002",
  attempt: (n: number) => `ac000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
} as const;

/** `ChildRegistrationFee` (contracts/api.md §2): unpaid, $150, the guardian may pay. */
export const unpaidFee = (over: Record<string, unknown> = {}) => ({
  status: "unpaid",
  amountCents: 15000,
  paid: null,
  refunded: null,
  can: { pay: true },
  ...over,
});
export const paidByCard = (on = "2027-06-02", cents = 15000) =>
  unpaidFee({ status: "paid", paid: { via: "card", amountCents: cents, on }, can: { pay: false } });
export const paidToOrg = (on = "2027-06-03") =>
  unpaidFee({ status: "paid", paid: { via: "org", amountCents: null, on }, can: { pay: false } });

/** One `ChildRegistration` as `GET /v1/children/{id}/registrations` sends it (009, 010, 013's `fee`). */
export function childReg(over: Record<string, unknown> = {}) {
  return {
    id: FEE.regLeo,
    seasonName: FEE.seasonName,
    orgName: FEE.orgName,
    division: { name: "3rd–4th" },
    registeredBy: { name: "Priya Ortega", isMe: true },
    registeredAt: "2027-06-01T15:00:00.000Z",
    seasonStartDate: "2027-08-03",
    can: { withdraw: true },
    team: null,
    fee: unpaidFee(),
    ...over,
  };
}

export interface FeesGuardianState {
  /** Per child: the registrations the API sends (a child with no key answers 404 `not_found`: not mine). */
  items: Record<string, Record<string, unknown>[]>;
  /** False = the org can't take card payments now: pay-start answers 409 `card_payments_unavailable`. */
  cardPayments: boolean;
  /** Registration ids that ended (withdrawn, removed): pay-start answers 410 `gone`. */
  ended: Set<string>;
  /** Registration ids of an archived season: pay-start answers 409 `season_archived`. */
  archived: Set<string>;
  /** Attempts started: attempt id -> who started it (the signed-in adult id) and for which registration. */
  attempts: Record<string, { adultId: string; childId: string; registrationId: string; n: number }>;
  /** Every pay-start request, in order (`status` = what it answered). */
  starts: { childId: string; registrationId: string; attemptId: string; status: number }[];
}

export interface FeesGuardianControls {
  state: FeesGuardianState;
  /** The webhook arrived for a registration: its fee reads Paid by card (`amountCents` default the fee), or via the org. */
  webhookPaid(
    childId: string,
    registrationId: string,
    o?: { via?: "card" | "org"; on?: string; amountCents?: number },
  ): void;
  /** The org refunded in Stripe: Refunded (full) or Paid with a partial `refunded`. */
  webhookRefunded(
    childId: string,
    registrationId: string,
    o: { amountCents: number; on: string; cardAmountCents?: number },
  ): void;
  /** The registration ended while the pay step was open (pay-start 410; the child page no longer lists it). */
  end(registrationId: string): void;
  /** Pay-start requests that were new (201) and replayed (200). */
  newStarts(): number;
  replays(): number;
}

type WorldWithFees = FakeWorld & { feesGuardian?: FeesGuardianState };

export function installFeesGuardian(t: RouteTable): void {
  t.route("GET", "/v1/children/:childId/registrations", ({ world, params }) => {
    const s = (world as WorldWithFees).feesGuardian;
    const items = s?.items[params.childId as string];
    if (!s || !items) return fail(404, "not_found");
    return ok({ items: items.filter((i) => !s.ended.has(i.id as string)) });
  });

  t.route(
    "POST",
    "/v1/children/:childId/registrations/:registrationId/payments",
    ({ world, params, body, auth }): Reply => {
      const s = (world as WorldWithFees).feesGuardian;
      const childId = params.childId as string;
      const registrationId = params.registrationId as string;
      const attemptId = (body as { attemptId?: string } | undefined)?.attemptId ?? "";
      const log = (status: number): void => {
        s?.starts.push({ childId, registrationId, attemptId, status });
      };
      const done = (r: Reply): Reply => {
        log(r.status);
        return r;
      };
      if (!s) return fail(404, "not_found");
      if (!s.cardPayments) return done(fail(409, "card_payments_unavailable"));
      const mine = world.children.some((c) => c.id === childId);
      const item = s.items[childId]?.find((i) => i.id === registrationId);
      if (!mine || !item) return done(fail(404, "not_found"));
      if (s.ended.has(registrationId)) return done(fail(410, "gone"));
      const earlier = s.attempts[attemptId];
      if (earlier && earlier.adultId !== auth.adultId) return done(fail(404, "not_found"));
      const fee = item.fee as { status: string; amountCents: number | null } | null;
      const answer = (n: number, status: 200 | 201): Reply => {
        const res = {
          attemptId,
          amountCents: fee?.amountCents ?? 15000,
          stripe: {
            publishableKey: "pk_test_sm_fake",
            accountId: "acct_fake_1",
            paymentIntentClientSecret: `pi_fake_${n}_secret_abc`,
            merchantDisplayName: FEE.orgName,
          },
        };
        return status === 201 ? created(res) : ok(res);
      };
      if (earlier) return done(answer(earlier.n, 200)); // replay: the same attempt id, whatever has happened since
      if (s.archived.has(registrationId)) return done(fail(409, "season_archived"));
      if (!fee || fee.amountCents === null) return done(fail(409, "fee_not_owed"));
      if (fee.status === "paid") return done(fail(409, "fee_already_paid"));
      const n = Object.keys(s.attempts).length + 1;
      s.attempts[attemptId] = { adultId: auth.adultId, childId, registrationId, n };
      return done(answer(n, 201));
    },
  );
}

/** `FakeApi` with `handle`, the entry the pay-step tests wrap to hold a read (as `RegistrationApi` does through its own cast). */
export type FeesGuardianApi = FakeApi & {
  fees: FeesGuardianControls;
  handle(input: unknown, init?: { method?: string; body?: unknown }): Promise<unknown>;
};

/** A fake API with the guardian fee routes: `items` per child id (as the API sends them). */
export function feesGuardianApi(
  world: Partial<FakeWorld>,
  init: { items?: FeesGuardianState["items"]; cardPayments?: boolean } = {},
): FeesGuardianApi {
  const api = newApi(world) as FeesGuardianApi;
  const state: FeesGuardianState = {
    items: init.items ?? {},
    cardPayments: init.cardPayments ?? true,
    ended: new Set(),
    archived: new Set(),
    attempts: {},
    starts: [],
  };
  wrapWithRoutes(api, world, installFeesGuardian, { feesGuardian: state });
  const find = (childId: string, registrationId: string) => {
    const item = state.items[childId]?.find((i) => i.id === registrationId);
    if (!item) throw new Error(`fees fake: no registration ${registrationId} for child ${childId}`);
    return item;
  };
  api.fees = {
    state,
    webhookPaid(childId, registrationId, o = {}) {
      const item = find(childId, registrationId);
      const via = o.via ?? "card";
      const prev = item.fee as { amountCents: number | null };
      item.fee = {
        ...prev,
        status: "paid",
        paid: {
          via,
          amountCents: via === "card" ? (o.amountCents ?? prev.amountCents) : null,
          on: o.on ?? "2027-06-02",
        },
        refunded: null,
        can: { pay: false },
      };
    },
    webhookRefunded(childId, registrationId, o) {
      const item = find(childId, registrationId);
      const prev = item.fee as { amountCents: number | null; paid: unknown };
      const card = o.cardAmountCents ?? prev.amountCents ?? 15000;
      const full = o.amountCents >= card;
      item.fee = {
        ...prev,
        status: full ? "refunded" : "paid",
        paid: full ? null : prev.paid,
        refunded: { amountCents: o.amountCents, cardAmountCents: card, on: o.on },
        can: { pay: false },
      };
    },
    end(registrationId) {
      state.ended.add(registrationId);
    },
    newStarts: () => state.starts.filter((s) => s.status === 201).length,
    replays: () => state.starts.filter((s) => s.status === 200).length,
  };
  return api;
}
