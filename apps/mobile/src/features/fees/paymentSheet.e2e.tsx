import type { StartPaymentResponse } from "@sm/contracts";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from "react";
import { Modal, View } from "react-native";
import { getConfig } from "@/config";
import { Button, Card, Heading, makeStyles, Text } from "@/ui";
import type { SheetResult } from "./paymentSheet";

/**
 * The e2e build's payment sheet (013 research R16): a plain in-app sheet titled "Test payment" with Pay, Decline and Cancel, in place of
 * Stripe's (a native sheet Maestro can't drive). Pay asks the fake gateway to mark the payment succeeded (`POST /stripe/fake/pay`), which
 * delivers a signed webhook through the real route; Decline answers like Stripe's `Failed` without calling the API. Never in a release
 * bundle: `scripts/checks/no-e2e-in-release.sh` looks for the marker below, and `metro.e2e-alias.js` swaps this file in for variant `e2e` only.
 */
export const E2E_FAKE_PAYMENT_SHEET = "E2E_FAKE_PAYMENT_SHEET_v1";
export type { SheetResult };

type StripeValues = StartPaymentResponse["stripe"];
type Present = (stripe: StripeValues) => Promise<SheetResult>;

const PresentContext = createContext<Present | null>(null);

const useStyles = makeStyles((t) => ({
  overlay: {
    flex: 1,
    backgroundColor: t.color.overlay,
    justifyContent: "center" as const,
    alignItems: "center" as const,
    padding: t.space.lg,
  },
  box: { width: "100%" as const, maxWidth: t.layout.maxContentWidth },
  actions: { gap: t.space.sm },
}));

export function PaymentProvider({
  children,
}: {
  stripe: StripeValues | null;
  children: ReactNode;
}) {
  const styles = useStyles();
  const [open, setOpen] = useState<StripeValues | null>(null);
  const settle = useRef<((r: SheetResult) => void) | null>(null);
  const [busy, setBusy] = useState(false);

  const present = useCallback<Present>(
    (stripe) =>
      new Promise<SheetResult>((resolve) => {
        settle.current = resolve;
        setOpen(stripe);
      }),
    [],
  );
  const close = (result: SheetResult) => {
    setOpen(null);
    setBusy(false);
    settle.current?.(result);
    settle.current = null;
  };
  const pay = async () => {
    if (!open || busy) return;
    setBusy(true);
    try {
      const res = await fetch(`${getConfig().apiBaseUrl}/stripe/fake/pay`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ clientSecret: open.paymentIntentClientSecret }),
      });
      close(
        res.ok ? { kind: "completed" } : { kind: "failed", message: "The test payment failed." },
      );
    } catch {
      close({ kind: "failed", message: "The test payment failed." });
    }
  };
  const value = useMemo(() => present, [present]);

  return (
    <PresentContext.Provider value={value}>
      {children}
      {open ? (
        <Modal
          transparent
          animationType="fade"
          visible
          onRequestClose={() => close({ kind: "canceled" })}
        >
          <View style={styles.overlay} accessibilityViewIsModal testID="fake-sheet">
            <View style={styles.box}>
              <Card>
                <Heading level="heading">Test payment</Heading>
                <Text tone="muted">{open.merchantDisplayName}</Text>
                <View style={styles.actions}>
                  <Button
                    label="Pay"
                    testID="fake-sheet-pay"
                    loading={busy}
                    onPress={() => void pay()}
                  />
                  <Button
                    label="Decline"
                    variant="secondary"
                    testID="fake-sheet-decline"
                    onPress={() => close({ kind: "failed", message: "Your card was declined." })}
                  />
                  <Button
                    label="Cancel"
                    variant="secondary"
                    testID="fake-sheet-cancel"
                    onPress={() => close({ kind: "canceled" })}
                  />
                </View>
              </Card>
            </View>
          </View>
        </Modal>
      ) : null}
    </PresentContext.Provider>
  );
}

export function usePresentPayment(): Present {
  const present = useContext(PresentContext);
  if (!present) throw new Error("usePresentPayment needs a PaymentProvider");
  return present;
}

/** The fake sheet has no 3-D Secure: nothing consumes the URL. */
export async function handlePaymentRedirect(_url: string): Promise<boolean> {
  return false;
}
