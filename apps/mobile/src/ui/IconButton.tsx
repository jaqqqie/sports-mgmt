import type { ComponentRef, Ref } from "react";
import { Pressable } from "react-native";
import { Text } from "./Text";
import { makeStyles } from "./theme";

/** Glyphs, so there is no icon-font dependency. Decorative: the `label` is the accessible name. */
const GLYPH = {
  close: "✕",
  back: "‹",
  add: "+",
  chevron: "›",
  check: "✓",
  share: "↑",
  copy: "⧉",
  more: "…",
} as const;
export type IconName = keyof typeof GLYPH;

const useStyles = makeStyles((t) => ({
  base: {
    minHeight: t.size.minTapTarget,
    minWidth: t.size.minTapTarget,
    borderRadius: t.radius.full,
    alignItems: "center" as const,
    justifyContent: "center" as const,
  },
  pressed: { opacity: 0.6 },
  disabled: { opacity: 0.5 },
}));

export type IconButtonProps = {
  icon: IconName;
  /** Accessible name (an icon alone says nothing to a screen reader). Required. */
  label: string;
  onPress: () => void;
  disabled?: boolean;
  testID?: string;
  ref?: Ref<ComponentRef<typeof Pressable>>;
};

export function IconButton({
  icon,
  label,
  onPress,
  disabled = false,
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
      style={({ pressed }) => [styles.base, pressed && styles.pressed, disabled && styles.disabled]}
    >
      <Text variant="heading" accessible={false} importantForAccessibility="no">
        {GLYPH[icon]}
      </Text>
    </Pressable>
  );
}
