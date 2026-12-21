import type { ComponentRef, Ref } from "react";
import { Pressable } from "react-native";
import { Icon } from "./Icon";
import type { IconName } from "./icons";
import { makeStyles } from "./theme";

const useStyles = makeStyles((t) => ({
  base: {
    minHeight: t.size.minTapTarget,
    minWidth: t.size.minTapTarget,
    borderRadius: t.radius.full,
    alignItems: "center" as const,
    justifyContent: "center" as const,
  },
  surface: { backgroundColor: t.color.surface },
  filled: { backgroundColor: t.color.accent },
  pressed: { opacity: 0.6 },
  disabled: { opacity: 0.5 },
}));

export type IconButtonProps = {
  icon: IconName;
  /** Accessible name (an icon alone says nothing to a screen reader). Required. */
  label: string;
  onPress: () => void;
  disabled?: boolean;
  /** `surface`: a white circle (a control on the page colour); `filled`: an ink circle (the main action of a bar, such as Send). */
  look?: "plain" | "surface" | "filled";
  testID?: string;
  ref?: Ref<ComponentRef<typeof Pressable>>;
};

export function IconButton({
  icon,
  label,
  onPress,
  disabled = false,
  look = "plain",
  testID,
  ref,
}: IconButtonProps) {
  const styles = useStyles();
  return (
    <Pressable
      ref={ref}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [
        styles.base,
        look !== "plain" && styles[look],
        pressed && styles.pressed,
        disabled && styles.disabled,
      ]}
    >
      <Icon name={icon} {...(look === "filled" ? { tone: "onAccent" as const } : null)} />
    </Pressable>
  );
}
