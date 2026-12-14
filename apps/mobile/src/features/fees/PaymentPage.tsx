import type { PaymentHistoryItem, RegistrationPayment } from "@sm/contracts";
import { feeStatusTone } from "@sm/domain";
import { useMutation } from "@tanstack/react-query";
import { Stack } from "expo-router";
import { type ComponentRef, useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { focusNode, useFocusWhenReady } from "@/a11y/focus";
import { isApiError } from "@/api/client";
import { useRefreshOnFocus } from "@/api/refresh-on-focus";
import { ActionError, LoadError } from "@/features/common/errors";
import {
  Button,
  Card,
  ConfirmDialog,
  Heading,
  makeStyles,
  Placeholder,
  Screen,
  StatusLabel,
  Text,
} from "@/ui";
import { feeStatusLabel, PAYMENT, PAYMENTS } from "./adminWording";
import { feesApi } from "./feesApi";
import { MarkPaidSheet } from "./MarkPaidSheet";
import { useFeesCache, useRegistrationPayment } from "./useFeesQueries";

const useStyles = makeStyles((t) => ({
  section: { gap: t.space.sm },
  history: { gap: t.space.xs },
}));

/** The lines of one history entry: what happened, and for a mark its note and its undo. */
function historyLines(item: PaymentHistoryItem): string[] {
  if (item.kind === "card") return [PAYMENT.card(item.amountCents, item.on)];
  if (item.kind === "refund") return [PAYMENT.refund(item.amountCents, item.on)];
  return [
    PAYMENT.marked(item.method, item.by, item.on),
    ...(item.note ? [item.note] : []),
    ...(item.undone ? [PAYMENT.undone(item.undone.by, item.undone.on)] : []),
  ];
}

/**
 * One registration's payment (A4; US1 AS16, AS17, AS18, AS23): the child's name (focus), the division (and Withdrawn or Removed), the season
 * fee, the status line, "Paid twice. Refund one in Stripe." when it applies, the history newest first, and the buttons the server's
 * `can.*` allow. Mark as paid opens `MarkPaidSheet`; Undo mark paid asks first (a confirm dialog, as 009's Withdraw). After either, and after the
 * sheet is cancelled, focus is on the status line. A 409/410 on a write means the page was stale: it refetches.
 */
export function PaymentPage({
  orgId,
  seasonId,
  registrationId,
}: {
  orgId: string;
  seasonId: string;
  registrationId: string;
}) {
  const styles = useStyles();
  const query = useRegistrationPayment(orgId, seasonId, registrationId);
  useRefreshOnFocus(query.refetch);
  const cache = useFeesCache(orgId, seasonId);
  const p = query.data;
  const headingRef = useRef<ComponentRef<typeof Text>>(null);
  const statusRef = useRef<ComponentRef<typeof View>>(null);
  useFocusWhenReady(headingRef, p !== undefined);
  const [sheet, setSheet] = useState(false);
  const [asking, setAsking] = useState(false);
  const [owed, setOwed] = useState(false);

  // After a sheet or the dialog closes: once the shown payment is the refetched one, focus the status line.
  useEffect(() => {
    if (!owed || sheet || asking || !p) return;
    focusNode(statusRef.current);
    setOwed(false);
  }, [owed, sheet, asking, p]);

  const changed = (payment: RegistrationPayment) => {
    cache.setPayment(registrationId, payment);
    void cache.invalidate();
  };
  const stale = () => {
    void cache.invalidate();
    setSheet(false);
    setAsking(false);
    setOwed(true);
  };
  const undo = useMutation({
    mutationFn: () => feesApi.undoMark(orgId, seasonId, registrationId),
    onSuccess: (payment) => {
      changed(payment);
      setAsking(false);
      setOwed(true);
    },
    onError: (error) => {
      if (isApiError(error, "gone") || isApiError(error, "season_archived")) stale();
      else {
        setAsking(false);
        cache.failure(error);
      }
    },
  });

  const name = p ? `${p.child.firstName} ${p.child.lastName}` : "";
  const status = p?.status ?? null;
  const statusText = status === null ? PAYMENT.noFee : feeStatusLabel(status);
  const where = p
    ? [
        p.divisionName ?? PAYMENTS.needsDivision,
        ...(p.registrationStatus === "active" ? [] : [PAYMENTS.ended[p.registrationStatus]]),
      ].join(" · ")
    : "";
  return (
    <Screen scroll>
      <Stack.Screen options={{ title: "Payment" }} />
      {query.isError && !p ? (
        <LoadError error={query.error} onRetry={() => void query.refetch()} />
      ) : null}
      {query.isPending ? <Placeholder /> : null}
      {p ? (
        <>
          <Heading ref={headingRef} testID="payment-heading">
            {name}
          </Heading>
          <Text testID="payment-division">{where}</Text>
          {p.feeCents !== null ? <Text testID="payment-fee">{PAYMENT.fee(p.feeCents)}</Text> : null}
          <View ref={statusRef} testID="payment-status" accessible accessibilityLabel={statusText}>
            <StatusLabel
              tone={status === null ? "neutral" : feeStatusTone(status)}
              text={statusText}
            />
          </View>
          {p.paidTwice ? (
            <Text tone="danger" testID="payment-twice">
              {PAYMENT.twice}
            </Text>
          ) : null}
          {p.history.length > 0 ? (
            <Card>
              <View style={styles.section}>
                {p.history.map((item, i) => (
                  <View
                    // The history has no ids; it is shown in the API's order and only ever replaced whole.
                    // biome-ignore lint/suspicious/noArrayIndexKey: see above
                    key={i}
                    testID="payment-history-item"
                    accessible
                    accessibilityLabel={historyLines(item).join(". ")}
                    style={styles.history}
                  >
                    {historyLines(item).map((line, j) => (
                      // biome-ignore lint/suspicious/noArrayIndexKey: the lines are fixed per entry
                      <Text key={j} tone={j === 0 ? "default" : "muted"}>
                        {line}
                      </Text>
                    ))}
                  </View>
                ))}
              </View>
            </Card>
          ) : null}
          {p.can.markPaid ? (
            <Button label={PAYMENT.mark} testID="payment-mark" onPress={() => setSheet(true)} />
          ) : null}
          {p.can.undoMark ? (
            <Button
              variant="secondary"
              label={PAYMENT.undo}
              testID="payment-undo"
              onPress={() => setAsking(true)}
            />
          ) : null}
          <ActionError
            error={undo.error && !isApiError(undo.error, "gone") ? undo.error : null}
            testID="payment-error"
          />
          <ConfirmDialog
            visible={asking}
            testIDPrefix="payment-undo"
            title={PAYMENT.undoConfirm.title(p.child.firstName)}
            message={PAYMENT.undoConfirm.message}
            confirmLabel={PAYMENT.undoConfirm.confirm}
            cancelLabel="Cancel"
            confirmDisabled={undo.isPending}
            onConfirm={() => undo.mutate()}
            onCancel={() => {
              setAsking(false);
              setOwed(true);
            }}
          />
          {sheet ? (
            <MarkPaidSheet
              orgId={orgId}
              seasonId={seasonId}
              registrationId={registrationId}
              onMarked={(payment) => {
                changed(payment);
                setSheet(false);
                setOwed(true);
              }}
              onStale={stale}
              onCancel={() => {
                setSheet(false);
                setOwed(true);
              }}
              onFailure={(error) => {
                setSheet(false);
                cache.failure(error);
              }}
            />
          ) : null}
        </>
      ) : null}
    </Screen>
  );
}
