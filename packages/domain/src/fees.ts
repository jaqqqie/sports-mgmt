import { formatShortDate } from "./season.js";

// 013 registration fees: money formatting and parsing, the payment summary, and the guardian's
// fee lines (specs/013-registration-fees/contracts/api.md §7). Money is integer cents everywhere (R21).
// Structurally typed so this package does not depend on the API contracts.

export const FEE_INPUT_MIN_CENTS = 100;
export const FEE_INPUT_MAX_CENTS = 200_000;

/** 15000 -> "$150", 15050 -> "$150.50", 615000 -> "$6,150". Whole dollars show no decimals. */
export function formatMoney(cents: number): string {
  const whole = Math.trunc(cents / 100);
  const rest = Math.abs(cents % 100);
  const grouped = String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return rest === 0 ? `$${grouped}` : `$${grouped}.${String(rest).padStart(2, "0")}`;
}

export type MoneyInput = { ok: true; cents: number | null } | { ok: false };

/**
 * The Set fee sheet's text -> cents, by string arithmetic (never floating point). Empty clears the
 * fee (`cents: null`). Accepts "150", "$150.5", "150.50"; refuses anything else and amounts outside
 * $1 to $2,000.
 */
export function parseMoneyInput(text: string): MoneyInput {
  const t = text.trim();
  if (t === "") return { ok: true, cents: null };
  const m = /^\$?(\d{1,7})(?:\.(\d{1,2}))?$/.exec(t);
  if (!m) return { ok: false };
  const cents = Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0") || "0");
  if (cents < FEE_INPUT_MIN_CENTS || cents > FEE_INPUT_MAX_CENTS) return { ok: false };
  return { ok: true, cents };
}

export type FeeStatusInput = "unpaid" | "paid" | "refunded";

export type PaymentSummaryRow = {
  status: FeeStatusInput;
  netPaidCents: number;
  refundedCents: number;
};

export type PaymentSummary = {
  paid: { count: number; totalCents: number };
  unpaid: { count: number; owedCents: number };
  refunded: { count: number; totalCents: number };
};

/**
 * Paid: the net paid of Paid rows. Unpaid: the count times the current fee (none: owes nothing).
 * Refunded: rows in status refunded and their refunds only (M13).
 */
export function paymentSummary(
  rows: readonly PaymentSummaryRow[],
  feeCents: number | null,
): PaymentSummary {
  const out: PaymentSummary = {
    paid: { count: 0, totalCents: 0 },
    unpaid: { count: 0, owedCents: 0 },
    refunded: { count: 0, totalCents: 0 },
  };
  for (const r of rows) {
    if (r.status === "paid") {
      out.paid.count += 1;
      out.paid.totalCents += r.netPaidCents;
    } else if (r.status === "unpaid") {
      out.unpaid.count += 1;
    } else {
      out.refunded.count += 1;
      out.refunded.totalCents += r.refundedCents;
    }
  }
  out.unpaid.owedCents = out.unpaid.count * (feeCents ?? 0);
  return out;
}

export type FeeTone = "neutral" | "warning" | "info";

export function feeStatusLabel(status: FeeStatusInput): string {
  switch (status) {
    case "paid":
      return "Paid";
    case "unpaid":
      return "Unpaid";
    case "refunded":
      return "Refunded";
  }
}

export function feeStatusTone(status: FeeStatusInput): FeeTone {
  switch (status) {
    case "paid":
      return "neutral";
    case "unpaid":
      return "warning";
    case "refunded":
      return "info";
  }
}

export type ChildFeeInput = {
  status: FeeStatusInput;
  amountCents: number | null;
  paid: { via: "card" | "org"; amountCents: number | null; on: string } | null;
  refunded: { amountCents: number; cardAmountCents: number; on: string } | null;
  can: { pay: boolean };
};

/** The status line(s) of the child page's registration row; the Pay button is not a line. */
export function childFeeLines(fee: ChildFeeInput, orgName: string): string[] {
  const lines: string[] = [];
  if (fee.status === "unpaid") {
    const amount = fee.amountCents === null ? "" : ` ${formatMoney(fee.amountCents)}`;
    lines.push(
      fee.can.pay
        ? `Season fee${amount}, not paid yet.`
        : `Season fee${amount}. Pay ${orgName} directly.`,
    );
    return lines;
  }
  if (fee.paid) {
    const on = formatShortDate(fee.paid.on);
    if (fee.paid.via === "org") lines.push(`Paid to ${orgName} on ${on}`);
    else if (fee.paid.amountCents === null) lines.push(`Paid on ${on}`);
    else lines.push(`Paid ${formatMoney(fee.paid.amountCents)} on ${on}`);
  }
  if (fee.refunded) {
    if (fee.status === "refunded") {
      lines.push(
        `${orgName} refunded ${formatMoney(fee.refunded.amountCents)} on ${formatShortDate(fee.refunded.on)}`,
      );
    } else {
      lines.push(
        `Refunded ${formatMoney(fee.refunded.amountCents)} of ${formatMoney(fee.refunded.cardAmountCents)}`,
      );
    }
  }
  return lines;
}
