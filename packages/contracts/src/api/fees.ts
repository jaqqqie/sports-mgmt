// packages/contracts/src/api/fees.ts (new). Imports only common.ts (no cycles: registrations.ts and admin.ts import this file).
import { z } from "zod";
import { ChangedBy, IsoDate, IsoDateTime, Uuid } from "./common.js";

export const FEE_MIN_CENTS = 100;
export const FEE_MAX_CENTS = 200_000;
export const FEE_NOTE_MAX = 200;
export const Cents = z.number().int().min(0);
export const FeeCents = z.number().int().min(FEE_MIN_CENTS).max(FEE_MAX_CENTS);

export const FeeStatus = z.enum(["unpaid", "paid", "refunded"]);
export type FeeStatus = z.infer<typeof FeeStatus>;
/** not_connected: no account, or Stripe closed or rejected it (M11: Connect Stripe again); needs_details: anything short of card payments active. */
export const StripeState = z.enum(["not_connected", "connected", "needs_details"]);
export type StripeState = z.infer<typeof StripeState>;
export const MarkMethod = z.enum(["cash", "cheque"]);
export type MarkMethod = z.infer<typeof MarkMethod>;

// --- Guardian ---
/** On ChildRegistration (registrations.ts): null = no fee and no payment (FR-008 "no fee"). */
export const ChildRegistrationFee = z.object({
  status: FeeStatus,
  /** The season's current fee; null when the fee was cleared after a payment. */
  amountCents: FeeCents.nullable(),
  /**
   * null unless paid. "card": a card payment stands; "org": paid to the org (a mark), never who or the note.
   * amountCents = the FIRST succeeded card payment's amount (H2: two $150 payments still read "Paid $150 on <first date>"); null for via "org".
   */
  paid: z
    .object({ via: z.enum(["card", "org"]), amountCents: Cents.nullable(), on: IsoDate })
    .nullable(),
  /** null unless a refund exists. amountCents of cardAmountCents ("Refunded $50 of $150"). */
  refunded: z.object({ amountCents: Cents, cardAmountCents: Cents, on: IsoDate }).nullable(),
  can: z.object({ pay: z.boolean() }),
  /** 050: the last day of the offer this sign-up came from, while unpaid. */
  payBy: IsoDate.nullable().default(null),
});
export type ChildRegistrationFee = z.infer<typeof ChildRegistrationFee>;

/** On RegistrationLinkPage's open state (registrations.ts): null = no fee. */
export const LinkFee = z.object({ amountCents: FeeCents, cardPayments: z.boolean() });
export type LinkFee = z.infer<typeof LinkFee>;

export const StartPaymentParams = z.object({ childId: Uuid, registrationId: Uuid });
export const StartPaymentRequest = z.object({ attemptId: Uuid });
export type StartPaymentRequest = z.infer<typeof StartPaymentRequest>;
export const StartPaymentResponse = z.object({
  attemptId: Uuid,
  amountCents: FeeCents,
  /** Stripe's names, passed straight to the SDK. The publishable key is public (research R3). */
  stripe: z.object({
    publishableKey: z.string().min(1),
    accountId: z.string().regex(/^acct_[A-Za-z0-9_]+$/),
    paymentIntentClientSecret: z.string().min(1),
    merchantDisplayName: z.string().min(1),
  }),
});
export type StartPaymentResponse = z.infer<typeof StartPaymentResponse>;

// --- Admin ---
export const SeasonFees = z.object({
  fee: z
    .object({
      amountCents: FeeCents,
      version: z.number().int().min(1),
      updatedAt: IsoDateTime,
      updatedBy: ChangedBy.nullable(),
    })
    .nullable(),
  stripe: StripeState,
  /** Active registrations: paid / all. */
  counts: z.object({ paid: z.number().int().min(0), active: z.number().int().min(0) }),
  /** data-model `season_fee_card.has_payments`: any registration of the season whose fee state isn't `none` (L11). */
  hasPayments: z.boolean(),
  can: z.object({
    /** fees.manage && the server takes card payments (STRIPE_MODE !== off) && stripe !== connected. */
    connect: z.boolean(),
    /** fees.manage && season not archived. */
    setFee: z.boolean(),
    /** fee !== null || hasPayments (hasPayments as defined above). */
    seePayments: z.boolean(),
  }),
});
export type SeasonFees = z.infer<typeof SeasonFees>;

