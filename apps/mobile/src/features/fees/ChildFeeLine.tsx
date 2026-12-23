import type { ChildRegistration } from "@sm/contracts";
import { childFeeLines, feeStatusLabel, feeStatusTone, formatMoney } from "@sm/domain";
import type { ComponentRef, RefObject } from "react";
import { View } from "react-native";
import { ENTRY } from "@/features/waitlist/wording";
import { Button, makeStyles, StatusLabel, Text } from "@/ui";

const useStyles = makeStyles((t) => ({
  fee: { gap: t.space.xs },
  lines: { gap: t.space.xs },
}));

type Fee = NonNullable<ChildRegistration["fee"]>;

/**
 * The fee's status label (Paid, Unpaid, Refunded), drawn in the row beside "Registered" (013 FR-010, canvas P4). It is hidden from
 * screen readers: `ChildFeeLine`'s element below speaks the label together with the sentence, so it is never read twice.
 */
export function ChildFeeStatus({ registrationId, fee }: { registrationId: string; fee: Fee }) {
  const status = feeStatusLabel(fee.status);
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      testID={`child-season-feestatus-${registrationId}`}
    >
      <StatusLabel tone={feeStatusTone(fee.status)} text={status} />
    </View>
  );
}

/**
 * The fee on a Teams & seasons row (013 FR-010), under the "Registered" row that holds `ChildFeeStatus`: its line, spoken as one
 * element with the status (the label and the sentence together, never the tint alone), then Pay $150 when the guardian can pay by
 * card. Not drawn when the registration has no fee. `feeRef` is where focus goes back to when the row no longer has a Pay button
 * (after "Paid. Thank you." and Done).
 */
export function ChildFeeLine({
  registrationId,
  fee,
  orgName,
  feeRef,
  payRef,
  onPay,
}: {
  registrationId: string;
  fee: Fee;
  orgName: string;
  feeRef: RefObject<ComponentRef<typeof View> | null>;
  payRef: RefObject<ComponentRef<typeof Button> | null>;
  onPay: () => void;
}) {
  const styles = useStyles();
  const status = feeStatusLabel(fee.status);
  const lines = childFeeLines(fee, orgName);
  // 050: the last day of the offer this sign-up came from, while unpaid.
  const payBy = fee.payBy ? ENTRY.payBy(fee.payBy) : null;
  return (
    <View style={styles.fee}>
      <View
        ref={feeRef}
        accessible
        accessibilityLabel={[status, ...lines, ...(payBy ? [payBy] : [])].join(". ")}
        testID={`child-season-fee-${registrationId}`}
        style={styles.lines}
      >
        {lines.map((line) => (
          <Text key={line}>{line}</Text>
        ))}
        {payBy ? <Text testID="child-pay-by">{payBy}</Text> : null}
      </View>
      {fee.can.pay && fee.amountCents !== null ? (
        <Button
          ref={payRef}
          label={`Pay ${formatMoney(fee.amountCents)}`}
          testID={`child-season-pay-${registrationId}`}
          onPress={onPay}
        />
      ) : null}
    </View>
  );
}
