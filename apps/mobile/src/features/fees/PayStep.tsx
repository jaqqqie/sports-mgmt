import type { StartPaymentResponse } from "@sm/contracts";
import { Stack, useRouter } from "expo-router";
import { type ComponentRef, useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { focusNode, useFocusWhenReady } from "@/a11y/focus";
import { AlertText, describeError, LoadError } from "@/features/common/errors";
import { PaymentProvider } from "@/features/fees/paymentSheet";
import { Button, Card, ErrorBox, Heading, makeStyles, Placeholder, Screen, Text } from "@/ui";
import { usePayStep } from "./usePayStep";
import { PAY_STEP } from "./wording";

const useStyles = makeStyles((t) => ({
  section: { gap: t.space.sm },
  actions: { gap: t.space.sm },
}));

type Stripe = StartPaymentResponse["stripe"];

/**
 * The pay step (013 US1, spec P2): pay one registration's season fee by card. Opened after Register (`from=register`) or from the
 * child page's row (`from=child`). Shows the fee, that card details go to Stripe, **Pay $150** (Stripe's sheet) and **Pay later**.
 * "Paid. Thank you." appears only once the registrations read says Paid (the sheet saying completed is not payment). Focus: the
 * heading; the result line when there is one; the Pay button after a cancelled or declined sheet.
 */
export function PayStep({
  childId,
  registrationId,
  from,
}: {
  childId: string;
  registrationId: string;
  from: string;
}) {
  const [stripe, setStripe] = useState<Stripe | null>(null);
  return (
    <PaymentProvider stripe={stripe}>
      <Body childId={childId} registrationId={registrationId} from={from} onStripe={setStripe} />
    </PaymentProvider>
  );
}

function Body({
  childId,
  registrationId,
  from,
  onStripe,
}: {
  childId: string;
  registrationId: string;
  from: string;
  onStripe: (stripe: Stripe) => void;
}) {
  const styles = useStyles();
  const router = useRouter();
  const step = usePayStep({ childId, registrationId, onStripe });
  const headingRef = useRef<ComponentRef<typeof Text>>(null);
  const payRef = useRef<ComponentRef<typeof Button>>(null);
  const resultRef = useRef<ComponentRef<typeof View>>(null);
  const { child, registrations, item, stage } = step;
  const ready = child.isSuccess && item !== undefined;
  useFocusWhenReady(headingRef, ready);

  // The result line takes focus when it appears (Confirming…, Paid. Thank you.); the Pay button after a cancelled or declined sheet.
  const resultShown = stage === "confirming" || stage === "paid" || stage === "sent";
  const resultStage = resultShown ? stage : null;
  useEffect(() => {
    if (resultStage !== null) focusNode(resultRef.current);
  }, [resultStage]);
  useEffect(() => {
    if (step.payFocus > 0) focusNode(payRef.current);
  }, [step.payFocus]);

  // The registration is no longer listed (it ended): back to the child's page.
  const gone = registrations.isSuccess && item === undefined;
  const { leave } = step;
  useEffect(() => {
    if (gone) leave();
  }, [gone, leave]);

  const first = child.data?.firstName ?? "";
  const fee = item?.fee ?? null;
  const owed = fee !== null && fee.status === "unpaid" && fee.amountCents !== null;
  const canPay = owed && fee.can.pay;
  const amount = fee?.amountCents ?? 0;
  // No fee any more, or an unpaid fee this guardian can't pay by card: say so, and not that card details go to Stripe.
  const noLongerOwed = fee === null;
  const cannotPayByCard = fee !== null && fee.status === "unpaid" && !fee.can.pay;
  const stepSentence = noLongerOwed
    ? PAY_STEP.notOwed
    : cannotPayByCard
      ? PAY_STEP.unavailable(item?.orgName ?? "the organization")
      : null;
  const busy = stage === "starting" || stage === "sheet";

  return (
    <Screen scroll>
      <Stack.Screen options={{ title: PAY_STEP.title }} />
      <View testID="pay-step" style={styles.section}>
        {child.isError ? (
          <LoadError error={child.error} onRetry={() => void child.refetch()} />
        ) : null}
        {registrations.isError ? (
          <LoadError error={registrations.error} onRetry={() => void registrations.refetch()} />
        ) : null}
        {(child.isPending || registrations.isPending) &&
        !child.isError &&
        !registrations.isError ? (
          <Placeholder rows={2} />
        ) : null}
        {ready && item ? (
          <>
            <Heading ref={headingRef} testID="pay-step-heading">
              {from === "register"
                ? PAY_STEP.afterRegister(first, item.seasonName)
                : PAY_STEP.fromChild(first, item.seasonName)}
            </Heading>
            <Card>
              <Text testID="pay-step-division">
                {PAY_STEP.division(item.division?.name ?? null, item.orgName)}
              </Text>
              {fee?.amountCents != null ? (
                <Text variant="label" testID="pay-step-fee">
                  {PAY_STEP.fee(fee.amountCents)}
                </Text>
              ) : null}
            </Card>
            {stepSentence !== null && step.notice === null ? (
              <AlertText message={stepSentence} testID="pay-step-error" />
            ) : null}
            {fee?.status === "paid" && stage === "ready" && step.notice === null ? (
              <AlertText message={PAY_STEP.alreadyPaid} testID="pay-step-error" />
            ) : null}
            {step.notice !== null ? (
              <AlertText message={step.notice} testID="pay-step-error" />
            ) : null}
            {step.startError !== null ? (
              <View testID="pay-step-error">
                <ErrorBox
                  message={describeError(step.startError).message}
                  onRetry={() => void step.pay()}
                />
              </View>
            ) : null}
            {resultShown ? (
              <>
                <View
                  ref={resultRef}
                  accessible
                  accessibilityLiveRegion="polite"
                  testID="pay-step-result"
                >
                  <Text variant="label">
                    {stage === "paid"
                      ? PAY_STEP.paid
                      : stage === "sent"
                        ? PAY_STEP.sent
                        : PAY_STEP.confirming}
                  </Text>
                </View>
                {stage === "paid" ? (
                  <Button
                    label={PAY_STEP.done}
                    testID="pay-step-done"
                    onPress={() => router.back()}
                  />
                ) : null}
              </>
            ) : (
              <>
                {stepSentence === null ? <Text tone="muted">{PAY_STEP.stripe}</Text> : null}
                <View style={styles.actions}>
                  {canPay && step.notice === null ? (
                    <Button
                      ref={payRef}
                      label={PAY_STEP.pay(amount)}
                      accessibilityHint={PAY_STEP.fee(amount)}
                      testID="pay-step-pay"
                      loading={busy}
                      disabled={busy}
                      onPress={() => void step.pay()}
                    />
                  ) : null}
                  <Button
                    label={PAY_STEP.later}
                    variant="secondary"
                    testID="pay-step-later"
                    onPress={() => router.back()}
                  />
                </View>
                <Text tone="muted">{PAY_STEP.stays(first)}</Text>
              </>
            )}
          </>
        ) : null}
      </View>
    </Screen>
  );
}
