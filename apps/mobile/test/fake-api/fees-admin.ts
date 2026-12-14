/**
 * 013 (specs/013-registration-fees T027): the admin side of the fee routes of the fake API (contracts/api.md §1.2, §2).
 *
 * `installFeesAdmin(t)` registers (Mobile-B adds it to `AREAS` in `index.ts`; `feesAdminApi` answers them meanwhile, through `fees-wrap.ts`):
 *   GET  /v1/admin/orgs/:orgId/seasons/:seasonId/fees                           -> SeasonFees
 *   POST …/fees/amount        { expectedVersion, amountCents }                   -> SeasonFees; 422 validation_failed (fields.amountCents "range");
 *                                                                                  409 edit_conflict with `conflict: { changedBy, changedAt }` and NO `current`
 *   GET  …/payments                                                              -> SeasonPayments
 *   GET  …/payments/:registrationId                                              -> RegistrationPayment (unknown id: 404)
 *   POST …/payments/:registrationId/mark { method, note }                        -> RegistrationPayment; 409 fee_already_paid
 *   POST …/payments/:registrationId/undo-mark {}                                 -> RegistrationPayment; 410 gone when no mark stands
 *   POST /v1/admin/orgs/:orgId/stripe/connect { seasonId }                       -> { url }; 409 card_payments_unavailable when the server is off
 *   POST /v1/admin/orgs/:orgId/stripe/sync {}                                    -> { stripe }
 * The 404 (permission taken away), 403 `mfa_required`, 410 and 502 answers are injected with `api.fail(...)`.
 *
 * The caller's permission is the org's `permissions` in the admin world (`feesAdminWorld`): the Fees card on the season page shows only with
 * `fees.read`. What each answer says (`can.*`) is the test's data, as the API computes it.
 */
import type { FakeApi, FakeWorld } from "../_helpers";
import { newApi } from "../_support";
import { ADMIN_PERMISSIONS } from "../admin-fixtures";
import { ORG1, SEASONS, SID, seasonsWorld } from "../seasons-support";
import { fail, ok, type Reply, type RouteTable } from "./engine";
import { wrapWithRoutes } from "./fees-wrap";

export const PAY = {
  org: ORG1,
  season: SID.fall27,
  orgName: "Boerne Youth Chargers",
  seasonName: "Fall 2027",
  mateo: "a2000000-0000-4000-8000-000000000001",
  leo: "a2000000-0000-4000-8000-000000000002",
  sofia: "a2000000-0000-4000-8000-000000000003",
  ava: "a2000000-0000-4000-8000-000000000004",
  zed: "a2000000-0000-4000-8000-000000000005",
} as const;
const DANA = { name: "Dana Whitfield", isMe: false };
const AT = "2027-06-01T15:00:00.000Z";

export const FEE_PERMISSIONS = [...ADMIN_PERMISSIONS, "fees.read", "fees.manage"] as const;

/** The Chargers' world with Fall 2027 and the caller's permissions (default: an admin holding both fee keys). */
export const feesAdminWorld = (permissions: readonly string[] = FEE_PERMISSIONS) =>
  seasonsWorld({
    org1: [SEASONS.fall27()],
    chargersOver: { permissions: [...permissions] as never },
  });

/** `SeasonFees` as the API sends it (contracts §2): a $150 fee at version 2, Stripe connected, 41 of 58 paid. */
export const seasonFees = (over: Record<string, unknown> = {}) => ({
  fee: { amountCents: 15000, version: 2, updatedAt: AT, updatedBy: DANA },
  stripe: "connected",
  counts: { paid: 41, active: 58 },
  hasPayments: true,
  can: { connect: false, setFee: true, seePayments: true },
  ...over,
});
/** The first-time card: no fee, never connected. */
export const noFeeFees = (over: Record<string, unknown> = {}) =>
  seasonFees({
    fee: null,
    stripe: "not_connected",
    counts: { paid: 0, active: 58 },
    hasPayments: false,
    can: { connect: true, setFee: true, seePayments: false },
    ...over,
  });

export const payRow = (over: Record<string, unknown> = {}) => ({
  registrationId: PAY.leo,
  child: { firstName: "Leo", lastName: "Ortega" },
  divisionName: "3rd–4th",
  registrationStatus: "active",
  registeredOn: "2027-06-02",
  status: "unpaid",
  paidVia: null,
  paidOn: null,
  refundedOn: null,
  ...over,
});

