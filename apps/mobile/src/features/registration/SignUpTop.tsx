import { View } from "react-native";
import { IconButton, makeStyles, Text } from "@/ui";
import type { Step } from "./signUpAnswers";
import { STEPS } from "./wording";

const ALL: readonly Step[] = [1, 2, 3, 4, 5];

const useStyles = makeStyles((t) => ({
  top: { gap: t.space.md },
  row: {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    justifyContent: "space-between" as const,
    gap: t.space.sm,
  },
  count: { flexShrink: 1 },
  /** Keeps the step count centred where there is no Close. */
  blank: { width: t.size.minTapTarget },
  bar: { flexDirection: "row" as const, gap: t.space.xs + t.space.xs / 2 },
  part: {
    flex: 1,
    height: t.space.xs + t.space.xs / 2,
    borderRadius: t.radius.full,
    backgroundColor: t.color.border,
  },
  done: { backgroundColor: t.color.accent },
}));

/** The top of every sign-up page (H-1): Back, "Step 2 of 4" with its bar, and Close on the steps before the check. `step` null: a page with no steps. */
export function SignUpTop({
  step,
  total,
  backTestID = "signup-back",
  busy = false,
  onBack,
  onClose,
}: {
  step: Step | null;
  /** 4, or 5 when the season has papers to sign. */
  total: number;
  backTestID?: string;
  busy?: boolean;
  onBack: () => void;
  onClose?: () => void;
}) {
  const styles = useStyles();
  return (
    <View style={styles.top}>
      <View style={styles.row}>
        <IconButton
          icon="back"
          look="surface"
          label={step === null || step === 1 ? STEPS.back : STEPS.backTo(step - 1)}
          onPress={onBack}
          disabled={busy}
          testID={backTestID}
        />
        {step === null ? null : (
          <View style={styles.count}>
            <Text variant="label" tone="muted" align="center">
              {STEPS.of(step, total)}
            </Text>
          </View>
        )}
        {onClose ? (
          <IconButton
            icon="close"
            look="surface"
            label={STEPS.close}
            onPress={onClose}
            testID="signup-close"
          />
        ) : (
          <View style={styles.blank} />
        )}
      </View>
      {step === null ? null : (
        <View
          style={styles.bar}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          {ALL.slice(0, total).map((n) => (
            <View key={n} style={[styles.part, n <= step && styles.done]} />
          ))}
        </View>
      )}
    </View>
  );
}
