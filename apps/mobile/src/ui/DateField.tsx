import DateTimePicker, {
  DateTimePickerAndroid,
  type DateTimePickerEvent,
} from "@react-native-community/datetimepicker";
import { formatDate, formatShortDate, SEASON_LIMITS } from "@sm/domain";
import { type ComponentRef, useCallback, useRef, useState } from "react";
import { Modal, Platform, Pressable, type Text as RNText, ScrollView, View } from "react-native";
import { focusNode, useInitialFocus } from "@/a11y/focus";
import { Button } from "./Button";
import { isoToUtcDate, todayIso, utcDateToIso } from "./dateFieldValue";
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
  overlay: { flex: 1, backgroundColor: t.color.overlay, justifyContent: "flex-end" as const },
  sheet: {
    maxHeight: "90%" as const,
    backgroundColor: t.color.surface,
    borderTopLeftRadius: t.radius.md,
    borderTopRightRadius: t.radius.md,
    alignSelf: "center" as const,
    width: "100%" as const,
    maxWidth: t.layout.maxContentWidth,
  },
  sheetContent: { padding: t.space.lg, gap: t.space.md },
  actions: { gap: t.space.sm },
}));

export type DateFieldProps = {
  /** Visible label and the first part of the accessible name ("Start date"). */
  label: string;
  /** `YYYY-MM-DD`, or null while unset. */
  value: string | null;
  /** Called with the picked calendar day (`YYYY-MM-DD`). */
  onChange: (iso: string) => void;
  /** Where the calendar opens while `value` is null (the screen knows: the org's today, the start date, Sep 1). */
  initialValue?: string;
  /** Error text: shown under the field, announced, and given the `<testID>-error` testID. */
  error?: string | undefined;
  /** Read the error as part of the accessible name, not only as text under the field (011). Default: the name is "<label>, <date>". */
  errorInLabel?: boolean;
  /** `<testID>` is the field; `-sheet`, `-picker`, `-done`, `-cancel`, `-error` hang off it. */
  testID: string;
};

const MIN = isoToUtcDate(SEASON_LIMITS.dateMin);
const MAX = isoToUtcDate(SEASON_LIMITS.dateMax);

/** The iOS sheet: the inline calendar with Done and Cancel. Focus starts on its title. */
function DateSheet({
  label,
  start,
  testID,
  onDone,
  onCancel,
}: {
  label: string;
  start: string;
  testID: string;
  onDone: (iso: string) => void;
  onCancel: () => void;
}) {
  const styles = useStyles();
  const [draft, setDraft] = useState(start);
  const titleRef = useRef<ComponentRef<typeof RNText>>(null);
  useInitialFocus(titleRef);
  return (
    <View style={styles.overlay} accessibilityViewIsModal>
      <View style={styles.sheet} testID={`${testID}-sheet`}>
        <ScrollView contentContainerStyle={styles.sheetContent}>
          <Heading ref={titleRef} level="heading" testID={`${testID}-sheet-title`}>
            {label}
          </Heading>
          <DateTimePicker
            testID={`${testID}-picker`}
            mode="date"
            display="inline"
            value={isoToUtcDate(draft)}
            minimumDate={MIN}
            maximumDate={MAX}
            timeZoneName="UTC"
            onChange={(_event: DateTimePickerEvent, date?: Date) => {
              if (date) setDraft(utcDateToIso(date));
            }}
          />
          <View style={styles.actions}>
            <Button label="Done" onPress={() => onDone(draft)} testID={`${testID}-done`} />
            <Button
              label="Cancel"
              variant="secondary"
              onPress={onCancel}
              testID={`${testID}-cancel`}
            />
          </View>
        </ScrollView>
      </View>
    </View>
  );
}

/**
 * A date entered through a calendar (plan D14, research R8). The field is a button named "<label>, <long date>"
 * (or "<label>, not set") with the hint "Opens a calendar". iOS opens a bottom sheet holding the inline calendar
 * with Done and Cancel; Android opens the system dialog. Values are UTC calendar days (`dateFieldValue.ts`).
 */
export function DateField({
  label,
  value,
  onChange,
  initialValue,
  error,
  errorInLabel = false,
  testID,
}: DateFieldProps) {
  const styles = useStyles();
  const [open, setOpen] = useState(false);
  const fieldRef = useRef<ComponentRef<typeof Pressable>>(null);
  const startAt = value ?? initialValue ?? todayIso();

  const closeSheet = useCallback(() => {
    setOpen(false);
    focusNode(fieldRef.current);
  }, []);

  const openPicker = () => {
    if (Platform.OS === "android") {
      DateTimePickerAndroid.open({
        mode: "date",
        display: "calendar",
        value: isoToUtcDate(startAt),
        minimumDate: MIN,
        maximumDate: MAX,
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
        accessibilityHint="Opens a calendar"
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
        <Modal transparent animationType="slide" visible onRequestClose={closeSheet}>
          <DateSheet
            label={label}
            start={startAt}
            testID={testID}
            onDone={(iso) => {
              onChange(iso);
              closeSheet();
            }}
            onCancel={closeSheet}
          />
        </Modal>
      ) : null}
    </View>
  );
}