/** `RegistrationPayment` (contracts §2): an unpaid $150 registration the caller may mark paid. */
export const paymentDetail = (over: Record<string, unknown> = {}) => ({
  registrationId: PAY.leo,
  seasonName: PAY.seasonName,
  child: { firstName: "Leo", lastName: "Ortega" },
  divisionName: "3rd–4th",
  registrationStatus: "active",
  feeCents: 15000,
  status: "unpaid",
  paidTwice: false,
  history: [],
  can: { markPaid: true, undoMark: false },
  ...over,
});

export interface SeasonFeesState {
  /** What `GET …/fees` sends now (the `fee` and `counts` are kept in step by the handlers). */
  card: Record<string, unknown>;
  /** What `GET …/payments` sends, minus `rows` and `summary` (season, orgName, feeCents). */
  archived: boolean;
  summary: {
    paid: { count: number; totalCents: number };
    unpaid: { count: number; owedCents: number };
    refunded: { count: number; totalCents: number };
  };
  rows: Record<string, unknown>[];
  details: Record<string, Record<string, unknown>>;
}

export interface FeesAdminState {
  /** False = the server takes no card payments: connect answers 409 `card_payments_unavailable`. */
  serverOn: boolean;
  /** What POST …/stripe/connect answers (`url`), and how many times it was asked. */
  connectUrl: string;
  /** What the next sync reports; the card's `stripe` follows it. */
  syncTo: string | null;
  seasons: Record<string, SeasonFeesState>;
  /** Every write and Stripe call, in order: `{ route, body }`. */
  requests: { route: string; body: unknown }[];
  /** Who last changed the fee, for the version conflict (the other admin). */
  conflictBy: { name: string; isMe: boolean };
}

type WorldWithFees = FakeWorld & { feesAdmin?: FeesAdminState };
const STATE = (world: FakeWorld) => (world as WorldWithFees).feesAdmin as FeesAdminState;
const SEASON = "/v1/admin/orgs/:orgId/seasons/:seasonId";

const ORG_NAME = PAY.orgName;
const fmtSeason = (s: SeasonFeesState, id: string) => ({
  id,
  name: PAY.seasonName,
  archived: s.archived,
});

