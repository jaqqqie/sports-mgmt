import type { ComponentRef, ReactNode, Ref } from "react";
import { useWindowDimensions, View } from "react-native";
import { Icon } from "./Icon";
import type { IconName } from "./icons";
import { ROW_MAX_FONT_SCALE, TRAILING_BELOW_FONT_SCALE } from "./Row";
import { Tappable } from "./Tappable";
import { Heading, MaxFontScaleContext, Text } from "./Text";
import { makeStyles } from "./theme";

const useStyles = makeStyles((t) => ({
  section: { gap: t.space.sm },
  head: {
    flexDirection: "row" as const,
    flexWrap: "wrap" as const,
    alignItems: "center" as const,
    justifyContent: "space-between" as const,
    columnGap: t.space.sm,
    paddingHorizontal: t.space.xs,
  },
  action: { minHeight: t.size.minTapTarget, justifyContent: "center" as const },
  // The line between two rows is the card's own colour showing through the gap, so a row that draws nothing leaves no stray line.
  card: {
    gap: t.size.hairline,
    borderRadius: t.radius.card,
    backgroundColor: t.color.statusNeutral,
    overflow: "hidden" as const,
  },
  row: {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: t.space.sm,
    paddingHorizontal: t.space.lg,
    paddingVertical: t.space.sm,
    backgroundColor: t.color.surface,
  },
  stacked: { flexDirection: "column" as const, alignItems: "stretch" as const },
  attention: { backgroundColor: t.color.statusWarning },
  plain: { minHeight: t.size.minTapTarget },
  open: { flexGrow: 1, flexShrink: 1 },
  body: {
    minHeight: t.size.minTapTarget,
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: t.space.md,
  },
  text: { flex: 1 },
  warning: { flexDirection: "row" as const, alignItems: "center" as const, gap: t.space.xs },
  warningText: { flexShrink: 1 },
}));

export type ListSectionProps = {
  title: string;
  headingRef?: Ref<ComponentRef<typeof Text>>;
  headingTestID?: string;
  /** The section's one action, beside its title ("Add players"). */
  action?:
    | {
        label: string;
        onPress: () => void;
        testID: string;
        ref?: Ref<ComponentRef<typeof Tappable>>;
      }
    | undefined;
  children: ReactNode;
  testID?: string;
};

/** A titled group of a page, its action beside the title (040, H-5). Its rows go in a `ListCard`. */
export function ListSection({
  title,
  headingRef,
  headingTestID,
  action,
  children,
  testID,
}: ListSectionProps) {
  const styles = useStyles();
  return (
    <View testID={testID} style={styles.section}>
      <View style={styles.head}>
        <Heading ref={headingRef} level="heading" testID={headingTestID}>
          {title}
        </Heading>
        {action ? (
          <Tappable
            {...(action.ref ? { ref: action.ref } : null)}
            label={action.label}
            testID={action.testID}
            onPress={action.onPress}
          >
            <View style={styles.action}>
              <Text variant="label">{action.label}</Text>
            </View>
          </Tappable>
        ) : null}
      </View>
      {children}
    </View>
  );
}

/** One white card holding `ListRow`s, a thin line between them. */
export function ListCard({ children, testID }: { children: ReactNode; testID?: string }) {
  const styles = useStyles();
  return (
    <View testID={testID} style={styles.card}>
      {children}
    </View>
  );
}

export type ListRowProps = {
  title: string;
  /** Lines under the title, each in small muted text; empty ones are left out. */
  details?: readonly (string | null | undefined)[];
  detailTestID?: string;
  /** A line after `details` in the success colour ("Open for sign-up"), for good news that the words also say. */
  positive?: string | null | undefined;
  /** Something to sort out ("No coach yet"), with the warning triangle, under the title. */
  warning?: string | null | undefined;
  /** Tints the row: it is waiting for the admin. */
  attention?: boolean;
  icon?: IconName;
  /** In place of `icon` (an avatar). */
  leading?: ReactNode;
  /** Present: the row opens something. Absent: plain content. */
  onPress?: (() => void) | undefined;
  /** An action that can't be done now: muted, not a button; `details` says why. */
  blocked?: boolean;
  /** A control of its own beside the row ("Remove"), under it at large text. It takes the chevron's place. */
  trailing?: ReactNode;
  accessibilityLabel?: string;
  testID?: string;
  ref?: Ref<ComponentRef<typeof Tappable>>;
};

/** One row of a `ListCard`: title, small lines, a warning, a chevron when it opens something. */
export function ListRow({
  title,
  details = [],
  detailTestID,
  positive,
  warning,
  attention = false,
  icon,
  leading,
  onPress,
  blocked = false,
  trailing,
  accessibilityLabel,
  testID,
  ref,
}: ListRowProps) {
  const styles = useStyles();
  const { fontScale } = useWindowDimensions();
  const lines = details.filter((l): l is string => Boolean(l));
  const label =
    accessibilityLabel ?? [title, warning, ...lines, positive].filter(Boolean).join(", ");
  const pressable = onPress !== undefined && !blocked;
  const body = (
    <MaxFontScaleContext.Provider value={ROW_MAX_FONT_SCALE}>
      <View style={styles.body}>
        {leading ?? (icon ? <Icon name={icon} tone={blocked ? "muted" : "default"} /> : null)}
        <View style={styles.text}>
          <Text
            variant="label"
            tone={blocked ? "muted" : "default"}
            maxFontSizeMultiplier={ROW_MAX_FONT_SCALE}
          >
            {title}
          </Text>
          {warning ? (
            <View style={styles.warning}>
              <Icon name="changed" small color="onStatusWarning" />
              <View style={styles.warningText}>
                <Text
                  variant="caption"
                  strong
                  color="onStatusWarning"
                  maxFontSizeMultiplier={ROW_MAX_FONT_SCALE}
                >
                  {warning}
                </Text>
              </View>
            </View>
          ) : null}
          {lines.map((line) => (
            <Text
              key={line}
              variant="caption"
              tone="muted"
              testID={detailTestID}
              maxFontSizeMultiplier={ROW_MAX_FONT_SCALE}
            >
              {line}
            </Text>
          ))}
          {positive ? (
            <Text variant="caption" tone="success" maxFontSizeMultiplier={ROW_MAX_FONT_SCALE}>
              {positive}
            </Text>
          ) : null}
        </View>
        {pressable && !trailing ? <Icon name="chevron" tone="muted" /> : null}
      </View>
    </MaxFontScaleContext.Provider>
  );
  return (
    <View
      style={[
        styles.row,
        attention && styles.attention,
        trailing && fontScale >= TRAILING_BELOW_FONT_SCALE ? styles.stacked : null,
      ]}
    >
      <View style={styles.open}>
        {pressable ? (
          <Tappable
            {...(ref ? { ref } : null)}
            label={label}
            {...(testID ? { testID } : null)}
            onPress={onPress}
          >
            {body}
          </Tappable>
        ) : (
          <View
            ref={ref as Ref<ComponentRef<typeof View>>}
            accessible
            accessibilityLabel={label}
            {...(blocked
              ? {
                  accessibilityRole: "button" as const,
                  accessibilityState: { disabled: true },
                }
              : null)}
            testID={testID}
            style={styles.plain}
          >
            {body}
          </View>
        )}
      </View>
      {trailing}
    </View>
  );
}
