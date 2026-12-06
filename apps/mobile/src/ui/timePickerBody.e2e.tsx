import { useState } from "react";
import { TextInput } from "react-native";
import { MAX_FONT_SCALE } from "./Text";
import { makeStyles, useTheme } from "./theme";

const useStyles = makeStyles((t) => ({
  input: {
    minHeight: t.size.minTapTarget,
    minWidth: t.size.minTapTarget,
    paddingHorizontal: t.space.md,
    borderRadius: t.radius.md,
    borderWidth: t.size.hairline,
    borderColor: t.color.border,
    color: t.color.text,
    backgroundColor: t.color.surface,
    fontSize: t.type.body.fontSize,
    lineHeight: t.type.body.lineHeight,
  },
}));

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * e2e variant of `timePickerBody.tsx`: a text field for "HH:MM" (24-hour) that Maestro can type into, `<testID>-text`. The field, its
 * label, the sheet and Done stay the real ones; only the spinner body is swapped (like 004's date-field fallback).
 */
export function TimePickerBody({
  testID,
  value,
  onChange,
}: {
  testID: string;
  value: string;
  onChange: (hhmm: string) => void;
}) {
  const styles = useStyles();
  const theme = useTheme();
  const [text, setText] = useState(value);
  return (
    <TextInput
      testID={`${testID}-text`}
      accessibilityLabel="Time, 24-hour HH:MM"
      value={text}
      onChangeText={(next) => {
        setText(next);
        if (HHMM.test(next)) onChange(next);
      }}
      keyboardType="numbers-and-punctuation"
      maxFontSizeMultiplier={MAX_FONT_SCALE}
      placeholder="HH:MM"
      placeholderTextColor={theme.color.textMuted}
      style={styles.input}
    />
  );
}
