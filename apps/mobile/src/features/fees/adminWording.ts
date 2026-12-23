/**
 * Every string the admin fee screens say (contracts/api.md §7, exact). Screens import from here and never inline them.
 * Money comes from `@sm/domain` (`formatMoney`), dates from `formatShortDate` ("Jun 2, 2027") and `shortDay` ("Jun 2").
 */
import { feeStatusLabel, formatMoney, formatShortDate } from "@sm/domain";

export { feeStatusLabel, formatMoney };

/** "Jun 2": the date without its year (a row on the Payments page). Input that isn't a calendar date comes back unchanged. */
export const shortDay = (iso: string): string => formatShortDate(iso).replace(/, \d{4}$/, "");

/** "6,150 dollars": money as it is spoken. */
export const spokenMoney = (cents: number): string => {
  const text = formatMoney(cents).slice(1);
  return text === "1" ? "1 dollar" : `${text} dollars`;
};

export const FEES_CARD = {
  heading: "Fees",
  notConnected: (org: string): string =>
    `To take card payments, connect ${org} to Stripe. Stripe pays families' money straight to your bank. Stripe will ask you to sign in, or to create a Stripe account for ${org}.`,
  connect: "Connect Stripe",
  needsDetails: "Stripe needs more details",
  finish: "Finish Stripe setup",
  connected: "Connected",
  serverOff: "Card payments aren't set up on this server.",
  count: (paid: number, active: number): string => `${paid} of ${active} paid`,
  whoPaid: "Who has paid",
  setFee: "Set fee",
  changeFee: "Change fee",
} as const;

export const SET_FEE = {
  label: "Season fee",
  help: (org: string): string =>
    `Families pay exactly this amount. No extra charges are added. Stripe's processing fee comes out of what ${org} receives. The app takes nothing.`,
  save: "Save",
  cancel: "Cancel",
  invalid: "Enter an amount from $1 to $2,000, with at most two decimal places.",
} as const;

export const PAYMENTS = {
  heading: (season: string): string => `${season} payments`,
  paid: "Paid",
  unpaid: "Unpaid",
  refunded: "Refunded",
  count: (n: number, money: string, suffix = ""): string => `${n} · ${money}${suffix}`,
  empty: "No one here.",
  needsDivision: "Needs a division",
  registered: (iso: string): string => `registered ${shortDay(iso)}`,
  paidHow: (via: "card" | "cash" | "cheque", iso: string): string =>
    `${via === "card" ? "Card" : via === "cash" ? "Cash" : "Cheque"} · ${shortDay(iso)}`,
  refundedOn: (iso: string): string => `Refunded · ${shortDay(iso)}`,
  payBy: (iso: string): string => `Pay by ${shortDay(iso)}`,
  wasDue: (iso: string): string => `Not paid, was due ${shortDay(iso)}`,
  ended: { withdrawn: "Withdrawn", removed: "Removed" },
} as const;

export const PAYMENT = {
  fee: (cents: number): string => `Season fee ${formatMoney(cents)}`,
  noFee: "No fee",
  twice: "Paid twice. Refund one in Stripe.",
  mark: "Mark as paid",
  undo: "Undo mark paid",
  card: (cents: number, iso: string): string =>
    `Card payment ${formatMoney(cents)} · ${formatShortDate(iso)}`,
  refund: (cents: number, iso: string): string =>
    `Refund ${formatMoney(cents)} · ${formatShortDate(iso)}`,
  marked: (method: "cash" | "cheque", by: string, iso: string): string =>
    `Marked paid (${method === "cash" ? "Cash" : "Cheque"}) by ${by} · ${formatShortDate(iso)}`,
  undone: (by: string, iso: string): string => `Undone by ${by} · ${formatShortDate(iso)}`,
  undoConfirm: {
    title: (first: string): string => `Undo the paid mark for ${first}?`,
    message: "The fee will show as unpaid again.",
    confirm: "Undo mark paid",
  },
} as const;

export const MARK_PAID = {
  heading: "Mark as paid",
  cash: "Cash",
  cheque: "Cheque",
  method: "How was it paid?",
  note: "Note (optional)",
  submit: "Mark paid",
  cancel: "Cancel",
} as const;
