/**
 * The guardian side's words for fees (specs/013-registration-fees contracts/api.md §7), single owner: the sign-up page's Season fee card,
 * the pay step. The child page's row lines come from `@sm/domain` (`childFeeLines`). `SIGN_UP.fees` (today's "Fees are paid to <org>
 * outside the app.") stays in `features/registration/wording.ts` and shows when a link has no fee.
 */
import { formatMoney } from "@sm/domain";

export const SIGN_UP_FEE = {
  heading: "Season fee",
  amount: (cents: number): string => formatMoney(cents),
  inApp: (org: string): string => `Per child, paid to ${org} in the app.`,
  direct: (org: string): string => `Per child, paid to ${org} directly.`,
  /** The last step of a sign-up (037). */
  line: (cents: number): string => `Season fee ${formatMoney(cents)}`,
  nowOrLater: (child: string): string =>
    `You can pay right after this or later. ${child} stays signed up either way.`,
  directLater: (org: string, child: string): string =>
    `Paid to ${org} directly, not in the app. ${child} stays signed up either way.`,
} as const;

export const PAY_STEP = {
  title: "Pay",
  afterRegister: (child: string, season: string): string => `${child} is signed up for ${season}`,
  fromChild: (child: string, season: string): string => `Pay ${child}'s ${season} fee`,
  division: (division: string | null, org: string): string =>
    `${division ?? "Needs a division"} · ${org}`,
  fee: (cents: number): string => `Season fee ${formatMoney(cents)}`,
  stripe: "Card details go to Stripe, not to this app.",
  pay: (cents: number): string => `Pay ${formatMoney(cents)}`,
  later: "Pay later",
  stays: (child: string): string =>
    `${child} stays registered either way. You can pay any time from ${child}'s page.`,
  confirming: "Confirming…",
  paid: "Paid. Thank you.",
  done: "Done",
  sent: "Payment sent. It will show as Paid once Stripe confirms it.",
  alreadyPaid: "This fee is already paid.",
  notOwed: "This season has no fee to pay.",
  archived: "This season is archived.",
  unavailable: (org: string): string =>
    `Card payments aren't available right now. Pay ${org} directly.`,
} as const;
