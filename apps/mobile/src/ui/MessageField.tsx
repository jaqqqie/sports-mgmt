import type { ComponentRef, Ref } from "react";
import { TextInput } from "react-native";
import { MAX_FONT_SCALE } from "./Text";
import { makeStyles, useTheme } from "./theme";

const useStyles = makeStyles((t) => ({
  input: {
    flex: 1,
    minHeight: t.size.minTapTarget,
    maxHeight: t.size.minTapTarget * 3,
    paddingHorizontal: t.space.md,
    paddingVertical: t.space.sm,
    color: t.color.text,
    fontSize: t.type.body.fontSize,
    lineHeight: t.type.body.lineHeight,
    fontFamily: t.font.family.regular,
  },
  // Left out inside a bar that draws its own surface and outline (`bare`).
  outline: {
    borderRadius: t.radius.md,
    borderWidth: t.size.hairline,
    borderColor: t.color.border,
    backgroundColor: t.color.surface,
  },
}));

export type MessageFieldProps = {
  value: string;
  onChangeText: (text: string) => void;
  /** Shown while empty, and the accessible name (a chat composer has no visible label). Required. */
  placeholder: string;
  /** No outline or fill of its own: the field sits in a bar that has them. */
  bare?: boolean;
  testID?: string;
  ref?: Ref<ComponentRef<typeof TextInput>>;
};

/** A multi-line text input whose name is its placeholder, for a composer (the labelled `TextField` is for forms). */
export function MessageField({
  value,
  onChangeText,
  placeholder,
  bare = false,
  testID,
  ref,
}: MessageFieldProps) {
  const styles = useStyles();
  const theme = useTheme();
  return (
    <TextInput
      ref={ref}
      multiline
      value={value}
      onChangeText={onChangeText}
      placeholder={placeholder}
      accessibilityLabel={placeholder}
      testID={testID}
      maxFontSizeMultiplier={MAX_FONT_SCALE}
      placeholderTextColor={theme.color.textMuted}
      selectionColor={theme.color.accent}
      style={[styles.input, !bare && styles.outline]}
    />
  );
}
