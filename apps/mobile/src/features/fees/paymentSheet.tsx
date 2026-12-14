import type { StartPaymentResponse } from "@sm/contracts";
import {
  handleURLCallback,
  initPaymentSheet,
  initStripe,
  PaymentSheetError,
  presentPaymentSheet,
} from "@stripe/stripe-react-native";
import Constants from "expo-constants";
import { type ReactNode, useCallback } from "react";
import { APP_SCHEME } from "@/config";

/**
 * Stripe's payment sheet, the only module that imports the Stripe SDK (013 plan "Shared interfaces"; research R2, R3). The e2e build
 * swaps this file for `paymentSheet.e2e.tsx` (metro.e2e-alias.js), so everything else imports `@/features/fees/paymentSheet` and
 * never `@stripe/stripe-react-native`. Card details go to Stripe's sheet and never touch this app's code.
 */
export type SheetResult =
  | { kind: "completed" }
  | { kind: "canceled" }
  | { kind: "failed"; message: string }
  /** Stripe's sheet was never shown (it could not be set up): the step shows its error box with Try again. */
  | { kind: "setup_failed"; message: string };

type StripeValues = StartPaymentResponse["stripe"];

/** Not secret: set at build time, absent without Apple Pay (research R22; release blocker 37c). */
const merchantIdentifier = (): string | undefined => {
  const id = Constants.expoConfig?.extra?.appleMerchantId;
  return typeof id === "string" && id !== "" ? id : undefined;
};

/** Where Stripe returns to the app after a 3-D Secure challenge (`handlePaymentRedirect` receives it from +native-intent). */
const RETURN_URL = `${APP_SCHEME}://stripe-redirect`;

/**
 * Wraps the pay step. The publishable key and the org's account come with the pay-start answer (research R3), after the step has mounted,
 * so Stripe is started by `usePresentPayment` when the values arrive, not by a `StripeProvider` that would remount the step when it
 * appeared. The provider stays as the one place the step is wrapped, so the e2e fake can hold its sheet there.
 */
export function PaymentProvider({
  children,
}: {
  stripe: StripeValues | null;
  children: ReactNode;
}) {
  return <>{children}</>;
}

/** Opens the sheet for one payment: `completed` (Stripe took the payment; the webhook, not this, makes it Paid), `canceled`, or `failed`. */
export function usePresentPayment(): (stripe: StripeValues) => Promise<SheetResult> {
  return useCallback(async (stripe) => {
    const merchant = merchantIdentifier();
    try {
      // Started here, with the values the pay-start answer carried (see PaymentProvider).
      await initStripe({
        publishableKey: stripe.publishableKey,
        stripeAccountId: stripe.accountId,
        urlScheme: APP_SCHEME,
        ...(merchant ? { merchantIdentifier: merchant } : {}),
      });
      const init = await initPaymentSheet({
        merchantDisplayName: stripe.merchantDisplayName,
        paymentIntentClientSecret: stripe.paymentIntentClientSecret,
        returnURL: RETURN_URL,
        ...(merchant ? { applePay: { merchantCountryCode: "US" } } : {}),
        // FR-002: Google Pay is offered too; the test environment follows the key.
        googlePay: {
          merchantCountryCode: "US",
          testEnv: stripe.publishableKey.startsWith("pk_test_"),
        },
      });
      if (init.error) return { kind: "setup_failed", message: init.error.message };
    } catch (e) {
      return {
        kind: "setup_failed",
        message: e instanceof Error ? e.message : "Stripe could not start.",
      };
    }
    const { error } = await presentPaymentSheet();
    if (!error) return { kind: "completed" };
    if (error.code === PaymentSheetError.Canceled) return { kind: "canceled" };
    return { kind: "failed", message: error.message };
  }, []);
}

/** A `sportsmgmt://stripe-redirect…` URL came back to the app: hands it to the SDK. True when the SDK took it. */
export function handlePaymentRedirect(url: string): Promise<boolean> {
  return handleURLCallback(url);
}
