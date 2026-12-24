import type {
  PaymentHistoryItem,
  PaymentRow,
  RegistrationPayment,
  SeasonFees,
  SeasonPayments,
  StripeState,
} from "@sm/contracts";
import { paymentSummary } from "@sm/domain";
import { ApiProblem } from "../../middleware/errors.js";
import type { Tx } from "../pool.js";
import { canUse } from "./authz.js";

/**
 * 013 registration fees (data-model §3). Every function here is one call of a granted `app.*` function, as the caller
 * (the admin reads are `security definer` functions that return zero rows unless `fees.read` is held in the org and
 * the season is the org's; the tables themselves have no policy and are never read here). The only
 * `api_service`-only functions (the Stripe webhook and sync writes) are in `payments/webhooks.ts` and `storeStripeAccountState`.
 */

// --- the Fees card -------------------------------------------------------------------------------------------

interface FeeCardRow {
  amount_cents: number | null;
  version: number | null;
  updated_at: Date | null;
  updated_by_name: string | null;
  updated_by_is_me: boolean | null;
  stripe_state: StripeState;
  paid_count: number;
  active_count: number;
  has_payments: boolean;
  season_archived: boolean;
}

async function feeCardRow(tx: Tx, orgId: string, seasonId: string): Promise<FeeCardRow> {
  const rows = await tx<FeeCardRow[]>`
    select amount_cents, version, updated_at, updated_by_name, updated_by_is_me, stripe_state,
           paid_count, active_count, has_payments, season_archived
      from app.season_fee_card(${orgId}::uuid, ${seasonId}::uuid)`;
  const r = rows[0];
  if (!r) throw ApiProblem.of("gone");
  return r;
}

/** `connectAvailable`: the server takes card payments (`STRIPE_MODE` is not `off`). */
export async function seasonFees(
  tx: Tx,
  orgId: string,
  seasonId: string,
  connectAvailable: boolean,
): Promise<SeasonFees> {
  const r = await feeCardRow(tx, orgId, seasonId);
  const canManage = await canUse(tx, orgId, "fees.manage");
  const fee =
    r.amount_cents === null || r.version === null || r.updated_at === null
      ? null
      : {
          amountCents: r.amount_cents,
          version: r.version,
          updatedAt: r.updated_at.toISOString(),
          updatedBy:
            r.updated_by_name === null
              ? null
              : { name: r.updated_by_name, isMe: r.updated_by_is_me === true },
        };
  return {
    fee,
    stripe: r.stripe_state,
    counts: { paid: r.paid_count, active: r.active_count },
    hasPayments: r.has_payments,
    can: {
      connect: canManage && connectAvailable && r.stripe_state !== "connected",
      setFee: canManage && !r.season_archived,
      seePayments: fee !== null || r.has_payments,
    },
  };
}

export async function setSeasonFee(
  tx: Tx,
  orgId: string,
  seasonId: string,
  expectedVersion: number | null,
  amountCents: number | null,
): Promise<void> {
  await tx`select app.set_season_fee(${orgId}::uuid, ${seasonId}::uuid, ${expectedVersion}::int, ${amountCents}::int)`;
}

// --- the Payments page and a registration's payment page -----------------------------------------------------

interface PaymentRowDb {
  registration_id: string;
  child_first_name: string;
  child_last_name: string;
  division_name: string | null;
  registration_status: "active" | "withdrawn" | "removed";
  registered_on: string;
  fee_status: "unpaid" | "paid" | "refunded";
  paid_via: "card" | "cash" | "cheque" | null;
  paid_on: string | null;
  net_paid_cents: number;
  refunded_cents: number;
  refunded_on: string | null;
  pay_by: string | null;
}

/** The season's name and archive flag, and the org's name: read under RLS right after `requireSeasonInOrg`. */
async function seasonHeader(
  tx: Tx,
  orgId: string,
  seasonId: string,
): Promise<{ name: string; archived: boolean; orgName: string }> {
  const rows = await tx<{ name: string; archived: boolean; org_name: string }[]>`
    select s.name, (s.archived_at is not null) as archived, o.name as org_name
      from app.season s join app.organization o on o.id = s.organization_id
     where s.id = ${seasonId}::uuid and s.organization_id = ${orgId}::uuid`;
  const r = rows[0];
  if (!r) throw ApiProblem.of("gone");
  return { name: r.name, archived: r.archived, orgName: r.org_name };
}

