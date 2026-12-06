import DateTimePicker, { type DateTimePickerEvent } from "@react-native-community/datetimepicker";
import { timeToUtcDate, utcDateToTime } from "./timeFieldValue";

/**
 * The picker inside `TimeField`'s iOS sheet (the spinner). Metro swaps this module for `timePickerBody.e2e.tsx` in the e2e variant
 * (metro.e2e-alias.js), where Maestro types the time instead of driving the spinner (004 plan R6's fallback). Same props in both.
 */
export function TimePickerBody({
  testID,
  value,
  onChange,
}: {
  /** The field's testID; the picker is `<testID>-picker`. */
  testID: string;
  /** `HH:MM`. */
  value: string;
  onChange: (hhmm: string) => void;
}) {
  return (
    <DateTimePicker
      testID={`${testID}-picker`}
      mode="time"
      display="spinner"
      value={timeToUtcDate(value)}
      timeZoneName="UTC"
      onChange={(_event: DateTimePickerEvent, date?: Date) => {
        if (date) onChange(utcDateToTime(date));
      }}
    />
  );
}
