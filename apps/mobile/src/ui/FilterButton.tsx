import { Pressable } from "react-native";
import { Icon } from "./Icon";
import { Text } from "./Text";
import { makeStyles } from "./theme";

const useStyles = makeStyles((t) => ({
  base: {
    minHeight: t.size.minTapTarget,
    minWidth: t.size.minTapTarget,
    paddingHorizontal: t.space.lg,
    paddingVertical: t.space.sm,
    borderRadius: t.radius.full,
    borderWidth: t.size.hairline,
    alignItems: "center" as const,
    justifyContent: "center" as const,
    flexDirection: "row" as const,
    gap: t.space.xs,
    borderColor: t.color.border,
    backgroundColor: t.color.surface,
  },
  selected: { borderColor: t.color.accent, backgroundColor: t.color.accent },
  pressed: { opacity: 0.85 },
}));

/**
 * One of a pair of filters ("No team · 3", "All · 38"): a button that exposes `selected` to the screen reader. The selected one
 * is filled, so the state is not colour alone to a sighted reader either (the label stays the same, the fill changes). `tick` also
 * puts a tick in the selected one (037: one choice of several, where a fill alone could read as emphasis).
 */
export function FilterButton({
  label,
  selected,
  onPress,
  testID,
  tick = false,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  testID: string;
  tick?: boolean;
}) {
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [styles.base, selected && styles.selected, pressed && styles.pressed]}
    >
      {tick && selected ? <Icon name="check" tone="onAccent" /> : null}
      <Text variant="label" tone={selected ? "onAccent" : "default"} importantForAccessibility="no">
        {label}
      </Text>
    </Pressable>
  );
}
