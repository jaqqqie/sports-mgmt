import type { ComponentRef, ReactNode, Ref } from "react";
import { Pressable, View } from "react-native";
import { makeStyles } from "./theme";

const useStyles = makeStyles((t) => ({
  row: {
    minHeight: t.size.minTapTarget,
    minWidth: t.size.minTapTarget,
    paddingVertical: t.space.md,
    paddingHorizontal: t.space.lg,
    backgroundColor: t.color.surface,
    borderRadius: t.radius.md,
    borderWidth: t.size.hairline,
    borderColor: t.color.border,
  },
  pressed: { opacity: 0.7 },
  body: { gap: t.space.xs },
}));

/**
 * A tappable card holding several lines (an event row: day, line, place, status). `label` is what a screen reader reads; the lines
 * inside are hidden from it so they aren't read twice. At least 44 pt tall, like `ListItem`.
 */
export function PressableRow({
  label,
  onPress,
  testID,
  children,
  ref,
}: {
  label: string;
  onPress: () => void;
  testID?: string;
  children: ReactNode;
  ref?: Ref<ComponentRef<typeof Pressable>>;
}) {
  const styles = useStyles();
  return (
    <Pressable
      ref={ref}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <View style={styles.body}>{children}</View>
    </Pressable>
  );
}
