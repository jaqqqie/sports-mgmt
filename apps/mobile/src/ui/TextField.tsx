import type { ComponentProps } from "react";
import { TextInput, View } from "react-native";
import { MAX_FONT_SCALE, Text } from "./Text";
import { makeStyles, useTheme } from "./theme";

const useStyles = makeStyles((t) => ({
  wrap: { gap: t.space.xs },
  input: {
    minHeight: t.size.minTapTarget,
    minWidth: t.size.minTapTarget,
    paddingHorizontal: t.space.md,
    paddingVertical: t.space.sm,
    borderRadius: t.radius.md,
    borderWidth: t.size.hairline,
    borderColor: t.color.border,
    backgroundColor: t.color.surface,
    color: t.color.text,
    fontSize: t.type.body.fontSize,
    lineHeight: t.type.body.lineHeight,
    fontFamily: t.font.family.regular,
  },
  inputError: { borderColor: t.color.danger },
}));

export type TextFieldProps = Omit<
  ComponentProps<typeof TextInput>,
  "style" | "allowFontScaling" | "accessibilityLabel" | "placeholderTextColor"
> & {
  /** Visible label and accessible name. Required. */
  label: string;
  value: string;
  onChangeText: (text: string) => void;
  /** Error text: shown under the field, announced, and given the `<testID>-error` testID. */
  error?: string | undefined;
  hint?: string;
  /** Read the error as part of the accessible name ("Location. Enter a location."), not only as the hint (011). Default: the name is the label. */
  errorInLabel?: boolean;
  /** The accessible name when the visible label alone is ambiguous (two "Name" fields). It must contain the label. */
  spokenLabel?: string;
};

export function TextField({
  label,
  error,
  hint,
  errorInLabel = false,
  spokenLabel = label,
  testID,
  ...input
}: TextFieldProps) {
  const styles = useStyles();
  const theme = useTheme();
  return (
    <View style={styles.wrap}>
      <Text variant="label" accessible={false} importantForAccessibility="no">
        {label}
      </Text>
      <TextInput
        {...input}
        testID={testID}
        accessibilityLabel={errorInLabel && error ? `${spokenLabel}. ${error}` : spokenLabel}
        accessibilityHint={errorInLabel && error ? hint : (error ?? hint)}
        maxFontSizeMultiplier={MAX_FONT_SCALE}
        placeholderTextColor={theme.color.textMuted}
        selectionColor={theme.color.accent}
        style={[styles.input, error ? styles.inputError : null]}
      />
      {hint && !error ? (
        <Text variant="caption" tone="muted">
          {hint}
        </Text>
      ) : null}
      {error ? (
        <Text
          variant="caption"
          tone="danger"
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          testID={testID ? `${testID}-error` : undefined}
        >
          {error}
        </Text>
      ) : null}
    </View>
  );
}
