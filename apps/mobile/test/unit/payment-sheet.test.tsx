/** [FR-002, converge 2 and 5] The real `paymentSheet.tsx` on the mocked Stripe SDK (global mock in `test/fake-api/setup.ts`). */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { initPaymentSheet, initStripe, presentPaymentSheet } from "@stripe/stripe-react-native";
import { renderHook } from "@testing-library/react-native";
import { usePresentPayment } from "@/features/fees/paymentSheet";

const stripe = (publishableKey: string) => ({
  publishableKey,
  accountId: "acct_1",
  paymentIntentClientSecret: "pi_1_secret_2",
  merchantDisplayName: "Chargers",
});
const present = async (key: string) => {
  const hook = await renderHook(() => usePresentPayment());
  return hook.result.current(stripe(key));
};

beforeEach(() => {
  jest.clearAllMocks();
});

describe("initPaymentSheet", () => {
  it("offers Google Pay, in the test environment for a pk_test_ key", async () => {
    await present("pk_test_abc");
    expect(initPaymentSheet).toHaveBeenCalledWith(
      expect.objectContaining({ googlePay: { merchantCountryCode: "US", testEnv: true } }),
    );
  });

  it("a live key is not the test environment", async () => {
    await present("pk_live_abc");
    expect(initPaymentSheet).toHaveBeenCalledWith(
      expect.objectContaining({ googlePay: { merchantCountryCode: "US", testEnv: false } }),
    );
  });
});

describe("a failure before the sheet is shown", () => {
  it("an initPaymentSheet error is `setup_failed`, and the sheet is never presented", async () => {
    jest
      .mocked(initPaymentSheet)
      .mockResolvedValueOnce({ error: { code: "Failed", message: "bad secret" } } as never);
    expect(await present("pk_test_abc")).toEqual({ kind: "setup_failed", message: "bad secret" });
    expect(presentPaymentSheet).not.toHaveBeenCalled();
  });

  it("initStripe throwing is `setup_failed` too", async () => {
    jest.mocked(initStripe).mockRejectedValueOnce(new Error("no native module"));
    expect(await present("pk_test_abc")).toEqual({
      kind: "setup_failed",
      message: "no native module",
    });
  });
});
