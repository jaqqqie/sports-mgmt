import DateTimePicker, {
  DateTimePickerAndroid,
  type DateTimePickerEvent,
} from "@react-native-community/datetimepicker";
import {
  addDays,
  formatDate,
  formatShortDate,
  MAX_CHILD_AGE_YEARS,
  SEASON_LIMITS,
  subtractYears,
} from "@sm/domain";
import { type ComponentRef, useCallback, useRef, useState } from "react";
import { Platform, Pressable, type Text as RNText, View } from "react-native";
import { focusNode, useInitialFocus } from "@/a11y/focus";
import { BirthdayPickerBody } from "@/ui/birthdayPickerBody";
import { Button } from "./Button";
import { isoToUtcDate, todayIso, utcDateToIso } from "./dateFieldValue";
import { Sheet } from "./Sheet";
import { Heading, Text } from "./Text";
import { makeStyles } from "./theme";

const useStyles = makeStyles((t) => ({
  wrap: { gap: t.space.xs },
  field: {
    minHeight: t.size.minTapTarget,
    minWidth: t.size.minTapTarget,
    paddingHorizontal: t.space.md,
    paddingVertical: t.space.sm,
    borderRadius: t.radius.md,
    borderWidth: t.size.hairline,
    borderColor: t.color.border,
    backgroundColor: t.color.surface,
    justifyContent: "center" as const,
  },
  fieldError: { borderColor: t.color.danger },
  pressed: { opacity: 0.7 },
  actions: { gap: t.space.sm },
}));

export type DateFieldProps = {
  /** Visible label and the first part of the accessible name ("Start date"). */
  label: string;
  /** `YYYY-MM-DD`, or null while unset. */
  value: string | null;
  /** Called with the picked calendar day (`YYYY-MM-DD`). */
  onChange: (iso: string) => void;
  /**
   * `birthday`: a date years back, so scrolling day, month and year wheels instead of the calendar, limited to the
   * birth dates the app accepts today. Default `date`.
   */
  kind?: "date" | "birthday";
  /** Help text under the field, hidden while there is an error. */
  hint?: string;
  /** Where the picker opens while `value` is null (the screen knows: the org's today, the start date, Sep 1). */
  initialValue?: string;
  /** Error text: shown under the field, announced, and given the `<testID>-error` testID. */
  error?: string | undefined;
  /** Read the error as part of the accessible name, not only as text under the field (011). Default: the name is "<label>, <date>". */
  errorInLabel?: boolean;
  /** `<testID>` is the field; `-sheet`, `-picker`, `-done`, `-cancel`, `-error` hang off it. */
  testID: string;
};

const SEASON_MIN = isoToUtcDate(SEASON_LIMITS.dateMin);
const SEASON_MAX = isoToUtcDate(SEASON_LIMITS.dateMax);

/** Where the birthday wheels open while nothing is set: a typical player's age. */
const BIRTHDAY_START_AGE_YEARS = 8;

/**
 * What the picker allows. A birthday: not after today, and not on or before the 19th birthday (`validateDateOfBirth`). A date
 * already outside that (a child who has turned 19, opened on Edit) stays inside the limits: a picker clamps its opening date to
 * them, and Android's dialog would then hand back a date nobody chose.
 */
function pickerLimits(kind: "date" | "birthday", start: string): { min: Date; max: Date } {
  if (kind === "date") return { min: SEASON_MIN, max: SEASON_MAX };
  const today = todayIso();
  const youngest = isoToUtcDate(today);
  const oldest = isoToUtcDate(addDays(subtractYears(today, MAX_CHILD_AGE_YEARS), 1));
  const at = isoToUtcDate(start);
  return {
    min: new Date(Math.min(at.getTime(), oldest.getTime())),
    max: new Date(Math.max(at.getTime(), youngest.getTime())),
  };
}

