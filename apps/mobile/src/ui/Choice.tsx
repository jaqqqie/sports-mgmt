import type { ReactNode } from "react";
import { Pressable, View } from "react-native";
import { Icon } from "./Icon";
import { StackedText } from "./StackedText";
import { StatusLabel, type StatusTone } from "./StatusLabel";
import { Text } from "./Text";
import { makeStyles } from "./theme";

const useStyles = makeStyles((t) => ({
  row: {
    minHeight: t.size.minTapTarget,
    minWidth: t.size.minTapTarget,
    paddingVertical: t.space.sm,
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: t.space.md,
  },
  // One choice as its own white card (037, H-1): the picked one has a thicker ink edge beside its filled radio.
  boxed: {
    paddingHorizontal: t.space.md,
    borderRadius: t.radius.lg,
    borderWidth: t.size.hairline,
    borderColor: t.color.border,
    backgroundColor: t.color.surface,
  },
  boxedOn: { borderWidth: t.size.hairline * 2, borderColor: t.color.accent },
  group: { gap: t.space.xs },
  groupBoxed: { gap: t.space.sm },
  pressed: { opacity: 0.7 },
  disabled: { opacity: 0.5 },
  text: { flex: 1, gap: t.space.xs },
  warning: { flexDirection: "row" as const, alignItems: "center" as const, gap: t.space.xs },
  warningText: { flexShrink: 1 },
  radio: {
    width: t.size.icon,
    height: t.size.icon,
    borderRadius: t.radius.full,
    borderWidth: t.size.hairline * 2,
    borderColor: t.color.border,
    alignItems: "center" as const,
    justifyContent: "center" as const,
  },
  radioOn: { borderColor: t.color.accent },
  dot: {
    width: t.size.icon / 2,
    height: t.size.icon / 2,
    borderRadius: t.radius.full,
    backgroundColor: t.color.accent,
  },
  track: {
    width: t.size.icon * 2,
    height: t.size.icon,
    borderRadius: t.radius.full,
    padding: t.space.xs / 2,
    backgroundColor: t.color.border,
    justifyContent: "center" as const,
  },
  trackOn: { backgroundColor: t.color.accent },
  knob: {
    width: t.size.icon - t.space.xs,
    height: t.size.icon - t.space.xs,
    borderRadius: t.radius.full,
    backgroundColor: t.color.surface,
    alignSelf: "flex-start" as const,
  },
  box: {
    width: t.size.icon,
    height: t.size.icon,
    borderRadius: t.radius.sm,
    borderWidth: t.size.hairline * 2,
    borderColor: t.color.border,
    alignItems: "center" as const,
    justifyContent: "center" as const,
  },
  boxOn: { borderColor: t.color.accent, backgroundColor: t.color.accent },
  knobOn: { alignSelf: "flex-end" as const },
}));

export type RadioGroupProps = {
  /** The group's accessible name (the question the options answer). Required. */
  label: string;
  children: ReactNode;
  /** Room between boxed options. */
  boxed?: boolean;
  testID?: string;
};

/** Wraps `RadioOption`s as one single-choice group (role `radiogroup`, named by `label`). */
export function RadioGroup({ label, children, boxed = false, testID }: RadioGroupProps): ReactNode {
  const styles = useStyles();
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
      testID={testID}
      style={boxed ? styles.groupBoxed : styles.group}
    >
      {children}
    </View>
  );
}

export type RadioOptionProps = {
  /** Visible text and accessible name. Required. */
  label: string;
  selected: boolean;
  onPress: () => void;
  /** Extra line under the label; read with it ("<label>, <caption>"). */
  caption?: string;
  /** Something to sort out about this option ("No head coach yet"), with the warning triangle; read after the caption (039). */
  warning?: string | undefined;
  /** Read after the name, not shown (a role's plain-language description). */
  hint?: string;
  /** 050: a line about the option's state ("3 places left"), or with a `tone` a tinted label ("Full"); read with it. */
  note?: { text: string; testID: string; tone?: StatusTone } | undefined;
  /** A short tag after the label, as text ("Recommended"); read with it. `badgeTestID` names it for tests. */
  badge?: string;
  badgeTestID?: string;
  /** Drawn as its own card, with the badge as a tinted label (037). */
  boxed?: boolean;
  disabled?: boolean;
  testID?: string;
};