export function installFeesAdmin(t: RouteTable): void {
  const seasonOf = (world: FakeWorld, seasonId: string): SeasonFeesState | null =>
    STATE(world)?.seasons[seasonId] ?? null;
  const gone = (): Reply => fail(404, "not_found");

  t.route("GET", `${SEASON}/fees`, ({ world, params }) => {
    const s = seasonOf(world, params.seasonId as string);
    return s ? ok(s.card) : gone();
  });

  t.route("POST", `${SEASON}/fees/amount`, ({ world, params, body }): Reply => {
    const st = STATE(world);
    const s = seasonOf(world, params.seasonId as string);
    if (!s) return gone();
    st.requests.push({ route: "set-fee", body });
    const b = body as { expectedVersion: number | null; amountCents: number | null };
    const fee = s.card.fee as { amountCents: number; version: number } | null;
    if (s.archived) return fail(409, "season_archived");
    if (b.amountCents !== null && (b.amountCents < 100 || b.amountCents > 200_000))
      return fail(422, "validation_failed", { amountCents: "range" });
    if ((fee?.version ?? null) !== b.expectedVersion)
      return {
        status: 409,
        body: {
          error: {
            code: "edit_conflict",
            message: "fake",
            conflict: { changedBy: st.conflictBy, changedAt: AT },
          },
        },
      };
    s.card = {
      ...s.card,
      fee:
        b.amountCents === null
          ? null
          : {
              amountCents: b.amountCents,
              version: (fee?.version ?? 0) + 1,
              updatedAt: AT,
              updatedBy: { name: "Dana Whitfield", isMe: true },
            },
      can: {
        ...(s.card.can as object),
        seePayments: b.amountCents !== null || Boolean(s.card.hasPayments),
      },
    };
    return ok(s.card);
  });

  t.route("GET", `${SEASON}/payments`, ({ world, params }) => {
    const s = seasonOf(world, params.seasonId as string);
    if (!s) return gone();
    const fee = s.card.fee as { amountCents: number } | null;
    return ok({
      season: fmtSeason(s, params.seasonId as string),
      orgName: ORG_NAME,
      feeCents: fee?.amountCents ?? null,
      summary: s.summary,
      rows: s.rows,
    });
  });

  t.route("GET", `${SEASON}/payments/:registrationId`, ({ world, params }) => {
    const d = seasonOf(world, params.seasonId as string)?.details[params.registrationId as string];
    return d ? ok(d) : gone();
  });

  t.route("POST", `${SEASON}/payments/:registrationId/mark`, ({ world, params, body }): Reply => {
    const st = STATE(world);
    const s = seasonOf(world, params.seasonId as string);
    const id = params.registrationId as string;
    const d = s?.details[id];
    if (!s || !d) return gone();
    st.requests.push({ route: "mark", body });
    if (d.status === "paid") return fail(409, "fee_already_paid");
    if (s.archived) return fail(409, "season_archived");
    const b = body as { method: "cash" | "cheque"; note: string | null };
    const fee = (d.feeCents as number | null) ?? 0;
    s.details[id] = {
      ...d,
      status: "paid",
      history: [
        {
          kind: "mark",
          method: b.method,
          note: b.note,
          by: "Dana Whitfield",
          on: "2027-06-03",
          undone: null,
        },
        ...(d.history as unknown[]),
      ],
      can: { markPaid: false, undoMark: true },
    };
    s.rows = s.rows.map((r) =>
      r.registrationId === id
        ? { ...r, status: "paid", paidVia: b.method, paidOn: "2027-06-03" }
        : r,
    );
    s.summary = {
      ...s.summary,
      paid: { count: s.summary.paid.count + 1, totalCents: s.summary.paid.totalCents + fee },
      unpaid: {
        count: s.summary.unpaid.count - 1,
        owedCents: s.summary.unpaid.owedCents - fee,
      },
    };
    return ok(s.details[id]);
  });

  t.route(
    "POST",
    `${SEASON}/payments/:registrationId/undo-mark`,
    ({ world, params, body }): Reply => {
      const st = STATE(world);
      const s = seasonOf(world, params.seasonId as string);
      const id = params.registrationId as string;
      const d = s?.details[id];
      if (!s || !d) return gone();
      st.requests.push({ route: "undo-mark", body });
      if (s.archived) return fail(409, "season_archived");
      const history = d.history as { kind: string; undone: unknown }[];
      const standing = history.findIndex((h) => h.kind === "mark" && h.undone === null);
      if (standing < 0) return fail(410, "gone");
      const fee = (d.feeCents as number | null) ?? 0;
      s.details[id] = {
        ...d,
        status: "unpaid",
        history: history.map((h, i) =>
          i === standing ? { ...h, undone: { by: "Dana Whitfield", on: "2027-06-04" } } : h,
        ),
        can: { markPaid: true, undoMark: false },
      };
      s.rows = s.rows.map((r) =>
        r.registrationId === id ? { ...r, status: "unpaid", paidVia: null, paidOn: null } : r,
      );
      s.summary = {
        ...s.summary,
        paid: { count: s.summary.paid.count - 1, totalCents: s.summary.paid.totalCents - fee },
        unpaid: {
          count: s.summary.unpaid.count + 1,
          owedCents: s.summary.unpaid.owedCents + fee,
        },
      };
      return ok(s.details[id]);
    },
  );

  t.route("POST", "/v1/admin/orgs/:orgId/stripe/connect", ({ world, body }): Reply => {
    const st = STATE(world);
    if (!st) return gone();
    st.requests.push({ route: "connect", body });
    if (!st.serverOn) return fail(409, "card_payments_unavailable");
    return ok({ url: st.connectUrl });
  });

  t.route("POST", "/v1/admin/orgs/:orgId/stripe/sync", ({ world, body }): Reply => {
    const st = STATE(world);
    if (!st) return gone();
    st.requests.push({ route: "sync", body });
    if (!st.serverOn) return fail(409, "card_payments_unavailable");
    const next = st.syncTo;
    if (next !== null)
      for (const s of Object.values(st.seasons)) {
        s.card = {
          ...s.card,
          stripe: next,
          can: { ...(s.card.can as object), connect: next !== "connected" },
        };
      }
    const now =
      (Object.values(st.seasons)[0]?.card.stripe as string | undefined) ?? "not_connected";
    return ok({ stripe: now });
  });
}

export interface FeesAdminControls {
  state: FeesAdminState;
  /** The fee state of Fall 2027. */
  season: SeasonFeesState;
  /** Another admin changed the fee: the stored version moves on, so the next save from the old version conflicts. */
  changeFeeAsOtherAdmin(amountCents: number): void;
  /** Requests of one kind, in order. */
  requestsOf(route: "set-fee" | "mark" | "undo-mark" | "connect" | "sync"): unknown[];
}

