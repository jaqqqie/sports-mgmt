import type { ComponentRef, ReactNode, Ref } from "react";
import { Pressable, useWindowDimensions, View } from "react-native";
import { Icon } from "./Icon";
import { StackedText } from "./StackedText";
import { StatusLabel, type StatusLabelProps } from "./StatusLabel";
import { MaxFontScaleContext, Text } from "./Text";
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

/** From this font scale the trailing part and status go under the text: beside it, they squeezed the text into a narrow column (004 a11y-03, iPhone SE). */
export const TRAILING_BELOW_FONT_SCALE = 1.3;
/** Row text stops growing at 2x (the canvas rule; the lint floor is 2). */
export const ROW_MAX_FONT_SCALE = 2;

/** A row always has a spoken name: a title, or an explicit label when `children` draw the lines (an event or chat row). */
type RowName =
  | { title: string; accessibilityLabel?: string; children?: ReactNode }
  | { title?: undefined; accessibilityLabel: string; children: ReactNode };

export type RowProps = RowName & {
  subtitle?: string | undefined;
  /** A short label above the title; it is part of `accessibilityLabel` only when the caller puts it there. */
  eyebrow?: { text: string; testID?: string | undefined } | undefined;
  /** Test id of the subtitle text (a screen test reads what the row says under the title). */
  subtitleTestID?: string | undefined;
  /** Present: the row is a button. Absent: it is plain content, not a control. */
  onPress?: () => void;
  leading?: ReactNode;
  trailing?: ReactNode;
  /** A status word on a tint. Visual only: hidden from accessibility, so put it in `accessibilityLabel` where it matters. */
  status?: StatusLabelProps | undefined;
  /** Title and subtitle as one text run with a line break between (a name and its details), not two separate texts. */
  stacked?: boolean;
  /** Show a chevron on pressable rows (default true). */
  chevron?: boolean;
  /** Reported as `accessibilityState.selected` (one of a list to choose from). */
  selected?: boolean;
  testID?: string;
  /** Reaches the row's Pressable (only when `onPress` is set), so a screen can return focus to it (`useReturnFocus`). */
  ref?: Ref<ComponentRef<typeof Pressable>>;
};

export function Row({
  title,
  subtitle,
  eyebrow,
  subtitleTestID,
  accessibilityLabel,
  onPress,
  leading,
  trailing,
  status,
  stacked = false,
  chevron = true,
  selected,
  testID,
  children,
  ref,
}: RowProps) {
  const styles = useStyles();
  const { fontScale } = useWindowDimensions();
  const below = fontScale >= TRAILING_BELOW_FONT_SCALE;
  const label = accessibilityLabel ?? (subtitle ? `${title ?? ""}, ${subtitle}` : (title ?? ""));
  const statusLabel = status ? (
    <View accessible={false} importantForAccessibility="no">
      <StatusLabel {...status} />
    </View>
  ) : null;
  const body = (
    <MaxFontScaleContext.Provider value={ROW_MAX_FONT_SCALE}>
      {leading}
      <View style={styles.text}>
        {stacked && title && subtitle ? (
          <StackedText title={title} subtitle={subtitle} />
        ) : (
          <>
            {eyebrow ? (
              <Text
                variant="caption"
                tone="accent"
                testID={eyebrow.testID}
                maxFontSizeMultiplier={ROW_MAX_FONT_SCALE}
              >
                {eyebrow.text}
              </Text>
            ) : null}
            {title ? (
              <Text variant="body" maxFontSizeMultiplier={ROW_MAX_FONT_SCALE}>
                {title}
              </Text>
            ) : null}
            {subtitle ? (
              <Text
                variant="caption"
                tone="muted"
                testID={subtitleTestID}
                maxFontSizeMultiplier={ROW_MAX_FONT_SCALE}
              >
                {subtitle}
              </Text>
            ) : null}
          </>
        )}
        {children}
        {below ? statusLabel : null}
        {below ? trailing : null}
      </View>
      {below ? null : statusLabel}
      {below ? null : trailing}
      {onPress && chevron ? <Icon name="chevron" tone="muted" /> : null}
    </MaxFontScaleContext.Provider>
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
      accessibilityState={selected === undefined ? undefined : { selected }}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      {body}
    </Pressable>
  );
}
