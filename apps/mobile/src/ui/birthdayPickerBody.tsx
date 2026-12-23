import DateTimePicker, { type DateTimePickerEvent } from "@react-native-community/datetimepicker";
import { isoToUtcDate, utcDateToIso } from "./dateFieldValue";

/**
 * The wheels inside `DateField`'s iOS sheet for a birthday (044). Metro swaps this module for `birthdayPickerBody.e2e.tsx` in the
 * e2e variant (metro.e2e-alias.js), where Maestro types the date instead of driving the wheels, as it does for a time. Same props in both.
 */
export function BirthdayPickerBody({
  testID,
  value,
  min,
  max,
  onChange,
}: {
  /** The field's testID; the picker is `<testID>-picker`. */
  testID: string;
  /** `YYYY-MM-DD`. */
  value: string;
  min: Date;
  max: Date;
  onChange: (iso: string) => void;
}) {
  return (
    <DateTimePicker
      testID={`${testID}-picker`}
      mode="date"
      display="spinner"
      value={isoToUtcDate(value)}
      minimumDate={min}
      maximumDate={max}
      timeZoneName="UTC"
      onChange={(_event: DateTimePickerEvent, date?: Date) => {
        if (date) onChange(utcDateToIso(date));
      }}
    />
  );
}
