import { TextInput, View } from "react-native";
import { Icon } from "./Icon";
import { MAX_FONT_SCALE } from "./Text";
import { makeStyles, useTheme } from "./theme";

const useStyles = makeStyles((t) => ({
  pill: {
    minHeight: t.size.minTapTarget + t.space.xs,
    paddingHorizontal: t.space.lg,
    borderRadius: t.radius.sheet,
    backgroundColor: t.color.surface,
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: t.space.sm,
  },
  input: {
    flex: 1,
    minHeight: t.size.minTapTarget,
    color: t.color.text,
    fontSize: t.type.body.fontSize,
    fontFamily: t.font.family.regular,
  },
}));

/** A search field as a white pill (039, H-3). Its label is the placeholder, and always its accessible name. */
export function SearchInput({
  label,
  value,
  onChangeText,
  testID,
}: {
  label: string;
  value: string;
  onChangeText: (text: string) => void;
  testID: string;
}) {
  const styles = useStyles();
  const t = useTheme();
  return (
    <View style={styles.pill}>
      <Icon name="search" tone="muted" />
      <TextInput
        value={value}
        onChangeText={onChangeText}
        testID={testID}
        accessibilityLabel={label}
        placeholder={label}
        placeholderTextColor={t.color.textMuted}
        selectionColor={t.color.accent}
        maxFontSizeMultiplier={MAX_FONT_SCALE}
        autoCorrect={false}
        autoCapitalize="none"
        returnKeyType="search"
        clearButtonMode="never"
        style={styles.input}
      />
    </View>
  );
}