/** One option of a single-choice group: a radio (role `radio`, `checked` state), at least 44 pt tall. */
export function RadioOption({
  label,
  selected,
  onPress,
  caption,
  warning,
  hint,
  note,
  badge,
  badgeTestID,
  boxed = false,
  disabled = false,
  testID,
}: RadioOptionProps): ReactNode {
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={[label, caption, note?.text, warning, badge].filter(Boolean).join(", ")}
      accessibilityHint={hint}
      accessibilityState={{ selected, checked: selected, disabled }}
      disabled={disabled}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [
        styles.row,
        boxed && styles.boxed,
        boxed && selected && styles.boxedOn,
        pressed && styles.pressed,
        disabled && styles.disabled,
      ]}
    >
      <View style={[styles.radio, selected && styles.radioOn]}>
        {selected ? <View style={styles.dot} /> : null}
      </View>
      <View style={styles.text}>
        <Text variant={boxed ? "label" : "body"} importantForAccessibility="no">
          {label}
        </Text>
        {caption ? (
          <Text variant="caption" tone="muted" importantForAccessibility="no">
            {caption}
          </Text>
        ) : null}
        {note?.tone ? (
          <StatusLabel tone={note.tone} text={note.text} testID={note.testID} />
        ) : note ? (
          <Text variant="caption" importantForAccessibility="no" testID={note.testID}>
            {note.text}
          </Text>
        ) : null}
        {warning ? (
          <View style={styles.warning}>
            <Icon name="changed" small color="onStatusWarning" />
            <View style={styles.warningText}>
              <Text variant="caption" strong color="onStatusWarning" importantForAccessibility="no">
                {warning}
              </Text>
            </View>
          </View>
        ) : null}
        {badge && boxed ? (
          <StatusLabel
            tone="positive"
            text={badge}
            {...(badgeTestID ? { testID: badgeTestID } : null)}
          />
        ) : badge ? (
          <Text
            variant="label"
            tone="accent"
            importantForAccessibility="no"
            {...(badgeTestID ? { testID: badgeTestID } : null)}
          >
            {badge}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

export type SwitchRowProps = {
  /** Visible text and accessible name. Required. */
  label: string;
  /** Extra line under the label (also the accessibility hint). */
  description?: string;
  value: boolean;
  onValueChange: (next: boolean) => void;
  disabled?: boolean;
  testID?: string;
};

/**
 * A labelled on/off row. The whole row is the switch (role `switch`, `checked` state), so a tap anywhere
 * on it toggles; the track is drawn from tokens and also differs in position, not colour alone.
 */
export function SwitchRow({
  label,
  description,
  value,
  onValueChange,
  disabled = false,
  testID,
}: SwitchRowProps): ReactNode {
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityHint={description}
      accessibilityState={{ checked: value, disabled }}
      disabled={disabled}
      onPress={() => onValueChange(!value)}
      testID={testID}
      style={({ pressed }) => [styles.row, pressed && styles.pressed, disabled && styles.disabled]}
    >
      <View style={styles.text}>
        <Text variant="body" importantForAccessibility="no">
          {label}
        </Text>
        {description ? (
          <Text variant="caption" tone="muted" importantForAccessibility="no">
            {description}
          </Text>
        ) : null}
      </View>
      <View style={[styles.track, value && styles.trackOn]}>
        <View style={[styles.knob, value && styles.knobOn]} />
      </View>
    </Pressable>
  );
}

export type CheckboxRowProps = {
  /** Visible text and accessible name. Required. */
  label: string;
  /** Extra line under the label (also the accessibility hint). */
  description?: string;
  /** Label and description as one text run with a line break between, not two separate texts. */
  stacked?: boolean;
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  testID?: string;
  /** Replaces the visible label when the sentence contains its own links. The accessible name stays `label`. */
  labelContent?: ReactNode;
};

/**
 * A labelled tick box. The whole row is the checkbox (role `checkbox`, `checked` state), so a tap anywhere
 * toggles; the box shows a tick mark, so the state is not colour alone.
 */
export function CheckboxRow({
  label,
  description,
  stacked = false,
  checked,
  onChange,
  disabled = false,
  testID,
  labelContent,
}: CheckboxRowProps): ReactNode {
  const styles = useStyles();
  const box = (
    <View style={[styles.box, checked && styles.boxOn]}>
      {checked ? (
        <Text variant="caption" tone="onAccent" importantForAccessibility="no">
          {"✓"}
        </Text>
      ) : null}
    </View>
  );
  const copy = (
    <View style={styles.text}>
      {labelContent ??
        (stacked && description ? (
          <StackedText title={label} subtitle={description} />
        ) : (
          <>
            <Text variant="body" importantForAccessibility="no">
              {label}
            </Text>
            {description ? (
              <Text variant="caption" tone="muted" importantForAccessibility="no">
                {description}
              </Text>
            ) : null}
          </>
        ))}
    </View>
  );
  if (labelContent) {
    return (
      <View style={styles.row}>
        <Pressable
          accessibilityRole="checkbox"
          accessibilityLabel={label}
          accessibilityState={{ checked, disabled }}
          disabled={disabled}
          onPress={() => onChange(!checked)}
          testID={testID}
          style={({ pressed }) => [
            styles.row,
            pressed && styles.pressed,
            disabled && styles.disabled,
          ]}
        >
          {box}
        </Pressable>
        {copy}
      </View>
    );
  }
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={label}
      accessibilityHint={description}
      accessibilityState={{ checked, disabled }}
      disabled={disabled}
      onPress={() => onChange(!checked)}
      testID={testID}
      style={({ pressed }) => [styles.row, pressed && styles.pressed, disabled && styles.disabled]}
    >
      {box}
      {copy}
    </Pressable>
  );
}