/** The default Fall 2027 data of the spec's example: $150, 41 paid, 17 unpaid, one refunded; three rows and their payment pages. */
export function exampleSeason(over: Partial<SeasonFeesState> = {}): SeasonFeesState {
  return {
    card: seasonFees(),
    archived: false,
    summary: {
      paid: { count: 41, totalCents: 615000 },
      unpaid: { count: 17, owedCents: 255000 },
      refunded: { count: 1, totalCents: 15000 },
    },
    rows: [
      payRow({ registrationId: PAY.leo }),
      payRow({
        registrationId: PAY.mateo,
        child: { firstName: "Mateo", lastName: "Garza" },
        divisionName: null,
        registeredOn: "2027-06-04",
      }),
      payRow({
        registrationId: PAY.sofia,
        child: { firstName: "Sofia", lastName: "Ortega" },
        divisionName: "5th",
        status: "paid",
        paidVia: "card",
        paidOn: "2027-06-02",
      }),
      payRow({
        registrationId: PAY.ava,
        child: { firstName: "Ava", lastName: "Nguyen" },
        divisionName: "K–2nd",
        status: "paid",
        paidVia: "cash",
        paidOn: "2027-06-03",
      }),
      payRow({
        registrationId: PAY.zed,
        child: { firstName: "Zed", lastName: "Castillo" },
        divisionName: "6th",
        status: "refunded",
        refundedOn: "2027-07-20",
      }),
    ],
    details: {
      [PAY.leo]: paymentDetail(),
      [PAY.mateo]: paymentDetail({
        registrationId: PAY.mateo,
        child: { firstName: "Mateo", lastName: "Garza" },
        divisionName: null,
      }),
      [PAY.sofia]: paymentDetail({
        registrationId: PAY.sofia,
        child: { firstName: "Sofia", lastName: "Ortega" },
        divisionName: "5th",
        status: "paid",
        history: [{ kind: "card", amountCents: 15000, on: "2027-06-02" }],
        can: { markPaid: false, undoMark: false },
      }),
      [PAY.ava]: paymentDetail({
        registrationId: PAY.ava,
        child: { firstName: "Ava", lastName: "Nguyen" },
        divisionName: "K–2nd",
        status: "paid",
        history: [
          {
            kind: "mark",
            method: "cash",
            note: "Handed to Dana at practice",
            by: "Dana Whitfield",
            on: "2027-06-03",
            undone: null,
          },
        ],
        can: { markPaid: false, undoMark: true },
      }),
      [PAY.zed]: paymentDetail({
        registrationId: PAY.zed,
        child: { firstName: "Zed", lastName: "Castillo" },
        divisionName: "6th",
        status: "refunded",
        history: [
          { kind: "refund", amountCents: 15000, on: "2027-07-20" },
          { kind: "card", amountCents: 15000, on: "2027-06-02" },
        ],
        can: { markPaid: false, undoMark: false },
      }),
    },
    ...over,
  };
}

/** `FakeApi` with `handle`, the entry admin screen tests wrap to hold or fail one read (as `FeesGuardianApi` does). */
export type FeesAdminApi = FakeApi & {
  fees: FeesAdminControls;
  handle(input: unknown, init?: { method?: string; body?: unknown }): Promise<unknown>;
};

/** A fake API for the admin fee screens: the caller administers the Chargers; Fall 2027 holds `season` (default `exampleSeason()`). */
export function feesAdminApi(
  init: {
    permissions?: readonly string[];
    season?: SeasonFeesState;
    serverOn?: boolean;
    world?: Partial<FakeWorld>;
  } = {},
): FeesAdminApi {
  const world = { ...feesAdminWorld(init.permissions), ...init.world };
  const api = newApi(world) as FeesAdminApi;
  const season = init.season ?? exampleSeason();
  const state: FeesAdminState = {
    serverOn: init.serverOn ?? true,
    connectUrl: "https://connect.stripe.test/setup/e/acct_fake_1/abc",
    syncTo: null,
    seasons: { [SID.fall27]: season },
    requests: [],
    conflictBy: { name: "Marcus Reyes", isMe: false },
  };
  wrapWithRoutes(api, world, installFeesAdmin, { feesAdmin: state });
  api.fees = {
    state,
    season,
    changeFeeAsOtherAdmin(amountCents) {
      const fee = season.card.fee as { version: number } | null;
      season.card = {
        ...season.card,
        fee: {
          amountCents,
          version: (fee?.version ?? 0) + 1,
          updatedAt: AT,
          updatedBy: { name: "Marcus Reyes", isMe: false },
        },
      };
    },
    requestsOf: (route) => state.requests.filter((r) => r.route === route).map((r) => r.body),
  };
  return api;
}
