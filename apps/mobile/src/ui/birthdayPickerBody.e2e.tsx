import { useState } from "react";
import { TextInput } from "react-native";
import { isoToUtcDate } from "./dateFieldValue";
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

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/**
 * e2e variant of `birthdayPickerBody.tsx` (044): a text field for "YYYY-MM-DD" that Maestro can type into, `<testID>-text`. The field,
 * its label, the sheet and Done stay the real ones; only the wheels are swapped (as `timePickerBody.e2e.tsx` does for a time). A date
 * outside the wheels' limits is ignored, as the wheels would not offer it.
 */
export function BirthdayPickerBody({
  testID,
  value,
  min,
  max,
  onChange,
}: {
  testID: string;
  value: string;
  min: Date;
  max: Date;
  onChange: (iso: string) => void;
}) {
  const styles = useStyles();
  const theme = useTheme();
  const [text, setText] = useState(value);
  return (
    <TextInput
      testID={`${testID}-text`}
      accessibilityLabel="Date, YYYY-MM-DD"
      value={text}
      onChangeText={(next) => {
        setText(next);
        if (!ISO.test(next)) return;
        const at = isoToUtcDate(next).getTime();
        if (Number.isNaN(at) || at < min.getTime() || at > max.getTime()) return;
        onChange(next);
      }}
      keyboardType="numbers-and-punctuation"
      maxFontSizeMultiplier={MAX_FONT_SCALE}
      placeholder="YYYY-MM-DD"
      placeholderTextColor={theme.color.textMuted}
      style={styles.input}
    />
  );
}
