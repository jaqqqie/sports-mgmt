import {
  DateTimePickerAndroid,
  type DateTimePickerEvent,
} from "@react-native-community/datetimepicker";
import { timeLabel } from "@sm/domain";
import { type ComponentRef, useCallback, useRef, useState } from "react";
import { Platform, Pressable, type Text as RNText, View } from "react-native";
import { focusNode, useInitialFocus } from "@/a11y/focus";
import { TimePickerBody } from "@/ui/timePickerBody";
import { Button } from "./Button";
import { Sheet } from "./Sheet";
import { Heading, Text } from "./Text";
import { makeStyles } from "./theme";
import { timeToUtcDate, utcDateToTime } from "./timeFieldValue";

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

export type TimeFieldProps = {
  /** Visible label and the first part of the accessible name ("Start"). */
  label: string;
  /** `HH:MM` (24-hour, the stored form), or null while unset. */
  value: string | null;
  /** Called with the picked time (`HH:MM`). */
  onChange: (hhmm: string) => void;
  /** Where the picker opens while `value` is null (`HH:MM`). */
  initialValue?: string;
  /** Error text: shown under the field, announced, given the `<testID>-error` testID and read as part of the field's name. */
  error?: string | undefined;
  /** `<testID>` is the field; `-sheet`, `-sheet-title`, `-picker`, `-done`, `-cancel`, `-error` hang off it (`-text` in the e2e variant). */
  testID: string;
};

function TimeSheet({
  label,
  start,
  testID,
  onDone,
  onCancel,
}: {
  label: string;
  start: string;
  testID: string;
  onDone: (hhmm: string) => void;
  onCancel: () => void;
}) {
  const styles = useStyles();
  const [draft, setDraft] = useState(start);
  const titleRef = useRef<ComponentRef<typeof RNText>>(null);
  useInitialFocus(titleRef);
  return (
    <Sheet testID={`${testID}-sheet`} onClose={onCancel}>
      <Heading ref={titleRef} level="heading" testID={`${testID}-sheet-title`}>
        {label}
      </Heading>
      <TimePickerBody testID={testID} value={draft} onChange={setDraft} />
      <View style={styles.actions}>
        <Button label="Done" onPress={() => onDone(draft)} testID={`${testID}-done`} />
        <Button label="Cancel" variant="secondary" onPress={onCancel} testID={`${testID}-cancel`} />
      </View>
    </Sheet>
  );
}

/**
 * A time of day entered through the system picker (011; the sibling of `DateField`). The field is a button named "<label>,
 * <6:00 PM>" (or "<label>, not set"). iOS opens a bottom sheet holding the spinner with Done and Cancel; Android opens the system
 * dialog. Values are wall-clock times as `HH:MM`, handed over as a UTC `Date` with the picker told `timeZoneName="UTC"`.
 */
export function TimeField({
  label,
  value,
  onChange,
  initialValue = "18:00",
  error,
  testID,
}: TimeFieldProps) {
  const styles = useStyles();
  const [open, setOpen] = useState(false);
  const fieldRef = useRef<ComponentRef<typeof Pressable>>(null);
  const startAt = value ?? initialValue;

  const closeSheet = useCallback(() => {
    setOpen(false);
    focusNode(fieldRef.current);
  }, []);

  const openPicker = () => {
    if (Platform.OS === "android") {
      DateTimePickerAndroid.open({
        mode: "time",
        display: "clock",
        is24Hour: false,
        value: timeToUtcDate(startAt),
        timeZoneName: "UTC",
        onChange: (event: DateTimePickerEvent, date?: Date) => {
          if (event.type === "set" && date) onChange(utcDateToTime(date));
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
        accessibilityLabel={`${label}, ${value ? timeLabel(value) : "not set"}${error ? `. ${error}` : ""}`}
        accessibilityHint="Opens a time picker"
        onPress={openPicker}
        testID={testID}
        style={({ pressed }) => [
          styles.field,
          error ? styles.fieldError : null,
          pressed && styles.pressed,
        ]}
      >
        <Text variant="body" tone={value ? "default" : "muted"} importantForAccessibility="no">
          {value ? timeLabel(value) : "Choose a time"}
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
        <TimeSheet
          label={label}
          start={startAt}
          testID={testID}
          onDone={(hhmm) => {
            onChange(hhmm);
            closeSheet();
          }}
          onCancel={closeSheet}
        />
      ) : null}
    </View>
  );
}
