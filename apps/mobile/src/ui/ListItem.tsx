import type { ComponentRef, ReactNode, Ref } from "react";
import { Pressable, useWindowDimensions, View } from "react-native";
import { StackedText } from "./StackedText";
import { Text } from "./Text";
import { makeStyles } from "./theme";

const useStyles = makeStyles((t) => ({
  row: {
    minHeight: t.size.minTapTarget,
    paddingVertical: t.space.md,
    paddingHorizontal: t.space.lg,
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: t.space.md,
    backgroundColor: t.color.surface,
    borderRadius: t.radius.md,
    borderWidth: t.size.hairline,
    borderColor: t.color.border,
  },
  pressed: { opacity: 0.7 },
  text: { flex: 1, gap: t.space.xs },
}));

/** From this font scale a trailing label goes under the text: beside it, it squeezed the text into a narrow column (004 a11y-03, iPhone SE). */
const TRAILING_BELOW_FONT_SCALE = 1.3;

export type ListItemProps = {
  title: string;
  subtitle?: string;
  /** A short label above the title (the Activity row's "Urgent"); it is part of `accessibilityLabel` only when the caller puts it there. */
  eyebrow?: { text: string; testID?: string | undefined } | undefined;
  /** Test id of the subtitle text (a screen test reads what the row says under the title). */
  subtitleTestID?: string | undefined;
  /** Spoken label when the visible text is not enough ("Sam Rivera, managing guardian"). Defaults to title + subtitle. */
  accessibilityLabel?: string;
  /** Present: the row is a button. Absent: it is plain content, not a control. */
  onPress?: () => void;
  leading?: ReactNode;
  trailing?: ReactNode;
  /** Title and subtitle as one text run with a line break between (a name and its details), not two separate texts. */
  stacked?: boolean;
  /** Show a chevron on pressable rows (default true). */
  chevron?: boolean;
  testID?: string;
  /** Reaches the row's Pressable (only when `onPress` is set), so a screen can return focus to it (`useReturnFocus`). */
  ref?: Ref<ComponentRef<typeof Pressable>>;
};

export function ListItem({
  title,
  subtitle,
  eyebrow,
  subtitleTestID,
  accessibilityLabel,
  onPress,
  leading,
  trailing,
  chevron = true,
  stacked = false,
  testID,
  ref,
}: ListItemProps) {
  const styles = useStyles();
  const { fontScale } = useWindowDimensions();
  const trailingBelow = fontScale >= TRAILING_BELOW_FONT_SCALE;
  const label = accessibilityLabel ?? (subtitle ? `${title}, ${subtitle}` : title);
  const body = (
    <>
      {leading}
      <View style={styles.text}>
        {stacked && subtitle ? (
          <StackedText title={title} subtitle={subtitle} />
        ) : (
          <>
            {eyebrow ? (
              <Text variant="caption" tone="accent" testID={eyebrow.testID}>
                {eyebrow.text}
              </Text>
            ) : null}
            <Text variant="body">{title}</Text>
            {subtitle ? (
              <Text variant="caption" tone="muted" testID={subtitleTestID}>
                {subtitle}
              </Text>
            ) : null}
          </>
        )}
        {trailingBelow ? trailing : null}
      </View>
      {trailingBelow ? null : trailing}
      {onPress && chevron ? (
        <Text variant="heading" tone="muted" accessible={false} importantForAccessibility="no">
          {"›"}
        </Text>
      ) : null}
    </>
  );
  if (!onPress) {
    return (
      <View accessible accessibilityLabel={label} testID={testID} style={styles.row}>
        {body}
      </View>
    );
  }
  return (
    <Pressable
      ref={ref}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      {body}
    </Pressable>
  );
}