/** The iOS sheet: the inline calendar (a birthday: the wheels) with Done and Cancel. Focus starts on its title. */
function DateSheet({
  label,
  kind,
  start,
  testID,
  onDone,
  onCancel,
}: {
  label: string;
  kind: "date" | "birthday";
  start: string;
  testID: string;
  onDone: (iso: string) => void;
  onCancel: () => void;
}) {
  const styles = useStyles();
  const [draft, setDraft] = useState(start);
  const titleRef = useRef<ComponentRef<typeof RNText>>(null);
  useInitialFocus(titleRef);
  const { min, max } = pickerLimits(kind, start);
  return (
    <Sheet testID={`${testID}-sheet`} onClose={onCancel}>
      <Heading ref={titleRef} level="heading" testID={`${testID}-sheet-title`}>
        {label}
      </Heading>
      {kind === "birthday" ? (
        <BirthdayPickerBody testID={testID} value={draft} min={min} max={max} onChange={setDraft} />
      ) : (
        <DateTimePicker
          testID={`${testID}-picker`}
          mode="date"
          display="inline"
          value={isoToUtcDate(draft)}
          minimumDate={min}
          maximumDate={max}
          timeZoneName="UTC"
          onChange={(_event: DateTimePickerEvent, date?: Date) => {
            if (date) setDraft(utcDateToIso(date));
          }}
        />
      )}
      <View style={styles.actions}>
        <Button label="Done" onPress={() => onDone(draft)} testID={`${testID}-done`} />
        <Button label="Cancel" variant="secondary" onPress={onCancel} testID={`${testID}-cancel`} />
      </View>
    </Sheet>
  );
}

/**
 * A picked date (plan D14, research R8). The field is a button named "<label>, <long date>" (or "<label>, not set")
 * with the hint "Opens a calendar" (a birthday: "Opens a date picker"). iOS opens a bottom sheet holding the inline
 * calendar (a birthday: the scrolling wheels) with Done and Cancel; Android opens the system dialog. Values are UTC
 * calendar days (`dateFieldValue.ts`).
 */
export function DateField({
  label,
  value,
  onChange,
  kind = "date",
  hint,
  initialValue,
  error,
  errorInLabel = false,
  testID,
}: DateFieldProps) {
  const styles = useStyles();
  const [open, setOpen] = useState(false);
  const fieldRef = useRef<ComponentRef<typeof Pressable>>(null);
  const startAt =
    value ??
    initialValue ??
    (kind === "birthday" ? subtractYears(todayIso(), BIRTHDAY_START_AGE_YEARS) : todayIso());

  const closeSheet = useCallback(() => {
    setOpen(false);
    focusNode(fieldRef.current);
  }, []);

  const openPicker = () => {
    if (Platform.OS === "android") {
      const { min, max } = pickerLimits(kind, startAt);
      DateTimePickerAndroid.open({
        mode: "date",
        display: kind === "birthday" ? "spinner" : "calendar",
        value: isoToUtcDate(startAt),
        minimumDate: min,
        maximumDate: max,
        timeZoneName: "UTC",
        onChange: (event: DateTimePickerEvent, date?: Date) => {
          if (event.type === "set" && date) onChange(utcDateToIso(date));
        },
      });
      return;
    }
    setOpen(true);
  };

  return (
    <View style={styles.wrap}>
      <Text variant="label" accessible={false} importantForAccessibility="no">
        {label}
      </Text>
      <Pressable
        ref={fieldRef}
        accessibilityRole="button"
        accessibilityLabel={`${label}, ${value ? formatDate(value) : "not set"}${errorInLabel && error ? `. ${error}` : ""}`}
        accessibilityHint={kind === "birthday" ? "Opens a date picker" : "Opens a calendar"}
        onPress={openPicker}
        testID={testID}
        style={({ pressed }) => [
          styles.field,
          error ? styles.fieldError : null,
          pressed && styles.pressed,
        ]}
      >
        <Text variant="body" tone={value ? "default" : "muted"} importantForAccessibility="no">
          {value ? formatShortDate(value) : "Choose a date"}
        </Text>
      </Pressable>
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
          testID={`${testID}-error`}
        >
          {error}
        </Text>
      ) : null}
      {open ? (
        <DateSheet
          label={label}
          kind={kind}
          start={startAt}
          testID={testID}
          onDone={(iso) => {
            onChange(iso);
            closeSheet();
          }}
          onCancel={closeSheet}
        />
      ) : null}
    </View>
  );
}