export async function seasonPayments(
  tx: Tx,
  orgId: string,
  seasonId: string,
): Promise<SeasonPayments> {
  const header = await seasonHeader(tx, orgId, seasonId);
  const card = await feeCardRow(tx, orgId, seasonId);
  const rows = await tx<PaymentRowDb[]>`
    select registration_id, child_first_name, child_last_name, division_name, registration_status,
           registered_on::text, fee_status, paid_via, paid_on::text, net_paid_cents, refunded_cents,
           refunded_on::text, pay_by::text
      from app.season_payment_rows(${orgId}::uuid, ${seasonId}::uuid)`;
  const items: PaymentRow[] = rows.map((r) => ({
    registrationId: r.registration_id,
    child: { firstName: r.child_first_name, lastName: r.child_last_name },
    divisionName: r.division_name,
    registrationStatus: r.registration_status,
    registeredOn: r.registered_on,
    status: r.fee_status,
    paidVia: r.paid_via,
    paidOn: r.paid_on,
    refundedOn: r.refunded_on,
    payBy: r.pay_by,
  }));
  return {
    season: { id: seasonId, name: header.name, archived: header.archived },
    orgName: header.orgName,
    feeCents: card.amount_cents,
    summary: paymentSummary(
      rows.map((r) => ({
        status: r.fee_status,
        netPaidCents: r.net_paid_cents,
        refundedCents: r.refunded_cents,
      })),
      card.amount_cents,
    ),
    rows: items,
  };
}

interface PaymentDetailDb {
  registration_id: string;
  child_first_name: string;
  child_last_name: string;
  division_name: string | null;
  registration_status: "active" | "withdrawn" | "removed";
  fee_cents: number | null;
  fee_status: "none" | "unpaid" | "paid" | "refunded";
  standing_count: number;
  season_archived: boolean;
  history: PaymentHistoryItem[] | null;
}

/** One registration's payment page; an unknown registration (no row) is 404. */
export async function registrationPayment(
  tx: Tx,
  orgId: string,
  seasonId: string,
  registrationId: string,
): Promise<RegistrationPayment> {
  const header = await seasonHeader(tx, orgId, seasonId);
  const rows = await tx<PaymentDetailDb[]>`
    select registration_id, child_first_name, child_last_name, division_name, registration_status,
           fee_cents, fee_status, standing_count, season_archived, history
      from app.registration_payment_detail(${orgId}::uuid, ${seasonId}::uuid, ${registrationId}::uuid)`;
  const r = rows[0];
  if (!r) throw ApiProblem.of("not_found");
  const history = r.history ?? [];
  const hasStandingMark = history.some((h) => h.kind === "mark" && h.undone === null);
  const canManage = await canUse(tx, orgId, "fees.manage");
  const status = r.fee_status === "none" ? null : r.fee_status;
  return {
    registrationId: r.registration_id,
    seasonName: header.name,
    child: { firstName: r.child_first_name, lastName: r.child_last_name },
    divisionName: r.division_name,
    registrationStatus: r.registration_status,
    feeCents: r.fee_cents,
    status,
    paidTwice: r.standing_count >= 2,
    history,
    can: {
      markPaid:
        canManage &&
        status === "unpaid" &&
        r.registration_status === "active" &&
        !r.season_archived,
      undoMark: canManage && hasStandingMark && !r.season_archived,
    },
  };
}

export async function markFeePaid(
  tx: Tx,
  orgId: string,
  seasonId: string,
  registrationId: string,
  method: "cash" | "cheque",
  note: string | null,
): Promise<void> {
  await tx`select app.mark_fee_paid(${orgId}::uuid, ${seasonId}::uuid, ${registrationId}::uuid, ${method}, ${note})`;
}

export async function undoFeeMark(
  tx: Tx,
  orgId: string,
  seasonId: string,
  registrationId: string,
): Promise<void> {
  await tx`select app.undo_fee_mark(${orgId}::uuid, ${seasonId}::uuid, ${registrationId}::uuid)`;
}

/**
 * Who and when of the season fee's newest change, for an edit conflict: the fee card's own `updated_*` columns (a `fees.read`
 * read; the audit table is not readable without `activity.read`). Null when the fee has been cleared since: nobody to name.
 */
