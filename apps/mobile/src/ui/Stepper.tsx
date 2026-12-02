import { Pressable, View } from "react-native";
import { Text } from "./Text";
import { makeStyles } from "./theme";

const useStyles = makeStyles((t) => ({
  wrap: { gap: t.space.xs },
  row: {
    minHeight: t.size.minTapTarget,
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: t.space.md,
  },
  value: { flex: 1, alignItems: "center" as const },
  step: {
    minHeight: t.size.minTapTarget,
    minWidth: t.size.minTapTarget,
    borderRadius: t.radius.md,
    borderWidth: t.size.hairline,
    borderColor: t.color.border,
    backgroundColor: t.color.surface,
    alignItems: "center" as const,
    justifyContent: "center" as const,
  },
  pressed: { opacity: 0.6 },
  disabled: { opacity: 0.5 },
}));

/** One of the two buttons. The glyph is decorative: the label is the accessible name. */
function StepButton({
  glyph,
  label,
  disabled,
  onPress,
  testID,
}: {
  glyph: string;
  label: string;
  disabled: boolean;
  onPress: () => void;
  testID: string;
}) {
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [styles.step, pressed && styles.pressed, disabled && styles.disabled]}
    >
      <Text variant="heading" accessible={false} importantForAccessibility="no">
        {glyph}
      </Text>
    </Pressable>
  );
}

export type StepperProps = {
  /** Visible text and accessible name ("From"). Required. */
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (next: number) => void;
  /** The value as text ("K", "3rd", "Age 8"); also the spoken value. Default: the number. */
  format?: (n: number) => string;
  /** `<testID>` is the adjustable element; `-dec`, `-inc` and `-value` hang off it. */
  testID: string;
};

/**
 * A whole number stepped by one between bounds (plan R9). Screen readers meet one adjustable element
 * (swipe up and down); sighted users get the - and + buttons. At a bound its button is disabled.
 */
export function Stepper({ label, value, min, max, onChange, format, testID }: StepperProps) {
  const styles = useStyles();
  const text = (format ?? String)(value);
  const canDec = value > min;
  const canInc = value < max;
  return (
    <View style={styles.wrap}>
      <Text variant="label" accessible={false} importantForAccessibility="no">
        {label}
      </Text>
      <View
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={label}
        accessibilityValue={{ text, min, max, now: value }}
        accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
        onAccessibilityAction={(e) => {
          if (e.nativeEvent.actionName === "increment" && canInc) onChange(value + 1);
          if (e.nativeEvent.actionName === "decrement" && canDec) onChange(value - 1);
        }}
        testID={testID}
        style={styles.row}
      >
        <StepButton
          glyph="−"
          label={`Decrease ${label}`}
          disabled={!canDec}
          onPress={() => onChange(value - 1)}
          testID={`${testID}-dec`}
        />
        <View style={styles.value}>
          <Text variant="heading" testID={`${testID}-value`} importantForAccessibility="no">
            {text}
          </Text>
        </View>
        <StepButton
          glyph="+"
          label={`Increase ${label}`}
          disabled={!canInc}
          onPress={() => onChange(value + 1)}
          testID={`${testID}-inc`}
        />
      </View>
    </View>
  );
}