export const SetFeeRequest = z.object({
  /** null when the season has no fee yet. */
  expectedVersion: z.number().int().min(1).nullable(),
  /** null clears the fee. */
  amountCents: z.number().int().nullable(),
});
export type SetFeeRequest = z.infer<typeof SetFeeRequest>;

export const PaymentRow = z.object({
  registrationId: Uuid,
  child: z.object({ firstName: z.string(), lastName: z.string() }),
  /** null = "Needs a division". */
  divisionName: z.string().nullable(),
  registrationStatus: z.enum(["active", "withdrawn", "removed"]),
  registeredOn: IsoDate,
  status: FeeStatus,
  /** null unless paid. */
  paidVia: z.enum(["card", "cash", "cheque"]).nullable(),
  paidOn: IsoDate.nullable(),
  /** Refunded rows: the newest refund's org-local date ("Refunded · Jul 20"). */
  refundedOn: IsoDate.nullable(),
  /** 050: the offer's last day, while unpaid. */
  payBy: IsoDate.nullable().default(null),
});
export type PaymentRow = z.infer<typeof PaymentRow>;

export const SeasonPayments = z.object({
  season: z.object({ id: Uuid, name: z.string(), archived: z.boolean() }),
  orgName: z.string(),
  feeCents: FeeCents.nullable(),
  summary: z.object({
    paid: z.object({ count: z.number().int().min(0), totalCents: Cents }),
    unpaid: z.object({ count: z.number().int().min(0), owedCents: Cents }),
    /** M13: count of rows in status refunded; totalCents = Σ refunds of THOSE rows only (a partial refund on a Paid row isn't counted here). */
    refunded: z.object({ count: z.number().int().min(0), totalCents: Cents }),
  }),
  /** Last name, first name order; the app filters by status (Unpaid first). */
  rows: z.array(PaymentRow),
});
export type SeasonPayments = z.infer<typeof SeasonPayments>;

export const PaymentHistoryItem = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("card"), amountCents: Cents, on: IsoDate }),
  z.object({ kind: z.literal("refund"), amountCents: Cents, on: IsoDate }),
  z.object({
    kind: z.literal("mark"),
    method: MarkMethod,
    note: z.string().nullable(),
    by: z.string(),
    on: IsoDate,
    undone: z.object({ by: z.string(), on: IsoDate }).nullable(),
  }),
]);
export type PaymentHistoryItem = z.infer<typeof PaymentHistoryItem>;

export const RegistrationPayment = z.object({
  registrationId: Uuid,
  /** `select name from app.season where id = $seasonId and organization_id = $orgId`, read under RLS in the same transaction right after `requireSeasonInOrg` (which returns void; `fees.read` implies `season_setup.read`), not from `registration_payment_detail` (L7). */
  seasonName: z.string(),
  child: z.object({ firstName: z.string(), lastName: z.string() }),
  divisionName: z.string().nullable(),
  registrationStatus: z.enum(["active", "withdrawn", "removed"]),
  feeCents: FeeCents.nullable(),
  /** null = "no fee" (only reachable for an ended registration whose payments were all on a cleared fee). */
  status: FeeStatus.nullable(),
  /** standing card payments + a standing mark >= 2: "Paid twice. Refund one in Stripe." (AS-23). */
  paidTwice: z.boolean(),
  /** Newest first. */
  history: z.array(PaymentHistoryItem),
  can: z.object({
    /** fees.manage && status === "unpaid" && active && !archived. */
    markPaid: z.boolean(),
    /** fees.manage && a standing mark && !archived. */
    undoMark: z.boolean(),
  }),
});
export type RegistrationPayment = z.infer<typeof RegistrationPayment>;

export const PaymentParams = z.object({ orgId: Uuid, seasonId: Uuid, registrationId: Uuid });
export const MarkPaidRequest = z.object({
  method: MarkMethod,
  /** Trimmed by the app; "" is sent as null. */
  note: z.string().trim().min(1).max(FEE_NOTE_MAX).nullable(),
});
export type MarkPaidRequest = z.infer<typeof MarkPaidRequest>;

export const ConnectStripeRequest = z.object({ seasonId: Uuid });
export const ConnectStripeResponse = z.object({ url: z.string().url() });
export type ConnectStripeResponse = z.infer<typeof ConnectStripeResponse>;
export const StripeSyncResponse = z.object({ stripe: StripeState });
