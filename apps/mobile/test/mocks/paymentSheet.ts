/**
 * 013 (T028): a jest double for `@/features/fees/paymentSheet` (plan "Shared interfaces": `SheetResult`, `PaymentProvider`, `usePresentPayment`,
 * `handlePaymentRedirect`). The real module draws Stripe's native sheet; here a test says what the sheet returns:
 *
 *   jest.mock("@/features/fees/paymentSheet", () => require("../mocks/paymentSheet"));
 *   import { sheet } from "../mocks/paymentSheet";
 *   sheet.next("completed", () => api.fees.webhookPaid(...));   // the next presentation returns `completed`; the callback runs while the sheet is "open"
 *   sheet.next("canceled");  sheet.next("failed");               // `failed` carries the message "Your card was declined."
 *
 * `sheet.presented` holds each call's `stripe` argument (what the screen handed to the SDK); `sheet.redirects` the URLs given to `handlePaymentRedirect`.
 * With nothing queued, a presentation is `canceled`. `sheet.hold()` keeps the sheet open until `release()`. `sheet.reset()` runs in each test file's `beforeEach`.
 */
import { createElement, Fragment, type ReactNode } from "react";

export type SheetResult =
  | { kind: "completed" }
  | { kind: "canceled" }
  | { kind: "failed"; message: string }
  | { kind: "setup_failed"; message: string };
type Stripe = {
  publishableKey: string;
  accountId: string;
  paymentIntentClientSecret: string;
  merchantDisplayName: string;
};
type Step = { result: SheetResult; whileOpen?: () => void };

const queue: Step[] = [];
let gate: Promise<void> | null = null;
let open: () => void = () => {};

export const sheet = {
  presented: [] as Stripe[],
  redirects: [] as string[],
  next(kind: SheetResult["kind"], whileOpen?: () => void): void {
    const result: SheetResult =
      kind === "failed"
        ? { kind, message: "Your card was declined." }
        : kind === "setup_failed"
          ? { kind, message: "Stripe could not start." }
          : { kind };
    queue.push(whileOpen ? { result, whileOpen } : { result });
  },
  hold(): void {
    gate = new Promise<void>((resolve) => {
      open = resolve;
    });
  },
  release(): void {
    open();
    gate = null;
  },
  reset(): void {
    queue.length = 0;
    sheet.presented.length = 0;
    sheet.redirects.length = 0;
    gate = null;
  },
};

export function PaymentProvider(props: { stripe: Stripe | null; children?: ReactNode }) {
  return createElement(Fragment, null, props.children);
}

export function usePresentPayment(): (stripe: Stripe) => Promise<SheetResult> {
  return async (stripe) => {
    sheet.presented.push(stripe);
    const step = queue.shift();
    if (gate) await gate;
    step?.whileOpen?.();
    return step?.result ?? { kind: "canceled" };
  };
}

export async function handlePaymentRedirect(url: string): Promise<boolean> {
  sheet.redirects.push(url);
  return true;
}