export async function lastFeeChange(
  tx: Tx,
  orgId: string,
  seasonId: string,
): Promise<{ changedBy: { name: string; isMe: boolean } | null; changedAt: string } | null> {
  const r = await feeCardRow(tx, orgId, seasonId);
  if (r.updated_at === null) return null;
  return {
    changedBy:
      r.updated_by_name === null
        ? null
        : { name: r.updated_by_name, isMe: r.updated_by_is_me === true },
    changedAt: r.updated_at.toISOString(),
  };
}

// --- Stripe connection ---------------------------------------------------------------------------------------

export interface OrgStripeConnection {
  accountId: string;
  cardPaymentsStatus: string;
  detailsSubmitted: boolean;
  /** `app.org_stripe_state`: the one rule that turns the stored status into the Fees card's `stripe`. */
  state: StripeState;
}

export async function orgStripeConnection(
  tx: Tx,
  orgId: string,
): Promise<OrgStripeConnection | null> {
  const rows = await tx<
    {
      stripe_account_id: string;
      card_payments_status: string;
      details_submitted: boolean;
      stripe_state: StripeState;
    }[]
  >`select stripe_account_id, card_payments_status, details_submitted, stripe_state
      from app.org_stripe_connection(${orgId}::uuid)`;
  const r = rows[0];
  return r
    ? {
        accountId: r.stripe_account_id,
        cardPaymentsStatus: r.card_payments_status,
        detailsSubmitted: r.details_submitted,
        state: r.stripe_state,
      }
    : null;
}

/** Stores the account Stripe made (or keeps the first one a racing tap stored) and returns the stored id. */
/** 051: refuses (SM069) a club we haven't approved. Asked before the payment service makes an account. */
export async function requireOrgApproved(tx: Tx, orgId: string): Promise<void> {
  await tx`select app.require_org_approved(${orgId}::uuid)`;
}

export async function recordOrgStripeAccount(
  tx: Tx,
  orgId: string,
  accountId: string,
): Promise<string> {
  const rows = await tx<{ id: string }[]>`
    select app.record_org_stripe_account(${orgId}::uuid, ${accountId}) as id`;
  return (rows[0] as { id: string }).id;
}

/**
 * M2: the sync route's write. Runs as `api_service` (`asService`'s transaction): no `authenticated` role can write
 * Stripe state, and the values come only from the gateway call of the same request.
 */
export async function storeStripeAccountState(
  tx: Tx,
  accountId: string,
  status: string,
  detailsSubmitted: boolean,
): Promise<void> {
  await tx`select app.stripe_account_store(${accountId}, ${status}, ${detailsSubmitted})`;
}

// --- Paying by card (guardian) -------------------------------------------------------------------------------

export interface BegunPayment {
  outcome: "new" | "replay";
  amountCents: number;
  accountId: string;
  paymentIntentId: string | null;
  description: string;
  orgName: string;
}

export async function beginCardPayment(
  tx: Tx,
  attemptId: string,
  childId: string,
  registrationId: string,
): Promise<BegunPayment> {
  const rows = await tx<
    {
      outcome: "new" | "replay";
      amount_cents: number;
      stripe_account_id: string;
      stripe_payment_intent_id: string | null;
      description: string;
      org_name: string;
    }[]
  >`select outcome, amount_cents, stripe_account_id, stripe_payment_intent_id, description, org_name
      from app.begin_card_payment(${attemptId}::uuid, ${childId}::uuid, ${registrationId}::uuid)`;
  const r = rows[0];
  if (!r) throw ApiProblem.of("not_found");
  return {
    outcome: r.outcome,
    amountCents: r.amount_cents,
    accountId: r.stripe_account_id,
    paymentIntentId: r.stripe_payment_intent_id,
    description: r.description,
    orgName: r.org_name,
  };
}

export async function recordCardPayment(
  tx: Tx,
  attemptId: string,
  registrationId: string,
  accountId: string,
  paymentIntentId: string,
  amountCents: number,
): Promise<void> {
  await tx`select app.record_card_payment(${attemptId}::uuid, ${registrationId}::uuid, ${accountId}, ${paymentIntentId}, ${amountCents}::int)`;
}
